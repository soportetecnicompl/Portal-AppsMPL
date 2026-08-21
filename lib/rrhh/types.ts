// Tipos de fila del módulo de Recursos Humanos (Incremento 0: catálogos + capa organizacional).
// Nada sensible vive aquí: identidad, salario y cuenta bancaria van en tablas satélite del
// Incremento 1 (rrhh_expediente, rrhh_contratos), que IT Manager nunca consulta.

/** Sedes de MPL. Espejo de `Sede` en lib/it-manager/types.ts: un empleado es una sola fila. */
export type Sede = 'TGU' | 'SPS' | 'OS' | 'CHL' | ''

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

/** Fila de rrhh_departamentos. Catálogo global: no tiene alcance. */
export interface Departamento {
  id: string
  empresa_id: string | null
  nombre: string
  sede: Sede
  /** employees.id de la jefatura del departamento. Nullable: puede estar vacante. */
  jefe_id: string | null
  centro_costo: string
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
  estado_laboral: string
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
