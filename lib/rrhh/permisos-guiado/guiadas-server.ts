import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import type { Ambito } from '@/lib/empresas/ambito'
import { fechaEnHonduras } from '@/lib/fechas'
import { normalizarEmail, type Alcance } from '../alcance'
import { validarAnticipacion } from '../anticipacion'
import { getAristasMando } from '../guard'
import { getPoliticaAnticipacion } from '../politicas'
import { getDisponible } from '../saldo-server'
import { getFeriados } from '../solicitudes'
import { choqueDeAusencias, diasDelRango, mensajeSaldoInsuficiente } from '../solicitudes-reglas-server'
import type { AristaMando } from '../types'
import { estadoInicial, reglasDe } from './etapas'
import type { SolicitudGuiada } from './esquemas'
import { hoyYMañana, maxHorasDeDiligencia, validarPorHoras } from './horas'

/**
 * Lo que la acción de crear un permiso guiado necesita leer y decidir antes de escribir. Fuera del
 * archivo 'use server' porque allí todo export es un endpoint público.
 *
 * Ningún mensaje de la base sale de acá: una lectura que falla se traduce a `NO_SE_PUDO_COMPROBAR`
 * y la solicitud no se crea (falla cerrado).
 */

export const NO_SE_PUDO_COMPROBAR = 'No se pudo comprobar tu solicitud. Inténtalo de nuevo.'

const CLAVE_MAX_HORAS = 'diligencia.max_horas'

/** Los estados de una solicitud por horas que ocupan su franja. */
const ESTADOS_QUE_OCUPAN = ['pendiente', 'aprobada', 'registrada'] as const
const TIPOS_POR_HORAS = ['diligencia_personal', 'salida_trabajo'] as const

type Fallo = { ok: false; error: string }

/**
 * El máximo de horas de una diligencia: la fila `diligencia.max_horas` de `rrhh_politicas` si
 * existe; si no, el valor por defecto de `maxHorasDeDiligencia` (no se siembra la fila). `null` si
 * la lectura falló.
 */
export async function leerMaxHorasDiligencia(): Promise<number | null> {
  const { data, error } = await getSupabase()
    .from('rrhh_politicas')
    .select('valor')
    .eq('clave', CLAVE_MAX_HORAS)
    .maybeSingle()
  if (error) return null
  const valor = (data as { valor: number | string | null } | null)?.valor
  return maxHorasDeDiligencia(valor === null || valor === undefined ? undefined : String(valor))
}

/** Hora de Postgres (`HH:mm:ss`) o del formulario (`HH:mm`) a `HH:mm`, comparable como texto. */
const hhmm = (h: string) => h.slice(0, 5)

/**
 * ¿Se cruza la franja con otra diligencia o salida activa de la misma persona ese día? La base no
 * lo impide (haría falta btree_gist): lo decide esta lectura. `null` si la lectura falló.
 */
async function cruzaOtraFranja(
  ambito: Ambito, employeeId: string, fecha: string, horaDesde: string, horaHasta: string,
): Promise<boolean | null> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_solicitudes', 'hora_desde,hora_hasta')
    .eq('employee_id', employeeId)
    .eq('desde', fecha)
    .in('tipo', [...TIPOS_POR_HORAS])
    .in('estado', [...ESTADOS_QUE_OCUPAN])
  if (error) return null
  // Dos franjas se cruzan si cada una empieza antes de que la otra termine: las contiguas no.
  return ((data ?? []) as { hora_desde: string | null; hora_hasta: string | null }[])
    .some(f => !!f.hora_desde && !!f.hora_hasta
      && hhmm(f.hora_desde) < horaHasta && horaDesde < hhmm(f.hora_hasta))
}

/** ¿Ese día ya es de vacaciones aprobadas (materializadas)? `null` si la lectura falló. */
async function esDiaDeVacaciones(ambito: Ambito, employeeId: string, fecha: string): Promise<boolean | null> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_ausencias', 'id')
    .eq('employee_id', employeeId)
    .eq('fecha', fecha)
    .eq('tipo', 'vacaciones')
    .limit(1)
  if (error) return null
  return (data ?? []).length > 0
}

/**
 * La anticipación mínima de las vacaciones, como en la vía de siempre pero SIN excepción: la
 * pantalla guiada no tiene dónde justificarla y nadie se exceptúa a sí mismo, apruebe o no.
 */
