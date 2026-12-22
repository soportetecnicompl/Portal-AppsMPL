/**
 * El motor de los procesos de onboarding y offboarding.
 *
 * ── La tesis de todo el incremento ──
 * **El avance no se declara: se deriva de donde haya realidad que consultar.**
 *
 * Un semáforo hecho de casillas miente en cuanto alguien marca una sin hacerla, y falla en
 * silencio — la pantalla se ve verde. Así que cada tarea declara CÓMO se comprueba:
 *
 *   derivada    → se consulta el inventario. No hay forma de marcarla a mano (lo impide un CHECK).
 *   ticket      → se deriva del ESTADO del ticket, no de una copia guardada de ese estado.
 *   subida      → se deriva de que exista al menos un documento ligado a la tarea.
 *   firma       → se deriva de que exista una solicitud de firma en estado `firmada`.
 *   declarativa → alguien la marca, y queda con su nombre y la fecha. Es el único caso en que se
 *                 confía en una casilla, y es porque no hay nada contra qué comprobarla.
 *
 * ── Módulo PURO ──
 * Sin Supabase y sin `new Date()`. El inventario entra como dato y la fecha de referencia por
 * parámetro, igual que en habiles.ts, saldo.ts y calendario.ts.
 */

export type Carril = 'rrhh' | 'it'
export type ClaseTarea = 'derivada' | 'ticket' | 'declarativa' | 'subida' | 'firma'

/** Los estados de `tickets` de IT Manager que este motor necesita distinguir. */
export type EstadoTicket = 'abierto' | 'en_progreso' | 'pendiente' | 'resuelto' | 'cancelado' | 'escalado'

/**
 * Las seis claves derivadas que el motor sabe comprobar.
 *
 * La lista NO es decorativa: `COMPROBACIONES` tiene una fila por cada una y el compilador exige
 * que estén todas. Una clave derivada que no esté acá se reporta como **no comprobable**, nunca
 * como cumplida — sembrar una plantilla con una clave inventada produce una tarea que no se puede
 * cerrar, y eso hay que verlo, no descubrirlo tres meses después.
 */
export const CLAVES_DERIVADAS = [
  'equipo_asignado', 'licencias_asignadas', 'equipos_devueltos', 'licencias_revocadas',
  // Del carril de RRHH: se comprueba contra la ficha, no contra el inventario de IT.
  'expediente_completo',
  // También del carril de RRHH: sale del contrato de la persona y de su solicitud de firma.
  'contrato_firmado',
] as const

export type ClaveDerivada = (typeof CLAVES_DERIVADAS)[number]

/**
 * Dónde va el contrato de la persona. Solo `'firmado'` cumple el paso; los otros tres dicen qué
 * falta: registrarlo, generar su documento o que la persona lo firme.
 */
export type EstadoContrato = 'sin_contrato' | 'sin_documento' | 'sin_firmar' | 'firmado'

// ── Lo que el inventario de IT Manager dice ──────────────────────────────────────

export interface EquipoAsignado {
  id: string
  /** "Dell Latitude 5420", para que la lista de pendientes se pueda leer. */
  descripcion: string
  serie: string
  /** Nulo cuando el activo no tiene precio de compra registrado. */
  valor_compra: number | null
}

export interface LicenciaAsignada {
  id: string
  nombre: string
  /** Costo ANUAL, que es la cifra que importa: es lo que se sigue pagando cada año. */
  costo_anual: number
}

/**
 * La realidad, tal como la devuelve el inventario.
 *
 * Los equipos que llegan acá son los que siguen asignados a la persona **y no están retirados**:
 * un equipo extraviado o robado se retira del inventario con su motivo (`assets.status =
 * 'retired'`) y deja de ser un pendiente. Es la salida honesta al caso del equipo que no va a
 * volver — deja de bloquear porque dejó de existir, no porque alguien apretó un botón. El filtro
 * lo aplica la consulta; acá solo llega el resultado.
 *
 * Los documentos y las firmas entran igual: como ids de tarea, ya resueltos por la consulta. El
 * motor no sabe qué es un archivo ni una solicitud de firma — solo si hay o no hay.
 */
