// Permisos del portal de Recursos Humanos.
//
// Módulo PURO: no importa 'server-only', no toca Supabase ni NextAuth. Todo lo que hay aquí es
// testeable con vitest (`include: ['lib/**/*.test.ts']`). El IO vive en lib/rrhh/guard.ts.
//
// Dos diferencias deliberadas con los otros módulos del portal:
//
// 1. `buildPerms` es una TABLA EXPLÍCITA (Record<RrhhRole, Perms>), no una cadena de negaciones
//    tipo `canEdit: role !== 'viewer'`. Con negaciones, una clave de rol desconocida hereda casi
//    todos los permisos; aquí una clave desconocida no existe: `rolDeClave()` la baja a
//    'colaborador' antes de llegar a la tabla. Esta tabla es el FALLBACK de cuando portal_roles
//    no tiene la fila del rol, así que su regla es no conceder nunca MÁS que el seed de la
//    migración: si las dos difieren, un rol sin fila en la base escalaría en silencio.
// 2. "Ve compensación" no es un permiso de tres valores. La tabla del spec §6 dice que el
//    colaborador ve "solo la propia": eso es `canSeeCompensation: true` × `alcance: 'propio'`.
//    El permiso dice QUÉ columnas se pueden leer; el alcance dice DE QUIÉN. Por eso el alcance
//    es obligatorio en toda consulta (lib/rrhh/queries.ts): sin él, este mismo permiso deja al
//    colaborador viendo la planilla completa.

/** Claves de rol de portal_roles con portal_id = 'rrhh'. Son las del spec §6. */
export type RrhhRole =
  | 'admin_rrhh'
  | 'analista_rrhh'
  | 'jefatura'
  | 'colaborador'
  | 'auditor'

export interface Perms {
  role: RrhhRole
  /** Crear colaboradores, solicitudes, movimientos. */
  canCreate: boolean
  /** Editar expediente, avanzar estados. */
  canEdit: boolean
  /** Eliminar registros (destructivo). */
  canDelete: boolean
  /** Abrir tickets del carril de IT (onboarding/offboarding, Incremento 3). */
  canTicket: boolean
  /** Aprobar solicitudes de vacaciones y permisos (Incremento 2). */
  canApprove: boolean
  /** Correr y cerrar planillas (Incremento 5). */
  canPayroll: boolean
  /** Leer las columnas de compensación. Qué filas se ven lo decide el Alcance, no este flag. */
  canSeeCompensation: boolean
}

/**
 * El rol más restrictivo del módulo. Es el destino de cualquier clave desconocida:
 * si mañana alguien crea el rol 'viewer' desde /portales/admin/roles (que es el default de
 * `roles.at(-1)` en users-view.tsx), cae aquí y no en un permiso heredado por descarte.
 */
export const ROL_MINIMO: RrhhRole = 'colaborador'

/** Tabla del spec §6, escrita entera. Agregar un rol es agregar una fila: el compilador lo exige. */
const TABLA: Record<RrhhRole, Omit<Perms, 'role'>> = {
  admin_rrhh: {
    canCreate: true,
    canEdit: true,
    canDelete: true,
    canTicket: true,
    canApprove: true,
    canPayroll: true,
    canSeeCompensation: true,
  },
  analista_rrhh: {
    canCreate: true,
    canEdit: true,
    canDelete: false,
    canTicket: true,
    canApprove: false,
    canPayroll: false,
    canSeeCompensation: true,
  },
  // El caso que justifica separar can_approve de can_see_compensation: la jefatura aprueba las
  // vacaciones de su equipo sin ver un solo salario.
  //
  // canCreate true por decisión explícita: registra la solicitud de alguien de su equipo que no
  // tiene cuenta. Sigue sin canEdit ni canDelete — no toca el expediente— y sin compensación.
  // Espejo exacto de la fila del seed, por la regla de arriba.
  jefatura: {
    canCreate: true,
    canEdit: false,
    canDelete: false,
    canTicket: false,
    canApprove: true,
    canPayroll: false,
    canSeeCompensation: false,
  },
  // canSeeCompensation true + alcance 'propio' = ve su propio salario y nada más (el comprobante
  // de pago del Incremento 5). El seed de la migración dice lo mismo.
  //
  // canCreate true desde el Incremento 2: solicita sus propias vacaciones y permisos. Se
  // habilitaron las DOS vías —él desde el portal y RRHH por él— porque hay gente que va a usar el
  // portal y gente que va a pedirlo de palabra.
  //
  // No habilita nada más: todas las acciones de catálogos, expediente, documentos y detalle
  // exigen canEdit, que sigue en false. Y aprobar es canApprove, que tampoco tiene — además de
  // la regla de la máquina de estados que ningún permiso puede saltarse: nadie aprueba su propia
  // solicitud, ni siquiera un administrador.
  colaborador: {
    canCreate: true,
    canEdit: false,
    canDelete: false,
    canTicket: false,
    canApprove: false,
    canPayroll: false,
    canSeeCompensation: true,
  },
  // Todos, solo lectura: ni una escritura, ni aprobación, ni planilla.
  auditor: {
    canCreate: false,
    canEdit: false,
    canDelete: false,
    canTicket: false,
    canApprove: false,
    canPayroll: false,
    canSeeCompensation: true,
  },
}

const CLAVES = Object.keys(TABLA) as RrhhRole[]

/** True si la clave que viene de user_portal_access.role es un rol conocido de rrhh. */
export function esRrhhRole(clave: string): clave is RrhhRole {
  return (CLAVES as string[]).includes(clave)
}

