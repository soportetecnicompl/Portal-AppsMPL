import { z } from 'zod'

/**
 * Los tipos del catálogo de conceptos, y la validación de sus parámetros.
 *
 * El `parametros` de un concepto es jsonb en la base: cada tipo de fórmula pide parámetros
 * distintos y no hay forma clara de expresar eso con un check de Postgres. Se valida acá, al leerlo,
 * y se LANZA si no cuadra — un concepto mal configurado no puede saltearse en silencio, porque un
 * concepto que no se calcula es plata que no se paga o que no se deduce.
 */

export type Naturaleza = 'devengado' | 'deduccion' | 'aporte_patronal'

export const TIPOS_FORMULA = [
  'monto_fijo',
  'porcentaje_sobre_base',
  'porcentaje_sobre_excedente',
  'tramos_progresivos',
  'proporcional_por_dias',
  'tabla_por_antiguedad',
] as const

export type TipoFormula = (typeof TIPOS_FORMULA)[number]

export interface Concepto {
  id: string
  clave: string
  nombre: string
  naturaleza: Naturaleza
  tipoFormula: TipoFormula
  parametros: unknown
  orden: number
}

export interface Tramo {
  desde: number
  hasta: number | null
  tasa: number
  cuotaFija: number
}

/**
 * Un escalón de una tabla por antigüedad: vacaciones, preaviso, cesantía.
 *
 * Antes vivía reinterpretando `Tramo` (leyendo `desde`/`cuotaFija` e ignorando `hasta`/`tasa`, que
 * no aplican a esta forma). Tiene su propio tipo porque una escala de antigüedad no es un tramo
 * progresivo: no tiene techo ni tasa, solo un año de corte y un valor.
 */
export interface EscalaAntiguedad {
  desdeAnios: number
  valor: number
}

export interface BaseDeclarada {
  conceptoId: string
  integraId: string
  signo: 1 | -1
}

export class ErrorDeCatalogo extends Error {
  constructor(mensaje: string) {
    super(mensaje)
    this.name = 'ErrorDeCatalogo'
  }
}

const positivo = z.number().finite().nonnegative()

/**
 * Una tasa es una FRACCIÓN, no un porcentaje: el 2.5% del IHSS se escribe `0.025`, no `2.5`.
 *
 * De ahí el `.max(1)`. Sin él, alguien que escribía `25` queriendo decir 25% generaba sobre un
 * sueldo de 15000 una deducción de 375000 y un neto de -360000, y nada lo detectaba. El 1 (el 100%)
 * queda adentro porque es un valor legítimo, aunque raro.
 */
const tasa = positivo.max(1)

/**
 * Los seis esquemas son ESTRICTOS, y eso es lo importante de este bloque.
 *
 * Por defecto zod descarta las claves que no reconoce. Con `techo` teniendo `.default(null)`
 * (= sin techo), un `techho` mal escrito se convertía en `{ tasa: 0.025, techo: null, piso: 0 }`:
 * un IHSS sobre un sueldo de 30000 cobraba 750 en vez de 275, sin un solo error. Una clave que
 * nadie lee no es un detalle cosmético — es un parámetro que se perdió, y esa es exactamente la
 * clase de silencio que este módulo promete no tener.
 */
const ESQUEMAS = {
  monto_fijo: z.object({ monto: positivo }).strict(),
  porcentaje_sobre_base: z
    .object({
      tasa,
      techo: positivo.nullable().default(null),
      piso: positivo.default(0),
    })
    .strict(),
  porcentaje_sobre_excedente: z.object({ tasa, umbral: positivo }).strict(),
  tramos_progresivos: z.object({}).strict(),
  // Opcional: si el concepto no lo fija, el motor cae al `diasDelPeriodo` de la corrida. Cuando SÍ
  // viene, tiene que ser estrictamente positivo — un cero acá no es "sin dato", es un catálogo mal
  // configurado, y `.nonnegative()` lo habría dejado pasar hasta la fórmula.
  proporcional_por_dias: z
    .object({ diasDelPeriodo: z.number().finite().positive().optional() })
    .strict(),
  tabla_por_antiguedad: z.object({}).strict(),
} as const

export type ParametrosValidados =
  | ({ tipo: 'monto_fijo' } & z.infer<typeof ESQUEMAS.monto_fijo>)
  | ({ tipo: 'porcentaje_sobre_base' } & z.infer<typeof ESQUEMAS.porcentaje_sobre_base>)
  | ({ tipo: 'porcentaje_sobre_excedente' } & z.infer<typeof ESQUEMAS.porcentaje_sobre_excedente>)
  | { tipo: 'tramos_progresivos' }
  | ({ tipo: 'proporcional_por_dias' } & z.infer<typeof ESQUEMAS.proporcional_por_dias>)
  | { tipo: 'tabla_por_antiguedad' }

/**
 * Los parámetros del concepto, ya validados según su tipo.
 *
 * El mensaje nombra la CLAVE del concepto, no su id: quien lo lea tiene que poder ir a la pantalla
 * del catálogo y arreglarlo sin buscar un uuid en la base.
 */
export function parametrosDe(concepto: Concepto): ParametrosValidados {
  const esquema = ESQUEMAS[concepto.tipoFormula]
  const r = esquema.safeParse(concepto.parametros ?? {})
  if (!r.success) {
    throw new ErrorDeCatalogo(
      `El concepto '${concepto.clave}' tiene parámetros inválidos para ${concepto.tipoFormula}: ${r.error.issues[0]?.message ?? 'desconocido'}`,
    )
  }
  return { tipo: concepto.tipoFormula, ...r.data } as ParametrosValidados
}