export interface Realidad {
  equipos: readonly EquipoAsignado[]
  licencias: readonly LicenciaAsignada[]
  /** Ids de las tareas con al menos un documento ligado. Es la realidad de las de `subida`. */
  tareasConDocumento: readonly string[]
  /** Ids de las tareas cuya solicitud de firma está `firmada`. Es la realidad de las de `firma`. */
  tareasFirmadas: readonly string[]
  /**
   * La ficha tiene identidad, RTN, banco y cuenta, y contacto de emergencia (nombre y teléfono), todos
   * no vacíos. Es la realidad de `expediente_completo`, del carril de RRHH: el motor solo recibe el
   * booleano, nunca los valores, y `getProcesosAbiertosParaIt` no lo manda a IT.
   */
  expedienteCompleto: boolean
  /** Realidad de `contrato_firmado`, del carril de RRHH. Ver `EstadoContrato`. */
  contrato: EstadoContrato
}

// ── Las tareas ───────────────────────────────────────────────────────────────────

/** Una fila de `rrhh_proceso_tareas`, más el estado del ticket si lo tiene. */
export interface TareaProceso {
  id: string
  carril: Carril
  clase: ClaseTarea
  clave: string
  titulo: string
  orden: number
  obligatoria: boolean
  bloquea_cierre: boolean
  /** Solo significa algo en las declarativas. Ver `resolverTareas`. */
  completada: boolean
  completada_el: string | null
  completada_por_email: string
  ticket_id: string | null
  /** Qué documento pide la tarea (subida o firma). Cadena vacía en las demás clases. */
  tipoDocumento: string
  /** La plantilla PDF que pide una tarea de firma (null en las demás). El motor no la usa: la pantalla sí. */
  plantilla_firma_id?: string | null
  plantilla_firma_nombre?: string | null
  plantilla_firma_tipo?: string | null
  plantilla_firma_codigo?: string | null
  /** Qué número de afiliación exige una tarea de subida ('num_ihss' | 'num_rap'); '' u omitido si ninguno. */
  dato_requerido?: string
  /**
   * El estado REAL del ticket, traído por la consulta. No es una copia guardada: viene del join.
   *
   * Por eso una tarea de ticket no necesita que nadie escriba `completada` cuando IT lo resuelve —
   * y por eso si alguien REABRE el ticket, la tarea vuelve a estar pendiente sola. Guardar el
   * estado del ticket en la tarea sería la misma clase de contador denormalizado que el módulo
   * evita en el saldo de vacaciones: dos lugares diciendo lo mismo hasta el día que discrepan.
   */
  ticket_estado?: EstadoTicket | null
}

export type EstadoTarea = 'completada' | 'pendiente' | 'no_comprobable'

export interface TareaResuelta extends TareaProceso {
  estado: EstadoTarea
  /** Contra qué se resolvió, en palabras. Es lo que la pantalla muestra debajo del título. */
  comprobacion: string
}

// ── Las comprobaciones derivadas ─────────────────────────────────────────────────

/**
 * Una fila por clave derivada, escrita entera. Agregar una clave a `CLAVES_DERIVADAS` sin agregar
 * su comprobación acá **no compila**, que es exactamente la barrera que se busca: es un
 * `Record` completo y no un `Partial`.
 */
const COMPROBACIONES: Record<ClaveDerivada, (r: Realidad) => boolean> = {
  equipo_asignado:     r => r.equipos.length > 0,
  licencias_asignadas: r => r.licencias.length > 0,
  equipos_devueltos:   r => r.equipos.length === 0,
  licencias_revocadas: r => r.licencias.length === 0,
  expediente_completo: r => r.expedienteCompleto,
  contrato_firmado:    r => r.contrato === 'firmado',
}

