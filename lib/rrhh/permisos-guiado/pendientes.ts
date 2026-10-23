import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { alcanzaA, aplicarAlcance, type Alcance } from '../alcance'
import { metaTipoAusencia, type EstadoSolicitud } from '../estados-solicitud'
import { leerPadronVisible } from '../padron-visible-server'
import type { PendienteDeResolver } from '../pendientes'
import type { Perms, RrhhRole } from '../permissions'
import type { Ambito } from '@/lib/empresas/ambito'
import { leerMandos } from './acciones-server'
import { esTipoGuiado, puedeConfirmarSueldo, puedeResolverEtapa, type TipoGuiado } from './etapas'
import type { Mando } from './etapas-server'

/**
 * Lo que le espera a RRHH en los permisos guiados: las solicitudes en la etapa de RRHH
 * (`pendiente_rrhh`) y las diligencias aprobadas con el sueldo sin confirmar.
 *
 * ── Quién lo ve ──
 * Solo admin_rrhh con `canApprove`, y de cada fila solo lo que ESTE admin puede resolver, con las
 * mismas reglas que las acciones (`puedeResolverEtapa`, `puedeConfirmarSueldo`): ni lo propio ni lo
 * que aprobó como jefe. Una lista que promete lo que la acción después niega no sirve.
 *
 * ── Sin cruzar empresas ──
 * `rrhh_solicitudes` no lleva `empresa_id`: se lee con el alcance en la consulta, y la empresa la
 * pone el padrón visible (`leerPadronVisible`, por `clienteConAmbito`). Una fila cuya persona no está
 * en el padrón del ámbito no sale. El alcance se vuelve a comprobar en memoria (doble cerrojo).
 *
 * ── Falla cerrado ──
 * Una lectura que falla o que llega al `max_rows` de PostgREST (1000, puede venir recortada sin
 * avisar) LANZA con un mensaje fijo, sin el de la base: mejor un error que una bandeja incompleta que
 * parece completa. Nada se registra en la consola: quien llama decide.
 *
 * Nunca se leen motivo, destino ni resolución: no están en las columnas.
 */

export interface ConfirmacionPendiente {
  id: string
  colaborador: string
  tipo: TipoGuiado
  dia: string
}

/** Una fila leída, con lo justo para decidir si le toca y armar la línea. */
export interface FilaPorConfirmar {
  id: string
  employee_id: string
  tipo: string
  estado: EstadoSolicitud
  flujo: number
  desde: string
  hasta: string
  solicitante_email: string
  jefe_aprobo_email: string | null
  sueldo_confirmado: 'con_sueldo' | 'sin_sueldo' | null
  created_at: string
}

const COLUMNAS =
  'id,employee_id,tipo,estado,flujo,desde,hasta,solicitante_email,jefe_aprobo_email,sueldo_confirmado,created_at'

/** El `max_rows` de PostgREST: una lectura que llega a este número puede venir recortada. */
const TOPE_FILAS = 1000

const NO_SE_PUDO = 'No se pudieron leer las confirmaciones pendientes.'
const NO_SE_PUDO_JEFE = 'No se pudieron leer las solicitudes por aprobar como jefe.'

/** ¿Le toca a este rol? Sin esto no se lee nada. */
export function leeConfirmaciones(perms: Pick<Perms, 'role' | 'canApprove'>): boolean {
  return perms.role === 'admin_rrhh' && perms.canApprove
}

/** Lo que se usa de un builder de PostgREST: estructural, como en pendientes-server (evita el TS2589). */
interface Consulta extends PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> {
  eq(columna: string, valor: string | number): Consulta
  in(columna: string, valores: string[]): Consulta
  is(columna: string, valor: null): Consulta
}

/**
 * Las filas candidatas, con el alcance en la consulta. LANZA (mensaje fijo) si una lectura falla o
 * llega al tope de filas.
 */
export async function leerFilasPorConfirmar(alcance: Alcance): Promise<FilaPorConfirmar[]> {
  const sb = getSupabase() as unknown as { from(t: string): { select(c: string): Consulta } }
  const base = () => sb.from('rrhh_solicitudes').select(COLUMNAS).eq('flujo', 2)
  const [etapaRrhh, sueldo] = await Promise.all([
    aplicarAlcance(base().eq('estado', 'pendiente_rrhh'), alcance, 'employee_id'),
    aplicarAlcance(
      base().eq('tipo', 'diligencia_personal').eq('estado', 'aprobada').is('sueldo_confirmado', null),
      alcance,
      'employee_id',
    ),
  ])
  const filas: FilaPorConfirmar[] = []
  for (const r of [etapaRrhh, sueldo]) {
    if (r.error) throw new Error(NO_SE_PUDO)
    const data = (r.data ?? []) as unknown as FilaPorConfirmar[]
    if (data.length >= TOPE_FILAS) throw new Error(NO_SE_PUDO)
    filas.push(...data)
  }
  return filas
}

/**
 * La etapa del jefe: las guiadas en `pendiente`, con el alcance en la consulta, y la cadena de mando
 * de cada persona (para decidir con `porConfirmar`). LANZA (mensaje fijo, propio) si la lectura
 * falla o llega al tope; una cadena sin comprobar degrada solo su fila y marca `incompleto`.
 */
