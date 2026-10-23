'use server'
import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { fechaEnHonduras } from '@/lib/fechas'
import { getSupabase } from '@/lib/supabase/server'
import { BUCKET } from '@/lib/rrhh/documentos-server'
import type { Fallo } from '@/lib/rrhh/tramites/guard-tramites'
import { descartarAdjuntos, registrarAdjuntos, rutaAdjuntoCaso } from './adjuntos-server'
import { generarCodigo, hashCodigo, normalizarCodigo } from './codigo'
import { archivoSchema, mensajeSchema, primerError, reporteSchemaPara, subidasSchema } from './esquemas'
import { CASO_NO_EXISTE, falloCasos, requireCasos, type ContextoCasos } from './guard-casos'
import { claveDeIntentos, MAX_FALLIDOS_POR_DIA } from './intentos'
import { registrarFallo, type EtapaCaso } from './registro'
import { RUTA_CASOS, type CasoParaReportante } from './tipos'
import { puedeSerAnonimo } from './visibilidad'
import {
  casoPorCodigo, contarActivos, crearCasoEn, empresaDeMiFicha, fallidosDeHoy, fichasDeEmpresa, getMiCaso,
  mensajeDeQuienReporta, personasDeEmpresa, sumarIntentoFallido,
} from './casos-server'

/**
 * Las acciones de QUIEN REPORTA: reportar (con nombre o anónimo), responder su caso con nombre y
 * seguir un caso anónimo con su código.
 *
 * ── Anonimato ──
 * En un reporte anónimo NINGUNA escritura, llamada, subida ni registro lleva el correo, la ficha ni la
 * hora de quien reporta: `rrhh_casos_crear` recibe `p_reportado_por = null` y el hash del código, y lo
 * que responde por código va sin autor. La sesión se usa solo para autorizar y para leer la empresa de
 * la ficha. El código en claro vuelve UNA vez, en la respuesta; nunca se registra ni va en una URL, y
 * un código perdido no se recupera. Nada de `logActivity`, `activity_log`, `rrhh_movimientos` ni
 * avisos al momento: lo nuevo de quien reporta marca `aviso_pendiente` en la base y se avisa en la
 * corrida diaria (Ruling 4). `revalidatePath` solo en lo que es con nombre.
 *
 * ── Errores ──
 * Toda excepción inesperada se registra con `registrarFallo(etapa)` (solo la etapa) y sale con un
 * mensaje genérico: nunca el `message` ni el `details` de la base. Un caso ajeno o inexistente da
 * `CASO_NO_EXISTE`; un código mal formado o sin caso, el mismo mensaje para los dos.
 *
 * ── Intentos ──
 * El seguimiento por código cuenta los fallidos por persona y día (clave HMAC con AUTH_SECRET, sin
 * caso ni correo) y corta en `MAX_FALLIDOS_POR_DIA`. Sin AUTH_SECRET falla cerrado. Los aciertos no
 * se cuentan ni dejan rastro.
 *
 * ── Adjuntos ──
 * El navegador sube cada archivo con `crearUrlAdjuntoCaso` ANTES de reportar; `reportarCaso` los
 * registra después de crear el caso (adjuntos-server.ts). Si el caso no se crea, lo subido se borra;
 * si el caso se creó y un adjunto no, el caso queda y se avisa. Si la subida se corta antes de
 * reportar, el navegador pide `descartarSubidasCaso` con lo que alcanzó a subir.
 *
 * Este archivo solo exporta acciones async: los helpers viven en casos-server.ts, adjuntos-server.ts y guard-casos.ts.
 */

