import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { licAnnualCost } from '@/lib/it-manager/types'
import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { getUltimasSolicitudesPorTarea, type UltimaSolicitud } from '@/lib/firma/server'
import { alcanzaA, aplicarAlcance, type Alcance } from './alcance'
import {
  avance, bloqueos, diasHastaObjetivo, estadoDerivado, faltanPorCarril, montoBloqueado, puedeCerrar, resolverTareas,
  type Avance, type Bloqueo, type Carril, type ClaseTarea, type Decision, type EstadoContrato, type EstadoProceso,
  type EstadoTarea, type EstadoTicket, type Realidad, type TareaProceso, type TareaResuelta,
} from './procesos'

/**
 * Lecturas de los procesos de onboarding y offboarding.
 *
 * El cálculo NO vive acá: vive en `lib/rrhh/procesos.ts`, que es puro y está probado. Este archivo
 * trae los datos y llama al motor.
 *
 * ── La regla del directorio, también sobre tablas ajenas ──
 * `getRealidad` lee `assets` y `license_assignments`, que son de IT Manager, y aun así enumera
 * columnas: la prohibición de `select('*')` es del directorio, no de la tabla. Es lo que impide que
 * una columna sensible futura de `assets` viaje sin que nadie lo haya decidido.
 */

export interface Proceso {
  id: string
  /**
   * La empresa del proceso (NOT NULL desde `20261130000000`). Las escrituras de sus tareas la usan,
   * y es la que ya trae el proceso que `iniciarProceso` reencuentra.
   */
  empresa_id: string
  employee_id: string
  tipo: 'onboarding' | 'offboarding'
  estado: EstadoProceso
  fecha_objetivo: string | null
  iniciado_por_email: string
  cerrado_el: string | null
  notas: string
  created_at: string
}

/** Una tarea del proceso, con el número del ticket para poder enlazarlo. */
export interface TareaConTicket extends TareaProceso {
  ticket_numero: number | null
  ticket_type: string
  /** Lo que IT anotó al completar una tarea de ticket (correo creado, accesos). '' si nada. */
  valor: string
}

export interface ProcesoEnLista extends Proceso {
  colaborador: string
  sede: string
  /** Derivado del motor, no de la columna `estado`. Ver `estadoDerivado`. */
  estadoReal: EstadoProceso
  avance: Avance
  /** Tareas obligatorias sin completar, por carril: qué falta y de quién. */
  faltan: { rrhh: number; it: number }
  bloqueos: Bloqueo[]
  montoBloqueado: number
  diasRestantes: number | null
}

export interface ProcesoDetalle extends ProcesoEnLista {
  tareas: TareaResuelta[]
  realidad: Realidad
  /** La solicitud de firma más reciente de cada tarea de firma (clave: id de la tarea). */
  solicitudesFirma: Record<string, UltimaSolicitud>
  cierre: Decision
  /**
   * La empresa de este proceso, para el renglón de bitácora de `cerrarProceso`.
   *
   * Sale de la columna `empresa_id` de `rrhh_procesos`, que es la de la fila afectada y no la del
   * ámbito activo de quien cierra. Ver el docstring de `logActivity` en lib/it-manager/actions.ts.
   * Antes se derivaba del join con el empleado; desde C-B3 la fuente es la propia columna, para que
   * no haya dos fuentes del mismo dato.
   */
  empresaId: string
}

const COL_PROCESO =
  'id,empresa_id,employee_id,tipo,estado,fecha_objetivo,iniciado_por_email,cerrado_el,notas,created_at'

const COL_TAREA =
  'id,carril,clase,clave,titulo,orden,obligatoria,bloquea_cierre,completada,completada_el,' +
  'completada_por_email,ticket_id,ticket_type,tipo_documento,dato_requerido,plantilla_firma_id,plantilla_firma_nombre,valor,' +
  'plantilla_firma_tipo,plantilla_firma_codigo'

/** Una fila de la plantilla, para copiarla al iniciar un proceso. */
export interface FilaPlantilla {
  carril: Carril
  clase: ClaseTarea
  clave: string
  titulo: string
  orden: number
  obligatoria: boolean
  bloquea_cierre: boolean
  ticket_type: string
  /** Qué documento pide la tarea de subida o de firma; null en las demás. */
  tipo_documento: string | null
  /** Qué número de afiliación exige la subida ('num_ihss' | 'num_rap'); '' si ninguno. */
  dato_requerido?: string
  /** La plantilla PDF que pide una tarea de firma; null en las demás. */
  plantilla_firma_id: string | null
  /** El nombre del documento de firma: lo que manda; el id queda como legado. */
  plantilla_firma_nombre: string | null
  /** 'pdf' o 'texto'; null en las filas anteriores (se tratan como pdf). */
  plantilla_firma_tipo: string | null
  /** El código libre_* del documento de texto; null si es PDF. */
  plantilla_firma_codigo: string | null
}