export async function leerFilasEtapaJefe(actor: {
  email: string
  ambito: Ambito
  alcance: Alcance
  perms: { role: RrhhRole; canApprove: boolean }
}): Promise<{ filas: FilaPorConfirmar[]; mandos: Map<string, Mando>; incompleto: boolean }> {
  const sb = getSupabase() as unknown as { from(t: string): { select(c: string): Consulta } }
  const r = await aplicarAlcance(
    sb.from('rrhh_solicitudes').select(COLUMNAS).eq('flujo', 2).eq('estado', 'pendiente'),
    actor.alcance,
    'employee_id',
  )
  if (r.error) throw new Error(NO_SE_PUDO_JEFE)
  const filas = (r.data ?? []) as unknown as FilaPorConfirmar[]
  if (filas.length >= TOPE_FILAS) throw new Error(NO_SE_PUDO_JEFE)
  if (filas.length === 0) return { filas, mandos: new Map(), incompleto: false }

  // Una cadena que no se pudo comprobar deja fuera SOLO a esa persona (sin mando no cuenta en
  // `porConfirmar`), no a toda la etapa; `incompleto` lo avisa.
  const { mandos, incompleto } = await leerMandos(actor, filas.map(f => f.employee_id))
  return { filas, mandos, incompleto }
}

/**
 * Las que este actor puede resolver, una vez cada una, por día. Puro: el padrón y las filas ya
 * vienen leídos. Una `pendiente` (etapa del jefe) cuenta solo con su cadena en `mandos`.
 */
export function porConfirmar(e: {
  filas: readonly FilaPorConfirmar[]
  actor: { email: string; role: RrhhRole; canApprove: boolean }
  alcance: Alcance
  nombres: ReadonlyMap<string, { nombre: string }>
  mandos?: ReadonlyMap<string, Mando>
}): { fila: FilaPorConfirmar; colaborador: string }[] {
  const { actor, alcance, nombres, mandos } = e
  const salida = new Map<string, { fila: FilaPorConfirmar; colaborador: string }>()

  for (const fila of e.filas) {
    if (fila.flujo !== 2 || !esTipoGuiado(fila.tipo)) continue
    const persona = nombres.get(fila.employee_id)
    if (!persona || !alcanzaA(alcance, fila.employee_id)) continue

    let toca = false
    if (fila.estado === 'pendiente') {
      const mando = mandos?.get(fila.employee_id)
      toca = !!mando && puedeResolverEtapa({
        tipo: fila.tipo, flujo: 2, estado: fila.estado, actor,
        solicitanteEmail: fila.solicitante_email, jefeVigente: mando.jefeVigente,
        enCadenaDeMando: mando.enCadenaDeMando, jefeAproboEmail: fila.jefe_aprobo_email,
      }).ok
    } else if (fila.estado === 'pendiente_rrhh') {
      // En la etapa de RRHH no cuentan el jefe vigente ni la cadena de mando: solo el rol, el
      // canApprove, que no sea la propia y que no la haya aprobado como jefe.
      toca = puedeResolverEtapa({
        tipo: fila.tipo, flujo: 2, estado: fila.estado, actor,
        solicitanteEmail: fila.solicitante_email, jefeVigente: true, enCadenaDeMando: false,
        jefeAproboEmail: fila.jefe_aprobo_email,
      }).ok
    } else if (fila.sueldo_confirmado === null) {
      toca = puedeConfirmarSueldo({
        tipo: fila.tipo, estado: fila.estado, actor,
        solicitanteEmail: fila.solicitante_email, jefeAproboEmail: fila.jefe_aprobo_email,
      }).ok
    }
    if (toca) salida.set(fila.id, { fila, colaborador: persona.nombre })
  }

  return [...salida.values()].sort(
    (a, b) => a.fila.desde.localeCompare(b.fila.desde) || a.fila.id.localeCompare(b.fila.id),
  )
}

/** La misma fila como línea de la página Pendientes y del contador de la campana. */
export function comoPorResolver(c: { fila: FilaPorConfirmar; colaborador: string }): PendienteDeResolver {
  const { fila } = c
  const rango = fila.desde === fila.hasta ? fila.desde : `${fila.desde} al ${fila.hasta}`
  return {
    clave: `solicitud:${fila.id}`,
    clase: 'solicitud',
    etiqueta: fila.estado === 'pendiente' ? 'Solicitud por resolver'
      : fila.estado === 'pendiente_rrhh' ? 'Solicitud por aprobar en RRHH' : 'Sueldo por confirmar',
    persona: c.colaborador,
    detalle: `${metaTipoAusencia(fila.tipo).label} · ${rango}`,
    href: '/portales/rrhh/vacaciones',
    creada: fila.created_at,
  }
}

/**
 * La bandeja "por confirmar" de RRHH, con la sesión del guard. `[]` para quien no es admin_rrhh con
 * `canApprove`. LANZA (mensaje fijo) si algo no se pudo leer entero.
 */
export async function getConfirmacionesPendientes(): Promise<ConfirmacionPendiente[]> {
  const ctx = await requireRrhhPerms()
  if (!leeConfirmaciones(ctx.perms)) return []

  const filas = await leerFilasPorConfirmar(ctx.alcance)
  if (filas.length === 0) return []

  let nombres: Awaited<ReturnType<typeof leerPadronVisible>>
  try {
    nombres = await leerPadronVisible(ctx.ambito, ctx.alcance)
  } catch {
    throw new Error(NO_SE_PUDO)
  }

  return porConfirmar({
    filas,
    actor: { email: ctx.email, role: ctx.perms.role, canApprove: ctx.perms.canApprove },
    alcance: ctx.alcance,
    nombres,
  }).map(({ fila, colaborador }) => ({
    id: fila.id,
    colaborador,
    tipo: fila.tipo as TipoGuiado,
    dia: fila.desde,
  }))
}
