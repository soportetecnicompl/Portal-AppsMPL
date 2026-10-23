'use server'
import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { fechaEnHonduras } from '@/lib/fechas'
import { getSupabase } from '@/lib/supabase/server'
import { BUCKET } from '@/lib/rrhh/documentos-server'
import { esUuid, type Fallo } from '@/lib/rrhh/tramites/guard-tramites'
import { descartarAdjuntos, registrarAdjuntos, rutaAdjuntoCaso } from './adjuntos-server'
import { avisarNovedadCaso } from './avisos-casos-server'
import { adjuntoSchema, archivoSchema, mensajeSchema, primerError, resolucionSchema } from './esquemas'
import { CASO_NO_EXISTE, falloCasos, requireCasos, type ContextoCasos } from './guard-casos'
import { registrarFallo, type EtapaCaso } from './registro'
import { RUTA_CASOS, type AccionRastro, type EstadoCaso } from './tipos'
import { puede, type Relacion } from './visibilidad'
import {
  cambiarEstadoEn, correoDeQuienReporto, designarEn, documentoDelCaso, getCandidatosDesignables, mensajeDeRrhh,
  quitarDesignacionEn, registrarAcceso, relacionConCaso, vistaDeRecepcion, yaDeclaro, type FilaCaso, type VistaRecepcion,
} from './casos-server'

/**
 * Las acciones de RRHH sobre un caso: declarar, recibir, designar, escribir, cerrar y documentos.
 *
 * ── Quién puede ──
 * Cada acción resuelve la relación con `relacionConCaso` (con el ctx de ESA sesión) y exige su
 * capacidad con `puede`. Sin ella, `CASO_NO_EXISTE`, el mismo error que para un caso inexistente o de
 * otra empresa, y nada escrito. El contenido (abrir, descargar, escribir, cerrar, documentos) exige
 * además haber declarado no estar involucrado/a (Ruling 8); designar no lo exige: no abre nada.
 *
 * ── El rastro ──
 * Toda apertura deja `abrir` ANTES de leer o firmar; designar, quitar y cada cambio de estado dejan
 * su fila DESPUÉS de escribir (el rastro cuenta lo que pasó). Si el rastro no se guarda, la acción
 * falla. Nada de `logActivity`, `activity_log`, `rrhh_movimientos` ni `console`: las fallas dejan
 * solo la etapa (`registrarFallo`) y salen con un mensaje genérico, nunca el de la base.
 *
 * ── Avisos (Ruling 4) ──
 * Lo que hace RRHH se avisa al momento, con `after()` (después de responder): designar, al designado;
 * escribirle a quien reportó (también en el mensaje al resolver), a quien reportó CON NOMBRE. Al
 * anónimo, nunca. Los avisos son genéricos (avisos-casos-server.ts) y no cambian el resultado.
 *
 * Este archivo solo exporta acciones async: los helpers viven en casos-server.ts, adjuntos-server.ts y guard-casos.ts.
 */

const SIN_DECLARAR: Fallo = { ok: false, error: 'Primero confirma que no estás involucrado/a en este caso' }
const NO_DESIGNABLE: Fallo = { ok: false, error: 'Esa persona no puede atender este caso' }
const NO_DESIGNADA: Fallo = { ok: false, error: 'Esa persona no está designada en este caso' }
const CERRADO: Fallo = { ok: false, error: 'Este caso ya está cerrado' }
const SOLO_EN_ATENCION: Fallo = { ok: false, error: 'Solo se puede resolver un caso en atención' }
const SOLO_RESUELTO: Fallo = { ok: false, error: 'Solo se puede archivar un caso resuelto' }
const TIPO_INVALIDO: Fallo = { ok: false, error: 'Ese tipo de mensaje no es válido' }
const DOC_NO_EXISTE: Fallo = { ok: false, error: 'Ese documento no existe' }
const DATOS_INVALIDOS: Fallo = { ok: false, error: 'Los datos enviados no son válidos' }
const DOC_NO_GUARDADO: Fallo = { ok: false, error: 'No se pudo guardar el archivo, inténtalo de nuevo' }
const ERROR_ATENDER = 'No se pudo completar la acción en el caso, inténtalo de nuevo'
const ERROR_DESIGNAR = 'No se pudo designar, inténtalo de nuevo'
const ERROR_DOCUMENTO = 'No se pudo preparar el archivo, inténtalo de nuevo'

const ABIERTOS: ReadonlySet<EstadoCaso> = new Set<EstadoCaso>(['nuevo', 'en_atencion'])
const TIPOS_DE_RRHH: ReadonlySet<string> = new Set(['nota_interna', 'a_quien_reporta'])

