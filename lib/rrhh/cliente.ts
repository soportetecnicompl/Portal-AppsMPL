/**
 * Lo mínimo que el módulo necesita del cliente de Supabase, declarado ESTRUCTURALMENTE.
 *
 * Existe por dos razones concretas, no por gusto de abstraer:
 *
 * 1. **Testabilidad.** Permite que las pruebas inyecten un doble que recuerda qué lista de
 *    columnas se pidió. Sin eso, la propiedad más importante del módulo —que la consulta use la
 *    lista base cuando falta el permiso de compensación— quedaría sin probar.
 *
 * 2. **La inferencia de supabase-js no escala.** Sus tipos parsean la cadena del `select` en
 *    tiempo de compilación, y con un select anidado un poco largo revientan con
 *    `TS2589: Type instantiation is excessively deep`. Pasar por esta interfaz corta esa
 *    inferencia sin perder el tipado de lo que de verdad importa: el resultado, que se valida al
 *    mapearlo.
 */

export type ResultadoConsulta = { data: unknown; error: { message: string } | null }

export interface ConsultaRrhh extends PromiseLike<ResultadoConsulta> {
  select(columnas: string): ConsultaRrhh
  eq(columna: string, valor: unknown): ConsultaRrhh
  in(columna: string, valores: readonly string[]): ConsultaRrhh
  not(columna: string, operador: string, valor: unknown): ConsultaRrhh
  is(columna: string, valor: null | boolean): ConsultaRrhh
  order(columna: string, opciones?: { ascending?: boolean }): ConsultaRrhh
  limit(n: number): ConsultaRrhh
  maybeSingle(): PromiseLike<ResultadoConsulta>
}

export interface ClienteRrhh {
  from(tabla: string): ConsultaRrhh
}
