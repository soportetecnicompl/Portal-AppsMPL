import 'server-only'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaAEmpresa, type Ambito } from '@/lib/empresas/ambito'
import { getComentariosDeTramite, getComentariosDeTramites, type Comentario } from '@/lib/rrhh/comentarios-server'
import { formaValidaDePath, perteneceAlColaborador } from '@/lib/rrhh/documentos'
import type { Adjunto } from './esquemas'
import { puedeVerTramite, type ActorTramite } from './estados'
import {
  aVisible, COLUMNAS_TRAMITE, type AdjuntoVisible, type FilaTramite, type TipoTramite, type TramiteVisible,
} from './tipos'

/**
 * El IO de Trámites del lado de quien pide, y los hilos y adjuntos que comparte con RRHH. No decide
 * quién puede pedir o cancelar: eso lo hacen las acciones antes de llamar. Lo único que decide acá es
 * quién lee un hilo (`getHiloDeTramite`), con la misma regla que `puedeVerTramite`.
 *
 * ── Doble cerrojo ──
 * `rrhh_tramites` se lee y se escribe SOLO con `clienteConAmbito`, y cada fila leída se vuelve a
 * comprobar con `alcanzaAEmpresa`. Los comentarios llevan su propia `empresa_id` y se leen con el
 * ámbito, además de por los ids de trámites ya leídos así. Los documentos no la tienen: se piden por
 * ids de trámites ya leídos así (o recién creados con `insertarEnEmpresa`), por trozos de
 * `TROZO_IDS`, y se vuelven a filtrar por esos ids.
 *
 * ── Ajeno = inexistente ──
 * Un trámite de otra empresa o de otra persona es `null`, igual que uno que no existe, y con la misma
 * única consulta: nada en la respuesta ni en el número de lecturas distingue los dos casos.
 *
 * ── Lo que viaja al navegador ──
 * `FilaTramite` es SOLO servidor: `datos` de una constancia con sueldo lleva el texto resuelto con el
 * sueldo y la plantilla. Lo que se le pasa a un componente sale de `aVisible` (las funciones
 * `...ParaPantalla` ya lo hacen).
 *
 * ── Escrituras sobre `rrhh_tramites` ──
 * Dos, y nada más: el alta (siempre `pendiente`) y la cancelación de quien lo pidió (con
 * `estado = 'pendiente'` y la persona en el WHERE). Aprobar y rechazar viven en el lado de RRHH.
 *
 * ── Consola ──
 * Solo el mensaje de la base, nunca ids ni correos.
 */

const SUJETO = 'El trámite'
export const CERO_FILAS = `${SUJETO} no existe o está fuera de tu ámbito`
export const ERROR_GENERICO = 'No se pudo guardar el trámite. Inténtalo de nuevo en un momento.'
const LIMITE_MIS_TRAMITES = 200

/**
 * Local y no `esUuid` de guard-tramites.ts: aquel importa el guard (y con él next-auth), y este módulo
 * lo importan módulos y tests que no pasan por el guard. Mismo idiom que resultados-server.ts.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Mensajes de los triggers de la migración, ya escritos para la persona. */
const MENSAJES_SQL_VISIBLES = new Set([
  'Un trámite resuelto no cambia de estado',
  'Un trámite resuelto no se modifica',
  'El trámite tiene que ser de la empresa de la persona',
  'La persona, el tipo y la empresa de un trámite no cambian',
])

/**
 * Los errores que arma `clienteConAmbito.insertarEnEmpresa` sin ir a la base. Llevan el id de la
 * empresa: no se muestran ni se registran tal cual.
 */
const FUERA_DEL_AMBITO = /^La empresa .* está fuera de tu ámbito$/
const SIN_EMPRESA = /^Falta la empresa de la fila/

