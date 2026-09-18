import {
  ErrorDeCatalogo,
  parametrosDe,
  type BaseDeclarada,
  type Concepto,
  type EscalaAntiguedad,
  type Naturaleza,
  type Tramo,
} from '../tipos'
import {
  montoFijo,
  porcentajeSobreBase,
  porcentajeSobreExcedente,
  proporcionalPorDias,
  redondear,
  tablaPorAntiguedad,
  tramosProgresivos,
} from './formulas'
import { ordenarConceptos } from './orden'

/**
 * El motor: dado un catálogo y los datos de un colaborador en un período, devuelve las líneas de su
 * planilla.
 *
 * PURO. No lee la base, no lee la fecha de hoy, no consulta nada: todo lo que necesita entra por la
 * firma. Es lo que permite probarlo contra la ley con números calculados a mano, y lo que hace que
 * el mismo período dé el mismo resultado dentro de dos años.
 *
 * Ver §6 del diseño: docs/superpowers/specs/2026-09-18-nomina-design.md
 */

/**
 * Se incrementa cuando cambia CÓMO calcula el motor, no cuando cambia un parámetro.
 *
 * Cada planilla cerrada la guarda en su snapshot: sin esto, un recálculo que difiere del original
 * no se puede explicar — no se sabría si cambió el dato o cambió el código.
 */
export const VERSION_MOTOR = 1

export interface EntradaMotor {
  conceptos: Concepto[]
  bases: BaseDeclarada[]
  /** Los tramos de cada concepto progresivo, por id de concepto. */
  tramosPorConcepto: Record<string, Tramo[]>
  /**
   * La escala de cada concepto por antigüedad, por id de concepto.
   *
   * Campo propio, separado de `tramosPorConcepto`: una escala de antigüedad no es un tramo
   * progresivo (no tiene techo ni tasa), así que no reinterpreta `Tramo` para esto.
   */
  escalasPorConcepto: Record<string, EscalaAntiguedad[]>
  /** Lo capturado a mano para este colaborador y período: bonos, comisiones, cuota de préstamo. */
  montosFijosPorConcepto: Record<string, number>
  salarioBase: number
  diasCausados: number
  diasDelPeriodo: number
  aniosDeAntiguedad: number
}

export interface LineaCalculada {
  conceptoId: string
  clave: string
  nombre: string
  naturaleza: Naturaleza
  base: number
  monto: number
}

export interface ResultadoMotor {
  lineas: LineaCalculada[]
  totalDevengado: number
  totalDeducido: number
  totalAportePatronal: number
  neto: number
}

export function calcular(entrada: EntradaMotor): ResultadoMotor {
  const orden = ordenarConceptos(entrada.conceptos, entrada.bases)

  // Lo ya calculado, para que los conceptos que vienen después puedan armar su base con esto.
  const montoPorConcepto = new Map<string, number>()
  const lineas: LineaCalculada[] = []

  for (const concepto of orden) {
    const base = baseDe(concepto, entrada.bases, montoPorConcepto, entrada.salarioBase)
    const monto = evaluar(concepto, base, entrada)

    montoPorConcepto.set(concepto.id, monto)
    lineas.push({
      conceptoId: concepto.id,
      clave: concepto.clave,
      nombre: concepto.nombre,
      naturaleza: concepto.naturaleza,
      base,
      monto,
    })
  }

  const sumar = (n: Naturaleza) =>
    redondear(lineas.filter(l => l.naturaleza === n).reduce((s, l) => s + l.monto, 0))

  const totalDevengado = sumar('devengado')
  const totalDeducido = sumar('deduccion')

  return {
    lineas,
    totalDevengado,
    totalDeducido,
    totalAportePatronal: sumar('aporte_patronal'),
    // El aporte patronal NO entra: es costo de la empresa, no algo que se le descuente a nadie.
    neto: redondear(totalDevengado - totalDeducido),
  }
}

/**
 * La base de un concepto: la suma de los conceptos que la integran, con su signo.
 *
 * Un concepto sin base declarada se calcula sobre el salario base. Es el caso del IHSS de un
 * catálogo mínimo, y evita tener que declarar una base para lo más común.
 */
function baseDe(
  concepto: Concepto,
  bases: BaseDeclarada[],
  calculados: Map<string, number>,
  salarioBase: number,
): number {
  const suyas = bases.filter(b => b.conceptoId === concepto.id)
  if (suyas.length === 0) return salarioBase

  const total = suyas.reduce((suma, b) => suma + b.signo * (calculados.get(b.integraId) ?? 0), 0)
  return redondear(total)
}

function evaluar(concepto: Concepto, base: number, entrada: EntradaMotor): number {
  const p = parametrosDe(concepto)

  switch (p.tipo) {
    case 'monto_fijo':
      // Lo capturado a mano para este colaborador gana sobre el monto del catálogo: el catálogo
      // define que el concepto existe, la novedad dice cuánto es esta vez.
      return montoFijo({ monto: entrada.montosFijosPorConcepto[concepto.id] ?? p.monto })

    case 'porcentaje_sobre_base':
      return porcentajeSobreBase(base, { tasa: p.tasa, techo: p.techo, piso: p.piso })

    case 'porcentaje_sobre_excedente':
      return porcentajeSobreExcedente(base, { tasa: p.tasa, umbral: p.umbral })

    case 'tramos_progresivos':
      return tramosProgresivos(base, entrada.tramosPorConcepto[concepto.id] ?? [])

    case 'proporcional_por_dias':
      // `??` y no `||`: el catálogo pudo no fijar `diasDelPeriodo` (undefined, cae a la corrida) o
      // fijarlo en un valor propio. Un CERO acá ya no es posible — el esquema de `tipos.ts` lo
      // rechaza en la puerta — pero si `||` volviera, un cero se colaría en silencio hacia la
      // corrida en vez de quedar rechazado.
      return proporcionalPorDias(base, {
        diasCausados: entrada.diasCausados,
        diasDelPeriodo: p.diasDelPeriodo ?? entrada.diasDelPeriodo,
      })

    case 'tabla_por_antiguedad': {
      const escala = entrada.escalasPorConcepto[concepto.id] ?? []
      if (escala.length === 0) {
        throw new ErrorDeCatalogo(
          `El concepto '${concepto.clave}' es por antigüedad pero no tiene escala cargada`,
        )
      }
      return redondear(tablaPorAntiguedad(entrada.aniosDeAntiguedad, escala))
    }

    default:
      // Guarda de exhaustividad: un séptimo tipo de fórmula que se agregue a `TIPOS_FORMULA` sin
      // agregar su caso acá tiene que fallar en tiempo de ejecución, no depender solo de que
      // TypeScript lo detecte en compilación.
      throw new ErrorDeCatalogo(
        `Tipo de fórmula sin implementar en el motor: ${(p as { tipo: string }).tipo}`,
      )
  }
}
