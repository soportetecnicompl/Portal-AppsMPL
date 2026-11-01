/**
 * Las columnas que la analítica lee de cada tabla satélite. Enumeradas a mano, nunca `select('*')`:
 * el día que alguien agregue una columna sensible a una de estas tablas, la analítica no la arrastra.
 *
 * Quedan FUERA a propósito: salario y moneda (compensación), diagnóstico, médico y centro médico
 * (salud) y cualquier texto libre (notas, motivos, comentarios).
 */
export const COLUMNAS_INCAPACIDAD = 'id,employee_id,tipo,desde,hasta,estado'
export const COLUMNAS_CONTRATO = 'id,employee_id,tipo,fecha_fin,vigente'
export const COLUMNAS_EVALUACION = 'id,employee_id,estado,periodo,enviada_el,created_at'
export const COLUMNAS_PROCESO = 'id,employee_id,tipo,estado,fecha_objetivo'

export const COLUMNAS_PROHIBIDAS: readonly string[] = [
  'salario', 'moneda', 'diagnostico', 'medico', 'centro_medico', 'boleta', 'notas', 'motivo',
  'comentario', 'plan_accion',
]