/** Un error de escritura sobre `rrhh_tramites`, en limpio. */
export function traducirError(mensaje: string): string {
  if (MENSAJES_SQL_VISIBLES.has(mensaje)) return mensaje
  if (mensaje === CERO_FILAS) return 'El trámite cambió mientras tanto: recarga la página'
  if (FUERA_DEL_AMBITO.test(mensaje) || SIN_EMPRESA.test(mensaje)) {
    return 'Tu empresa no está en la vista actual: elígela en la franja de arriba'
  }
  if (mensaje.includes('violates check constraint')) return 'Algún dato del trámite no es válido'
  console.error('Trámites: una escritura falló:', mensaje)
  return ERROR_GENERICO
}

/**
 * El trámite si existe DENTRO del ámbito. Uno de otra empresa es null, igual que uno inexistente. Un
 * id que no es uuid también, y sin consultar: la base lo rechazaría con un error distinto.
 */
export async function getTramite(ambito: Ambito, idCrudo: string): Promise<FilaTramite | null> {
  if (typeof idCrudo !== 'string' || !UUID.test(idCrudo)) return null
  // Postgres devuelve el uuid en minúsculas: sin esto, el trámite propio pedido en mayúsculas sería null.
  const id = idCrudo.toLowerCase()
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_tramites', COLUMNAS_TRAMITE)
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(`No se pudo leer el trámite: ${error.message}`)
  const t = data as FilaTramite | null
  if (!t || t.id !== id || !alcanzaAEmpresa(ambito, t.empresa_id)) return null
  return t
}

/** El trámite si es de esta persona; uno ajeno es null, igual que uno inexistente. */
export async function getTramiteDe(ambito: Ambito, id: string, employeeId: string): Promise<FilaTramite | null> {
  const t = await getTramite(ambito, id)
  return t && t.employee_id === employeeId ? t : null
}

/**
 * Los trámites de UNA persona, del más nuevo al más viejo (los `LIMITE_MIS_TRAMITES` más nuevos).
 *
 * SEGURIDAD: `employeeId` es el de la SESIÓN (`miColaboradorId(email)`), nunca de un formulario ni de
 * la URL: con un id ajeno esta función lista los trámites de otra persona.
 */
export async function getMisTramites(ambito: Ambito, employeeId: string): Promise<FilaTramite[]> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_tramites', COLUMNAS_TRAMITE)
    .eq('employee_id', employeeId)
    .order('created_at', { ascending: false })
    .limit(LIMITE_MIS_TRAMITES)
  if (error) throw new Error(`No se pudieron leer tus trámites: ${error.message}`)
  return ((data ?? []) as FilaTramite[])
    .filter(t => t.employee_id === employeeId && alcanzaAEmpresa(ambito, t.empresa_id))
}

/** La empresa de la persona, leída con ámbito; null si su empresa no está en el ámbito. */
export async function getEmpresaDePersona(ambito: Ambito, employeeId: string): Promise<string | null> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('employees', 'id,empresa_id')
    .eq('id', employeeId)
    .maybeSingle()
  if (error) throw new Error(`No se pudo leer tu empresa: ${error.message}`)
  const e = data as { id: string; empresa_id: string | null } | null
  if (!e || e.id !== employeeId || !e.empresa_id || !alcanzaAEmpresa(ambito, e.empresa_id)) return null
  return e.empresa_id
}

export interface FilaNueva {
  employee_id: string
  tipo: TipoTramite
  asunto: string
  descripcion: string
  datos: Record<string, unknown>
  solicitante_email: string
}

/**
 * Un trámite pendiente en la empresa de la persona (`insertarEnEmpresa` exige que esté en el ámbito,
 * y el trigger, que sea la de la persona). `employee_id` y `solicitante_email` salen de la sesión.
 */
export async function crearTramiteEn(
  ambito: Ambito, empresaId: string, fila: FilaNueva,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  // Claves explícitas, sin spread: aunque `fila` llegara con número, documento o resolución, al insert
  // solo viajan estas seis y el estado. La empresa la pone `insertarEnEmpresa`.
  const r = await clienteConAmbito(ambito).insertarEnEmpresa('rrhh_tramites', empresaId, {
    employee_id: fila.employee_id,
    tipo: fila.tipo,
    asunto: fila.asunto,
    descripcion: fila.descripcion,
    datos: fila.datos,
    solicitante_email: fila.solicitante_email,
    estado: 'pendiente',
  })
  if (r.error) return { ok: false, error: traducirError(r.error) }
  const id = (r.data[0] as { id?: string } | undefined)?.id
  return id ? { ok: true, id } : { ok: false, error: ERROR_GENERICO }
}

