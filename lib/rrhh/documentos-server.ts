import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaA, aplicarAlcance, type Alcance } from './alcance'

export const BUCKET = 'rrhh-documentos'

/** Fila de rrhh_documentos. Ninguna columna es compensación: los protege el alcance. */
export interface Documento {
  id: string
  employee_id: string
  tipo: string
  storage_path: string
  nombre_original: string
  tipo_mime: string
  tamano_bytes: number
  fecha_emision: string | null
  fecha_vencimiento: string | null
  subido_por_email: string
  notas: string
  created_at: string
}

const COLUMNAS =
  'id,employee_id,tipo,storage_path,nombre_original,tipo_mime,tamano_bytes,' +
  'fecha_emision,fecha_vencimiento,subido_por_email,notas,created_at'

/**
 * Los documentos del expediente de una persona.
 *
 * El `Ambito` va PRIMERO y es obligatorio desde el PR 2A. Antes no estaba, y lo único que separaba
 * a esta lectura de la fuga H2 era que su único llamador —la ficha— validara el id antes con
 * `getColaborador(ambito, …)`. Una garantía que vive en el llamador es exactamente la forma que
 * tenía H2. Ahora `rrhh_documentos` lleva `empresa_id` y el corte está en la consulta.
 *
 * El `alcanzaA` se queda ADEMÁS: recorta de qué PERSONAS, que es otro filtro.
 */
export async function getDocumentos(
  ambito: Ambito, alcance: Alcance, employeeId: string,
): Promise<Documento[]> {
  if (!alcanzaA(alcance, employeeId)) return []

  // Los documentos nacidos de un trámite (la constancia, el adjunto de una solicitud) no se listan en
  // la ficha: la constancia con sueldo no puede llegarle así a una jefatura. Se bajan desde Trámites.
  let q = clienteConAmbito(ambito)
    .tabla('rrhh_documentos', COLUMNAS).eq('employee_id', employeeId).is('tramite_id', null)
  q = aplicarAlcance(q, alcance, 'employee_id')

  const { data, error } = await q.order('created_at', { ascending: false })
  if (error) throw new Error(`No se pudieron leer los documentos: ${error.message}`)
  return (data ?? []) as unknown as Documento[]
}

/**
 * Los documentos que vencen, de todo el alcance, para el tablero.
 *
 * Solo trae los que TIENEN fecha de vencimiento: el tablero es sobre lo que caduca, y traer el
 * resto sería mover miles de filas para descartarlas en memoria. El índice parcial
 * `rrhh_documentos_vencimiento_idx` está hecho exactamente para esta consulta.
 *
 * Devuelve además el nombre del colaborador, porque un tablero que dice "3 documentos vencidos"
 * sin decir de quién no sirve para actuar.
 *
 * ── Sin llamador de producción, migrada igual ──
 * Hoy el único uso es `lib/rrhh/tramites/expediente.test.ts`. Se migra porque la alternativa
 * —dejarla sin ámbito hasta que alguien la estrene— es la que hace que el día del estreno nadie
 * se acuerde. Dicho en voz alta: si se migrara mal, NINGUNA pantalla lo delataría.
 */
export interface DocumentoConPersona extends Documento {
  colaborador: string
}

export async function getVencimientos(
  ambito: Ambito, alcance: Alcance,
): Promise<DocumentoConPersona[]> {
  // El cast a `ClienteRrhh` que había acá ya no hace falta: `tabla()` recibe las columnas como un
  // `string` plano, y ahí muere la inferencia de supabase-js que desbordaba (TS2589). La cadena
  // sigue escrita entera y no concatenada con COLUMNAS por legibilidad, no por el compilador.
  //
  // El join embebido no necesita filtro propio: con la tabla padre acotada, el embebido queda
  // alcanzado por inducción (§9.1, y lo dice el docstring de `tabla`). Esa inducción vale mientras
  // la empresa del documento sea la de su persona — que es lo que sostiene `registrarDocumento`
  // escribiendo con `insertarEnEmpresa(<empresa del colaborador>)` y lo que mira el chequeo 4 del
  // verificador de la migración. Si ese invariante se rompiera, ESTE tablero es por donde se vería.
  let q = clienteConAmbito(ambito)
    .tabla(
      'rrhh_documentos',
      'id,employee_id,tipo,storage_path,nombre_original,tipo_mime,tamano_bytes,' +
        'fecha_emision,fecha_vencimiento,subido_por_email,notas,created_at,' +
        'empleado:employees(first_name,last_name)',
    )
    .not('fecha_vencimiento', 'is', null)
    // Defensa en profundidad: un documento de un trámite no vence, pero tampoco sale por el tablero.
    .is('tramite_id', null)
  q = aplicarAlcance(q, alcance, 'employee_id')

  const { data, error } = await q.order('fecha_vencimiento', { ascending: true })
  if (error) throw new Error(`No se pudo leer el tablero de vencimientos: ${error.message}`)

  type Fila = Documento & { empleado: { first_name: string; last_name: string } | null }
  return ((data ?? []) as unknown as Fila[]).map(f => ({
    ...f,
    colaborador: f.empleado ? `${f.empleado.first_name} ${f.empleado.last_name}` : '—',
  }))
}

/**
 * SEGUNDA DEFENSA: consulta el objeto REAL en el bucket y compara su tamaño y su tipo con lo que
 * se va a registrar.
 *
 * Lo que reportó el navegador no es de fiar: es un valor que viaja en la petición y se puede
 * cambiar. Sin esto, alguien podría registrar un archivo de 2 GB declarando 10 KB, o un
 * ejecutable declarando un PDF. `storage.list` no tiene un "get info" directo, así que se busca
 * por nombre dentro de la carpeta del colaborador. Copiado de lib/reclamos/adjuntos-server.ts.
 */
export async function verificarObjetoSubido(
  storagePath: string,
  tamanoBytes: number,
  tipoMime: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const barra = storagePath.lastIndexOf('/')
  const carpeta = barra >= 0 ? storagePath.slice(0, barra) : ''
  const nombre = barra >= 0 ? storagePath.slice(barra + 1) : storagePath

  const { data, error } = await getSupabase().storage.from(BUCKET).list(carpeta, { search: nombre })
  if (error) return { ok: false, error: `No se pudo verificar el archivo subido: ${error.message}` }

  const objeto = data?.find(o => o.name === nombre)
  if (!objeto) return { ok: false, error: 'El archivo no está en el bucket' }

  const size = objeto.metadata?.size ?? -1
  if (size !== tamanoBytes) {
    return { ok: false, error: `El tamaño del archivo no coincide con lo declarado (${size} vs ${tamanoBytes})` }
  }
  const mime = objeto.metadata?.mimetype
  if (mime && mime !== tipoMime) {
    return { ok: false, error: `El tipo del archivo no coincide con lo declarado (${mime} vs ${tipoMime})` }
  }
  return { ok: true }
}

/** URL firmada de lectura, de vida corta. El bucket es privado: no hay URL pública. */
export async function urlDeDescarga(storagePath: string): Promise<string | null> {
  const { data } = await getSupabase().storage.from(BUCKET).createSignedUrl(storagePath, 60)
  return data?.signedUrl ?? null
}
