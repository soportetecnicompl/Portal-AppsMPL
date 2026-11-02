import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { alcanzaA, aplicarAlcance, type Alcance } from './alcance'
import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { resumirFeriados, type FilaFeriado } from './habiles'
import { velarAjenas } from './calendario'
import type { EstadoSolicitud } from './estados-solicitud'

/** Fila de rrhh_solicitudes. Nada de compensación: el valor en lempiras es de la planilla. */
export interface Solicitud {
  id: string
  employee_id: string
  tipo: string
  estado: EstadoSolicitud
  desde: string
  hasta: string
  dias_habiles: number
  motivo: string
  solicitante_email: string
  aprobador_email: string
  resolucion: string
  resuelto_el: string | null
  /** Rastro de una modificación posterior. Los tres van juntos o ninguno (CHECK en la base). */
  modificado_por_email: string
  modificado_en: string | null
  motivo_modificacion: string
  /**
   * Por qué se autorizó pedir con menos anticipación que la mínima. Vacío = cumplió la política.
   * Viaja hasta la bandeja a propósito: quien aprueba tiene que verlo MIENTRAS decide, no después
   * y en otra pantalla.
   */
  excepcion_anticipacion: string
  /**
   * 1 = una etapa (todo lo cargado antes de los permisos guiados), 2 = permisos guiados por etapas.
   * Opcional en el tipo porque solo lo lee `getSolicitud`: la vía de siempre solo acepta flujo 1.
   */
  flujo?: 1 | 2
  /**
   * La empresa de la solicitud. Opcional en el tipo porque solo lo lee `getSolicitud`, para las
   * acciones que escriben filas DERIVADAS de ella (las ausencias de una aprobación): esas llevan la
   * empresa de la solicitud, no la activa — que en el consolidado ni existe.
   */
  empresa_id?: string
  /** Los permisos guiados por horas (diligencia, salida): la franja del día. */
  hora_desde?: string | null
  hora_hasta?: string | null
  /** Con/sin sueldo: lo propone el jefe y lo confirma RRHH (nunca el colaborador). */
  sueldo_propuesto?: 'con_sueldo' | 'sin_sueldo' | null
  sueldo_confirmado?: 'con_sueldo' | 'sin_sueldo' | null
  /** Quién resolvió la etapa del jefe de un permiso guiado. */
  jefe_aprobo_email?: string | null
  /** A dónde va una salida por trabajo. Se ve en el historial y la bandeja; nunca en avisos. */
  destino?: string | null
  created_at: string
}

/** Solicitud con el nombre de la persona, para la bandeja. */
export interface SolicitudConPersona extends Solicitud {
  colaborador: string
  sede: string
}

/** Fila de rrhh_ausencias. Es el contrato con la planilla del Incremento 5. */
export interface Ausencia {
  id: string
  employee_id: string
  fecha: string
  tipo: string
  origen: string
  solicitud_id: string | null
  periodo_id: string | null
}

interface EmpleadoDeAusencia {
  first_name: string
  last_name: string
  sede: string
  dept: string
  departamento_id: string | null
}

/**
 * Ausencia con lo que el calendario necesita para agrupar.
 *
 * Es asignable a `AusenciaCalendario` de lib/rrhh/calendario.ts, que declara el subconjunto
 * estructural que consumen las funciones puras: acá viven los ids y allá la aritmética.
 */
export interface AusenciaConPersona extends Ausencia {
  colaborador: string
  sede: string
  departamento: string
  departamentoId: string | null
}

const COL_SOLICITUD =
  'id,employee_id,tipo,estado,desde,hasta,dias_habiles,motivo,solicitante_email,' +
  'aprobador_email,resolucion,resuelto_el,' +
  'modificado_por_email,modificado_en,motivo_modificacion,excepcion_anticipacion,flujo,empresa_id,created_at'

const COL_AUSENCIA = 'id,employee_id,fecha,tipo,origen,solicitud_id,periodo_id'

