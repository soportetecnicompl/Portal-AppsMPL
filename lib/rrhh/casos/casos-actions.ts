'use server'
import { revalidatePath } from 'next/cache'
import { fechaEnHonduras } from '@/lib/fechas'
import type { Fallo } from '@/lib/rrhh/tramites/guard-tramites'
import { generarCodigo, hashCodigo, normalizarCodigo } from './codigo'
import { mensajeSchema, primerError, reporteSchemaPara } from './esquemas'
import { CASO_NO_EXISTE, falloCasos, requireCasos, type ContextoCasos } from './guard-casos'
import { claveDeIntentos, MAX_FALLIDOS_POR_DIA } from './intentos'
import { registrarFallo, type EtapaCaso } from './registro'
import { RUTA_CASOS } from './tipos'
import { puedeSerAnonimo } from './visibilidad'
import {
  casoPorCodigo, contarActivos, crearCasoEn, empresaDeMiFicha, fallidosDeHoy, fichasDeEmpresa, getMiCaso,
  mensajeDeQuienReporta, personasDeEmpresa, sumarIntentoFallido, type CasoParaReportante,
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
 * Este archivo solo exporta acciones async: los helpers viven en casos-server.ts y guard-casos.ts.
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
// Hasta la Task 8 los adjuntos no se registran: el caso queda y se avisa, nunca se pierden callados.
const AVISO_ADJUNTOS = 'El caso quedó registrado, pero no se pudo guardar uno de los archivos'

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

export async function reportarCaso(entrada: unknown): Promise<
  | { ok: true; modo: 'con_nombre'; id: string; avisoAdjuntos?: string }
  | { ok: true; modo: 'anonimo'; codigo: string; avisoAdjuntos?: string }
  | Fallo
> {
  return conCasos('reportar', ERROR_REPORTAR, async ctx => {
    if (ctx.employeeId === null) return SIN_FICHA
    const p = reporteSchemaPara(fechaEnHonduras()).safeParse(entrada)
    if (!p.success) return { ok: false, error: primerError(p) }
    const reporte = p.data
    const yo = ctx.employeeId.toLowerCase()

    const porFicha = reporte.involucrados.flatMap(i => ('employeeId' in i ? [i.employeeId.toLowerCase()] : []))
    if (porFicha.includes(yo)) return YO_INVOLUCRADO

    // La empresa del caso es la de la ficha, nunca la franja ni la entrada (Ruling 12).
    const empresa = await empresaDeMiFicha(ctx)
    if (!empresa) return SIN_FICHA
    if (reporte.anonimo && !puedeSerAnonimo(await contarActivos(ctx, empresa))) return POCAS_PERSONAS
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
    const aviso = reporte.adjuntos.length > 0 ? { avisoAdjuntos: AVISO_ADJUNTOS } : {}
    if (codigo !== null) return { ok: true as const, modo: 'anonimo' as const, codigo, ...aviso }
    revalidatePath(RUTA_CASOS)
    return { ok: true as const, modo: 'con_nombre' as const, id, ...aviso }
  })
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