export async function getPlantilla(tipo: Proceso['tipo']): Promise<FilaPlantilla[]> {
  const { data, error } = await getSupabase()
    .from('rrhh_plantilla_tareas')
    .select('carril,clase,clave,titulo,orden,obligatoria,bloquea_cierre,ticket_type,tipo_documento,dato_requerido,plantilla_firma_id,plantilla_firma_nombre,plantilla_firma_tipo,plantilla_firma_codigo')
    .eq('tipo_proceso', tipo)
    .eq('activo', true)
    .order('orden')

  if (error) throw new Error(`No se pudo leer la plantilla de tareas: ${error.message}`)
  return (data ?? []) as unknown as FilaPlantilla[]
}

/** Los campos de la ficha que `expediente_completo` exige no vacíos. */
const CAMPOS_FICHA_REQUERIDA = [
  'identidad', 'rtn', 'banco', 'cuenta_bancaria', 'contacto_emergencia_nombre', 'contacto_emergencia_telefono',
] as const
type CampoFicha = (typeof CAMPOS_FICHA_REQUERIDA)[number]
const COL_FICHA_REQUERIDA = CAMPOS_FICHA_REQUERIDA.join(',')

/** Un campo cuenta como lleno solo si es texto no vacío después de recortar espacios. */
function fichaCompleta(fila: Partial<Record<CampoFicha, unknown>> | null): boolean {
  if (!fila) return false
  return CAMPOS_FICHA_REQUERIDA.every(c => typeof fila[c] === 'string' && fila[c].trim() !== '')
}

/**
 * Lo que el inventario dice de una persona. Es la consulta que sostiene el bloqueo.
 *
 * ── La condición del equipo, y por qué excluye los retirados ──
 * `assigned_to_id = persona AND status <> 'retired'`. Un equipo extraviado o robado se retira del
 * inventario con su motivo y deja de ser un pendiente: **deja de bloquear porque dejó de existir,
 * no porque alguien apretó un botón**. Esa es la única salida al caso del equipo que no va a
 * volver, y queda registrada en IT Manager con nombre y fecha.
 *
 * IT Manager no limpia `assigned_to_id` al retirar un activo, así que un equipo retirado puede
 * seguir apuntando a la persona. El filtro por `status` lo tolera a propósito: es data
 * desordenada, no un pendiente.
 */
export async function getRealidad(ambito: Ambito, employeeId: string): Promise<Realidad> {
  return (await leerRealidad(ambito, employeeId)).realidad
}

/**
 * El estado del contrato vigente de la persona: sin contrato vigente, vigente sin documento, con
 * documento enviado (sin firmar) o firmado. Se deriva de lo que hay en la base, no de una marca manual.
 */
async function leerEstadoContrato(db: ReturnType<typeof clienteConAmbito>, employeeId: string): Promise<EstadoContrato> {
  const contratos = await db.tabla('rrhh_contratos', 'id,vigente')
    .eq('employee_id', employeeId)
    .eq('vigente', true)
  if (contratos.error) throw new Error(`No se pudo leer el contrato de la persona: ${contratos.error.message}`)
  const vigente = ((contratos.data ?? []) as unknown as { id: string; vigente: boolean }[]).find(c => c.vigente)
  if (!vigente) return 'sin_contrato'

  const documento = await db.tabla('rrhh_contratos_documento', 'estado')
    .eq('contrato_id', vigente.id)
    .maybeSingle()
  if (documento.error) throw new Error(`No se pudo leer el documento del contrato: ${documento.error.message}`)
  const estado = (documento.data as { estado: string } | null)?.estado
  if (estado === undefined) return 'sin_documento'
  return estado === 'firmado' ? 'firmado' : 'sin_firmar'
}

/**
 * `getRealidad` más las solicitudes de firma más recientes, que la pantalla del proceso necesita para
 * mostrar el estado de cada tarea de firma. Salen de la MISMA lectura que `tareasFirmadas`: dos
 * lecturas podrían discrepar.
 */
