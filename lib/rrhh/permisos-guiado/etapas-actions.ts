'use server'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { fechaEnHonduras } from '@/lib/fechas'
import { motivoSinEmpresaActiva } from '@/lib/empresas/ambito'
import { requireRrhhPerms, type ContextoRrhh } from '@/lib/rrhh/guard'
import { notificar } from '@/lib/rrhh/notificaciones-server'
import { getDisponible } from '@/lib/rrhh/saldo-server'
import { choqueDeAusencias, diasDelRango } from '@/lib/rrhh/solicitudes-reglas-server'
import { esUuid, falloDelGuard } from '../tramites/guard-tramites'
import { escribirAusenciasPorHoras } from './ausencias-server'
import {
  esTipoGuiado, puedeCancelar, puedeConfirmarSueldo, puedeResolverEtapa, reglasDe, siguienteTrasJefe, sueldoEditable,
} from './etapas'
import {
  NO_EXISTE, NO_SE_PUDO, POR_UNA_ETAPA, YA_CAMBIO, borrarAusencias, escribirSiSigue, leerFilaGuiada,
  leerMando, materializarDias, revertirSiNoQuedoAprobada, type FilaGuiada, type Mando,
} from './etapas-server'
import { sincronizarEventos } from './eventos-server'

/**
 * Resolver los permisos guiados (`flujo = 2`) por etapas, confirmar el sueldo y cancelar.
 *
 * ── Cada acción lee con el ámbito y el alcance del actor ──
 * Una solicitud que no existe, que el alcance no alcanza o que es de otra empresa dan el mismo error:
 * no se distingue "no existe" de "no es tuya". Quién puede qué lo decide `etapas.ts`
 * (puro); acá se juntan los datos que esas reglas necesitan.
 *
 * ── En consolidado no se escribe ──
 * Las cinco acciones pasan por `preparar`, que rechaza el consolidado con `motivoSinEmpresaActiva`
 * ANTES de leer nada: la franja dice «solo lectura» y el módulo no puede contradecirla. Las ausencias
 * que generan son de la empresa de la SOLICITUD (`fila.empresa_id`), no de la activa.
 *
 * ── El estado se escribe con condición ──
 * Solo si la fila sigue en el estado que se leyó: de dos resoluciones simultáneas gana una y la otra
 * recibe `YA_CAMBIO`.
 *
 * ── Ausencias antes del estado, como en la vía de siempre ──
 * Si se corta en medio quedan las ausencias con la solicitud sin cambiar, y reintentar la completa
 * (el upsert es idempotente). Al revés quedaría una solicitud aprobada que la planilla no ve.
 *
 * ── Google Calendar, después de responder ──
 * Cuando la solicitud queda aprobada del todo, se rechaza o se cancela, `after()` programa
 * `sincronizarEventos` (que nunca lanza): la respuesta no lo espera ni depende de Google.
 *
 * ── Lo que no sale ──
 * Ni el mensaje de la base (al cliente ni a la consola) ni el motivo en los avisos. Este archivo
 * solo exporta acciones async; los helpers viven en `etapas-server.ts`.
 */

const RUTA = '/portales/rrhh'
const SIN_PERMISO = 'Tu rol no puede resolver solicitudes'
const SUELDO_INVALIDO = 'El valor del sueldo no es válido.'
const MAX_MOTIVO = 500
const AUSENCIAS_SIN_ESTADO =
  'Las ausencias se registraron pero la solicitud no cambió de estado. Vuelve a intentarlo: no se duplican.'

type Sueldo = 'con_sueldo' | 'sin_sueldo'
type Fallo = { ok: false; error: string }
type Resultado = { ok: true } | Fallo

const esSueldo = (v: unknown): v is Sueldo => v === 'con_sueldo' || v === 'sin_sueldo'

type Preparada = { ok: true; ctx: ContextoRrhh; fila: FilaGuiada; mando: Mando }

/**
 * El guard, la fila con el alcance del actor y la cadena de mando del solicitante. Cualquier lectura
 * que falla responde `NO_SE_PUDO` sin el mensaje de la base.
 */