type Resuelta = { caso: FilaCaso; relacion: Relacion }

/**
 * La sesión, la relación con el caso y el cuerpo. Sin la relación que pide `permitida`, el mismo
 * `CASO_NO_EXISTE` que para un caso inexistente. Un fallo del guard se traduce; cualquier otra
 * excepción se registra con la etapa y sale genérica.
 */
async function enCaso<T>(
  etapa: EtapaCaso,
  generico: string,
  casoId: string,
  permitida: (r: Relacion) => boolean,
  cuerpo: (ctx: ContextoCasos, resuelta: Resuelta) => Promise<T | Fallo>,
): Promise<T | Fallo> {
  try {
    let ctx: ContextoCasos
    try {
      ctx = await requireCasos()
    } catch (e) {
      return falloCasos(e)
    }
    const resuelta = await relacionConCaso(ctx, casoId)
    if (!resuelta || !permitida(resuelta.relacion)) return CASO_NO_EXISTE
    return await cuerpo(ctx, resuelta)
  } catch {
    registrarFallo(etapa)
    return { ok: false, error: generico }
  }
}

/** Como `enCaso`, para el contenido del designado: exige además haber declarado. */
async function comoDesignado<T>(
  etapa: EtapaCaso,
  generico: string,
  casoId: string,
  capacidad: 'escribir' | 'cambiar_estado',
  cuerpo: (ctx: ContextoCasos, resuelta: Resuelta, empleado: string) => Promise<T | Fallo>,
): Promise<T | Fallo> {
  return enCaso(etapa, generico, casoId, r => puede(r, capacidad), async (ctx, resuelta) => {
    if (!(await yaDeclaro(resuelta.caso.id, ctx.email))) return SIN_DECLARAR
    // El designado siempre tiene ficha (`relacionCon` lo compara por ficha): sin ella, nada.
    if (ctx.employeeId === null) throw new Error('Designado sin ficha')
    return cuerpo(ctx, resuelta, ctx.employeeId.toLowerCase())
  })
}

/**
 * El aviso a quien reportó CON NOMBRE, después de responder. Al anónimo, nada: ni siquiera se programa.
 * Si su correo no se puede leer, queda solo la etapa.
 */
function avisarAQuienReporto(ctx: ContextoCasos, caso: FilaCaso): void {
  if (!caso.conNombre) return
  after(async () => {
    let correo: string | null
    try {
      correo = await correoDeQuienReporto(ctx, caso)
    } catch {
      registrarFallo('avisar')
      return
    }
    if (correo !== null) await avisarNovedadCaso([correo], caso.empresaId)
  })
}

/** Una fila del rastro; si no se guarda, la acción falla. */
async function dejarRastro(ctx: ContextoCasos, resuelta: Resuelta, accion: AccionRastro, objetivo?: string): Promise<void> {
  const error = await registrarAcceso(ctx, resuelta, accion, objetivo)
  if (error) throw new Error(error)
}

export async function declararEnCaso(casoId: string, involucrado: boolean): Promise<{ ok: true; excusado: boolean } | Fallo> {
  return enCaso('atender', ERROR_ATENDER, casoId, r => puede(r, 'ver_fila'), async (ctx, resuelta) => {
    const { caso, relacion } = resuelta
    if (typeof involucrado !== 'boolean') return DATOS_INVALIDOS
    if (!involucrado) {
      if (!(await yaDeclaro(caso.id, ctx.email))) {
        await dejarRastro(ctx, resuelta, 'no_involucrado')
        revalidatePath(RUTA_CASOS)
      }
      return { ok: true as const, excusado: false }
    }
    // Primero el rastro: la fila `excusarse` es lo que deja a la persona en conflicto (fuera del caso).
    await dejarRastro(ctx, resuelta, 'excusarse')
    if (relacion === 'designado' && ctx.employeeId !== null) {
      await quitarDesignacionEn(caso.id, ctx.employeeId.toLowerCase(), ctx.email, fechaEnHonduras())
    }
    revalidatePath(RUTA_CASOS)
    return { ok: true as const, excusado: true }
  })
}

export async function abrirParaRecibir(casoId: string): Promise<{ ok: true; vista: VistaRecepcion } | Fallo> {
  return enCaso('atender', ERROR_ATENDER, casoId, r => puede(r, 'abrir_recepcion'), async (ctx, resuelta) => {
    if (!(await yaDeclaro(resuelta.caso.id, ctx.email))) return SIN_DECLARAR
    await dejarRastro(ctx, resuelta, 'abrir')
    return { ok: true as const, vista: await vistaDeRecepcion(ctx, resuelta.caso) }
  })
}