async function leerRealidad(
  ambito: Ambito,
  employeeId: string,
): Promise<{ realidad: Realidad; solicitudesFirma: Record<string, UltimaSolicitud> }> {
  const db = clienteConAmbito(ambito)

  const [equipos, licencias, documentos, solicitudesFirma, persona, ficha] = await Promise.all([
    db.tabla('assets', 'id,type,brand,model,serie,purchase_price')
      .eq('assigned_to_id', employeeId)
      .neq('status', 'retired'),
    db.tabla('license_assignments', 'license_id,licencia:licenses(id,name,cost_per_unit,billing_cycle)')
      .eq('employee_id', employeeId),
    // Los documentos que cumplen una tarea de subida. `rrhh_documentos` no se borra de forma lógica
    // (el borrado es físico), así que "con documento" es "existe una fila". Se acota por persona y no
    // por los ids de las tareas del proceso porque las tareas se leen en paralelo y no se conocen acá;
    // el motor busca por id de tarea, así que un id de otro proceso de la misma persona no estorba.
    db.tabla('rrhh_documentos', 'proceso_tarea_id')
      .eq('employee_id', employeeId)
      .not('proceso_tarea_id', 'is', null),
    // Lanza si la base falla (mismo criterio que las demás): una tarea de firma no figura pendiente por un error de red.
    getUltimasSolicitudesPorTarea(ambito, employeeId),
    // La persona, por el ámbito: `rrhh_expediente` no tiene `empresa_id`, así que es esta lectura la
    // que impide mirar la ficha de alguien de otra empresa. Fuera del ámbito, la ficha no cuenta.
    db.tabla('employees', 'id').eq('id', employeeId).maybeSingle(),
    // Solo las seis columnas que decide `expediente_completo` (nunca `*`): los valores no salen de acá,
    // solo el booleano.
    getSupabase()
      .from('rrhh_expediente')
      .select(COL_FICHA_REQUERIDA)
      .eq('employee_id', employeeId)
      .maybeSingle(),
  ])

  // Un fallo de estas consultas NO puede devolver una realidad vacía: "sin equipos asignados" es
  // exactamente lo que desbloquea una baja, así que un error de red se leería como "ya devolvió
  // todo". Es el mismo motivo por el que el padrón lanza en vez de devolver lista vacía.
  if (equipos.error) throw new Error(`No se pudo leer el inventario de equipos: ${equipos.error.message}`)
  if (licencias.error) throw new Error(`No se pudieron leer las licencias asignadas: ${licencias.error.message}`)
  // Mismo criterio: sin leer los documentos, una tarea de subida figuraría pendiente por un error de red.
  if (documentos.error) throw new Error(`No se pudieron leer los documentos del proceso: ${documentos.error.message}`)
  // Y sin leer la ficha, `expediente_completo` figuraría «faltan datos» por un error de red.
  if (persona.error) throw new Error(`No se pudo leer a la persona del proceso: ${persona.error.message}`)
  if (ficha.error) throw new Error(`No se pudo leer la ficha del colaborador: ${ficha.error.message}`)

  // El contrato vigente de la persona y el estado de su documento. Dos lecturas en serie: la segunda
  // solo corre si hay contrato, y ninguna si la persona está fuera del ámbito (`persona.data` nulo).
  // Lanzan si la base falla: un error de red no puede leerse como "sin contrato".
  const contrato = persona.data === null ? 'sin_contrato' : await leerEstadoContrato(db, employeeId)

  type FilaAsset = {
    id: string; type: string; brand: string; model: string | null
    serie: string | null; purchase_price: number | null
  }
  type FilaAsignacion = {
    license_id: string
    licencia: { id: string; name: string; cost_per_unit: number; billing_cycle: string } | null
  }

  const realidad: Realidad = {
    equipos: ((equipos.data ?? []) as unknown as FilaAsset[]).map(a => ({
      id: a.id,
      descripcion: `${a.brand} ${a.model ?? ''}`.trim() || a.type,
      serie: a.serie ?? '',
      valor_compra: a.purchase_price === null ? null : Number(a.purchase_price),
    })),
    licencias: ((licencias.data ?? []) as unknown as FilaAsignacion[])
      .filter(l => l.licencia !== null)
      .map(l => ({
        id: l.licencia!.id,
        nombre: l.licencia!.name,
        // Se reutiliza `licAnnualCost` de IT Manager en vez de repetir la regla mensual→anual:
        // dos versiones de ese cálculo terminarían dando cifras distintas en dos pantallas.
        costo_anual: licAnnualCost({
          cost_per_unit: Number(l.licencia!.cost_per_unit),
          billing_cycle: l.licencia!.billing_cycle as 'monthly' | 'annual',
        }),
      })),
    tareasConDocumento: [
      ...new Set(
        ((documentos.data ?? []) as unknown as { proceso_tarea_id: string }[]).map(d => d.proceso_tarea_id),
      ),
    ],
    // Una tarea de firma está hecha si su solicitud MÁS RECIENTE está firmada. Vencida o anulada como
    // última la deja pendiente: no está en la lista y el motor la trata como pendiente.
    tareasFirmadas: Object.entries(solicitudesFirma)
      .filter(([, s]) => s.estado === 'firmada')
      .map(([tarea]) => tarea),
    expedienteCompleto: persona.data !== null && fichaCompleta(ficha.data as Partial<Record<CampoFicha, unknown>> | null),
    contrato,
  }
  return { realidad, solicitudesFirma }
}