async function preparar(solicitudId: unknown): Promise<Preparada | Fallo> {
  let ctx: ContextoRrhh
  try {
    ctx = await requireRrhhPerms()
  } catch (e) {
    return falloDelGuard(e, SIN_PERMISO)
  }
  if (!esUuid(solicitudId)) return { ok: false, error: NO_EXISTE }
  // Antes de LEER nada, también lo que solo cambia una fila que ya existe.
  const sinEmpresa = motivoSinEmpresaActiva(ctx.ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  try {
    const fila = await leerFilaGuiada(ctx.ambito, ctx.alcance, solicitudId)
    if (!fila) return { ok: false, error: NO_EXISTE }
    const mando = await leerMando(ctx.ambito, fila.employee_id, ctx.email)
    if (!mando) return { ok: false, error: NO_EXISTE }
    if (fila.flujo !== 2) return { ok: false, error: POR_UNA_ETAPA }
    return { ok: true, ctx, fila, mando }
  } catch {
    console.error('[permisos-guiados] no se pudo leer la solicitud o la cadena de mando')
    return { ok: false, error: NO_SE_PUDO }
  }
}

function decidirEtapa(p: Preparada) {
  const { ctx, fila, mando } = p
  return puedeResolverEtapa({
    tipo: fila.tipo,
    flujo: 2,
    estado: fila.estado,
    actor: { email: ctx.email, role: ctx.perms.role, canApprove: ctx.perms.canApprove },
    solicitanteEmail: fila.solicitante_email,
    jefeVigente: mando.jefeVigente,
    enCadenaDeMando: mando.enCadenaDeMando,
    jefeAproboEmail: fila.jefe_aprobo_email,
  })
}

/** El estado no se pudo escribir. Si ya había ausencias escritas, la perdedora las revisa. */
async function noSeEscribio(
  ctx: ContextoRrhh, r: 'perdio' | 'error', fila: FilaGuiada, escribioAusencias: boolean,
): Promise<Fallo> {
  if (r === 'perdio') {
    if (escribioAusencias) await revertirSiNoQuedoAprobada(ctx.ambito, fila.id)
    return { ok: false, error: YA_CAMBIO }
  }
  console.error('[permisos-guiados] no se pudo escribir el estado de la solicitud', fila.id)
  return { ok: false, error: escribioAusencias ? AUSENCIAS_SIN_ESTADO : NO_SE_PUDO }
}

/**
 * Ganada la aprobación, las ausencias se escriben otra vez (upsert idempotente). Entre la primera
 * escritura y el estado, una cancelación o un rechazo pudo borrarlas antes de perder su propia
 * carrera: sin esto quedaría una solicitud aprobada sin días. Si falla, la aprobación ya ganó y la
 * primera escritura existió: se anota sin el mensaje de la base y la respuesta sigue `ok`.
 */
async function reescribirTrasGanar(escribir: () => Promise<boolean>, id: string): Promise<void> {
  if (!(await escribir())) {
    console.error('[permisos-guiados] la solicitud quedó aprobada pero la segunda escritura de ausencias falló', id)
  }
}

function avisarResuelta(ctx: ContextoRrhh, fila: FilaGuiada, resultado: 'aprobada' | 'rechazada') {
  after(() => notificar({
    aviso: { tipo: 'solicitud_resuelta', tipoAusencia: fila.tipo, desde: fila.desde, hasta: fila.hasta, resultado },
    referenciaId: fila.id,
    sujetoEmployeeId: fila.employee_id,
    actorEmail: ctx.email,
    ambito: ctx.ambito,
    solicitanteEmail: fila.solicitante_email,
  }))
}

/** Lleva el estado nuevo a Google Calendar (crear o borrar), sin que la respuesta lo espere. */
function sincronizarCalendario(fila: FilaGuiada) {
  after(() => sincronizarEventos(fila.id))
}

/** Le toca a RRHH: la segunda etapa, o confirmar el sueldo de una diligencia ya aprobada. */
function avisarPasoRrhh(ctx: ContextoRrhh, fila: FilaGuiada) {
  after(() => notificar({
    aviso: { tipo: 'solicitud_paso_rrhh', tipoAusencia: fila.tipo, desde: fila.desde, hasta: fila.hasta },
    referenciaId: fila.id,
    sujetoEmployeeId: fila.employee_id,
    actorEmail: ctx.email,
    ambito: ctx.ambito,
    // Para dejarlo fuera: un admin_rrhh no recibe el paso a RRHH de su propia solicitud.
    solicitanteEmail: fila.solicitante_email,
  }))
}

/**
 * Etapa del jefe: `pendiente` → `pendiente_rrhh` (vacaciones, home office) o `aprobada` (diligencia,
 * que materializa su franja). Registra quién la aprobó y cuándo, también cuando la resuelve
 * admin_rrhh por falta de jefe vigente: así esa persona no resuelve después la etapa de RRHH.
 * `sueldoPropuesto` solo lo pone la jefatura en home office y diligencia.
 */
export async function aprobarComoJefe(solicitudId: string, sueldoPropuesto?: Sueldo): Promise<Resultado> {
  if (sueldoPropuesto !== undefined && !esSueldo(sueldoPropuesto)) return { ok: false, error: SUELDO_INVALIDO }
  const p = await preparar(solicitudId)
  if (!p.ok) return p
  const { ctx, fila } = p

  const decision = decidirEtapa(p)
  if (!decision.ok) return decision
  if (decision.etapa !== 'jefe' || !esTipoGuiado(fila.tipo)) {
    return { ok: false, error: 'Esta solicitud ya pasó la etapa del jefe.' }
  }
  if (sueldoPropuesto !== undefined
    && !sueldoEditable({ tipo: fila.tipo, estado: fila.estado, role: ctx.perms.role, fase: 'proponer' })) {
    return { ok: false, error: 'No puedes proponer el sueldo de esta solicitud.' }
  }

  const siguiente = siguienteTrasJefe(fila.tipo)
  const ahora = new Date().toISOString()

  // La diligencia queda aprobada con el jefe: su franja se escribe antes del estado.
  const materializa = siguiente === 'aprobada'
  let escribirFranja: (() => Promise<boolean>) | null = null
  if (materializa) {
    if (fila.tipo !== 'diligencia_personal' || !fila.hora_desde || !fila.hora_hasta) {
      return { ok: false, error: NO_SE_PUDO }
    }
    const datos = {
      ambito: ctx.ambito, empresaId: fila.empresa_id,
      solicitudId: fila.id, employeeId: fila.employee_id, tipo: fila.tipo, fecha: fila.desde,
      horaDesde: fila.hora_desde, horaHasta: fila.hora_hasta, registradoPorEmail: ctx.email,
    }
    escribirFranja = () => escribirAusenciasPorHoras(datos)
    if (!(await escribirFranja())) {
      console.error('[permisos-guiados] no se pudo escribir la ausencia de la diligencia', fila.id)
      return { ok: false, error: NO_SE_PUDO }
    }
  }

  const r = await escribirSiSigue(ctx.ambito, fila.id, 'pendiente', {
    estado: siguiente,
    jefe_aprobo_email: ctx.email,
    jefe_resolvio_el: ahora,
    ...(sueldoPropuesto !== undefined ? { sueldo_propuesto: sueldoPropuesto } : {}),
    ...(materializa ? { aprobador_email: ctx.email, resuelto_el: ahora } : {}),
  })
  if (r !== 'ok') return noSeEscribio(ctx, r, fila, materializa)
  if (escribirFranja) await reescribirTrasGanar(escribirFranja, fila.id)

  if (materializa) {
    avisarResuelta(ctx, fila, 'aprobada')
    sincronizarCalendario(fila)
  }
  avisarPasoRrhh(ctx, fila)
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}

/**
 * Etapa de RRHH: `pendiente_rrhh` → `aprobada`, solo admin_rrhh y no quien aprobó la etapa del jefe.
 * Materializa un día por día hábil; en vacaciones revalida el saldo (entre la solicitud y hoy pudo
 * aprobarse otra). En home office confirma el sueldo: lo elegido, si no lo propuesto, si no con sueldo.
 */
export async function aprobarComoRrhh(solicitudId: string, sueldoConfirmado?: Sueldo): Promise<Resultado> {
  if (sueldoConfirmado !== undefined && !esSueldo(sueldoConfirmado)) return { ok: false, error: SUELDO_INVALIDO }
  const p = await preparar(solicitudId)
  if (!p.ok) return p
  const { ctx, fila } = p

  const decision = decidirEtapa(p)
  if (!decision.ok) return decision
  if (decision.etapa !== 'rrhh' || !esTipoGuiado(fila.tipo)) {
    return { ok: false, error: 'Esta solicitud todavía espera la aprobación del jefe.' }
  }

  const reglas = reglasDe(fila.tipo)
  let sueldo: Sueldo | undefined
  if (reglas.usaSueldo) {
    if (!sueldoEditable({ tipo: fila.tipo, estado: fila.estado, role: ctx.perms.role, fase: 'confirmar' })) {
      return { ok: false, error: 'El sueldo lo confirma la administración de RRHH.' }
    }
    sueldo = sueldoConfirmado ?? fila.sueldo_propuesto ?? 'con_sueldo'
  } else if (sueldoConfirmado !== undefined) {
    return { ok: false, error: 'Esta solicitud no lleva sueldo que confirmar.' }
  }

  let fechas: string[]
  try {
    const rango = await diasDelRango(fila.desde, fila.hasta)
    if (!rango.ok) return rango
    // Entre pedirla y aprobarla pudo aprobarse otra para los mismos días (las propias no cuentan).
    const choque = await choqueDeAusencias({
      ambito: ctx.ambito, employeeId: fila.employee_id, tipo: fila.tipo, fechas: rango.fechas, exceptoSolicitudId: fila.id,
    })
    if (!choque.ok) return choque
    if (reglas.consumeSaldo) {
      const disponible = await getDisponible(ctx.ambito, ctx.alcance, fila.employee_id, fechaEnHonduras())
      if (rango.dias > disponible) {
        return {
          ok: false,
          error: `No se puede aprobar: son ${rango.dias} días hábiles y el saldo disponible ahora ` +
            `es ${disponible}. Pudo haberse aprobado otra solicitud en el medio.`,
        }
      }
    }
    fechas = rango.fechas
  } catch {
    console.error('[permisos-guiados] no se pudo comprobar el rango o el saldo', fila.id)
    return { ok: false, error: NO_SE_PUDO }
  }

  const escribirDias = () => materializarDias({
    ambito: ctx.ambito, empresaId: fila.empresa_id, solicitudId: fila.id, employeeId: fila.employee_id, tipo: fila.tipo, fechas, registradoPorEmail: ctx.email,
  })
  if (!(await escribirDias())) {
    console.error('[permisos-guiados] no se pudieron escribir las ausencias', fila.id)
    return { ok: false, error: NO_SE_PUDO }
  }

  const r = await escribirSiSigue(ctx.ambito, fila.id, 'pendiente_rrhh', {
    estado: 'aprobada',
    aprobador_email: ctx.email,
    resuelto_el: new Date().toISOString(),
    ...(sueldo !== undefined ? { sueldo_confirmado: sueldo } : {}),
  })
  if (r !== 'ok') return noSeEscribio(ctx, r, fila, true)
  await reescribirTrasGanar(escribirDias, fila.id)

  avisarResuelta(ctx, fila, 'aprobada')
  sincronizarCalendario(fila)
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}

/**
 * RRHH confirma (o cambia) el sueldo de una diligencia ya aprobada. No es una aprobación: el estado no
 * cambia. Solo admin_rrhh con `canApprove`, y nunca sobre su propia solicitud.
 */
export async function confirmarSueldo(solicitudId: string, valor: Sueldo): Promise<Resultado> {
  if (!esSueldo(valor)) return { ok: false, error: SUELDO_INVALIDO }
  const p = await preparar(solicitudId)
  if (!p.ok) return p
  const { ctx, fila } = p

  // Quien la aprobó como jefe (admin_rrhh sin jefe vigente) no confirma también su sueldo.
  const puede = puedeConfirmarSueldo({
    tipo: fila.tipo,
    estado: fila.estado,
    actor: { email: ctx.email, role: ctx.perms.role, canApprove: ctx.perms.canApprove },
    solicitanteEmail: fila.solicitante_email,
    jefeAproboEmail: fila.jefe_aprobo_email,
  })
  if (!puede.ok) return puede

  const r = await escribirSiSigue(ctx.ambito, fila.id, 'aprobada', { sueldo_confirmado: valor })
  if (r !== 'ok') return noSeEscribio(ctx, r, fila, false)

  revalidatePath(RUTA, 'layout')
  return { ok: true }
}

/**
 * Rechaza la etapa en la que está (`pendiente` el jefe, `pendiente_rrhh` RRHH). El motivo es
 * obligatorio y queda en `resolucion`; el aviso no lo lleva.
 */
export async function rechazarGuiada(solicitudId: string, motivo: string): Promise<Resultado> {
  const texto = typeof motivo === 'string' ? motivo.trim() : ''
  if (!texto) return { ok: false, error: 'Escribe el motivo del rechazo.' }
  if (texto.length > MAX_MOTIVO) return { ok: false, error: `El motivo no puede pasar de ${MAX_MOTIVO} caracteres.` }

  const p = await preparar(solicitudId)
  if (!p.ok) return p
  const { ctx, fila } = p

  const decision = decidirEtapa(p)
  if (!decision.ok) return decision

  // Una aprobación de RRHH cortada a medias (ausencias escritas, estado no) deja días en una
  // pendiente_rrhh: se borran antes del estado. Idempotente si no hay ninguna.
  if (!(await borrarAusencias(ctx.ambito, fila.id))) {
    console.error('[permisos-guiados] no se pudieron borrar las ausencias antes de rechazar', fila.id)
    return { ok: false, error: NO_SE_PUDO }
  }

  const r = await escribirSiSigue(ctx.ambito, fila.id, fila.estado, {
    estado: 'rechazada',
    aprobador_email: ctx.email,
    resolucion: texto,
    resuelto_el: new Date().toISOString(),
  })
  if (r !== 'ok') return noSeEscribio(ctx, r, fila, false)

  avisarResuelta(ctx, fila, 'rechazada')
  sincronizarCalendario(fila)
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}

/**
 * Cancela según `puedeCancelar`. Una `registrada` (salida por trabajo) solo si su día es hoy o
 * después, en Honduras.
 * Sus ausencias se borran ANTES del estado, desde cualquier estado (si quedaran, el saldo y la
 * planilla seguirían contando días que no se tomaron), y otra vez después. Cancelar no avisa.
 */
export async function cancelarGuiada(solicitudId: string): Promise<Resultado> {
  const p = await preparar(solicitudId)
  if (!p.ok) return p
  const { ctx, fila } = p

  const puede = puedeCancelar({
    estado: fila.estado,
    tipo: fila.tipo,
    flujo: 2,
    actor: { email: ctx.email, role: ctx.perms.role, canApprove: ctx.perms.canApprove },
    solicitanteEmail: fila.solicitante_email,
    jefeAproboEmail: fila.jefe_aprobo_email,
  })
  if (!puede) return { ok: false, error: 'No puedes cancelar esta solicitud.' }
  // Fechas YYYY-MM-DD: el orden de texto es el de calendario.
  if (fila.estado === 'registrada' && fila.desde < fechaEnHonduras()) {
    return { ok: false, error: 'Una salida registrada de un día que ya pasó no se cancela.' }
  }

  // Desde cualquier estado: también una pendiente_rrhh puede tener ausencias de una aprobación a medias.
  if (!(await borrarAusencias(ctx.ambito, fila.id))) {
    console.error('[permisos-guiados] no se pudieron revertir las ausencias', fila.id)
    return { ok: false, error: NO_SE_PUDO }
  }

  const r = await escribirSiSigue(ctx.ambito, fila.id, fila.estado, { estado: 'cancelada' })
  if (r !== 'ok') return noSeEscribio(ctx, r, fila, false)

  // Una aprobación que escribió sus ausencias entre el primer borrado y la cancelación (y después
  // perdió) podría no haber llegado a revertirlas: se borra otra vez, sin cortar la respuesta.
  if (!(await borrarAusencias(ctx.ambito, fila.id))) {
    console.error('[permisos-guiados] la solicitud se canceló pero el segundo borrado de ausencias falló', fila.id)
  }

  sincronizarCalendario(fila)
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}
