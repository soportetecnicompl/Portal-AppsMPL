'use server'
import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { motivoSinEmpresaActiva, type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaA } from './alcance'
import { miColaboradorId, requireRrhhPerms } from './guard'
import { puedeAdjuntarBoleta } from './edicion'
import { getIncapacidad } from './incapacidades-server'
import {
  formaValidaDePath, perteneceAlColaborador, rutaDocumento, validarDocumento,
} from './documentos'
import { BUCKET, verificarObjetoSubido } from './documentos-server'

const revalidar = () => revalidatePath('/portales/rrhh', 'layout')

type Resultado<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }

/**
 * Adjuntar la boleta de una incapacidad, incluido el camino del propio colaborador.
 *
 * ── Por qué acciones aparte y no un permiso más flexible en documentos-actions ──
 * `crearUrlSubida` y `registrarDocumento` exigen `can_edit` y reciben el `employeeId` y el `tipo`
 * como parámetros. Aflojar ese permiso para que el colaborador pueda subir su boleta habría
 * abierto, de paso, subir CUALQUIER tipo de documento al expediente de CUALQUIER persona que su
 * alcance alcance. Con alcance 'propio' eso es sólo él, pero la regla habría quedado escrita como
 * "los colaboradores pueden escribir documentos", y la próxima persona que amplíe un alcance
 * heredaría eso sin enterarse.
 *
 * Acá el `employee_id` NO se recibe: sale de la incapacidad, que a su vez tiene que ser suya. Y el
 * `tipo` está escrito en el código, no es un parámetro. Las dos cosas que un colaborador podría
 * manipular dejaron de ser manipulables.
 *
 * ── El flujo es el mismo de documentos-actions, con sus dos defensas ──
 * El archivo va directo del navegador al bucket con una URL firmada, y el servidor comprueba
 * después (a) que el path tenga la forma que él mismo produce y pertenezca a esa persona, y
 * (b) que el objeto real coincida en tamaño y tipo con lo declarado.
 */

/**
 * Resuelve la incapacidad y decide si quien pregunta puede adjuntarle la boleta.
 *
 * Devuelve el `employee_id` porque es lo que decide bajo qué carpeta va el archivo — y sale de la
 * FILA, nunca del cliente.
 */
async function exigirBoleta(incapacidadId: string): Promise<
  Resultado<{ employeeId: string; email: string; reemplaza: string | null; ambito: Ambito }>
> {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()

  // Con el ámbito: una incapacidad de otra empresa devuelve null y se rechaza ACÁ, antes de firmar
  // una URL o de insertar el documento. El alcance no la frena (recorta personas, no empresas).
  const caso = await getIncapacidad(ambito, incapacidadId)
  if (!caso) return { ok: false, error: 'Esa incapacidad no existe' }
  if (!alcanzaA(alcance, caso.employee_id)) {
    return { ok: false, error: 'Esa incapacidad está fuera de tu alcance' }
  }

  // "Propia" es de la PERSONA de la incapacidad, no de quien la reportó: si RRHH la registró por
  // ella, la boleta sigue siendo suya para adjuntar. Es la diferencia con `editarIncapacidad`,
  // donde lo que importa es quién escribió la fila.
  const mio = await miColaboradorId(email)
  const permiso = puedeAdjuntarBoleta(caso.estado, {
    esPropia: mio !== null && mio === caso.employee_id,
    canEdit: perms.canEdit,
    yaTieneBoleta: caso.boleta_documento_id !== null,
  })
  if (!permiso.ok) return { ok: false, error: permiso.explicacion }

  return {
    ok: true,
    employeeId: caso.employee_id,
    email,
    reemplaza: caso.boleta_documento_id,
    ambito,
  }
}