/**
 * Las tareas de un proceso, con el estado REAL del ticket traído por el join.
 *
 * Las tareas llevan `empresa_id` propio (no un filtro por el id ya filtrado del proceso): una tarea
 * de otra empresa no sale de la base aunque se conozca el `proceso_id`.
 */
export async function getTareas(ambito: Ambito, procesoId: string): Promise<TareaConTicket[]> {
  const { data, error } = await clienteConAmbito(ambito)
    // El estado del ticket viene del join y NO se guarda en la tarea. Por eso reabrir un ticket
    // reabre la tarea sola: no hay copia que actualizar.
    .tabla('rrhh_proceso_tareas', `${COL_TAREA},ticket:tickets(status,number)`)
    .eq('proceso_id', procesoId)
    .order('orden')

  if (error) throw new Error(`No se pudieron leer las tareas del proceso: ${error.message}`)

  // La columna es `tipo_documento`; el motor la llama `tipoDocumento`. Se renombra acá, en el borde.
  type Fila = Omit<TareaProceso, 'tipoDocumento'> & {
    ticket_type: string
    valor?: string | null
    tipo_documento: string | null
    ticket: { status: string; number: number } | null
  }
  return ((data ?? []) as unknown as Fila[]).map(t => ({
    ...t,
    tipoDocumento: t.tipo_documento ?? '',
    ticket_estado: (t.ticket?.status as EstadoTicket | undefined) ?? null,
    ticket_numero: t.ticket?.number ?? null,
    valor: t.valor ?? '',
  }))
}

function armar(
  proceso: Proceso,
  colaborador: string,
  sede: string,
  tareas: readonly TareaConTicket[],
  realidad: Realidad,
  hoy: string,
): ProcesoEnLista & { tareas: TareaResuelta[] } {
  const resueltas = resolverTareas(tareas, realidad)
  const bl = bloqueos(tareas, realidad)
  return {
    ...proceso,
    colaborador,
    sede,
    // El estado que la pantalla muestra se DERIVA. La columna `estado` existe para que el
    // Incremento 5 pueda preguntarle a la base, pero acá manda el motor: si alguien reasignó una
    // licencia después de cerrar, el proceso se ve bloqueado otra vez, que es la verdad.
    estadoReal: proceso.estado === 'cancelado' ? 'cancelado' : estadoDerivado(resueltas, bl),
    avance: avance(resueltas),
    faltan: faltanPorCarril(resueltas),
    bloqueos: bl,
    montoBloqueado: montoBloqueado(bl),
    diasRestantes: diasHastaObjetivo(proceso.fecha_objetivo, hoy),
    tareas: resueltas,
  }
}

/**
 * Los procesos del alcance de quien consulta.
 *
 * El ÁMBITO recorta de qué EMPRESAS son las filas (`clienteConAmbito`) y el ALCANCE de qué PERSONAS.
 *
 * Trae las tareas y la realidad de cada uno porque el semáforo de la lista es el mismo que el del
 * detalle: calcularlo distinto en las dos pantallas es como empiezan a discrepar. Con los procesos
 * abiertos de una empresa de 45 personas son unas pocas consultas; si algún día fueran cientos, el
 * lugar de la optimización es acá y no en el motor.
 */