/**
 * Techo de filas del calendario, para FALLAR FUERTE en vez de truncar.
 *
 * Un rango que devolviera más ausencias de las que caben mostraría un calendario incompleto que se
 * lee igual que uno completo: días sin nadie fuera. Con 45 personas un mes son decenas de filas y
 * un año son cientos, así que este techo es inalcanzable en la práctica; existe para que el día
 * que alguien pida un rango absurdo lo sepa, en vez de aprobar sobre datos recortados.
 */
const LIMITE_AUSENCIAS = 5000

/**
 * Los feriados cargados: las fechas para contar, y los años que tienen MÓVILES para avisar.
 *
 * Se devuelven los años con móviles y no los años con algún feriado, y no da lo mismo: los fijos se
 * siembran de corrido para varios años, así que un año a medias —fijos sí, móviles no— parecería
 * cargado y el conteo de días hábiles saldría de más sin que nadie lo note. El criterio y sus
 * límites están en `resumirFeriados`.
 */
export async function getFeriados(): Promise<{ fechas: Set<string>; aniosConMoviles: Set<number> }> {
  const { data, error } = await getSupabase().from('rrhh_feriados').select('fecha,tipo')
  if (error) throw new Error(`No se pudieron leer los feriados: ${error.message}`)

  return resumirFeriados((data ?? []) as unknown as FilaFeriado[])
}

/**
 * La bandeja: las solicitudes del alcance de quien consulta.
 *
 * Una jefatura ve las de su equipo, RRHH todas, un colaborador solo las suyas. El mismo par de
 * parámetros que el resto del módulo — solo que acá no hay compensación, así que solo alcance.
 */
export async function getSolicitudes(
  ambito: Ambito,
  alcance: Alcance,
  filtros: { estado?: EstadoSolicitud; employeeId?: string } = {},
): Promise<SolicitudConPersona[]> {
  // Dos filtros encadenados, y ninguno reemplaza al otro: el ámbito recorta de qué EMPRESAS, el
  // alcance de qué PERSONAS. Una jefatura de AISA ve su equipo ∩ AISA.
  let q = clienteConAmbito(ambito).tabla(
    'rrhh_solicitudes',
    'id,employee_id,tipo,estado,desde,hasta,dias_habiles,motivo,solicitante_email,' +
      'aprobador_email,resolucion,resuelto_el,created_at,' +
      'flujo,hora_desde,hora_hasta,sueldo_propuesto,sueldo_confirmado,jefe_aprobo_email,destino,' +
      'empleado:employees(first_name,last_name,sede)',
  )
  if (filtros.estado) q = q.eq('estado', filtros.estado)
  if (filtros.employeeId) q = q.eq('employee_id', filtros.employeeId)
  q = aplicarAlcance(q, alcance, 'employee_id')

  const { data, error } = await q.order('created_at', { ascending: false })
  if (error) throw new Error(`No se pudieron leer las solicitudes: ${error.message}`)

  type Fila = Solicitud & { empleado: { first_name: string; last_name: string; sede: string } | null }
  return ((data ?? []) as unknown as Fila[]).map(f => ({
    ...f,
    colaborador: f.empleado ? `${f.empleado.first_name} ${f.empleado.last_name}` : '—',
    sede: f.empleado?.sede ?? '',
  }))
}

export async function getSolicitud(ambito: Ambito, alcance: Alcance, id: string): Promise<Solicitud | null> {
  let q = clienteConAmbito(ambito).tabla('rrhh_solicitudes', COL_SOLICITUD).eq('id', id)
  q = aplicarAlcance(q, alcance, 'employee_id')

  const { data, error } = await q.maybeSingle()
  if (error) throw new Error(`No se pudo leer la solicitud: ${error.message}`)
  return (data as unknown as Solicitud) ?? null
}

/**
 * Las ausencias de una persona, que es lo que el motor de saldo consume.
 *
 * `periodo_id` viene nulo para las vacaciones y eso es deliberado: el motor lo atribuye FIFO al
 * leer. Es la misma decisión que el saldo derivado — no guardar una atribución que después pueda
 * quedar desincronizada de los hechos si alguien corrige una ausencia.
 */