export async function opcionesDeDesignacion(
  casoId: string,
): Promise<{ ok: true; candidatos: { employeeId: string; nombre: string }[] } | Fallo> {
  return enCaso('designar', ERROR_DESIGNAR, casoId, r => puede(r, 'designar'), async (ctx, { caso }) => {
    const candidatos = await getCandidatosDesignables(ctx, caso)
    // Solo ficha y nombre: el correo de los candidatos no sale del servidor.
    return { ok: true as const, candidatos: candidatos.map(c => ({ employeeId: c.employeeId, nombre: c.nombre })) }
  })
}

export async function designarEnCaso(casoId: string, employeeId: string): Promise<{ ok: true } | Fallo> {
  return enCaso('designar', ERROR_DESIGNAR, casoId, r => puede(r, 'designar'), async (ctx, resuelta) => {
    const { caso } = resuelta
    if (!esUuid(employeeId)) return NO_DESIGNABLE
    const objetivo = employeeId.toLowerCase()
    // Nadie se designa a sí mismo (también lo excluye la lista de candidatos).
    if (objetivo === ctx.employeeId?.toLowerCase()) return NO_DESIGNABLE
    const elegido = (await getCandidatosDesignables(ctx, caso)).find(c => c.employeeId === objetivo)
    if (!elegido) return NO_DESIGNABLE
    await designarEn(caso.id, objetivo, ctx.email)
    await dejarRastro(ctx, resuelta, 'designar', objetivo)
    if (caso.estado === 'nuevo') {
      const hoy = fechaEnHonduras()
      await cambiarEstadoEn(ctx, caso.id, 'nuevo', { estado: 'en_atencion', actualizado_dia: hoy })
      await dejarRastro(ctx, resuelta, 'cambiar_estado')
    }
    after(() => avisarNovedadCaso([elegido.email], caso.empresaId))
    revalidatePath(RUTA_CASOS)
    return { ok: true as const }
  })
}

export async function quitarDesignadoDeCaso(casoId: string, employeeId: string): Promise<{ ok: true } | Fallo> {
  return enCaso('designar', ERROR_ATENDER, casoId, r => puede(r, 'designar'), async (ctx, resuelta) => {
    const { caso } = resuelta
    const objetivo = esUuid(employeeId) ? employeeId.toLowerCase() : null
    if (objetivo === null || !caso.hechos.designados.some(d => d.employeeId === objetivo)) return NO_DESIGNADA
    await quitarDesignacionEn(caso.id, objetivo, ctx.email, fechaEnHonduras())
    await dejarRastro(ctx, resuelta, 'quitar_designado', objetivo)
    revalidatePath(RUTA_CASOS)
    return { ok: true as const }
  })
}

export async function escribirEnCaso(
  casoId: string, tipo: 'nota_interna' | 'a_quien_reporta', texto: string,
): Promise<{ ok: true } | Fallo> {
  return comoDesignado('atender', ERROR_ATENDER, casoId, 'escribir', async (ctx, { caso }, autor) => {
    if (typeof tipo !== 'string' || !TIPOS_DE_RRHH.has(tipo)) return TIPO_INVALIDO
    const p = mensajeSchema.safeParse({ texto })
    if (!p.success) return { ok: false, error: primerError(p) }
    if (!ABIERTOS.has(caso.estado)) return CERRADO
    // A quien reportó, también si es anónimo: lo verá al seguir el caso con su código (sin aviso).
    await mensajeDeRrhh(caso.id, tipo, p.data.texto, autor)
    if (tipo === 'a_quien_reporta') avisarAQuienReporto(ctx, caso)
    revalidatePath(RUTA_CASOS)
    return { ok: true as const }
  })
}

export async function resolverCaso(casoId: string, resolucion: string, mensaje: string | null): Promise<{ ok: true } | Fallo> {
  return comoDesignado('atender', ERROR_ATENDER, casoId, 'cambiar_estado', async (ctx, resuelta, autor) => {
    const { caso } = resuelta
    const p = resolucionSchema.safeParse({ resolucion, mensaje })
    if (!p.success) return { ok: false, error: primerError(p) }
    if (!ABIERTOS.has(caso.estado)) return CERRADO
    if (caso.estado !== 'en_atencion') return SOLO_EN_ATENCION
    // El mensaje ANTES del cierre: con el caso cerrado la función ya no lo acepta.
    if (p.data.mensaje !== null) await mensajeDeRrhh(caso.id, 'a_quien_reporta', p.data.mensaje, autor)
    const hoy = fechaEnHonduras()
    await cambiarEstadoEn(ctx, caso.id, 'en_atencion', {
      estado: 'resuelto', resolucion: p.data.resolucion, resuelto_dia: hoy, actualizado_dia: hoy,
    })
    await dejarRastro(ctx, resuelta, 'cambiar_estado')
    if (p.data.mensaje !== null) avisarAQuienReporto(ctx, caso)
    revalidatePath(RUTA_CASOS)
    return { ok: true as const }
  })
}

