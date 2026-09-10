// Qué tablas son de una empresa, y quién puede saltarse el filtro.
//
// Esta lista es el contrato que verifica lib/empresas/tablas.test.ts. CRECE UN INCREMENTO A LA
// VEZ, y eso es deliberado: si arrancara con las 20 tablas del grupo 1 del diseño, el test
// fallaría desde el primer commit y habría que desactivarlo — y un test desactivado no protege
// nada. Cada incremento migra unas tablas y las agrega acá en el mismo commit.
//
// Taxonomía completa (los cinco grupos) en §4 del diseño:
// docs/superpowers/specs/2026-09-10-multiempresa-design.md

/**
 * Tablas del grupo 1 YA MIGRADAS: llevan `empresa_id` y solo se consultan con ámbito.
 *
 * Incremento 1: employees.
 * Incremento 2 agregará: assets, licenses, tickets, activity_log.
 * Incremento 3 agregará: las 15 de RRHH.
 */
export const TABLAS_CON_EMPRESA = ['employees'] as const

/**
 * Derivadas: no llevan `empresa_id`, heredan la del padre. Hija → padre.
 *
 * Se filtran por el `id` del padre, que ya viene filtrado. Darles columna propia sería duplicar un
 * dato que puede desincronizarse.
 *
 * `rrhh_comentarios` NO va acá: es polimórfica (FK anulables a rrhh_solicitudes y a
 * rrhh_incapacidades) y su padre real es el que venga con valor. Se resuelve en el Incremento 3.
 */
export const TABLAS_DERIVADAS: Readonly<Record<string, string>> = {
  // Incremento 2 y 3 la van a llenar. Vacía hoy: employees no tiene derivadas propias — las
  // satélite de RRHH cuelgan de employee_id pero son tablas de HECHO con su propia empresa.
}

/**
 * Los archivos que pueden usar `.from()` directo sobre una tabla de tenant, y por qué.
 *
 * Cada entrada es una excepción consciente. Si esta lista crece sin un motivo escrito al lado, el
 * aislamiento se está deshaciendo de a poco.
 */
export const ARCHIVOS_EXENTOS: readonly string[] = [
  // Resuelve el vínculo correo→employee_id y la cadena de mando ANTES de que exista un ámbito:
  // es lo que lo produce. Filtrar acá sería circular. Lee dos columnas (id, jefe_id) y un id por
  // correo — no devuelve datos de nadie.
  'lib/rrhh/guard.ts',
]
