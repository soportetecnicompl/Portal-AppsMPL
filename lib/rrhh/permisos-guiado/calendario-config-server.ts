import 'server-only'
import { alcanzaAEmpresa, ambitoUna, type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { SIN_PERMISO } from '@/lib/google/calendario'
import { esSuperAdminActivo } from '@/lib/portal-admin/guard'
import { getSupabase } from '@/lib/supabase/server'

/**
 * El calendario compartido "Ausencias MPL" de cada empresa (`google_calendarios`) y el estado de la
 * autorización de Google Calendar en esa empresa (Task 15).
 *
 * ── La autorización se DERIVA de la cola ──
 * No hay una llamada a Google que pregunte "¿está autorizado?". Cuando falta el scope, la cola deja
 * sus filas en `error` con el texto fijo `SIN_PERMISO` de `lib/google/calendario.ts`; si hay al menos
 * una así en la empresa, la pantalla dice qué autorizar. Cuando el administrador autoriza y alguien
 * reintenta, esas filas salen de `error` y el aviso desaparece solo.
 *
 * Todo con `clienteConAmbito(ambitoUna(empresa))`, salvo el upsert: ver `escribirCalendario`.
 * Ningún mensaje de la base sale de acá: los fallos lanzan con texto fijo.
 */

const TABLA_EVENTOS = 'rrhh_eventos_calendario'
/** Tope de filas en `error` que se leen: por debajo del `max_rows` (1000) de PostgREST. */
const TOPE_ERRORES = 1000
/** Cuántas filas reinicia un "Reintentar": si hubiera más, se vuelve a apretar. */
const TOPE_REINTENTO = 200
const SUJETO = 'El evento de calendario'

export const NO_SE_PUDO_LEER = 'No se pudo leer la configuración del calendario.'

/** `al_dia`: nada en error. `con_errores`: hay eventos que fallaron por otra causa. `sin_permiso`: falta el scope. */
export type EstadoCalendario = 'al_dia' | 'con_errores' | 'sin_permiso'

export interface CalendarioCompartido {
  calendarId: string | null
  activo: boolean
  estado: EstadoCalendario
  /** Filas de la cola de esta empresa en `error` (hasta `TOPE_ERRORES`). */
  errores: number
}

export interface CalendarioDeEmpresa {
  id: string
  nombre: string
  config: CalendarioCompartido
}

/** Lo que la pantalla de Catálogos le pasa a la sección: `ok: false` es "no se pudo leer". */
export type CalendariosCatalogos = { ok: false } | { ok: true; empresas: CalendarioDeEmpresa[] }

/** El calendario compartido de una empresa y el estado de su autorización. Lanza `NO_SE_PUDO_LEER`. */
export async function getCalendarioCompartido(empresaId: string): Promise<CalendarioCompartido> {
  const db = clienteConAmbito(ambitoUna(empresaId))
  const [config, errores] = await Promise.all([
    db.tabla('google_calendarios', 'calendar_id,activo').maybeSingle(),
    db.tabla(TABLA_EVENTOS, 'ultimo_error').eq('estado', 'error').limit(TOPE_ERRORES),
  ])
  if (config.error || errores.error) throw new Error(NO_SE_PUDO_LEER)

  const fila = config.data as { calendar_id: string | null; activo: boolean } | null
  const filas = (errores.data ?? []) as { ultimo_error: string | null }[]
  const estado: EstadoCalendario = filas.some(f => f.ultimo_error === SIN_PERMISO)
    ? 'sin_permiso'
    : filas.length > 0 ? 'con_errores' : 'al_dia'
  return {
    calendarId: fila?.calendar_id ?? null,
    activo: fila?.activo === true,
    estado,
    errores: filas.length,
  }
}

/**
 * Lo que la sección de Catálogos necesita, o `null` si no se monta.
 *
 * Solo para un super admin ACTIVO; si ni siquiera se puede comprobar eso, tampoco se monta (falla
 * cerrado: no se le muestra un aviso de configuración a quien no la administra). Si lo que falla es
 * la lectura de la configuración, `{ ok: false }`: la sección avisa y el resto de Catálogos sigue.
 * Solo las empresas del ámbito activo.
 */
export async function leerCalendariosParaCatalogos(
  email: string,
  ambito: Ambito,
  empresas: readonly { id: string; nombre: string }[],
): Promise<CalendariosCatalogos | null> {
  try {
    if (!(await esSuperAdminActivo(email))) return null
  } catch {
    return null
  }
  try {
    const delAmbito = empresas.filter(e => alcanzaAEmpresa(ambito, e.id))
    const configs = await Promise.all(delAmbito.map(e => getCalendarioCompartido(e.id)))
    return {
      ok: true,
      empresas: delAmbito.map((e, i) => ({ id: e.id, nombre: e.nombre, config: configs[i]! })),
    }
  } catch {
    return { ok: false }
  }
}

/**
 * Guarda (o reemplaza) el calendario compartido de la empresa y lo deja activo. Devuelve si escribió.
 *
 * Es el único `.from()` directo de este archivo (exento en `lib/empresas/tablas.ts`): la clave de
 * `google_calendarios` es `empresa_id`, sin columna `id`, y `clienteConAmbito` solo escribe por `id`.
 * La empresa no la elige nadie a voluntad: la acción ya comprobó que está activa y en el ámbito del
 * super admin, y el upsert escribe exactamente esa clave.
 */
export async function escribirCalendario(empresaId: string, calendarId: string): Promise<boolean> {
  const { error } = await getSupabase()
    .from('google_calendarios')
    .upsert({ empresa_id: empresaId, calendar_id: calendarId, activo: true }, { onConflict: 'empresa_id' })
  return !error
}

/**
 * Vuelve a 0 los `intentos` de las filas en `error` de la empresa (hasta `TOPE_REINTENTO`), para que
 * la próxima corrida del cron las vuelva a intentar aunque hayan llegado al máximo. Cada escritura va
 * con la condición del estado y los intentos que se leyeron: una fila que una corrida tomó en el
 * medio no se pisa. Devuelve cuántas quedaron en 0. Lanza `NO_SE_PUDO_LEER` si la lectura falla.
 */
export async function reiniciarIntentosConError(empresaId: string): Promise<number> {
  const db = clienteConAmbito(ambitoUna(empresaId))
  const { data, error } = await db.tabla(TABLA_EVENTOS, 'id,intentos').eq('estado', 'error').limit(TOPE_REINTENTO)
  if (error) throw new Error(NO_SE_PUDO_LEER)

  const ahora = new Date().toISOString()
  const resultados = await Promise.all(((data ?? []) as { id: string; intentos: number }[]).map(async f => {
    const fallo = await db.escribir(TABLA_EVENTOS, f.id, { intentos: 0, actualizado_el: ahora }, SUJETO, {
      estado: 'error', intentos: String(f.intentos),
    })
    return fallo === null
  }))
  return resultados.filter(Boolean).length
}