const SIN_FICHA: Fallo = { ok: false, error: 'Para reportar necesitas una ficha en el padrón de Recursos Humanos' }
const POCAS_PERSONAS: Fallo = {
  ok: false,
  error: 'En tu empresa todavía no se puede reportar de forma anónima: hace falta un mínimo de 5 personas',
}
const INVOLUCRADO_INVALIDO: Fallo = { ok: false, error: 'Una de las personas involucradas no es válida' }
const YO_INVOLUCRADO: Fallo = { ok: false, error: 'No puedes ponerte como persona involucrada' }
const CERRADO: Fallo = { ok: false, error: 'Este caso ya está cerrado: no se puede responder' }
const CODIGO_SIN_CASO: Fallo = { ok: false, error: 'Ese código no corresponde a ningún caso' }
const DEMASIADOS_INTENTOS: Fallo = { ok: false, error: 'Probaste demasiados códigos hoy. Vuelve a intentarlo mañana.' }
const SIN_COMPROBAR = 'No se pudo comprobar el código, inténtalo más tarde'
const ERROR_REPORTAR = 'No se pudo registrar el caso, inténtalo de nuevo'
const ERROR_OPCIONES = 'No se pudieron cargar las opciones del reporte, inténtalo de nuevo'
const ERROR_RESPONDER = 'No se pudo enviar tu mensaje, inténtalo de nuevo'
const ERROR_ADJUNTAR = 'No se pudo preparar la subida del archivo, inténtalo de nuevo'
const ERROR_DESCARTAR = 'No se pudieron descartar los archivos subidos'
// El caso ya existe: un adjunto que no se guardó no lo deshace (ni cambia el código), se avisa.
const ADJUNTO_NO_GUARDADO = 'El caso quedó registrado, pero no se pudo guardar uno de los archivos'

/**
 * La sesión de Casos y el cuerpo de la acción. Un fallo del guard se traduce; cualquier otra
 * excepción (incluida la que `falloCasos` relanza) se registra con la etapa y sale genérica.
 */
async function conCasos<T>(
  etapa: EtapaCaso, generico: string, cuerpo: (ctx: ContextoCasos) => Promise<T | Fallo>,
): Promise<T | Fallo> {
  try {
    let ctx: ContextoCasos
    try {
      ctx = await requireCasos()
    } catch (e) {
      return falloCasos(e)
    }
    return await cuerpo(ctx)
  } catch {
    registrarFallo(etapa)
    return { ok: false, error: generico }
  }
}

export async function opcionesDeReporte(): Promise<
  { ok: true; anonimoPermitido: boolean; personas: { id: string; nombre: string }[] } | Fallo
> {
  return conCasos('reportar', ERROR_OPCIONES, async ctx => {
    if (ctx.employeeId === null) return SIN_FICHA
    const empresa = await empresaDeMiFicha(ctx)
    if (!empresa) return SIN_FICHA
    const yo = ctx.employeeId.toLowerCase()
    const activos = await contarActivos(ctx, empresa)
    const personas = (await personasDeEmpresa(ctx, empresa)).filter(p => p.id !== yo)
    return { ok: true as const, anonimoPermitido: puedeSerAnonimo(activos), personas }
  })
}

/**
 * La URL firmada para subir UN archivo del reporte (el navegador hace el PUT de los bytes). El objeto
 * es `casos/<uuid>` con el uuid del servidor: el nombre del archivo solo se valida, no va a ningún
 * lado. La URL se pide sin opciones: nada de metadata en el objeto.
 */
export async function crearUrlAdjuntoCaso(
  nombre: string, tipoMime: string, bytes: number,
): Promise<{ ok: true; path: string; url: string } | Fallo> {
  return conCasos('adjuntar', ERROR_ADJUNTAR, async ctx => {
    if (ctx.employeeId === null) return SIN_FICHA
    const p = archivoSchema.safeParse({ nombre, tipoMime, bytes })
    if (!p.success) return { ok: false, error: primerError(p) }
    const path = rutaAdjuntoCaso(randomUUID())
    const { data, error } = await getSupabase().storage.from(BUCKET).createSignedUploadUrl(path)
    if (error || !data?.signedUrl) throw new Error('No se pudo preparar la subida')
    return { ok: true as const, path, url: data.signedUrl }
  })
}