/**
 * Normaliza la clave de rol que viene de la base al union de TypeScript.
 * Cualquier clave desconocida ('viewer', 'admin', un rol nuevo creado a mano) baja a ROL_MINIMO.
 * Nunca hace `as RrhhRole`: ese cast es justamente lo que en los otros módulos deja pasar una
 * clave desconocida hasta un buildPerms escrito con negaciones.
 */
export function rolDeClave(clave: string | null | undefined): RrhhRole {
  const c = (clave ?? '').trim()
  return esRrhhRole(c) ? c : ROL_MINIMO
}

/** Permisos de código. Es el fallback cuando portal_roles no tiene la fila del rol. */
export function buildPerms(role: RrhhRole): Perms {
  return { role, ...TABLA[role] }
}

// No se declara ROLE_LABELS. Los otros cuatro módulos del portal la exportan y NINGUNO la
// consume: los layouts resuelven el color del rol con ROLE_COLORS[dbRole.color] de
// lib/portal-admin/types.ts, que sale de la base. Es código muerto replicado cuatro veces y no
// hace falta una quinta copia.

/**
 * Quién puede ver el tablero de analítica y exportarlo: la administración de RRHH y el analista.
 *
 * Es la ÚNICA fuente: la usan el menú, la página y la ruta de descarga. Jefatura, colaborador y
 * auditor quedan fuera a propósito —el tablero lista personas con su nombre y sus fechas de salida,
 * ausencia y contrato—; abrírselo a otro rol es cambiar esta línea y nada más.
 */
export function puedeVerAnalitica(role: RrhhRole): boolean {
  return role === 'admin_rrhh' || role === 'analista_rrhh'
}

/**
 * Quién administra el Pulse: catálogo de preguntas, rondas, resultados de toda la empresa y la
 * bandeja de solicitudes de contacto (spec §5). Misma pareja que la analítica, pero en su propia
 * función: abrirle la analítica a otro rol no tiene por qué abrirle las encuestas de clima.
 */
export function puedeAdministrarPulse(role: RrhhRole): boolean {
  return role === 'admin_rrhh' || role === 'analista_rrhh'
}

/**
 * Quién administra las evaluaciones 360: el banco de preguntas, los ciclos y las asignaciones.
 * Solo admin_rrhh, a diferencia del Pulse: una evaluación nombra personas y lo que se pregunta
 * y a quién fija cómo se las evalúa, así que no se abre al analista sin una decisión aparte.
 */
export function puedeAdministrarEvaluaciones(role: RrhhRole): boolean {
  return role === 'admin_rrhh'
}

/**
 * Quién ve resultados del Pulse: RRHH (toda la empresa) y la jefatura (solo su equipo, y solo con 5
 * respuestas o más: eso lo decide resultados-server.ts con su alcance). El colaborador y el auditor
 * no ven resultados; responder no depende de esto.
 */
export function puedeVerResultadosPulse(role: RrhhRole): boolean {
  return puedeAdministrarPulse(role) || role === 'jefatura'
}

/** Lo que `portal_roles` guarda de un rol. Los tres últimos pueden no existir todavía en la base. */
export interface FilaPermisosDb {
  can_create: boolean
  can_edit: boolean
  can_delete: boolean
  can_ticket: boolean
  can_approve?: boolean | null
  can_payroll?: boolean | null
  can_see_compensation?: boolean | null
}

/**
 * Compone los permisos de un rol: la fila de `portal_roles` manda; los tres opcionales que la base
 * puede no tener caen al código. Sin fila, todo sale del código. Es la misma composición que hace el
 * guard, en una función pura para que quien decide a quién avisar la use sin pasar por una petición.
 */
export function componerPerms(role: RrhhRole, db: FilaPermisosDb | null): Perms {
  const codigo = buildPerms(role)
  if (!db) return codigo
  return {
    role,
    canCreate: db.can_create,
    canEdit: db.can_edit,
    canDelete: db.can_delete,
    canTicket: db.can_ticket,
    canApprove: db.can_approve ?? codigo.canApprove,
    canPayroll: db.can_payroll ?? codigo.canPayroll,
    canSeeCompensation: db.can_see_compensation ?? codigo.canSeeCompensation,
  }
}

/**
 * Quién resuelve trámites —aprueba, rechaza, emite constancias y administra sus plantillas—: la
 * administración de RRHH y el analista (spec de Trámites §7). NO es `canApprove`, que tienen
 * admin_rrhh y la jefatura y gobierna las vacaciones: así el analista atiende trámites sin ganar nada
 * sobre las vacaciones, y la jefatura queda fuera.
 */
export function puedeResolverTramites(role: RrhhRole): boolean {
  return role === 'admin_rrhh' || role === 'analista_rrhh'
}

/**
 * Quién gestiona las firmas de documentos (bandeja, reenviar, anular, plantillas): quien puede escribir
 * en RRHH, o sea la administración y el analista. Coincide con los roles que tienen `canEdit` en la
 * tabla de código, pero NO es `canEdit`: este sale de `portal_roles` (base de datos) y puede estar
 * personalizado, así que un rol ajustado a mano podría ver la entrada sin acceso o al revés. Es una lista
 * cerrada, igual que sus vecinas (un rol que no se conoce no gestiona nada). Solo decide el MENÚ; la
 * página y las acciones comprueban `canEdit` de verdad.
 */
export function puedeGestionarFirmas(role: RrhhRole): boolean {
  return role === 'admin_rrhh' || role === 'analista_rrhh'
}

/**
 * Quién usa Mis trámites: todos menos el auditor, que solo lee (spec de Trámites §7). Lista cerrada,
 * no `role !== 'auditor'`: un rol que no se conoce no pide nada.
 */
export function puedePedirTramites(role: RrhhRole): boolean {
  return role === 'admin_rrhh' || role === 'analista_rrhh' || role === 'jefatura' || role === 'colaborador'
}