export async function getProcesos(
  alcance: Alcance,
  ambito: Ambito,
  hoy: string,
  filtros: { abiertos?: boolean; employeeId?: string } = {},
): Promise<ProcesoEnLista[]> {
  let q = clienteConAmbito(ambito)
    .tabla('rrhh_procesos', `${COL_PROCESO},empleado:employees(first_name,last_name,sede)`)
  if (filtros.abiertos) q = q.in('estado', ['abierto', 'bloqueado'])
  if (filtros.employeeId) q = q.eq('employee_id', filtros.employeeId)
  q = aplicarAlcance(q, alcance, 'employee_id')

  const { data, error } = await q.order('created_at', { ascending: false })
  if (error) throw new Error(`No se pudieron leer los procesos: ${error.message}`)

  type Fila = Proceso & { empleado: { first_name: string; last_name: string; sede: string } | null }
  const filas = (data ?? []) as unknown as Fila[]

  const armados = await Promise.all(filas.map(async f => {
    const [tareas, realidad] = await Promise.all([getTareas(ambito, f.id), getRealidad(ambito, f.employee_id)])
    const { tareas: _resueltas, ...resto } = armar(
      f,
      f.empleado ? `${f.empleado.first_name} ${f.empleado.last_name}` : '—',
      f.empleado?.sede ?? '',
      tareas,
      realidad,
      hoy,
    )
    return resto
  }))

  // Los bloqueados primero: es lo que hay que resolver. Después por fecha objetivo, que es cuándo
  // deja de importar.
  return armados.sort((a, b) => {
    const pa = a.estadoReal === 'bloqueado' ? 0 : a.estadoReal === 'abierto' ? 1 : 2
    const pb = b.estadoReal === 'bloqueado' ? 0 : b.estadoReal === 'abierto' ? 1 : 2
    if (pa !== pb) return pa - pb
    return (a.fecha_objetivo ?? '9999').localeCompare(b.fecha_objetivo ?? '9999')
  })
}

/**
 * Un proceso con todo lo que el detalle necesita, o null si está fuera del alcance.
 *
 * `ambito` va SEGUNDO y no primero, al revés de la convención de `lib/rrhh/queries.ts`: los
 * llamadores de `lib/rrhh/procesos-actions.ts` ya invocaban `getProceso(alcance, id, hoy)` desde
 * antes del multiempresa, y ese orden literal (`getProceso(alcance,`) lo verifica
 * `procesos-actions.test.ts`. Agregar `ambito` DESPUÉS de `alcance` conserva ese texto en cada
 * llamador en vez de forzar un reordenamiento que no cambia ninguna garantía.
 */
export async function getProceso(
  alcance: Alcance,
  ambito: Ambito,
  id: string,
  hoy: string,
): Promise<ProcesoDetalle | null> {
  // La empresa del proceso viene en `COL_PROCESO`: es la del renglón de bitácora de `cerrarProceso`.
  // Ver `ProcesoDetalle.empresaId`.
  let q = clienteConAmbito(ambito)
    .tabla('rrhh_procesos', `${COL_PROCESO},empleado:employees(first_name,last_name,sede)`)
    .eq('id', id)
  // El alcance va en la MISMA consulta que el id: si el proceso existe pero es de alguien fuera
  // del alcance, la consulta devuelve cero filas y el dato nunca sale de la base.
  q = aplicarAlcance(q, alcance, 'employee_id')

  const { data, error } = await q.maybeSingle()
  if (error) throw new Error(`No se pudo leer el proceso: ${error.message}`)
  if (!data) return null

  type Fila = Proceso & {
    empleado: { first_name: string; last_name: string; sede: string } | null
  }
  const f = data as unknown as Fila

  const [tareas, { realidad, solicitudesFirma }] = await Promise.all([
    getTareas(ambito, f.id), leerRealidad(ambito, f.employee_id),
  ])
  const base = armar(
    f,
    f.empleado ? `${f.empleado.first_name} ${f.empleado.last_name}` : '—',
    f.empleado?.sede ?? '',
    tareas,
    realidad,
    hoy,
  )

  return {
    ...base,
    realidad,
    solicitudesFirma,
    cierre: puedeCerrar(base.tareas, base.bloqueos),
    empresaId: f.empresa_id,
  }
}

/**
 * El proceso abierto de una persona, si tiene. Lo usa la ficha y lo usa `iniciarProceso`.
 *
 * `ambito` va DESPUÉS de `alcance`, como en `getProceso`. Un proceso de otra empresa devuelve `null`.
 */