/** Cómo se lee cada comprobación en pantalla. Mismo `Record` completo, mismo motivo. */
const TEXTO_COMPROBACION: Record<ClaveDerivada, (r: Realidad) => string> = {
  equipo_asignado: r => r.equipos.length > 0
    ? `${r.equipos.length} ${r.equipos.length === 1 ? 'equipo' : 'equipos'} asignados en el inventario`
    : 'Sin equipo asignado en el inventario',
  licencias_asignadas: r => r.licencias.length > 0
    ? `${r.licencias.length} ${r.licencias.length === 1 ? 'licencia' : 'licencias'} asignadas`
    : 'Sin licencias asignadas',
  equipos_devueltos: r => r.equipos.length === 0
    ? 'Ningún equipo sigue asignado'
    : `${r.equipos.length} ${r.equipos.length === 1 ? 'equipo sigue' : 'equipos siguen'} asignados`,
  licencias_revocadas: r => r.licencias.length === 0
    ? 'Ninguna licencia sigue asignada'
    : `${r.licencias.length} ${r.licencias.length === 1 ? 'licencia sigue' : 'licencias siguen'} asignadas`,
  expediente_completo: r => r.expedienteCompleto ? 'Ficha completa' : 'Faltan datos en la ficha',
  contrato_firmado: r => {
    switch (r.contrato) {
      case 'sin_contrato':  return 'Falta registrar el contrato'
      case 'sin_documento': return 'Falta generar el documento del contrato'
      case 'sin_firmar':    return 'Falta que la persona lo firme'
      case 'firmado':       return 'Contrato firmado'
    }
  },
}

export function esClaveDerivada(clave: string): clave is ClaveDerivada {
  return (CLAVES_DERIVADAS as readonly string[]).includes(clave)
}

/**
 * Comprueba una tarea derivada contra el inventario.
 *
 * Una clave que el motor no conoce devuelve `'no_comprobable'`, NO `'pendiente'` y menos
 * `'completada'`. La distinción importa: "pendiente" dice que falta hacer algo, "no comprobable"
 * dice que el sistema no sabe cómo averiguarlo — son dos problemas distintos y el segundo se
 * arregla en la plantilla, no trabajando.
 */
export function comprobarDerivada(clave: string, realidad: Realidad): EstadoTarea {
  if (!esClaveDerivada(clave)) return 'no_comprobable'
  return COMPROBACIONES[clave](realidad) ? 'completada' : 'pendiente'
}

// ── Resolver el estado real de cada tarea ────────────────────────────────────────

const TEXTO_TICKET: Record<EstadoTicket, string> = {
  abierto:     'Ticket abierto en la cola de IT',
  en_progreso: 'Ticket en progreso',
  pendiente:   'Ticket en espera',
  resuelto:    'Ticket resuelto',
  cancelado:   'El ticket fue cancelado: la tarea sigue pendiente',
  escalado:    'Ticket escalado',
}

/**
 * El estado REAL de cada tarea, resuelto contra la realidad.
 *
 * Es la única función que decide si algo está hecho, y el resto del motor consume su salida. Por
 * clase:
 *
 *   derivada    → contra el inventario. Su columna `completada` se ignora (y la base no deja
 *                 escribirla: hay un CHECK).
 *   ticket      → contra el ESTADO del ticket. Sin ticket todavía, está pendiente y se dice que
 *                 falta materializarla. Un ticket cancelado NO la cierra: IT decidió no hacerla,
 *                 pero la tarea sigue haciendo falta.
 *   subida      → contra los documentos: completada si la tarea tiene al menos uno ligado. Su
 *                 casilla `completada` se ignora, igual que en las derivadas.
 *   firma       → contra las solicitudes de firma: completada solo si alguna está `firmada`. Subir
 *                 el documento NO la cierra; una solicitud pendiente o rechazada tampoco.
 *   declarativa → su casilla. Es el único caso en que se confía en una marca, porque no hay nada
 *                 contra qué comprobarla.
 */