export async function getAusencias(
  ambito: Ambito,
  alcance: Alcance,
  employeeId: string,
  filtros: { desde?: string; hasta?: string; tipo?: string } = {},
): Promise<Ausencia[]> {
  if (!alcanzaA(alcance, employeeId)) return []

  let q = clienteConAmbito(ambito).tabla('rrhh_ausencias', COL_AUSENCIA).eq('employee_id', employeeId)
  if (filtros.tipo) q = q.eq('tipo', filtros.tipo)
  if (filtros.desde) q = q.not('fecha', 'lt', filtros.desde)
  if (filtros.hasta) q = q.not('fecha', 'gt', filtros.hasta)
  q = aplicarAlcance(q, alcance, 'employee_id')

  const { data, error } = await q.order('fecha', { ascending: false })
  if (error) throw new Error(`No se pudieron leer las ausencias: ${error.message}`)
  return (data ?? []) as unknown as Ausencia[]
}

/**
 * Las ausencias de TODO el alcance en un rango, para el calendario.
 *
 * Es la consulta que aprovecha el índice por fecha: no filtra por persona, así que responde
 * "quién está fuera esta semana" sin recorrer el padrón.
 */
export async function getAusenciasDelRango(
  ambito: Ambito,
  alcance: Alcance,
  desde: string,
  hasta: string,
): Promise<AusenciaConPersona[]> {
  let q = clienteConAmbito(ambito)
    .tabla(
      'rrhh_ausencias',
      'id,employee_id,fecha,tipo,origen,solicitud_id,periodo_id,' +
        'empleado:employees(first_name,last_name,sede,dept,departamento_id)',
    )
    .not('fecha', 'lt', desde)
    .not('fecha', 'gt', hasta)
  q = aplicarAlcance(q, alcance, 'employee_id')

  const { data, error } = await q.order('fecha').limit(LIMITE_AUSENCIAS)
  if (error) throw new Error(`No se pudo leer el calendario de ausencias: ${error.message}`)

  const filas = (data ?? []) as unknown[]
  if (filas.length >= LIMITE_AUSENCIAS) {
    throw new Error(
      `El rango ${desde} a ${hasta} devuelve ${LIMITE_AUSENCIAS} ausencias o más y el calendario ` +
      'quedaría incompleto sin decirlo. Acotá el rango.',
    )
  }

  type Fila = Ausencia & { empleado: EmpleadoDeAusencia | null }
  return (filas as Fila[]).map(f => ({
    ...f,
    colaborador: f.empleado ? `${f.empleado.first_name} ${f.empleado.last_name}` : '—',
    sede: f.empleado?.sede ?? '',
    // `dept` es la etiqueta y `departamento_id` la identidad. El calendario agrupa por el id
    // porque dos departamentos homónimos en sedes distintas son equipos distintos, y junta bajo
    // el nombre solo cuando no hay id — que es lo que queda de la transición de IT Manager.
    departamento: f.empleado?.dept ?? '',
    departamentoId: f.empleado?.departamento_id ?? null,
  }))
}

/**
 * El calendario que ve un COLABORADOR: su departamento, con el motivo velado.
 *
 * ── El problema ──
 * El alcance de un colaborador es 'propio', así que `getAusenciasDelRango` le devolvía sus propios
 * días y nada más. La pantalla que existe para saber quién está fuera le mostraba un mes casi
 * vacío, y elegir fechas sin ver al resto del equipo es justamente lo que produce tres vacaciones
 * simultáneas en un equipo de cuatro.
 *
 * ── Por qué el departamento y no toda la empresa ──
 * Con quien hay que coordinarse es con quien cubre el mismo trabajo. Abrir las 45 personas no
 * agrega información útil y multiplica lo que se expone. El departamento es el mismo criterio con
 * el que `resumirSolapamiento` ya mide la coincidencia al aprobar.
 *
 * ── Por qué se vela el motivo ──
 * Ver el DÍA basta para coordinarse; ver el MOTIVO no hace falta y dos de los seis tipos son
 * información sensible ('incapacidad', 'falta_injustificada'). Se vela ACÁ, en el servidor, antes
 * de que el tipo real llegue al HTML — velar en el componente lo dejaría a la vista en el código
 * fuente de la página.
 *
 * ── Qué NO hace ──
 * No amplía el alcance de ninguna otra lectura. Devuelve fecha, nombre, sede y departamento: ni
 * la solicitud, ni el período, ni las notas, ni el id de la ausencia ajena. Todo lo demás del
 * módulo sigue pasando por `aplicarAlcance`.
 */