async function anticipacionDeVacaciones(desde: string, hoy: string): Promise<{ ok: true } | Fallo> {
  const [politica, { fechas: feriados }] = await Promise.all([getPoliticaAnticipacion(), getFeriados()])
  const r = validarAnticipacion({ tipo: 'vacaciones', desde, hoy, politica, feriados, puedeExceptuar: false })
  return r.ok ? { ok: true } : r
}

export interface Solicitante {
  employeeId: string
  ambito: Ambito
  alcance: Alcance
}

/**
 * La fila a insertar en `rrhh_solicitudes`, ya validada contra las reglas del tipo. Sin la persona,
 * el correo ni el flujo: los pone la acción. Las fechas de los casos por horas salen del instante
 * del servidor en hora de Honduras (`hoy`/`manana`), nunca del navegador.
 */
export async function prepararSolicitudGuiada(
  datos: SolicitudGuiada,
  quien: Solicitante,
  ahora: Date,
): Promise<Preparada | Fallo> {
  try {
    return await preparar(datos, quien, ahora)
  } catch {
    // Saldo, feriados o política pueden lanzar con el mensaje de la base: no sale, ni a la consola.
    console.error('[permisos-guiados] una regla de la solicitud no se pudo comprobar')
    return { ok: false, error: NO_SE_PUDO_COMPROBAR }
  }
}

type Preparada = { ok: true; estado: 'pendiente' | 'registrada'; fila: Record<string, unknown> }

async function preparar(datos: SolicitudGuiada, quien: Solicitante, ahora: Date): Promise<Preparada | Fallo> {
  const reglas = reglasDe(datos.tipo)
  const estado = estadoInicial(datos.tipo)
  // El sueldo nunca lo decide quien pide: nace vacío y lo fijan el jefe y RRHH.
  const comunes = { tipo: datos.tipo, estado, sueldo_propuesto: null, sueldo_confirmado: null }

  if (datos.tipo === 'diligencia_personal' || datos.tipo === 'salida_trabajo') {
    const { hoy, manana } = hoyYMañana(ahora)
    const fecha = datos.dia === 'hoy' ? hoy : manana

    let maxHoras = 0
    if (datos.tipo === 'diligencia_personal') {
      const leido = await leerMaxHorasDiligencia()
      if (leido === null) return { ok: false, error: NO_SE_PUDO_COMPROBAR }
      maxHoras = leido
    }
    const horas = validarPorHoras({
      tipo: datos.tipo, dia: fecha, horaDesde: datos.horaDesde, horaHasta: datos.horaHasta,
      ahora, maxHorasDiligencia: maxHoras,
    })
    if (!horas.ok) return horas

    const cruza = await cruzaOtraFranja(quien.ambito, quien.employeeId, fecha, datos.horaDesde, datos.horaHasta)
    if (cruza === null) return { ok: false, error: NO_SE_PUDO_COMPROBAR }
    if (cruza) {
      return { ok: false, error: 'Ya tienes una diligencia o una salida por trabajo que se cruza con ese horario.' }
    }

    // Una diligencia en un día de vacaciones no tiene sentido (spec §10b.7); una salida por trabajo
    // no se bloquea por eso (§10b.5).
    if (datos.tipo === 'diligencia_personal') {
      const vacaciones = await esDiaDeVacaciones(quien.ambito, quien.employeeId, fecha)
      if (vacaciones === null) return { ok: false, error: NO_SE_PUDO_COMPROBAR }
      if (vacaciones) {
        return { ok: false, error: 'Ese día tienes vacaciones aprobadas: no hace falta pedir una diligencia.' }
      }
    }

    return {
      ok: true,
      estado,
      fila: {
        ...comunes,
        desde: fecha,
        hasta: fecha,
        dias_habiles: 0,
        hora_desde: datos.horaDesde,
        hora_hasta: datos.horaHasta,
        ...(datos.tipo === 'diligencia_personal'
          ? { motivo: datos.motivo }
          : { motivo: '', destino: datos.destino }),
      },
    }
  }

  const rango = await diasDelRango(datos.desde, datos.hasta)
  if (!rango.ok) return rango

  const choque = await choqueDeAusencias({ ambito: quien.ambito, employeeId: quien.employeeId, tipo: datos.tipo, fechas: rango.fechas })
  if (!choque.ok) return choque

  if (reglas.exigeAnticipacion) {
    const anticipacion = await anticipacionDeVacaciones(datos.desde, fechaEnHonduras(ahora))
    if (!anticipacion.ok) return anticipacion
  }

  if (reglas.consumeSaldo) {
    const disponible = await getDisponible(quien.ambito, quien.alcance, quien.employeeId, fechaEnHonduras(ahora))
    if (rango.dias > disponible) return { ok: false, error: mensajeSaldoInsuficiente(rango.dias, disponible) }
  }

  return {
    ok: true,
    estado,
    fila: {
      ...comunes,
      desde: datos.desde,
      hasta: datos.hasta,
      dias_habiles: rango.dias,
      ...(datos.tipo === 'vacaciones'
        ? { motivo: datos.nota ?? '', excepcion_anticipacion: '' }
        : { motivo: datos.motivo ?? '' }),
    },
  }
}