export async function archivarCaso(casoId: string): Promise<{ ok: true } | Fallo> {
  return comoDesignado('atender', ERROR_ATENDER, casoId, 'cambiar_estado', async (ctx, resuelta) => {
    if (resuelta.caso.estado !== 'resuelto') return SOLO_RESUELTO
    await cambiarEstadoEn(ctx, resuelta.caso.id, 'resuelto', { estado: 'archivado', actualizado_dia: fechaEnHonduras() })
    await dejarRastro(ctx, resuelta, 'cambiar_estado')
    revalidatePath(RUTA_CASOS)
    return { ok: true as const }
  })
}

/** La URL firmada para que el designado suba un documento: `casos/<uuid>`, sin opciones ni metadata. */
export async function crearUrlDocumentoCaso(
  casoId: string, nombre: string, tipoMime: string, bytes: number,
): Promise<{ ok: true; path: string; url: string } | Fallo> {
  return comoDesignado('documento', ERROR_DOCUMENTO, casoId, 'escribir', async (_ctx, { caso }) => {
    if (!ABIERTOS.has(caso.estado)) return CERRADO
    const p = archivoSchema.safeParse({ nombre, tipoMime, bytes })
    if (!p.success) return { ok: false, error: primerError(p) }
    const path = rutaAdjuntoCaso(randomUUID())
    const { data, error } = await getSupabase().storage.from(BUCKET).createSignedUploadUrl(path)
    if (error || !data?.signedUrl) throw new Error('No se pudo preparar la subida')
    return { ok: true as const, path, url: data.signedUrl }
  })
}

/**
 * Registra el documento ya subido (con su nombre y su autor). Lo que no se registra (inválido o en un
 * caso ya cerrado), se borra.
 */
export async function registrarDocumentoCaso(casoId: string, adjunto: unknown): Promise<{ ok: true } | Fallo> {
  return comoDesignado('documento', ERROR_DOCUMENTO, casoId, 'escribir', async (_ctx, { caso }, autor) => {
    const descartar = async () => {
      const path = (adjunto as { path?: unknown } | null)?.path
      if (typeof path === 'string') await descartarAdjuntos([path])
    }
    if (!ABIERTOS.has(caso.estado)) {
      await descartar()
      return CERRADO
    }
    const p = adjuntoSchema.safeParse(adjunto)
    if (!p.success) {
      await descartar()
      return { ok: false, error: primerError(p) }
    }
    const { guardados } = await registrarAdjuntos(caso.id, [p.data], 'rrhh', { conNombre: true, autor })
    if (guardados !== 1) return DOC_NO_GUARDADO
    revalidatePath(RUTA_CASOS)
    return { ok: true as const }
  })
}

/** URL de 60 s con el nombre del documento. Solo el designado (todos) o el receptor (los de quien reporta), ya declarados. */
export async function descargarDocumentoCaso(casoId: string, documentoId: string): Promise<{ ok: true; url: string } | Fallo> {
  const abre = (r: Relacion) => puede(r, 'leer_completo') || puede(r, 'abrir_recepcion')
  return enCaso('documento', ERROR_DOCUMENTO, casoId, abre, async (ctx, resuelta) => {
    if (!(await yaDeclaro(resuelta.caso.id, ctx.email))) return SIN_DECLARAR
    // El receptor solo descarga lo que trajo quien reporta; uno de RRHH es, para él, uno que no existe.
    const deQuien = puede(resuelta.relacion, 'leer_completo') ? 'todos' : 'quien_reporta'
    const doc = await documentoDelCaso(resuelta.caso.id, documentoId, deQuien)
    if (!doc) return DOC_NO_EXISTE
    await dejarRastro(ctx, resuelta, 'abrir')
    const { data, error } = await getSupabase().storage.from(BUCKET).createSignedUrl(doc.storagePath, 60, { download: doc.nombre })
    if (error || !data?.signedUrl) throw new Error('No se pudo firmar la descarga')
    return { ok: true as const, url: data.signedUrl }
  })
}