export async function getAusenciasDelDepartamento(
  ambito: Ambito,
  employeeId: string,
  desde: string,
  hasta: string,
): Promise<AusenciaConPersona[]> {
  const db = clienteConAmbito(ambito)

  // Quiénes son sus compañeros. Se resuelve en una consulta aparte, y no con un filtro sobre el
  // recurso embebido, para que el conjunto de personas sea EXPLÍCITO y auditable: lo que entra al
  // `.in()` de abajo es exactamente esta lista y nada más.
  const { data: yo, error: errorYo } = await db.tabla('employees', 'id,departamento_id')
    .eq('id', employeeId)
    .maybeSingle()
  if (errorYo) throw new Error(`No se pudo resolver tu departamento: ${errorYo.message}`)

  const departamentoId = (yo as { departamento_id: string | null } | null)?.departamento_id ?? null

  // Sin departamento no hay equipo con quien coordinarse, y agrupar por "los que tampoco tienen"
  // sería juntar gente que no se conoce. Queda solo, que es lo mismo que veía antes — pero por una
  // razón que la pantalla puede explicar.
  let ids = [employeeId]
  if (departamentoId) {
    const { data: pares, error: errorPares } = await db.tabla('employees', 'id')
      .eq('departamento_id', departamentoId)
      .eq('status', 'active')
      .limit(LIMITE_AUSENCIAS)
    if (errorPares) throw new Error(`No se pudo leer tu departamento: ${errorPares.message}`)
    ids = [...new Set([employeeId, ...((pares ?? []) as { id: string }[]).map(p => p.id)])]
  }

  const { data, error } = await db
    .tabla(
      'rrhh_ausencias',
      'employee_id,fecha,tipo,' +
        'empleado:employees(first_name,last_name,sede,dept,departamento_id)',
    )
    .not('fecha', 'lt', desde)
    .not('fecha', 'gt', hasta)
    .in('employee_id', ids)
    .order('fecha')
    .limit(LIMITE_AUSENCIAS)
  if (error) throw new Error(`No se pudo leer el calendario de ausencias: ${error.message}`)

  const filas = (data ?? []) as unknown[]
  if (filas.length >= LIMITE_AUSENCIAS) {
    throw new Error(
      `El rango ${desde} a ${hasta} devuelve ${LIMITE_AUSENCIAS} ausencias o más y el calendario ` +
      'quedaría incompleto sin decirlo. Acotá el rango.',
    )
  }

  type Fila = Pick<Ausencia, 'employee_id' | 'fecha' | 'tipo'> & {
    empleado: EmpleadoDeAusencia | null
  }
  const ausencias = (filas as Fila[]).map(f => ({
    // Los campos que esta vista no necesita se rellenan vacíos en vez de leerse: el id de una
    // ausencia ajena no tiene por qué viajar, y `solicitud_id` sería un hilo para pedir la
    // solicitud —con su motivo escrito a mano— por otra vía.
    id: '',
    origen: '',
    solicitud_id: null,
    periodo_id: null,
    ...f,
    colaborador: f.empleado ? `${f.empleado.first_name} ${f.empleado.last_name}` : '—',
    sede: f.empleado?.sede ?? '',
    departamento: f.empleado?.dept ?? '',
    departamentoId: f.empleado?.departamento_id ?? null,
  }))

  return velarAjenas(ausencias, employeeId)
}