export function resolverTareas(
  tareas: readonly TareaProceso[],
  realidad: Realidad,
): TareaResuelta[] {
  return [...tareas]
    .sort((a, b) => a.orden - b.orden || a.clave.localeCompare(b.clave))
    .map(t => {
      if (t.clase === 'derivada') {
        return {
          ...t,
          estado: comprobarDerivada(t.clave, realidad),
          comprobacion: esClaveDerivada(t.clave)
            ? TEXTO_COMPROBACION[t.clave](realidad)
            : `El sistema no sabe cómo comprobar "${t.clave}": revisá la plantilla de tareas`,
        }
      }

      if (t.clase === 'ticket') {
        if (t.ticket_id === null) {
          return { ...t, estado: 'pendiente' as const, comprobacion: 'Sin ticket todavía' }
        }
        const estadoTicket = t.ticket_estado ?? null
        if (estadoTicket === null) {
          // Hay ticket_id pero la consulta no trajo su estado. No se asume nada: asumir 'resuelto'
          // cerraría una tarea por un dato ausente, y asumir 'abierto' escondería el problema.
          return {
            ...t,
            estado: 'no_comprobable' as const,
            comprobacion: 'No se pudo leer el estado del ticket',
          }
        }
        return {
          ...t,
          estado: estadoTicket === 'resuelto' ? ('completada' as const) : ('pendiente' as const),
          comprobacion: TEXTO_TICKET[estadoTicket],
        }
      }

      if (t.clase === 'subida') {
        const hecha = realidad.tareasConDocumento.includes(t.id)
        return {
          ...t,
          estado: hecha ? ('completada' as const) : ('pendiente' as const),
          comprobacion: hecha ? 'Documento subido' : 'Falta subir el documento',
        }
      }

      if (t.clase === 'firma') {
        const hecha = realidad.tareasFirmadas.includes(t.id)
        return {
          ...t,
          estado: hecha ? ('completada' as const) : ('pendiente' as const),
          comprobacion: hecha ? 'Documento firmado' : 'Falta la firma del documento',
        }
      }

      return {
        ...t,
        estado: t.completada ? ('completada' as const) : ('pendiente' as const),
        comprobacion: t.completada
          ? `Marcada por ${t.completada_por_email || 'alguien'}${t.completada_el ? ` el ${t.completada_el.slice(0, 10)}` : ''}`
          : 'Pendiente de marcar',
      }
    })
}

// ── El semáforo ──────────────────────────────────────────────────────────────────

export interface AvanceCarril {
  total: number
  completadas: number
  porcentaje: number
}

export interface Avance {
  total: number
  completadas: number
  pendientes: number
  /** Las que impiden cerrar. El porcentaje cuenta TODAS; esto solo las obligatorias. */
  obligatoriasPendientes: number
  /** Las que el sistema no sabe comprobar. Un problema de configuración, no de trabajo. */
  noComprobables: number
  porcentaje: number
  porCarril: Record<Carril, AvanceCarril>
}

/**
 * Cuánto avanzó el proceso.
 *
 * El porcentaje cuenta TODAS las tareas y `obligatoriasPendientes` solo las obligatorias, porque
 * son dos preguntas distintas: "cuánto falta" y "se puede cerrar". Juntarlas haría que agregar una
 * tarea opcional a la plantilla pareciera un retroceso.
 */
export function avance(resueltas: readonly TareaResuelta[]): Avance {
  const cuenta = (lista: readonly TareaResuelta[]): AvanceCarril => {
    const completadas = lista.filter(t => t.estado === 'completada').length
    return { total: lista.length, completadas, porcentaje: porcentaje(completadas, lista.length) }
  }

  const total = resueltas.length
  const completadas = resueltas.filter(t => t.estado === 'completada').length

  return {
    total,
    completadas,
    pendientes: total - completadas,
    obligatoriasPendientes: resueltas.filter(t => t.obligatoria && t.estado !== 'completada').length,
    noComprobables: resueltas.filter(t => t.estado === 'no_comprobable').length,
    porcentaje: porcentaje(completadas, total),
    porCarril: {
      rrhh: cuenta(resueltas.filter(t => t.carril === 'rrhh')),
      it: cuenta(resueltas.filter(t => t.carril === 'it')),
    },
  }
}

/**
 * Cuántas tareas obligatorias le faltan a cada carril. Una `no_comprobable` cuenta como faltante:
 * el sistema no puede afirmar que esté hecha.
 */
export function faltanPorCarril(tareas: readonly TareaResuelta[]): { rrhh: number; it: number } {
  const faltan = { rrhh: 0, it: 0 }
  for (const t of tareas) {
    if (t.obligatoria && t.estado !== 'completada') faltan[t.carril] += 1
  }
  return faltan
}

/**
 * Redondea hacia ABAJO salvo cuando está todo hecho.
 *
 * Nunca muestra 100 % con algo pendiente: 199 de 200 redondeado daría 100 y la pantalla diría
 * "listo" sobre un proceso que no lo está. Es un caso improbable con checklists de diez tareas y
 * aun así se escribe, porque cuando ocurra nadie va a estar mirando.
 */
function porcentaje(hechas: number, total: number): number {
  if (total === 0) return 0
  if (hechas >= total) return 100
  return Math.floor((hechas / total) * 100)
}