/** Cancela un pendiente de ESTA persona: el estado y la persona van en el WHERE. */
export async function cancelarTramiteEn(
  ambito: Ambito, id: string, employeeId: string, email: string,
): Promise<string | null> {
  const error = await clienteConAmbito(ambito).escribir('rrhh_tramites', id, {
    estado: 'cancelada',
    resuelto_por_email: email,
    resuelto_el: new Date().toISOString(),
  }, SUJETO, { estado: 'pendiente', employee_id: employeeId })
  return error === null ? null : traducirError(error)
}

/**
 * El adjunto de una solicitud libre, como documento `otro` del expediente colgado del trámite. Un
 * documento con `tramite_id` no se lista en la ficha: se baja desde Trámites. Devuelve null o un AVISO:
 * el trámite ya existe, y perder el adjunto no lo deshace.
 *
 * `tramiteId` es el que acaba de devolver `crearTramiteEn` (escrito con ámbito) y `employeeId` el de la
 * sesión; el trigger `rrhh_documentos_tramite_guard` vuelve a exigir que el trámite esté pendiente y
 * sea de la misma persona y empresa. La ruta, en cambio, no la comprueba nadie más: tiene que tener la
 * forma de `rutaDocumento` (`<employeeId>/<uuid>-<nombre>`) y estar en la carpeta de ESTA persona; si
 * no, no se registra (el documento apuntaría al archivo de otra).
 */
const AVISO_ADJUNTO = 'El trámite se creó, pero el adjunto no se pudo guardar. Escríbele a RRHH en el hilo del trámite.'

/**
 * ¿Ese objeto del bucket ya es un documento registrado? Un path ya registrado (la propia constancia
 * con sueldo, un documento del expediente) no puede volver a entrar como adjunto de otro trámite.
 * Se pregunta ANTES de crear el trámite, para no dejar uno sin su adjunto. null si no se pudo leer.
 *
 * ── Por qué la pregunta es global y la lectura acotada, y por qué no hay contradicción ──
 *
 * `storage_path` es UNIQUE en TODA la tabla, sin empresa (20260822000001, y 20261121000001 no lo
 * tocó). Así que la lectura acotada por ámbito y la global solo pueden diferir si existe una fila
 * con este path en OTRA empresa — y hoy eso no es alcanzable: el llamador ya exigió que el path sea
 * de la carpeta de la persona de la SESIÓN, y las filas de una persona solo se reparten entre dos
 * empresas después de un traslado, que no existe (§8.2; `asignarEmpresa` no tiene llamadores y
 * además fallaría siempre, porque `db.escribir` rechaza `empresa_id`).
 *
 * El día que exista, el cinturón no es esta lectura sino el 23505 que `registrarAdjuntoEn` traduce:
 * `insertarEnEmpresa` devuelve el SQLSTATE justamente para esto. Dos cerrojos, y el de abajo es el
 * que la base garantiza.
 *
 * Se eligió acotar y no eximir del guardián: una exención sobre una tabla del expediente tendría
 * que sobrevivir además al guardián de dominio de C-A6 (`lib/rrhh/ambito-expediente.test.ts`, molde
 * de `lib/rrhh/ambito-ausencias.test.ts`), que NO lee `ARCHIVOS_EXENTOS` y perdona un solo archivo
 * en todo el repo.
 */
export async function adjuntoYaRegistrado(ambito: Ambito, path: string): Promise<boolean | null> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_documentos', 'id,storage_path')
    .eq('storage_path', path)
    .limit(1)
  if (error) {
    console.error('Trámites: no se pudo comprobar si un adjunto ya estaba registrado:', error.message)
    return null
  }
  return ((data ?? []) as { storage_path: string }[]).some(d => d.storage_path === path)
}

