import 'server-only'
import { alcanzaAEmpresa, type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import type { TablaConEmpresa } from '@/lib/empresas/tablas'
import { aplicarAlcance, type Alcance } from '@/lib/rrhh/alcance'
import { fechaCorta } from '@/lib/formato'
import { getMisAutoevaluaciones } from '@/lib/rrhh/autoevaluacion-server'
import { EVALUACIONES_ANTERIORES_SOLO_LECTURA } from '@/lib/rrhh/desempeno'
import { getContratosPendientesDeFirma } from '@/lib/rrhh/contratos-documento-server'
import type { ContextoRrhh } from '@/lib/rrhh/guard'
import { getIncapacidadesDe } from '@/lib/rrhh/incapacidades-server'
import { leerPadronVisible } from '@/lib/rrhh/padron-visible-server'
import {
  comoPorResolver, leeConfirmaciones, leerFilasEtapaJefe, leerFilasPorConfirmar, porConfirmar,
} from '@/lib/rrhh/permisos-guiado/pendientes'
import {
  loMio, pendientesPorResolver, type FilaCreditoPorResolver, type ItemPropio, type PendienteDeResolver,
} from '@/lib/rrhh/pendientes'
import { puedeResolverCreditos } from '@/lib/rrhh/creditos'
import { puedeResolverTramites } from '@/lib/rrhh/permissions'
import { getRondasPendientes } from '@/lib/rrhh/pulse/pulse-server'
import { getSolicitudes } from '@/lib/rrhh/solicitudes'
import { pendientesDe, type Pendiente } from '@/lib/rrhh/tablero'
import { getMisTramites } from '@/lib/rrhh/tramites/tramites-server'

/**
 * Lo que espera a la persona: solicitudes e incapacidades sin respuesta, contratos por firmar,
 * autoevaluaciones sin enviar y encuestas Pulse abiertas. Lo comparten el Inicio y la página
 * Pendientes para que las dos cuenten lo mismo.
 */
export async function getMisPendientes(
  ctx: { ambito: Ambito; alcance: Alcance },
  employeeId: string,
  hoy: string,
): Promise<Pendiente[]> {
  const { ambito, alcance } = ctx
  // Con el flujo anterior en solo lectura no se consulta ni se avisa de sus autoevaluaciones.
  const soloLectura = EVALUACIONES_ANTERIORES_SOLO_LECTURA
  const [solicitudes, incapacidades, contratos, autoevaluaciones, pulse] = await Promise.all([
    getSolicitudes(ambito, alcance, { employeeId }),
    getIncapacidadesDe(ambito, alcance, employeeId),
    // Sólo el id y la fecha: basta saber que hay algo pendiente, no leer el contrato.
    getContratosPendientesDeFirma(ambito, alcance, employeeId),
    soloLectura ? Promise.resolve({ abiertas: [] }) : getMisAutoevaluaciones(ambito, employeeId),
    // Las encuestas Pulse abiertas para su grupo que todavía no respondió.
    getRondasPendientes(ambito, employeeId, hoy).catch((e: unknown) => {
      // Es un aviso opcional: que falle (p. ej. la migración del Pulse sin correr) no tumba la pantalla.
      console.error('Pulse: no se pudieron leer las encuestas pendientes:', e instanceof Error ? e.message : 'error desconocido')
      return [] as Awaited<ReturnType<typeof getRondasPendientes>>
    }),
  ])

  return pendientesDe({
    solicitudes,
    hoy,
    incapacidades,
    contratos,
    // Sólo las que todavía no envió: una ya enviada no espera nada de la persona.
    autoevaluaciones: autoevaluaciones.abiertas
      .filter(a => !a.enviada)
      .map(a => ({ evaluacionId: a.evaluacionId, periodo: a.periodo })),
    pulse: pulse.map(p => ({
      rondaId: p.ronda.id,
      nombre: p.ronda.nombre,
      cierra: p.ronda.cierra ? fechaCorta(`${p.ronda.cierra}T12:00:00Z`) : null,
    })),
  }, soloLectura)
}

// ── Por resolver, lo mío y el contador de la campana ──
//
// El contador es EN VIVO: se calcula de las mismas filas que la página Pendientes, no de la tabla de
// notificaciones (una notificación leída no resuelve nada, y una solicitud resuelta por otro no deja
// de contar sola). Cada lectura va en su `try/catch`: la que falla se registra y suma a `errores`,
// las otras se cuentan igual. El layout que muestra la campana no se cae por una tabla.
//
// Solicitudes, incapacidades y trámites son de tenant: van por `clienteConAmbito` (el filtro de empresa
// viaja en la consulta) y el alcance se aplica encima. El padrón visible (ámbito y alcance) lo vuelve
// a aplicar `pendientesPorResolver` en memoria, y los trámites además pasan por `alcanzaAEmpresa`.

const COL_SOLICITUDES = 'id,employee_id,tipo,estado,desde,hasta,solicitante_email,created_at'
const COL_INCAPACIDADES = 'id,employee_id,estado,desde,hasta,created_at'
/** Solo lo que decide si le toca y arma la línea: nada de asunto, descripción, datos ni resolución. */
const COL_TRAMITES = 'id,empresa_id,employee_id,tipo,estado,solicitante_email,created_at'

const COL_CREDITOS = 'id,employee_id,estado,fecha,dias,created_at'

/** Lo que se usa de un builder de PostgREST: estructural, como en el buscador. */
interface Consulta extends PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> {
  eq(columna: string, valor: string | number): Consulta
  in(columna: string, valores: string[]): Consulta
}
const leerTabla = (ambito: Ambito, tabla: TablaConEmpresa, columnas: string) =>
  clienteConAmbito(ambito).tabla(tabla, columnas) as unknown as Consulta

type FilasPorResolver = Parameters<typeof pendientesPorResolver>[0]

function mensajeDe(e: unknown): string {
  return e instanceof Error ? e.message : 'error desconocido'
}

/**
 * Lo que a esta persona le toca resolver. Solo se lee la clase que puede resolver: sin `canApprove`
 * no se leen solicitudes, sin `canEdit` no se leen incapacidades, sin `puedeResolverTramites` no se
 * leen trámites (el auditor no lee nada). Nunca lanza.
 */
export async function getPorResolver(
  ctx: ContextoRrhh,
  miEmployeeId: string | null,
): Promise<{ items: PendienteDeResolver[]; errores: string[] }> {
  const { email, perms, alcance, ambito } = ctx
  const errores: string[] = []
  const registrar = (mensaje: string) => {
    console.error(`[pendientes] ${mensaje}`)
    errores.push(mensaje)
  }

  const leeSolicitudes = perms.canApprove
  const leeIncapacidades = perms.canEdit
  const leeTramites = puedeResolverTramites(perms.role)
  // Los permisos guiados que esperan a RRHH (etapa de RRHH y sueldo por confirmar): solo admin_rrhh.
  const leeGuiadas = leeConfirmaciones(perms)
  const leeCreditos = puedeResolverCreditos(perms.role)
  if (!leeSolicitudes && !leeIncapacidades && !leeTramites && !leeCreditos) return { items: [], errores }

  async function leer<T>(activa: boolean, nombre: string, lectura: () => Promise<T[]>): Promise<T[]> {
    if (!activa) return []
    try {
      return await lectura()
    } catch (e) {
      registrar(`no se pudieron leer ${nombre} por resolver: ${mensajeDe(e)}`)
      return []
    }
  }

  // Primero las tres tablas: lo normal es que vengan vacías, y entonces el padrón (la lectura más
  // cara, por páginas) no hace falta. Con alguna fila sí se pide, y el filtro de empresa y alcance
  // en memoria de `pendientesPorResolver` se aplica igual: sin padrón no se cuenta nada.
  const [solicitudes, incapacidades, tramites, guiadas, etapaJefe, creditos] = await Promise.all([
    // Solo flujo 1: `puedeAccionar` no conoce el flujo, y una guiada se decide con sus etapas (abajo).
    leer(leeSolicitudes, 'las solicitudes', async () => {
      const q = aplicarAlcance(leerTabla(ambito, 'rrhh_solicitudes', COL_SOLICITUDES).eq('estado', 'pendiente').eq('flujo', 1), alcance, 'employee_id')
      const { data, error } = await q
      if (error) throw new Error(error.message)
      return (data ?? []) as FilasPorResolver['solicitudes'][number][]
    }),
    leer(leeIncapacidades, 'las incapacidades', async () => {
      const q = aplicarAlcance(leerTabla(ambito, 'rrhh_incapacidades', COL_INCAPACIDADES).eq('estado', 'reportada'), alcance, 'employee_id')
      const { data, error } = await q
      if (error) throw new Error(error.message)
      return (data ?? []) as FilasPorResolver['incapacidades'][number][]
    }),
    leer(leeTramites, 'los trámites', async () => {
      const { data, error } = await clienteConAmbito(ambito).tabla('rrhh_tramites', COL_TRAMITES).eq('estado', 'pendiente')
      if (error) throw new Error(error.message)
      return ((data ?? []) as FilasPorResolver['tramites'][number][]).filter(t => alcanzaAEmpresa(ambito, t.empresa_id))
    }),
    // Lanza con un mensaje fijo si falla o llega al tope de filas: se registra y el resto cuenta igual.
    leer(leeGuiadas, 'los permisos guiados', () => leerFilasPorConfirmar(ctx.ambito, alcance)),
    // La etapa del jefe de los guiados (jefatura, o admin_rrhh sin jefe vigente): con su cadena de mando.
    leer(leeSolicitudes, 'la etapa del jefe de los permisos guiados', async () => [await leerFilasEtapaJefe(ctx)]),
    leer(leeCreditos, 'los días por compensación', async () => {
      const { data, error } = await aplicarAlcance(
        leerTabla(ambito, 'rrhh_creditos_vacaciones', COL_CREDITOS).eq('estado', 'pendiente'), alcance, 'employee_id')
      if (error) throw new Error(error.message)
      return (data ?? []) as FilaCreditoPorResolver[]
    }),
  ])
  const jefe = etapaJefe[0] ?? { filas: [], mandos: new Map(), incompleto: false }
  // Las que no se pudieron comprobar no cuentan; las demás sí.
  if (jefe.incompleto) registrar('no se pudo comprobar la cadena de mando de algunas solicitudes guiadas')
  if (solicitudes.length === 0 && incapacidades.length === 0 && tramites.length === 0 && guiadas.length === 0
    && jefe.filas.length === 0 && creditos.length === 0) {
    return { items: [], errores }
  }

  // Sin padrón no hay con qué filtrar por empresa: no se cuenta nada antes que contar de más.
  const nombres = await leerPadronVisible(ambito, alcance).catch((e: unknown) => {
    registrar(`no se pudo leer el padrón visible: ${mensajeDe(e)}`)
    return null
  })
  if (nombres === null) return { items: [], errores }

  const porConfirmarRrhh = porConfirmar({
    // Una fila puede llegar por las dos lecturas: `porConfirmar` la deja una sola vez por id.
    filas: [...jefe.filas, ...guiadas],
    actor: { email, role: perms.role, canApprove: perms.canApprove },
    alcance,
    nombres,
    mandos: jefe.mandos,
  }).map(comoPorResolver)
  const items = [
    ...pendientesPorResolver({
      solicitudes, incapacidades, tramites, creditos,
      actor: { email, employeeId: miEmployeeId, perms },
      alcance,
      nombres,
    }),
    ...porConfirmarRrhh,
  ].sort((a, b) => a.creada.localeCompare(b.creada))
  return { items, errores }
}

/**
 * Lo que pidió la persona, con su estado (10 por clase). `miEmployeeId` es el de la SESIÓN: con otro
 * id esto lista lo ajeno.
 */
export async function getLoMio(ctx: ContextoRrhh, miEmployeeId: string): Promise<ItemPropio[]> {
  const { alcance, ambito } = ctx
  const [solicitudes, incapacidades, tramites] = await Promise.all([
    getSolicitudes(ambito, alcance, { employeeId: miEmployeeId }),
    getIncapacidadesDe(ambito, alcance, miEmployeeId),
    getMisTramites(ambito, miEmployeeId),
  ])
  return loMio({ solicitudes, incapacidades, tramites }, 10)
}

/**
 * El número de la campana: lo que hay por resolver más las encuestas Pulse abiertas sin responder.
 * Nunca lanza: lo que falla cuenta 0 y se registra.
 */
export async function contarPendientesDe(
  ctx: ContextoRrhh,
  miEmployeeId: string | null,
  hoy: string,
): Promise<number> {
  const [porResolver, pulse] = await Promise.all([
    getPorResolver(ctx, miEmployeeId).then(r => r.items.length, (e: unknown) => {
      console.error(`[pendientes] no se pudo contar lo por resolver: ${mensajeDe(e)}`)
      return 0
    }),
    miEmployeeId === null
      ? Promise.resolve(0)
      : getRondasPendientes(ctx.ambito, miEmployeeId, hoy).then(r => r.length, (e: unknown) => {
        console.error(`[pendientes] Pulse: no se pudieron leer las encuestas pendientes: ${mensajeDe(e)}`)
        return 0
      }),
  ])
  return porResolver + pulse
}