// ── Los bloqueos ─────────────────────────────────────────────────────────────────

export interface Bloqueo {
  clave: ClaveDerivada
  titulo: string
  motivo: string
  cantidad: number
  /**
   * Lempiras en juego. Va en el bloqueo porque es lo que hace que alguien actúe: "3 pendientes"
   * se ignora, "L 45,000 en equipo sin devolver" no. Mismo criterio que el aviso de vencimiento
   * de vacaciones, que dice la fecha y no solo la cantidad de días.
   */
  monto: number
  /** Qué falta exactamente, para poder pedirlo por su nombre. */
  detalle: readonly string[]
}

/**
 * Por qué NO se puede cerrar el proceso.
 *
 * ── Recibe las tareas, pero NO las cree ──
 * Las tareas entran solo para saber **qué bloqueos están en juego**: cuáles marca la plantilla con
 * `bloquea_cierre`, que es un dato configurable y distinto en un onboarding y en una baja. El
 * bloqueo en sí se calcula **siempre contra `realidad`** y nunca contra la columna `completada`.
 *
 * La diferencia no es teórica: si esto leyera casillas, marcar "equipos devueltos" sin devolverlos
 * cerraría la baja y la licencia de Microsoft 365 seguiría facturándose seis meses. Por eso las dos
 * tareas que bloquean son derivadas y la base no deja marcarlas.
 */
export function bloqueos(
  tareas: readonly TareaProceso[],
  realidad: Realidad,
): Bloqueo[] {
  const resultado: Bloqueo[] = []

  for (const t of tareas) {
    if (!t.bloquea_cierre) continue
    // Solo las derivadas pueden bloquear: una casilla no es un bloqueo. Si la plantilla marca
    // `bloquea_cierre` en una declarativa, se ignora acá y `puedeCerrar` la exige igual por ser
    // obligatoria — pero no la reporta como bloqueo con monto, porque no hay monto que reportar.
    if (t.clase !== 'derivada' || !esClaveDerivada(t.clave)) continue
    if (COMPROBACIONES[t.clave](realidad)) continue

    if (t.clave === 'equipos_devueltos') {
      resultado.push({
        clave: t.clave,
        titulo: t.titulo,
        motivo: `${realidad.equipos.length} ${realidad.equipos.length === 1 ? 'equipo sigue' : 'equipos siguen'} asignados`,
        cantidad: realidad.equipos.length,
        monto: realidad.equipos.reduce((n, e) => n + (e.valor_compra ?? 0), 0),
        detalle: realidad.equipos.map(e => e.serie ? `${e.descripcion} (serie ${e.serie})` : e.descripcion),
      })
      continue
    }

    if (t.clave === 'licencias_revocadas') {
      resultado.push({
        clave: t.clave,
        titulo: t.titulo,
        motivo: `${realidad.licencias.length} ${realidad.licencias.length === 1 ? 'licencia sigue' : 'licencias siguen'} asignadas`,
        cantidad: realidad.licencias.length,
        monto: realidad.licencias.reduce((n, l) => n + l.costo_anual, 0),
        detalle: realidad.licencias.map(l => l.nombre),
      })
      continue
    }

    // Las otras dos claves derivadas son de onboarding y no bloquean nada por diseño. Si una
    // plantilla las marcara como bloqueantes, se reportan con su comprobación y sin monto: no
    // haber recibido un equipo no cuesta dinero.
    resultado.push({
      clave: t.clave,
      titulo: t.titulo,
      motivo: TEXTO_COMPROBACION[t.clave](realidad),
      cantidad: 1,
      monto: 0,
      detalle: [],
    })
  }

  // El más caro primero: es el que hay que resolver.
  return resultado.sort((a, b) => b.monto - a.monto || a.titulo.localeCompare(b.titulo, 'es'))
}

/** Lo que cuesta al año dejar el proceso sin cerrar. Es la cifra del panel de bloqueos. */
export function montoBloqueado(lista: readonly Bloqueo[]): number {
  return lista.reduce((n, b) => n + b.monto, 0)
}

// ── El estado del proceso y la compuerta ─────────────────────────────────────────

export type EstadoProceso = 'abierto' | 'bloqueado' | 'completado' | 'cancelado'