export async function getProcesoAbierto(
  alcance: Alcance,
  ambito: Ambito,
  employeeId: string,
  tipo: Proceso['tipo'],
): Promise<Proceso | null> {
  if (!alcanzaA(alcance, employeeId)) return null

  let q = clienteConAmbito(ambito)
    .tabla('rrhh_procesos', COL_PROCESO)
    .eq('employee_id', employeeId)
    .eq('tipo', tipo)
    .in('estado', ['abierto', 'bloqueado'])
  q = aplicarAlcance(q, alcance, 'employee_id')

  const { data, error } = await q.maybeSingle()
  if (error) throw new Error(`No se pudo leer el proceso abierto: ${error.message}`)
  return (data as unknown as Proceso) ?? null
}

/**
 * Los procesos abiertos, para el portal de IT.
 *
 * NO recibe alcance de RRHH: la usa IT Manager, que tiene sus propios permisos y ve el padrón
 * completo. Y devuelve **solo el carril de IT**: el avance del carril de RRHH —si el contrato está
 * firmado, si el alta en el IHSS salió— no es asunto de IT y no tiene por qué viajar hasta allá.
 * Es la misma disciplina del cortafuegos de compensación: lo que no se necesita, no se manda.
 */
export interface ProcesoParaIt {
  id: string
  employee_id: string
  tipo: Proceso['tipo']
  colaborador: string
  sede: string
  fecha_objetivo: string | null
  diasRestantes: number | null
  /** Solo el carril de IT. */
  pendientesIt: number
  totalIt: number
  /** Las tareas de IT que todavía no tienen ticket. */
  sinMaterializar: number
  /** Las tareas del carril de IT, para la tarjeta. */
  tareasIt: TareaItTarjeta[]
}

/**
 * Una tarea del carril de IT, tal como la dibuja la tarjeta de «Altas». Solo carril IT: nunca lleva
 * una tarea de RRHH. `valor` se muestra únicamente cuando la tarea está completada.
 */
export interface TareaItTarjeta {
  id: string
  clave: string
  titulo: string
  clase: 'ticket' | 'derivada'
  estado: EstadoTarea
  comprobacion: string
  ticket_numero: number | null
  valor: string
}

/**
 * `ambito` acota la consulta de `rrhh_procesos` (que lleva `empresa_id` NOT NULL desde
 * `20261130000000`) y también `getTareas` y `getRealidad` (equipos y licencias de IT Manager): esta
 * pantalla de IT ve los procesos abiertos de las empresas de su ámbito, no los de todo el grupo.
 */
export async function getProcesosAbiertosParaIt(ambito: Ambito, hoy: string): Promise<ProcesoParaIt[]> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_procesos', 'id,employee_id,tipo,fecha_objetivo,empleado:employees(first_name,last_name,sede)')
    .in('estado', ['abierto', 'bloqueado'])
    .order('fecha_objetivo')

  if (error) throw new Error(`No se pudieron leer los procesos en curso: ${error.message}`)

  type Fila = {
    id: string; employee_id: string; tipo: Proceso['tipo']; fecha_objetivo: string | null
    empleado: { first_name: string; last_name: string; sede: string } | null
  }

  return Promise.all(((data ?? []) as unknown as Fila[]).map(async f => {
    const [tareas, realidad] = await Promise.all([getTareas(ambito, f.id), getRealidad(ambito, f.employee_id)])
    const soloIt = resolverTareas(tareas, realidad).filter(t => t.carril === 'it')
    const porId = new Map(tareas.map(t => [t.id, t]))
    return {
      id: f.id,
      employee_id: f.employee_id,
      tipo: f.tipo,
      colaborador: f.empleado ? `${f.empleado.first_name} ${f.empleado.last_name}` : '—',
      sede: f.empleado?.sede ?? '',
      fecha_objetivo: f.fecha_objetivo,
      diasRestantes: diasHastaObjetivo(f.fecha_objetivo, hoy),
      pendientesIt: soloIt.filter(t => t.estado !== 'completada').length,
      totalIt: soloIt.length,
      sinMaterializar: soloIt.filter(t => t.clase === 'ticket' && t.ticket_id === null).length,
      tareasIt: soloIt
        .filter(t => t.clase === 'ticket' || t.clase === 'derivada')
        .map(t => ({
          id: t.id,
          clave: t.clave,
          titulo: t.titulo,
          clase: t.clase as 'ticket' | 'derivada',
          estado: t.estado,
          comprobacion: t.comprobacion,
          ticket_numero: porId.get(t.id)?.ticket_numero ?? null,
          // Lo anotado solo viaja cuando la tarea está hecha.
          valor: t.estado === 'completada' ? (porId.get(t.id)?.valor ?? '') : '',
        })),
    }
  }))
}