/**
 * Borra lo que el navegador subió en un envío que se cortó antes de llamar a `reportarCaso` (un PUT
 * que falló a medias). Pide sesión y ficha como la subida; acepta solo `casos/<uuid v4>` y hasta
 * MAX_ADJUNTOS, o rechaza todo. `descartarAdjuntos` jamás toca un objeto que ya registra una fila.
 */
export async function descartarSubidasCaso(paths: unknown): Promise<{ ok: true } | Fallo> {
  return conCasos('adjuntar', ERROR_DESCARTAR, async ctx => {
    if (ctx.employeeId === null) return SIN_FICHA
    const p = subidasSchema.safeParse(paths)
    if (!p.success) return { ok: false, error: primerError(p) }
    await descartarAdjuntos(p.data)
    return { ok: true as const }
  })
}

type Reportado =
  | { ok: true; modo: 'con_nombre'; id: string; avisoAdjuntos?: string }
  | { ok: true; modo: 'anonimo'; codigo: string; avisoAdjuntos?: string }

/** Tope de objetos que un reporte fallido intenta borrar (el esquema admite 3). */
const MAX_A_DESCARTAR = 10

/**
 * Los paths de los adjuntos de una entrada cualquiera (también de una que no pasó el esquema).
 * `descartarAdjuntos` solo toca los que tienen forma de adjunto.
 */
function pathsDeAdjuntos(entrada: unknown): string[] {
  const adjuntos = (entrada as { adjuntos?: unknown } | null)?.adjuntos
  if (!Array.isArray(adjuntos)) return []
  return adjuntos.slice(0, MAX_A_DESCARTAR).flatMap(a => {
    const path = (a as { path?: unknown } | null)?.path
    return typeof path === 'string' ? [path] : []
  })
}

export async function reportarCaso(entrada: unknown): Promise<Reportado | Fallo> {
  return conCasos('reportar', ERROR_REPORTAR, async ctx => {
    if (ctx.employeeId === null) return SIN_FICHA
    // Lo que el navegador subió para un caso que no se crea no queda en el bucket (sin huérfanos).
    try {
      const r = await registrarReporte(ctx, ctx.employeeId, entrada)
      if (!r.ok) await descartarAdjuntos(pathsDeAdjuntos(entrada))
      return r
    } catch (e) {
      await descartarAdjuntos(pathsDeAdjuntos(entrada))
      throw e
    }
  })
}

async function registrarReporte(ctx: ContextoCasos, employeeId: string, entrada: unknown): Promise<Reportado | Fallo> {
  const p = reporteSchemaPara(fechaEnHonduras()).safeParse(entrada)
  if (!p.success) return { ok: false, error: primerError(p) }
  const reporte = p.data
  const yo = employeeId.toLowerCase()

  const porFicha = reporte.involucrados.flatMap(i => ('employeeId' in i ? [i.employeeId.toLowerCase()] : []))
  if (porFicha.includes(yo)) return YO_INVOLUCRADO

  // La empresa del caso es la de la ficha, nunca la franja ni la entrada (Ruling 12).
  const empresa = await empresaDeMiFicha(ctx)
  if (!empresa) return SIN_FICHA
  // Se cuenta SIEMPRE, con nombre o anónimo (I2): si solo el anónimo contara, la petición de conteo
  // en los registros de Supabase diría "esta sesión reportó anónimo a esta hora". El resultado solo
  // decide el anónimo: si el conteo falla, el anónimo no se registra y el con nombre sigue.
  const activos = await contarActivos(ctx, empresa).catch(() => null)
  if (reporte.anonimo) {
    if (activos === null) throw new Error('No se pudo contar a las personas de la empresa')
    if (!puedeSerAnonimo(activos)) return POCAS_PERSONAS
  }
  if (porFicha.length > 0) {
    const validas = await fichasDeEmpresa(ctx, porFicha, empresa)
    if (porFicha.some(id => !validas.has(id))) return INVOLUCRADO_INVALIDO
  }

  const codigo = reporte.anonimo ? generarCodigo() : null
  const id = await crearCasoEn({
    p_empresa: empresa,
    p_tipo: reporte.tipo,
    p_descripcion: reporte.descripcion,
    p_fecha_hechos: reporte.fechaHechos,
    p_reportado_por: codigo === null ? yo : null,
    p_codigo_hash: codigo === null ? null : hashCodigo(normalizarCodigo(codigo)!),
    p_involucrados: reporte.involucrados.map(i =>
      'employeeId' in i ? { employee_id: i.employeeId.toLowerCase() } : { nombre_libre: i.nombreLibre }),
  })
  // Desde aquí el caso existe: nada lanza y el código siempre vuelve. Los adjuntos van sin autor
  // aunque el caso sea con nombre (los sube quien reporta), y con su nombre solo si es con nombre.
  const { fallidos } = await registrarAdjuntos(id, reporte.adjuntos, 'quien_reporta', { conNombre: codigo === null, autor: null })
  const aviso = fallidos > 0 ? { avisoAdjuntos: ADJUNTO_NO_GUARDADO } : {}
  if (codigo !== null) return { ok: true as const, modo: 'anonimo' as const, codigo, ...aviso }
  revalidatePath(RUTA_CASOS)
  return { ok: true as const, modo: 'con_nombre' as const, id, ...aviso }
}

