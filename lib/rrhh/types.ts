// Tipos de fila del módulo de Recursos Humanos (Incremento 0: catálogos + capa organizacional).
// Nada sensible vive aquí: identidad, salario y cuenta bancaria van en tablas satélite del
// Incremento 1 (rrhh_expediente, rrhh_contratos), que IT Manager nunca consulta.

/** Sedes de MPL. Espejo de `Sede` en lib/it-manager/types.ts: un empleado es una sola fila. */
export type Sede = 'TGU' | 'SPS' | 'OS' | 'CHL' | ''

// ── El vocabulario de estado_laboral ────────────────────────────────────────────
//
// Los cinco que RRHH confirmó el 2026-09-10, en orden de ciclo de vida. El orden NO es
// decorativo: es el que se muestra en los <select>, y va del alta a la baja para que la lista se
// lea como la vida laboral de la persona y no como un alfabético sin sentido.
//
// Antes de esto la lista existía tres veces —el CHECK de la migración, los literales de
// padron.ts/procesos-actions.ts y el default de employees-view.tsx— y ya se habían separado: el
// CHECK de 20260821000001_rrhh_catalogos.sql decía 'licencia' donde RRHH dice
// 'permiso_sin_sueldo'. Esta constante es la fuente única, y 20260910000000 realinea la base.
//
// `estado_laboral` es el estado FINO de RRHH y convive con `status` (active/inactive), el de IT
// Manager. Nadie deriva uno del otro: ver el comentario de `Employee` en lib/it-manager/types.ts.

/** Los cinco valores válidos de `employees.estado_laboral`, en orden de ciclo de vida. */
export const ESTADOS_LABORALES = [
  'activo', 'periodo_prueba', 'suspendido', 'permiso_sin_sueldo', 'inactivo',
] as const

export type EstadoLaboral = (typeof ESTADOS_LABORALES)[number]

/** Cómo se nombra cada estado en pantalla. Es un Record: agregar un estado sin etiqueta no compila. */
export const ETIQUETA_ESTADO_LABORAL: Record<EstadoLaboral, string> = {
  activo:             'Activo',
  periodo_prueba:     'Período de prueba',
  suspendido:         'Suspendido',
  permiso_sin_sueldo: 'Permiso sin sueldo',
  inactivo:           'Inactivo',
}

/** Fila de rrhh_empresas. MPL son tres: MPL Asesores y dos más (demo de Legadmi). */
export interface Empresa {
  id: string
  nombre: string
  razon_social: string
  rtn: string
  es_principal: boolean
  activo: boolean
  created_at: string
  updated_at: string
}

/** Fila de rrhh_centros_costo. Catálogo global, igual que empresas y departamentos. */
export interface CentroCosto {
  id: string
  /** El identificador que usa contabilidad. Es lo que viaja a la planilla. */
  codigo: string
  nombre: string
  /** Nulo = aplica a todo el grupo. */
  empresa_id: string | null
  activo: boolean
  created_at: string
  updated_at: string
}

/** Fila de rrhh_departamentos. Catálogo global: no tiene alcance. */
export interface Departamento {
  id: string
  empresa_id: string | null
  nombre: string
  sede: Sede
  /** employees.id de la jefatura del departamento. Nullable: puede estar vacante. */
  jefe_id: string | null
  /**
   * El centro de costo, ahora por referencia al catálogo `rrhh_centros_costo`.
   *
   * Era un `text` que se teclea por departamento, y terminaba como terminó `employees.dept` antes
   * del Incremento 0: 'ADM-01', 'adm 01' y 'ADM01' conviviendo como si fueran tres centros. Un
   * centro de costo es dato contable —lo consume la planilla— y un dato contable con tres grafías
   * no se puede sumar.
   */
  centro_costo_id: string | null
  activo: boolean
  created_at: string
  updated_at: string
}

/**
 * Fila de rrhh_puestos. Catálogo global: no tiene alcance.
 *
 * SIN banda salarial a propósito: el rango de un puesto es dato de compensación y entra en el
 * Incremento 1, junto con el permiso que lo protege y las tablas satélite que lo aíslan de los
 * `select('*')` de IT Manager.
 */
export interface Puesto {
  id: string
  empresa_id: string | null
  departamento_id: string | null
  nombre: string
  descripcion: string
  activo: boolean
  created_at: string
  updated_at: string
}

/**
 * Proyección organizacional de `employees` que lee RRHH.
 *
 * Es un subconjunto EXPLÍCITO de columnas, nunca `select('*')`: el día que el Incremento 1
 * agregue una columna sensible a employees, esta proyección no la arrastra por omisión.
 * `dept` sigue aquí a propósito — IT Manager la consume y el trigger la mantiene sincronizada
 * con `departamento_id` durante la transición.
 */
