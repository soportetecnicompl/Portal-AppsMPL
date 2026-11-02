import 'server-only'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaAEmpresa, ambitoUna, type Ambito } from '@/lib/empresas/ambito'
import { fechaEnHonduras } from '@/lib/fechas'
import { aniosIncompletos } from '../habiles'
import { getPoliticas } from '../politicas'
import { getFeriados } from '../solicitudes'
import { esFechaReal, MAX_DIAS_PERMISO, rangoDelPermiso, tiposPermisoEspecial } from './permiso-especial'
import { getTramite, traducirError } from './tramites-server'
import { leerPermiso, type FilaTramite, type TipoPermisoEspecial, type UnidadPermiso } from './tipos'

/**
 * Aprobar un permiso especial crea sus ausencias (spec §5): una fila por día hábil en `rrhh_ausencias`,
 * `tipo = 'permiso_con_sueldo'`, `origen = 'directa'` (como las que registra RRHH a mano: calendario y
 * analítica la ven igual, y el saldo no la cuenta porque solo lee vacaciones) y `tramite_id`. Es lo
 * que exige la base: un permiso aprobado lleva `ausencia_id` = una fila de la persona y del trámite,
 * de ese tipo y ese origen (el primer día: el ancla).
 *
 * ── Qué rango ──
 * Los DÍAS y la UNIDAD son los guardados al pedirlo (lo que la persona vio; la política de hoy no se
 * vuelve a leer). Las FECHAS se recalculan con los feriados de hoy: un feriado móvil cargado después no
 * puede caer como día de permiso. Si eso corre el fin, la aprobación guarda el `hasta` nuevo, conserva el
 * pedido en `datos.hastaPedido` y devuelve un `aviso` para quien aprueba: el cambio nunca es silencioso.
 *
 * ── EL ORDEN ES LA GARANTÍA (como constancia-server.ts) ──
 *   1. Lo que se puede comprobar sin escribir: tipo, ámbito, pendiente, datos, feriados móviles del
 *      año, la persona (de la empresa del trámite, activa y sin salida antes del fin del permiso) y el
 *      calendario: si la persona ya tiene CUALQUIER ausencia en uno de los días (vacaciones, incapacidad,
 *      otro permiso, home office), se niega con las fechas y no se escribe nada.
 *   2. Si el trámite ya tiene días de un intento anterior que no llegó (el proceso murió entre el insert
 *      y el update, o falló su `deshacer`), se borran primero: sigue pendiente, así que la base lo deja.
 *      Así un reintento nunca choca con fechas viejas (por ejemplo, de antes de un feriado nuevo). Si ese
 *      borrado falla, no se escribe nada más.
 *   2b. Todas las ausencias del rango, en UN upsert con `ignoreDuplicates` (atómico: o entran todas o
 *      ninguna). Si falla no se borra nada: no escribió nada. Una fila que ya existía con esa clave no
 *      se toca (un `DO UPDATE` no tiene WHERE de ámbito): el paso 3 comprueba que las del trámite sean
 *      exactamente las del rango, así que una que quedó sin escribir deshace en vez de pasar.
 *   3. Se releen las del trámite: tienen que ser EXACTAMENTE las fechas del rango.
 *   4. Recién ahí la aprobación: UN update con `estado = 'pendiente'` y el tipo en el WHERE, con todos
 *      los campos juntos y el ancla.
 *
 * ── Si falla después de escribir (`deshacer`) ──
 * Se relee el trámite. Si quedó APROBADO (otra persona de RRHH ganó la carrera, o este mismo update se
 * aplicó y se perdió la respuesta), NO se borra nada: las filas son las del permiso aprobado, porque la
 * clave única (persona, fecha, tipo) hace que dos aprobaciones del mismo trámite compartan las mismas
 * filas. Si no, se borran las del trámite. Desde la migración 20261017000000 la base solo rechaza borrar
 * las ausencias de un trámite APROBADO: las de uno pendiente, rechazado o cancelado se borran. Best-effort:
 * la consola recibe solo el mensaje de la base.
 *
 * ── Y si nadie deshizo ──
 * Al rechazar o cancelar un permiso (una vez aplicado el update), las acciones llaman a
 * `borrarDiasDePermiso`: un trámite que nunca se aprobó no conserva días en el calendario.
 *
 * DESPLIEGUE: la migración 20261017000000_rrhh_tramites_ausencia_huerfana.sql se corre ANTES de desplegar
 * este PR. Sin ella, los días de un permiso rechazado o cancelado no se pueden borrar y quedan en el
 * calendario como ausencias reales.
 *
 * ── Empresa ──
 * Las ausencias son de la empresa del TRÁMITE, no de la «activa»: Trámites escribe también en el
 * consolidado (`insertarEnEmpresa`), y `borrarDonde` lanza ahí. Por eso las escrituras de días van por
 * `clienteConAmbito(ambitoUna(t.empresa_id))`, un ámbito más angosto que el del actor y siempre dentro
 * de él (`alcanzaAEmpresa` se comprueba antes). La única lectura que mira más allá es la de los choques
 * de calendario, que usa el ámbito del actor: ve las ausencias de la persona en todas las empresas que
 * él alcanza.
 *
 * La consola nunca recibe ids, fechas, nombres ni correos.
 */