/**
 * En qué estado ESTÁ el proceso, según los hechos.
 *
 * Se deriva y no se guarda como verdad: la columna `estado` de `rrhh_procesos` existe para que el
 * Incremento 5 pueda preguntarle a la base si una liquidación se puede cerrar, pero quien la
 * escribe la calcula con esto. Un proceso 'cancelado' es la única excepción: eso es una decisión
 * humana y no un hecho derivable.
 */
export function estadoDerivado(
  resueltas: readonly TareaResuelta[],
  bloqueosActuales: readonly Bloqueo[],
): Exclude<EstadoProceso, 'cancelado'> {
  if (bloqueosActuales.length > 0) return 'bloqueado'
  const a = avance(resueltas)
  return a.obligatoriasPendientes === 0 && a.noComprobables === 0 ? 'completado' : 'abierto'
}

export type Decision = { ok: true } | { ok: false; error: string }

/**
 * ¿Se puede cerrar el proceso?
 *
 * Devuelve el motivo escrito para mostrarlo tal cual, no un booleano que obligue a la pantalla a
 * redactar la explicación — es el mismo criterio que `puedeAccionar` en la máquina de estados de
 * las solicitudes.
 *
 * **Ningún permiso salta esto.** No es cuestión de permisos —un permiso se puede otorgar— sino de
 * que la empresa deje de pagar licencias de gente que se fue. La salida para el equipo que no va a
 * volver no es un botón de excepción: es retirarlo del inventario con su motivo, y entonces deja
 * de contar acá porque dejó de existir.
 */
export function puedeCerrar(
  resueltas: readonly TareaResuelta[],
  bloqueosActuales: readonly Bloqueo[],
): Decision {
  if (bloqueosActuales.length > 0) {
    const monto = montoBloqueado(bloqueosActuales)
    const motivos = bloqueosActuales.map(b => b.motivo).join('; ')
    return {
      ok: false,
      error: monto > 0
        ? `No se puede cerrar: ${motivos}. Son L ${monto.toLocaleString('es-HN')} en juego. ` +
          `Un equipo que no va a volver se retira del inventario con su motivo; así deja de contar acá.`
        : `No se puede cerrar: ${motivos}.`,
    }
  }

  const a = avance(resueltas)

  if (a.noComprobables > 0) {
    const cuales = resueltas.filter(t => t.estado === 'no_comprobable').map(t => t.titulo).join(', ')
    return {
      ok: false,
      error: `Hay ${a.noComprobables} ${a.noComprobables === 1 ? 'tarea' : 'tareas'} que el sistema ` +
        `no sabe comprobar (${cuales}). No se cierra sobre algo que no se pudo verificar.`,
    }
  }

  if (a.obligatoriasPendientes > 0) {
    const cuales = resueltas
      .filter(t => t.obligatoria && t.estado !== 'completada')
      .map(t => t.titulo)
      .join(', ')
    return {
      ok: false,
      error: `Faltan ${a.obligatoriasPendientes} ${a.obligatoriasPendientes === 1 ? 'tarea obligatoria' : 'tareas obligatorias'}: ${cuales}.`,
    }
  }

  return { ok: true }
}

// ── Utilidades de la pantalla ────────────────────────────────────────────────────

/**
 * Días hasta la fecha objetivo. Negativo si ya pasó.
 *
 * La fecha de referencia entra por parámetro, como en el resto del módulo: el servidor decide qué
 * día es hoy y el número viaja como dato.
 */