export async function responderMiCaso(casoId: string, texto: string): Promise<{ ok: true } | Fallo> {
  return conCasos('responder', ERROR_RESPONDER, async ctx => {
    const p = mensajeSchema.safeParse({ texto })
    if (!p.success) return { ok: false, error: primerError(p) }
    const caso = await getMiCaso(ctx, casoId)
    if (!caso) return CASO_NO_EXISTE
    if (!caso.puedeResponder) return CERRADO
    await mensajeDeQuienReporta(casoId.toLowerCase(), p.data.texto)
    revalidatePath(RUTA_CASOS)
    return { ok: true as const }
  })
}

/**
 * El caso anónimo de un código, con el tope de intentos. Lo que no cierra (código mal formado o sin
 * caso) suma un fallido y da el mismo mensaje; el acierto no escribe nada.
 */
async function casoDelCodigo(
  ctx: ContextoCasos, codigo: unknown,
): Promise<{ ok: true; id: string; caso: CasoParaReportante } | Fallo> {
  const secreto = process.env.AUTH_SECRET
  if (!secreto) return { ok: false, error: SIN_COMPROBAR }
  const hoy = fechaEnHonduras()
  const clave = claveDeIntentos(ctx.email, hoy, secreto)
  if ((await fallidosDeHoy(clave, hoy)) >= MAX_FALLIDOS_POR_DIA) return DEMASIADOS_INTENTOS
  const normalizado = typeof codigo === 'string' ? normalizarCodigo(codigo) : null
  const hallado = normalizado === null ? null : await casoPorCodigo(ctx, hashCodigo(normalizado))
  if (!hallado) {
    // Sin contar el fallido no se dice nada del código, ni desde responder: falla cerrado.
    try {
      await sumarIntentoFallido(clave)
    } catch {
      registrarFallo('seguimiento')
      return { ok: false, error: SIN_COMPROBAR }
    }
    return CODIGO_SIN_CASO
  }
  return { ok: true, ...hallado }
}

export async function consultarPorCodigo(codigo: string): Promise<{ ok: true; caso: CasoParaReportante } | Fallo> {
  return conCasos('seguimiento', SIN_COMPROBAR, async ctx => {
    const h = await casoDelCodigo(ctx, codigo)
    if (!h.ok) return h
    return { ok: true as const, caso: h.caso }
  })
}

export async function responderPorCodigo(codigo: string, texto: string): Promise<{ ok: true } | Fallo> {
  return conCasos('responder', ERROR_RESPONDER, async ctx => {
    const p = mensajeSchema.safeParse({ texto })
    if (!p.success) return { ok: false, error: primerError(p) }
    const h = await casoDelCodigo(ctx, codigo)
    if (!h.ok) return h
    if (!h.caso.puedeResponder) return CERRADO
    await mensajeDeQuienReporta(h.id, p.data.texto)
    return { ok: true as const }
  })
}