type Fallo = { ok: false; error: string }
type Rango = { hasta: string; fechas: string[] }

const NO_EXISTE: Fallo = { ok: false, error: 'Ese trámite no existe' }
const NO_ES_PERMISO: Fallo = { ok: false, error: 'Ese trámite no es un permiso especial' }
const NO_PENDIENTE: Fallo = { ok: false, error: 'Este trámite ya no está pendiente: recarga la página' }
const SIN_DATOS: Fallo = { ok: false, error: 'Al trámite le faltan los datos del permiso' }
const OTRA_EMPRESA: Fallo = {
  ok: false,
  error: 'La persona ya no es de la empresa de este trámite: recházalo y que lo vuelva a pedir.',
}
const INACTIVA: Fallo = {
  ok: false,
  error: 'La persona ya no está activa: rechaza el trámite o aclara con ella su situación.',
}
const SALE_ANTES: Fallo = {
  ok: false,
  error: 'La persona sale de la empresa antes de que termine el permiso: rechaza el trámite o aclara con ella las fechas.',
}
const NO_REGISTRO: Fallo = { ok: false, error: 'No se pudieron registrar los días del permiso. Inténtalo de nuevo.' }
const TIPO_AUSENCIA = 'permiso_con_sueldo'
const ORIGEN = 'directa'
/** El índice único de las ausencias: un `DO NOTHING` sobre él es lo que hace idempotente el alta. */
const CONFLICTO_AUSENCIA = { onConflict: 'employee_id,fecha,tipo,hora_desde', ignoreDuplicates: true } as const

export async function getTiposPermisoEspecial(): Promise<TipoPermisoEspecial[]> {
  return tiposPermisoEspecial(await getPoliticas())
}

/**
 * El rango de un permiso con los feriados de la base. Sin los móviles de algún año del rango, no se
 * calcula: los hábiles saldrían de más sin que nadie lo note (ver `aniosIncompletos`).
 */
export async function calcularRango(
  desde: string, dias: number, unidad: UnidadPermiso,
): Promise<{ ok: true; rango: Rango } | Fallo> {
  if (!esFechaReal(desde)) return { ok: false, error: 'Elige una fecha de inicio válida' }
  const { fechas: feriados, aniosConMoviles } = await getFeriados()
  const rango = rangoDelPermiso(desde, dias, unidad, feriados)
  if (!rango) return { ok: false, error: 'No se pudo calcular el rango del permiso' }
  const faltantes = aniosIncompletos(desde, rango.hasta, aniosConMoviles)
  if (faltantes.length > 0) {
    return { ok: false, error: `Faltan los feriados móviles de ${faltantes.join(' y ')}: RRHH tiene que cargarlos antes de calcular el permiso.` }
  }
  if (rango.fechas.length === 0) return { ok: false, error: 'Ese rango no tiene ningún día hábil' }
  return { ok: true, rango }
}

/** La persona: de la empresa del trámite (dentro del ámbito), activa y sin salida antes del fin. */
async function comprobarPersona(ambito: Ambito, t: FilaTramite, hoy: string, ultimoDia: string): Promise<Fallo | null> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('employees', 'id,empresa_id,status,end_date')
    .eq('id', t.employee_id)
    .maybeSingle()
  if (error) throw new Error(`No se pudo leer a la persona: ${error.message}`)
  const e = data as { id: string; empresa_id: string | null; status: string | null; end_date: string | null } | null
  if (!e || e.id !== t.employee_id || !e.empresa_id || !alcanzaAEmpresa(ambito, e.empresa_id)) return OTRA_EMPRESA
  if (e.empresa_id !== t.empresa_id) return OTRA_EMPRESA
  const salida = typeof e.end_date === 'string' ? e.end_date : null
  if (e.status !== 'active' || (salida !== null && salida < hoy)) return INACTIVA
  if (salida !== null && salida < ultimoDia) return SALE_ANTES
  return null
}