export function diasHastaObjetivo(fechaObjetivo: string | null, hoy: string): number | null {
  if (!fechaObjetivo) return null
  const ms = Date.parse(`${fechaObjetivo}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)
  if (!Number.isFinite(ms)) return null
  return Math.round(ms / 86_400_000)
}

// ── Los filtros de la bandeja ───────────────────────────────────────────────────

/**
 * Cómo se agrupa la lista de altas y bajas.
 *
 * Antes eran dos pestañas —"En curso" y "Todos"— y la consulta filtraba en la base, así que
 * ninguna podía decir cuántos había detrás sin hacer clic: la pantalla sólo conocía el conjunto
 * que estaba mostrando. Una pestaña sin número obliga a probar las dos para saber si hay algo, y
 * eso fue exactamente lo que se reportó de esta pantalla.
 *
 * Los cuatro salen del estado DERIVADO (`estadoReal`), no de la columna `estado`: un proceso que
 * alguien marcó cerrado pero que sigue reteniendo una licencia aparece en "Bloqueados", que es
 * donde tiene que estar.
 *
 * 'bloqueado' es un subconjunto de 'en_curso' a propósito. No son particiones disjuntas: son
 * preguntas distintas, y "¿qué está trabado?" merece su propia pestaña sin dejar de contar en
 * "¿qué está abierto?".
 */
export const FILTROS_PROCESO = ['en_curso', 'ingresos', 'salidas', 'bloqueados', 'cerrados', 'todos'] as const

export type FiltroProceso = (typeof FILTROS_PROCESO)[number]

export const ETIQUETA_FILTRO: Record<FiltroProceso, string> = {
  en_curso: 'En curso',
  ingresos: 'Ingresos',
  salidas: 'Salidas',
  bloqueados: 'Bloqueados',
  cerrados: 'Cerrados',
  todos: 'Todos',
}

export function esFiltroProceso(v: string | undefined): v is FiltroProceso {
  return (FILTROS_PROCESO as readonly string[]).includes(v ?? '')
}

/** Lo mínimo que hace falta de un proceso para clasificarlo. */
export interface ProcesoClasificable {
  estadoReal: EstadoProceso
  /** Alta (`onboarding`) o baja (`offboarding`). Sin él, la persona no cae ni en «Ingresos» ni en «Salidas». */
  tipo?: 'onboarding' | 'offboarding'
}

/**
 * La lista repartida en los cuatro filtros, cada uno con su contenido completo.
 *
 * Devuelve las cuatro listas y no cuatro números: la pantalla necesita el conteo de todas para
 * rotular las pestañas Y el contenido de una para mostrarlo. Calcularlos por separado sería
 * recorrer la lista dos veces con dos criterios que después pueden separarse.
 */
export function agruparProcesos<T extends ProcesoClasificable>(
  procesos: readonly T[],
): Record<FiltroProceso, T[]> {
  const abierto = (p: T) => p.estadoReal === 'abierto' || p.estadoReal === 'bloqueado'
  return {
    en_curso: procesos.filter(abierto),
    // Por tipo y en CUALQUIER estado: «Ingresos» y «Salidas» no esconden lo ya cerrado.
    ingresos: procesos.filter(p => p.tipo === 'onboarding'),
    salidas: procesos.filter(p => p.tipo === 'offboarding'),
    bloqueados: procesos.filter(p => p.estadoReal === 'bloqueado'),
    cerrados: procesos.filter(p => !abierto(p)),
    todos: [...procesos],
  }
}

// ── Las pestañas de la pantalla «Altas» ─────────────────────────────────────────

export const PESTANAS_ALTA = ['entra_pronto', 'en_curso', 'cerradas'] as const

export type PestanaAlta = (typeof PESTANAS_ALTA)[number]

export const ETIQUETA_PESTANA_ALTA: Record<PestanaAlta, string> = {
  entra_pronto: 'Entra pronto',
  en_curso: 'En curso',
  cerradas: 'Cerradas',
}

export function esPestanaAlta(v: string | undefined): v is PestanaAlta {
  return (PESTANAS_ALTA as readonly string[]).includes(v ?? '')
}

/** Lo mínimo que hace falta de un proceso para repartirlo en las pestañas de Altas. */
export interface AltaClasificable {
  tipo: 'onboarding' | 'offboarding'
  estadoReal: EstadoProceso
  /** Días hasta el ingreso (negativo si ya pasó); null si no tiene fecha. */
  diasRestantes: number | null
  /** Fecha o timestamp ISO del cierre; null si sigue abierto. */
  cerrado_el: string | null
}

/** Una alta que entra en 14 días o menos (o que ya debió entrar) va en «Entra pronto». */
const DIAS_ENTRA_PRONTO = 14
/** «Cerradas» muestra por defecto solo lo cerrado en los últimos 90 días. */
const DIAS_VENTANA_CERRADAS = 90

/**
 * Las altas repartidas en tres pestañas: lo que entra pronto, lo que sigue en curso y lo cerrado.
 *
 * Las bajas (`offboarding`) no entran en ninguna. «Entra pronto» no mira cuántas tareas faltan: una
 * alta a punto de ingresar con todo listo sigue ahí hasta que se cierre (`cerrado_el` null). Orden: por `diasRestantes`
 * ascendente con `null` al final; en «Cerradas», la más reciente primero. Sin `new Date()`: la
 * fecha de referencia entra por parámetro.
 */
export function agruparAltas<T extends AltaClasificable>(
  altas: readonly T[],
  hoy: string,
  verTodas = false,
): Record<PestanaAlta, T[]> {
  const delTipo = altas.filter(a => a.tipo === 'onboarding')
  // Abierta = RRHH aún no la cerró. Un proceso con todo hecho deriva `completado` mientras
  // `cerrado_el` sigue null: espera el botón Cerrar y debe seguir visible (con «Todo listo para
  // cerrar»), no esconderse en «Cerradas». Cerrar y cancelar fijan `cerrado_el`.
  const abierta = (a: T) =>
    a.estadoReal === 'abierto' || a.estadoReal === 'bloqueado'
    || (a.estadoReal === 'completado' && a.cerrado_el === null)

  const porDias = (a: T, b: T) =>
    a.diasRestantes === b.diasRestantes ? 0
      : a.diasRestantes === null ? 1
      : b.diasRestantes === null ? -1
      : a.diasRestantes - b.diasRestantes

  const diasDesdeCierre = (a: T) => -(diasHastaObjetivo(a.cerrado_el?.slice(0, 10) ?? null, hoy) ?? Number.NEGATIVE_INFINITY)

  return {
    entra_pronto: delTipo
      .filter(a => abierta(a) && a.diasRestantes !== null && a.diasRestantes <= DIAS_ENTRA_PRONTO)
      .sort(porDias),
    en_curso: delTipo
      .filter(a => abierta(a) && (a.diasRestantes === null || a.diasRestantes > DIAS_ENTRA_PRONTO))
      .sort(porDias),
    cerradas: delTipo
      .filter(a => !abierta(a) && (verTodas || diasDesdeCierre(a) <= DIAS_VENTANA_CERRADAS))
      // Más reciente primero: menos días desde el cierre. Sin fecha de cierre, al final.
      .sort((a, b) => (diasDesdeCierre(a) === diasDesdeCierre(b) ? 0 : diasDesdeCierre(a) < diasDesdeCierre(b) ? -1 : 1)),
  }
}

/** Qué pantalla de procesos toca: pestaña resaltada, lista a mostrar y su etiqueta. */
export interface VistaProcesos {
  /** Pestaña resaltada; null cuando se llegó con un filtro heredado que no tiene pestaña. */
  activa: PestanaAlta | 'bajas' | null
  /** Filtro heredado cuya lista se muestra; null cuando se muestra una pestaña de Altas. */
  filtro: FiltroProceso | null
  /** Si «Cerradas» incluye las de hace más de 90 días. */
  verTodas: boolean
  etiqueta: string
}

/**
 * Resuelve `?pestana=` y `?ver=` en una sola vista. Pura: no lee la URL ni la fecha.
 *
 * `pestana` gana sobre `ver`. `?ver=todas` no es un filtro heredado: solo ensancha «Cerradas».
 * Los `?ver=` heredados (en_curso, ingresos, salidas, bloqueados, cerrados, todos) siguen
 * resolviendo para que los enlaces viejos no se rompan; `salidas` resalta «Bajas», los demás
 * ninguna pestaña. Cualquier otro valor cae en el predeterminado: «Entra pronto» si tiene filas,
 * si no «En curso».
 */
export function resolverVista(
  { ver, pestana, entraProntoCuenta }: { ver?: string; pestana?: string; entraProntoCuenta: number },
): VistaProcesos {
  const verTodas = ver === 'todas'
  if (esPestanaAlta(pestana)) {
    return { activa: pestana, filtro: null, verTodas, etiqueta: ETIQUETA_PESTANA_ALTA[pestana] }
  }
  if (esFiltroProceso(ver)) {
    return { activa: ver === 'salidas' ? 'bajas' : null, filtro: ver, verTodas: false, etiqueta: ETIQUETA_FILTRO[ver] }
  }
  const predeterminada: PestanaAlta = entraProntoCuenta > 0 ? 'entra_pronto' : 'en_curso'
  return { activa: predeterminada, filtro: null, verTodas, etiqueta: ETIQUETA_PESTANA_ALTA[predeterminada] }
}