export interface Colaborador {
  id: string
  first_name: string
  last_name: string
  email: string
  sede: Sede
  dept: string
  empresa_id: string | null
  departamento_id: string | null
  puesto_id: string | null
  /** Autorreferencia a employees.id. Es el insumo del alcance 'equipo' (ver lib/rrhh/alcance.ts). */
  jefe_id: string | null
  tipo_contrato: string
  /** Estado fino de RRHH. Convive con `status`, que es el de IT Manager y nadie deriva. */
  estado_laboral: EstadoLaboral
  status: 'active' | 'inactive'
  start_date: string | null
  end_date: string | null
}

/** Arista del organigrama: lo mínimo para caminar la cadena de mando. */
export interface AristaMando {
  id: string
  jefe_id: string | null
}

/** Columnas de employees que RRHH lee para un Colaborador. Enumeradas a mano, a propósito. */
export const COLUMNAS_COLABORADOR =
  'id,first_name,last_name,email,sede,dept,empresa_id,departamento_id,puesto_id,jefe_id,' +
  'tipo_contrato,estado_laboral,status,start_date,end_date'

/** Columnas del organigrama. Dos columnas: el padrón entero cabe en unos pocos KB. */
export const COLUMNAS_MANDO = 'id,jefe_id'

// ── Expediente digital (Incremento 1) ───────────────────────────────────────────
//
// Estas cuatro interfaces son la FUENTE ÚNICA de la que derivan, en lib/rrhh/compensacion.ts:
//   - la separación entre lo que es compensación y lo que no,
//   - los tipos que ve la interfaz (uniones discriminadas),
//   - y las listas de columnas que viajan en el `select`.
//
// Declaran la fila COMPLETA, con la compensación incluida. Quién puede leer qué no se decide
// aquí: se decide en compensacion.ts, y el compilador impone la decisión.

/** Fila de rrhh_expediente. 1:1 con employees; la PK es la FK. */
export interface Expediente {
  employee_id: string
  /** Unique y nullable: no se puede inventar la de los 44 que ya existen. */
  identidad: string | null
  rtn: string | null
  num_ihss: string | null
  num_rap: string | null
  fecha_nacimiento: string | null
  genero: string
  estado_civil: string
  direccion: string
  telefono_personal: string
  contacto_emergencia_nombre: string
  contacto_emergencia_telefono: string
  contacto_emergencia_parentesco: string
  /** COMPENSACIÓN. */
  banco: string
  /** COMPENSACIÓN. */
  cuenta_bancaria: string
  /**
   * Correo de quien guardó por última vez. Puede ser el propio colaborador: desde el autoservicio
   * escribe su contacto. NO es compensación —es quién escribió, no qué se le paga— así que viaja
   * en la lista base y una jefatura lo ve.
   */
  actualizado_por_email: string
  created_at: string
  updated_at: string
}

/** Fila de rrhh_contratos. Una por contrato: el historial salarial sale de las filas viejas. */
export interface Contrato {
  id: string
  employee_id: string
  tipo: string
  jornada: string
  /** COMPENSACIÓN. */
  salario_base: number
  /** COMPENSACIÓN. Viaja con el monto; no tiene uso sin él. */
  moneda: string
  fecha_inicio: string
  fecha_fin: string | null
  vigente: boolean
  notas: string
  created_at: string
  updated_at: string
}

/** Fila de rrhh_movimientos. La bitácora de cambios del expediente. */
export interface Movimiento {
  id: string
  employee_id: string
  tipo: string
  fecha: string
  motivo: string
  valor_anterior: string
  valor_nuevo: string
  /** COMPENSACIÓN. Un aumento revela los dos salarios, así que las dos van. */
  salario_anterior: number | null
  /** COMPENSACIÓN. */
  salario_nuevo: number | null
  registrado_por_email: string
  created_at: string
}

/** Fila de rrhh_puestos, ahora con la banda salarial que el Incremento 0 dejó fuera. */
export interface PuestoCompleto {
  id: string
  empresa_id: string | null
  departamento_id: string | null
  nombre: string
  descripcion: string
  activo: boolean
  /** COMPENSACIÓN. */
  salario_min: number | null
  /** COMPENSACIÓN. */
  salario_max: number | null
  created_at: string
  updated_at: string
}

/**
 * Una fila tal como la devuelve la consulta: con la compensación o sin ella, y con un
 * discriminante que dice cuál de las dos es.
 *
 * Es lo que hace que el cortafuegos lo imponga el COMPILADOR y no la disciplina. La interfaz no
 * puede leer `salario_base` sin haber comprobado antes `compensacion === true`, porque en la
 * otra rama de la unión ese campo no existe. Misma idea que la marca del `Alcance` del
 * Incremento 0: convertir una regla que se recuerda en un error que no compila.
 */
export type ConCompensacion<Base, Comp> =
  | ({ compensacion: false } & Base)
  | ({ compensacion: true } & Base & Comp)