/** Los jefes de la persona hacia arriba, sin ella y sin repetir (un ciclo en el organigrama corta). */
export function jefesDe(aristas: readonly AristaMando[], employeeId: string): string[] {
  const jefeDe = new Map(aristas.map(a => [a.id, a.jefe_id]))
  const vistos = new Set([employeeId])
  const jefes: string[] = []
  let actual = jefeDe.get(employeeId) ?? null
  while (actual && !vistos.has(actual)) {
    vistos.add(actual)
    jefes.push(actual)
    actual = jefeDe.get(actual) ?? null
  }
  return jefes
}

/** El `max_rows` de PostgREST: un organigrama que llega a este número puede venir recortado. */
const TOPE_ARISTAS = 1000

/**
 * ¿Tiene la persona un jefe vigente? Alguien arriba en su cadena de mando, activo en el padrón, con
 * cuenta del portal activa y con un correo distinto del de la persona (spec §10b.1). UNA sola regla
 * para el formulario (`tieneJefeVigente`) y para la etapa de jefe (`etapas-server.ts`).
 *
 * Sin ámbito, como `getEmployeeIdsPorEmails`: la respuesta es un hecho de la persona, no de quien
 * pregunta, y solo sale un booleano. Con el ámbito del actor, un jefe de otra empresa contaría como
 * "sin jefe" y admin_rrhh resolvería una etapa que no le toca.
 *
 * LANZA (sin texto de la base) si no se puede comprobar: organigrama recortado o sin la persona, o una
 * lectura que falla. Cada llamador decide qué hace con eso.
 */
export async function hayJefeVigente(
  aristas: readonly AristaMando[], employeeId: string, emailPersona: string,
): Promise<boolean> {
  if (aristas.length >= TOPE_ARISTAS || !aristas.some(a => a.id === employeeId)) {
    throw new Error('jefe vigente: no se pudo comprobar el organigrama')
  }
  const jefes = jefesDe(aristas, employeeId)
  if (jefes.length === 0) return false

  const { data: filas, error } = await getSupabase()
    .from('employees')
    .select('id,email,status')
    .in('id', jefes)
  if (error) throw new Error('jefe vigente: no se pudo leer el padrón')
  const propio = normalizarEmail(emailPersona)
  const correos = ((filas ?? []) as { id: string; email: string | null; status: string }[])
    .filter(f => jefes.includes(f.id) && f.status === 'active' && !!f.email)
    .map(f => normalizarEmail(f.email as string))
    .filter(c => c !== '' && c !== propio)
  if (correos.length === 0) return false

  const { data: usuarios, error: errorUsuarios } = await getSupabase()
    .from('portal_users')
    .select('email,active')
    .in('email', correos)
  if (errorUsuarios) throw new Error('jefe vigente: no se pudieron leer las cuentas')
  // Normalizado en los dos lados: el filtro de la base no es la única comprobación.
  const deJefes = new Set(correos)
  return ((usuarios ?? []) as { email: string | null; active: boolean }[])
    .some(u => u.active === true && deJefes.has(normalizarEmail(u.email ?? '')))
}

/**
 * Para el formulario: solo orienta el texto ("lo aprueba tu jefe" o "lo aprueba RRHH"); quién resuelve
 * lo decide la etapa al aprobar, con la misma regla y fallando cerrado. Acá, si algo no se puede
 * comprobar, responde `false` (el texto dice RRHH) en vez de cortar el formulario.
 */
export async function tieneJefeVigente(employeeId: string, email: string): Promise<boolean> {
  const aristas = await getAristasMando()
  try {
    return await hayJefeVigente(aristas, employeeId, email)
  } catch {
    return false
  }
}