/** El 23505 del UNIQUE de `storage_path`: el único fallo del adjunto que la persona puede resolver. */
const AVISO_YA_REGISTRADO =
  'El trámite se creó, pero ese archivo ya estaba registrado y no se pudo adjuntar. Subilo de ' +
  'nuevo y adjuntalo desde el hilo del trámite.'

export async function registrarAdjuntoEn(ambito: Ambito, empresaId: string, p: {
  tramiteId: string; employeeId: string; email: string; adjunto: Adjunto
}): Promise<string | null> {
  const path = p.adjunto.storagePath
  if (typeof path !== 'string' || !formaValidaDePath(path) || !perteneceAlColaborador(path, p.employeeId)) {
    // Ni la ruta ni la persona a la consola: solo que pasó.
    console.error('Trámites: un adjunto con una ruta que no es de la persona no se registró')
    return AVISO_ADJUNTO
  }
  // `insertarEnEmpresa` y no `insertar`: la empresa es la DEL TRÁMITE —la que ya resolvió el
  // llamador leyendo con ámbito—, no la activa de la franja, y este verbo no lanza en consolidado.
  // Que el consolidado se rechace o no es decisión de la ACCIÓN (y `crearTramite` la toma, desde
  // H7): esta capa tiene que seguir siendo correcta con un ámbito consolidado.
  const { error, codigo } = await clienteConAmbito(ambito)
    .insertarEnEmpresa('rrhh_documentos', empresaId, {
      employee_id: p.employeeId,
      tipo: 'otro',
      storage_path: p.adjunto.storagePath,
      nombre_original: p.adjunto.nombreOriginal,
      tipo_mime: p.adjunto.tipoMime,
      tamano_bytes: p.adjunto.bytes,
      subido_por_email: p.email,
      notas: 'Adjunto de un trámite',
      tramite_id: p.tramiteId,
    })
  if (!error) return null
  console.error('Trámites: no se pudo registrar un adjunto:', error)
  // El segundo cerrojo del UNIQUE global de `storage_path`: lo que `adjuntoYaRegistrado` no vea
  // —una fila de otra empresa— lo ve la base. Con un aviso que dice qué hacer, no uno mudo.
  return codigo === '23505' ? AVISO_YA_REGISTRADO : AVISO_ADJUNTO
}

/** Un `in()` con cientos de uuids pasa el largo de URL que acepta la API: se lee por trozos. */
export const TROZO_IDS = 80

/**
 * El `max_rows` de PostgREST: una lectura nunca trae más, aunque pida más, y no avisa. Un trozo que
 * llega acá puede haber perdido comentarios (los más nuevos, por el orden): se falla fuerte.
 */
const MAX_FILAS_POSTGREST = 1000

/**
 * Los hilos y los adjuntos de una lista de trámites YA leídos con ámbito y que quien llama puede ver.
 * Cada fila se acepta solo si su trámite está en el trozo que la pidió. Del adjunto viaja solo lo que
 * pinta el botón (id y nombre); el path lo resuelve la descarga, que vuelve a comprobar todo.
 */
export async function getHilosYAdjuntos(ambito: Ambito, ids: readonly string[]): Promise<{
  comentarios: Record<string, Comentario[]>; adjuntos: Record<string, AdjuntoVisible>
}> {
  const comentarios: Record<string, Comentario[]> = {}
  const adjuntos: Record<string, AdjuntoVisible> = {}
  const unicos = [...new Set(ids)]
  for (let i = 0; i < unicos.length; i += TROZO_IDS) {
    const trozo = unicos.slice(i, i + TROZO_IDS)
    const delTrozo = new Set(trozo)
    const [hilos, delTrozoAdjuntos] = await Promise.all([getComentariosDeTramites(ambito, trozo), leerAdjuntos(ambito, trozo)])
    let filas = 0
    for (const lista of hilos.values()) filas += lista.length
    if (filas >= MAX_FILAS_POSTGREST) {
      throw new Error(`Los hilos de estos trámites pasan los ${MAX_FILAS_POSTGREST} comentarios y quedarían incompletos sin decirlo.`)
    }
    for (const [id, lista] of hilos) if (delTrozo.has(id)) comentarios[id] = lista
    Object.assign(adjuntos, delTrozoAdjuntos)
  }
  return { comentarios, adjuntos }
}