interface FilaAusencia { id: string; employee_id: string; fecha: string; tipo: string; origen: string; tramite_id: string | null }
const COLUMNAS_AUSENCIA = 'id,employee_id,fecha,tipo,origen,tramite_id'

const esDelTramite = (a: FilaAusencia, t: FilaTramite) =>
  a.tramite_id === t.id && a.employee_id === t.employee_id && a.tipo === TIPO_AUSENCIA && a.origen === ORIGEN

const comoMensaje = (e: unknown): string => (e instanceof Error ? e.message : 'error desconocido')

/**
 * Deshace los días de una aprobación que no llegó. Best-effort: solo registra mensajes. Ver la
 * cabecera: con el trámite aprobado no se borra nada.
 */
async function deshacer(ambito: Ambito, t: DiasDeTramite): Promise<void> {
  try {
    const actual = await getTramite(ambito, t.id)
    if (actual?.estado === 'aprobada') return
  } catch (e) {
    // Sin saber el estado, igual se intenta: la base no deja borrar los días de un permiso aprobado.
    console.error('Trámites: no se pudo releer un permiso antes de deshacer sus días:', comoMensaje(e))
  }
  await borrarDiasDePermiso(ambito, t)
}

/** Del trámite, lo que hace falta para tocar sus días: el id y la empresa donde ocurrieron. */
export type DiasDeTramite = Pick<FilaTramite, 'id' | 'empresa_id'>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Borra los días (`rrhh_ausencias`) colgados de un permiso que no se aprobó: solo por su `tramite_id`
 * y en la empresa del trámite, que tiene que estar en el ámbito. La llaman `deshacer` y las acciones de rechazar y cancelar un permiso especial, DESPUÉS de que su
 * update se aplicó. Best-effort: nunca lanza ni hace fallar a quien llama, y la consola recibe solo el
 * mensaje de la base. La base no deja borrar los de un trámite aprobado (migración 20261017000000).
 */
export async function borrarDiasDePermiso(ambito: Ambito, t: DiasDeTramite): Promise<void> {
  if (typeof t.id !== 'string' || !UUID.test(t.id)) return
  // El trámite ya se leyó con este ámbito: si su empresa no lo alcanza, no es de quien llama.
  if (!alcanzaAEmpresa(ambito, t.empresa_id)) return
  try {
    const error = await clienteConAmbito(ambitoUna(t.empresa_id))
      .borrarDonde('rrhh_ausencias', { tramite_id: t.id.toLowerCase() })
    if (error) console.error('Trámites: no se pudieron borrar los días de un permiso no aprobado:', error)
  } catch (e) {
    console.error('Trámites: no se pudieron borrar los días de un permiso no aprobado:', comoMensaje(e))
  }
}

/**
 * Aprueba un permiso especial pendiente y crea sus días. `tramite` es la fila que la acción acaba de
 * leer con ámbito y sobre la que ya decidió `puedeResolver` (nadie el propio, solo RRHH); `email` es el
 * de la sesión; `ahora` entra para que `resuelto_el` y el "hoy" de Honduras sean deterministas.
 */