/** Paso 1: la URL firmada. El path lo decide el servidor a partir de la fila, no del cliente. */
export async function crearUrlSubidaBoleta(
  incapacidadId: string,
  nombre: string,
  tipoMime: string,
  bytes: number,
): Promise<Resultado<{ path: string; url: string; token: string }>> {
  const permitido = await exigirBoleta(incapacidadId)
  if (!permitido.ok) return permitido

  // No toca tablas, pero firma una URL de Storage: si el consolidado la dejara pasar, la persona
  // subiría el archivo y recién fallaría al adjuntar, dejando un objeto huérfano en el bucket.
  const sinEmpresa = motivoSinEmpresaActiva(permitido.ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  const valido = validarDocumento(nombre, tipoMime, bytes)
  if (!valido.ok) return { ok: false, error: valido.error }

  const path = rutaDocumento(permitido.employeeId, nombre, randomUUID())

  const { data, error } = await getSupabase().storage.from(BUCKET).createSignedUploadUrl(path)
  if (error || !data) {
    return { ok: false, error: `No se pudo preparar la subida: ${error?.message ?? 'sin datos'}` }
  }
  return { ok: true, path, url: data.signedUrl, token: data.token }
}

/**
 * Paso 2: registrar el documento y colgarlo de la incapacidad.
 *
 * ── El orden, y por qué este ──
 * Primero la fila del documento, después el `boleta_documento_id`. Si se corta en medio queda un
 * documento en el expediente que la incapacidad no referencia: visible, borrable, y reintentar lo
 * arregla. Al revés sería imposible —la clave foránea exige que el documento exista— y si lo
 * fuera dejaría la incapacidad apuntando a la nada.
 *
 * El permiso se vuelve a comprobar acá y no se confía en el paso 1: son dos llamadas HTTP
 * distintas, y nada garantiza que la primera haya ocurrido.
 */
export async function adjuntarBoleta(
  incapacidadId: string,
  datos: {
    storagePath: string
    nombreOriginal: string
    tipoMime: string
    bytes: number
    fechaEmision?: string | null
  },
): Promise<Resultado<{ id: string }>> {
  const permitido = await exigirBoleta(incapacidadId)
  if (!permitido.ok) return permitido

  // En consolidado no se escribe: ni el documento ni el vínculo. Antes de insertar nada, para no
  // dejar un documento suelto en el expediente.
  const sinEmpresa = motivoSinEmpresaActiva(permitido.ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  // (a) La forma del path y su pertenencia. `employeeId` sale de la fila, así que un path armado
  // a mano para el expediente de otra persona no pasa de acá.
  if (!formaValidaDePath(datos.storagePath)) {
    return { ok: false, error: 'La ruta del archivo no tiene una forma válida' }
  }
  if (!perteneceAlColaborador(datos.storagePath, permitido.employeeId)) {
    return { ok: false, error: 'La ruta del archivo no pertenece a este colaborador' }
  }

  const valido = validarDocumento(datos.nombreOriginal, datos.tipoMime, datos.bytes)
  if (!valido.ok) return { ok: false, error: valido.error }

  // (b) El objeto real del bucket, no lo que dijo el navegador.
  const verificado = await verificarObjetoSubido(datos.storagePath, datos.bytes, datos.tipoMime)
  if (!verificado.ok) return { ok: false, error: verificado.error }

  // `insertar` y no `insertarEnEmpresa`: acá la empresa del ámbito ES la de la fila. El
  // consolidado ya se rechazó arriba, así que el ámbito es de UNA empresa; la incapacidad se leyó
  // CON ese ámbito (`getIncapacidad(ambito, …)` en `exigirBoleta`), y su persona es de esa misma
  // empresa. No hay nada que resolver que el ámbito no diga ya.
  const { error, data } = await clienteConAmbito(permitido.ambito)
    .insertar('rrhh_documentos', {
      employee_id: permitido.employeeId,
      // Escrito acá y no recibido: es lo que impide que este camino sirva para subir un contrato,
      // una amonestación o cualquier otro tipo al expediente.
      tipo: 'boleta_incapacidad',
      storage_path: datos.storagePath,
      nombre_original: datos.nombreOriginal,
      tipo_mime: datos.tipoMime,
      tamano_bytes: datos.bytes,
      fecha_emision: datos.fechaEmision ?? null,
      subido_por_email: permitido.email,
    })

  const creado = data[0] as { id: string } | undefined
  if (error || !creado) {
    return { ok: false, error: `No se pudo registrar la boleta: ${error ?? 'sin datos'}` }
  }
  const documentoId = creado.id

  // `escribir` acota por empresa y cuenta las filas: una incapacidad fuera del ámbito no se liga
  // y lo dice, en vez de contestar «listo» con la boleta suelta en el expediente.
  const errorVinculo = await clienteConAmbito(permitido.ambito).escribir(
    'rrhh_incapacidades', incapacidadId, { boleta_documento_id: documentoId }, 'Esa incapacidad',
  )

  if (errorVinculo) {
    return {
      ok: false,
      error: `La boleta se guardó en el expediente pero no quedó ligada a la incapacidad ` +
        `(${errorVinculo}). Volvé a adjuntarla.`,
    }
  }

  // La boleta VIEJA no se borra sola. Queda en el expediente, visible, y la quita RRHH si quiere:
  // borrarla desde acá destruiría el archivo que alguien podría necesitar para comparar, y el
  // caso normal de reemplazo es justamente que la primera estaba mal escaneada, no de más.
  revalidar()
  return { ok: true, id: documentoId }
}