/** Los adjuntos (documentos `otro`) de un trozo de ids ya leídos con ámbito; re-filtrados por el trozo. */
async function leerAdjuntos(ambito: Ambito, trozo: readonly string[]): Promise<Record<string, AdjuntoVisible>> {
  const adjuntos: Record<string, AdjuntoVisible> = {}
  if (trozo.length === 0) return adjuntos
  const delTrozo = new Set(trozo)
  // Los trámites del trozo ya se leyeron con ámbito, así que este filtro no cambia qué sale hoy; lo
  // que cambia es que el corte vive en la consulta y no en la promesa de quien llama.
  const docs = await clienteConAmbito(ambito)
    .tabla('rrhh_documentos', 'id,tramite_id,nombre_original')
    .in('tramite_id', [...trozo])
    .eq('tipo', 'otro')
    .order('created_at')
  if (docs.error) throw new Error(`No se pudieron leer los adjuntos: ${docs.error.message}`)
  for (const d of (docs.data ?? []) as { id: string; tramite_id: string | null; nombre_original: string }[]) {
    // El primero (el más viejo) gana: una solicitud libre lleva un solo adjunto.
    if (d.tramite_id && delTrozo.has(d.tramite_id) && !adjuntos[d.tramite_id]) {
      adjuntos[d.tramite_id] = { id: d.id, nombre: d.nombre_original }
    }
  }
  return adjuntos
}

/**
 * El hilo de UN trámite, para quien lo puede ver: la persona dueña o RRHH (`puedeVerTramite`), dentro
 * del ámbito. Para cualquier otro —la jefatura, otra persona, otra empresa, inexistente— null, sin
 * leer los comentarios.
 */
export async function getHiloDeTramite(
  ambito: Ambito, id: string, actor: Pick<ActorTramite, 'employeeId' | 'role'>,
): Promise<Comentario[] | null> {
  const t = await getTramite(ambito, id)
  if (!t || !puedeVerTramite(t, actor)) return null
  return getComentariosDeTramite(ambito, t.id)
}

/** Mis trámites, listos para un componente: solo `aVisible`, más sus hilos y adjuntos. */
export async function getMisTramitesParaPantalla(ambito: Ambito, employeeId: string): Promise<{
  tramites: TramiteVisible[]; comentarios: Record<string, Comentario[]>; adjuntos: Record<string, AdjuntoVisible>
}> {
  // `employeeId`: el de la sesión, nunca de un formulario (ver `getMisTramites`).
  const filas = await getMisTramites(ambito, employeeId)
  const { comentarios, adjuntos } = await getHilosYAdjuntos(ambito, filas.map(t => t.id))
  return { tramites: filas.map(aVisible), comentarios, adjuntos }
}

/** Un trámite propio, listo para un componente; null si es ajeno o no existe. */
export async function getMiTramiteParaPantalla(ambito: Ambito, id: string, employeeId: string): Promise<{
  tramite: TramiteVisible; comentarios: Comentario[]; adjunto: AdjuntoVisible | null
} | null> {
  // `employeeId`: el de la sesión, nunca de un formulario.
  const t = await getTramiteDe(ambito, id, employeeId)
  if (!t) return null
  // El hilo por la lectura de UN hilo (falla fuerte en su techo); el adjunto, por la de la lista.
  const [comentarios, adjuntos] = await Promise.all([getComentariosDeTramite(ambito, t.id), leerAdjuntos(ambito, [t.id])])
  return { tramite: aVisible(t), comentarios, adjunto: adjuntos[t.id] ?? null }
}