export async function aprobarPermisoEn(p: {
  ambito: Ambito; tramite: FilaTramite; email: string; resolucion: string; ahora: Date
}): Promise<{ ok: true; aviso?: string } | Fallo> {
  const t = p.tramite
  if (t.tipo !== 'permiso_especial') return NO_ES_PERMISO
  if (!alcanzaAEmpresa(p.ambito, t.empresa_id)) return NO_EXISTE
  if (t.estado !== 'pendiente') return NO_PENDIENTE
  const datos = leerPermiso(t.datos)
  if (!datos || !esFechaReal(datos.desde) || datos.dias > MAX_DIAS_PERMISO) return SIN_DATOS

  // 1. Todo lo que se comprueba sin escribir.
  const calc = await calcularRango(datos.desde, datos.dias, datos.unidad)
  if (!calc.ok) return calc
  const { fechas, hasta } = calc.rango
  const persona = await comprobarPersona(p.ambito, t, fechaEnHonduras(p.ahora), fechas[fechas.length - 1]!)
  if (persona) return persona

  // Los días son de la empresa del trámite (ya comprobada contra el ámbito); los choques se miran con el
  // ámbito entero del actor. Ver «Empresa» en la cabecera.
  const db = clienteConAmbito(ambitoUna(t.empresa_id))
  const delRango = new Set(fechas)
  const { data: existentes, error: e1 } = await clienteConAmbito(p.ambito)
    .tabla('rrhh_ausencias', COLUMNAS_AUSENCIA).eq('employee_id', t.employee_id).in('fecha', fechas)
  if (e1) throw new Error(`No se pudieron leer las ausencias: ${e1.message}`)
  // Doble cerrojo: solo cuentan las filas de esta persona y de estas fechas.
  const filas = ((existentes ?? []) as FilaAusencia[]).filter(a => a.employee_id === t.employee_id && delRango.has(a.fecha))
  const choques = [...new Set(filas.filter(a => !esDelTramite(a, t)).map(a => a.fecha))].sort()
  if (choques.length > 0) {
    return { ok: false, error: `La persona ya tiene ausencias registradas el ${choques.join(', ')}: revisa el calendario antes de aprobar.` }
  }

  // 2. Lo que quedó de un intento anterior se borra primero (el trámite sigue pendiente).
  const { data: previas, error: e2 } = await db.tabla('rrhh_ausencias', 'id,tramite_id').eq('tramite_id', t.id)
  if (e2) throw new Error(`No se pudieron leer las ausencias del permiso: ${e2.message}`)
  if (((previas ?? []) as { tramite_id: string | null }[]).some(a => a.tramite_id === t.id)) {
    const error = await db.borrarDonde('rrhh_ausencias', { tramite_id: t.id })
    if (error) {
      console.error('Trámites: no se pudieron borrar los días de un intento anterior de un permiso:', error)
      return NO_REGISTRO
    }
  }

  // 2b. Todas, en un solo upsert que no pisa (el trigger exige que el trámite siga pendiente).
  const eAlta = await db.upsertarEnEmpresa('rrhh_ausencias', t.empresa_id, fechas.map(fecha => ({
    employee_id: t.employee_id, fecha, tipo: TIPO_AUSENCIA, origen: ORIGEN, tramite_id: t.id,
    registrado_por_email: p.email, notas: `Permiso especial: ${datos.etiqueta}`,
  })), CONFLICTO_AUSENCIA)
  if (eAlta) {
    console.error('Trámites: no se pudieron registrar los días de un permiso:', eAlta)
    return NO_REGISTRO
  }

  // 3. Las del trámite tienen que ser exactamente las del rango.
  const { data: creadas, error: e3 } = await db
    .tabla('rrhh_ausencias', COLUMNAS_AUSENCIA).eq('tramite_id', t.id).order('fecha')
  const mias = ((creadas ?? []) as FilaAusencia[])
    .filter(a => a.tramite_id === t.id)
    .sort((x, y) => x.fecha.localeCompare(y.fecha))
  const exactas = mias.length === fechas.length && mias.every((a, i) => a.fecha === fechas[i] && esDelTramite(a, t))
  if (e3 || !exactas) {
    if (e3) console.error('Trámites: no se pudieron releer los días de un permiso:', e3.message)
    await deshacer(p.ambito, t)
    return NO_REGISTRO
  }

  // 4. La aprobación: al final, un solo update, con el estado y el tipo en el WHERE.
  const corrido = hasta !== datos.hasta
  let error: string | null
  try {
    error = await clienteConAmbito(p.ambito).escribir('rrhh_tramites', t.id, {
      estado: 'aprobada',
      resuelto_por_email: p.email,
      resuelto_el: p.ahora.toISOString(),
      resolucion: p.resolucion,
      ausencia_id: mias[0]!.id,
      // Si los feriados corrieron el fin, el pedido original queda a la vista.
      datos: corrido ? { ...t.datos, hasta, hastaPedido: datos.hasta } : { ...t.datos, hasta },
    }, 'El trámite', { estado: 'pendiente', tipo: 'permiso_especial' })
  } catch (e) {
    await deshacer(p.ambito, t)
    throw e
  }
  if (error) {
    await deshacer(p.ambito, t)
    return { ok: false, error: traducirError(error) }
  }
  return corrido
    ? { ok: true, aviso: `Las fechas se ajustaron por feriados: el permiso termina el ${hasta} y no el ${datos.hasta}.` }
    : { ok: true }
}
