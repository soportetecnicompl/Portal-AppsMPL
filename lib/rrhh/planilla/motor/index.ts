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
  validarEntrada(entrada)

  const orden = ordenarConceptos(entrada.conceptos, entrada.bases)
  const idsEnLaCorrida = new Set(entrada.conceptos.map(c => c.id))

  // Lo ya calculado, para que los conceptos que vienen después puedan armar su base con esto.
  const montoPorConcepto = new Map<string, number>()
  const lineas: LineaCalculada[] = []

  for (const concepto of orden) {
    const base = baseDe(concepto, entrada.bases, montoPorConcepto, idsEnLaCorrida, entrada.salarioBase)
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
 * Las validaciones del BORDE: lo que llega de afuera, antes de evaluar nada.
 *
 * Las guardas de finitud de `formulas.ts` cubren `base`, que es un valor INTERNO ya calculado por
 * el motor. Los campos de `EntradaMotor` llegan de afuera y no las tenían: un `NaN` en
 * `diasCausados` se colaba entero (los guards de `<= 0` no atrapan NaN) y salía como `monto: NaN` y
 * `neto: NaN`, sin lanzar. Una novedad negativa sobre una DEDUCCIÓN era peor: -5000 capturado daba
 * un neto de 20000 con un sueldo de 15000, o sea un pago disfrazado de descuento.
 *
 * Es `Error` y no `ErrorDeCatalogo` a propósito: acá no hay nada mal configurado, hay un DATO malo.
 * Quien lo tiene que arreglar no va a la pantalla del catálogo, va a la novedad que capturó.
 *
 * Se corre ANTES del primer `evaluar` porque si no, un catálogo que lanza por otra razón taparía
 * el error de datos y quien lo lee iría a arreglar lo que no era.
 */
function validarEntrada(entrada: EntradaMotor): void {
  const numericos: [string, number][] = [
    ['salarioBase', entrada.salarioBase],
    ['diasCausados', entrada.diasCausados],
    ['diasDelPeriodo', entrada.diasDelPeriodo],
    ['aniosDeAntiguedad', entrada.aniosDeAntiguedad],
  ]
  for (const [campo, valor] of numericos) {
    if (!Number.isFinite(valor)) {
      throw new Error(`El campo '${campo}' de la corrida no es un número utilizable: ${valor}`)
    }
  }

  const porId = new Map(entrada.conceptos.map(c => [c.id, c]))
  for (const [conceptoId, monto] of Object.entries(entrada.montosFijosPorConcepto)) {
    // La clave si el concepto vino en la corrida; el id si no, que es mejor que no decir nada.
    const nombre = porId.get(conceptoId)?.clave ?? conceptoId

    if (!Number.isFinite(monto)) {
      throw new Error(
        `La novedad capturada para el concepto '${nombre}' no es un número utilizable: ${monto}`,
      )
    }
    if (monto < 0) {
      throw new Error(
        `La novedad capturada para el concepto '${nombre}' es negativa (${monto}). Sobre una deducción, un monto negativo sería un pago.`,
      )
    }

    // Una novedad solo la puede recibir un `monto_fijo`: es el único tipo cuyo monto la novedad
    // reemplaza. Sobre cualquier otro se descartaba en silencio — quien capturó 999 sobre el IHSS
    // se iba creyendo que lo había cambiado.
    const concepto = porId.get(conceptoId)
    if (concepto && concepto.tipoFormula !== 'monto_fijo') {
      throw new Error(
        `Se capturó una novedad para el concepto '${concepto.clave}', que se calcula con '${concepto.tipoFormula}' y no con 'monto_fijo': su monto sale de su fórmula, no de una captura.`,
      )
    }
  }
}

/**
 * La base de un concepto: la suma de los conceptos que la integran, con su signo.
 *
 * Un concepto sin base declarada se calcula sobre el salario base. Es el caso del IHSS de un
 * catálogo mínimo, y evita tener que declarar una base para lo más común.
 *
 * LANZA si una base declarada apunta a un concepto que no vino en la corrida. `ordenarConceptos`
 * ignora esas mismas bases —ver el comentario gemelo en orden.ts— y las dos cosas son correctas:
 * ORDENAR sin ella se puede, VALUARLA en cero no. Si el concepto que forma tu base no aplica en
 * este período, tu base cambió de significado y nadie decidió eso. Con `signo: -1` se ve solo: el
 * ISR sobre `sueldo − ihss` con el IHSS afuera se calculaba sobre el sueldo entero y deducía de
 * más. Que la corrida se caiga es correcto; que pague mal, no. No unificar con orden.ts.
 */
function baseDe(
  concepto: Concepto,
  bases: BaseDeclarada[],
  calculados: Map<string, number>,
  idsEnLaCorrida: Set<string>,
  salarioBase: number,
): number {
  const suyas = bases.filter(b => b.conceptoId === concepto.id)
  if (suyas.length === 0) return salarioBase

  const total = suyas.reduce((suma, b) => {
    if (!idsEnLaCorrida.has(b.integraId)) {
      throw new ErrorDeCatalogo(
        `El concepto '${concepto.clave}' declara en su base al concepto '${b.integraId}', que no vino en esta corrida. Si no aplica a esta empresa o está fuera de vigencia, hay que decidir qué pasa con esta base en vez de calcularla como cero.`,
      )
    }

    const monto = calculados.get(b.integraId)
    if (monto === undefined) {
      // Inalcanzable mientras `ordenarConceptos` haga su trabajo: está en la corrida y todavía no
      // se calculó, o sea que el orden topológico se rompió. Lanza en vez de caer a cero, que es
      // justo el silencio que este arreglo vino a sacar.
      throw new Error(
        `Orden interno inconsistente: '${concepto.clave}' se evaluó antes que '${b.integraId}', que integra su base.`,
      )
    }

    return suma + b.signo * monto
  }, 0)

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
