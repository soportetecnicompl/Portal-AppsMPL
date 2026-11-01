import { ErrorDeCatalogo } from '../tipos'
import type { Tramo } from '../tipos'

/**
 * Los tipos de fórmula, uno por función pura.
 *
 * Son el vocabulario cerrado del catálogo: un concepto elige uno y le pasa sus parámetros. Agregar
 * un concepto es una fila en la base; agregar un tipo es agregar una función acá, con sus tests.
 *
 * Ninguna de estas funciones sabe qué concepto la llamó ni de qué período es: reciben números y
 * devuelven un número. Es lo que las hace probables contra la ley, a mano, sin base de datos.
 */

/**
 * Dos decimales, con el medio centavo hacia +∞.
 *
 * Hacia +∞ y no "hacia arriba en valor absoluto": es lo que hace `Math.round`, así que 0.125 da
 * 0.13 pero -0.125 da -0.12, no -0.13. En los montos del dominio, que son positivos, las dos
 * lecturas coinciden; el comentario decía la que NO es, y en un negativo la diferencia es de un
 * centavo que nadie sabría explicar.
 *
 * Se aplica POR CONCEPTO y no al total, a propósito: redondeando solo el total, la suma de las
 * líneas del comprobante no cuadra con el neto, y esa diferencia de un centavo no hay forma de
 * explicarla tres meses después.
 *
 * El `+ Number.EPSILON` protege el caso de magnitud cercana a 1 (por ejemplo, 1.005 → 1.01); para
 * montos de miles de lempiras `monto + Number.EPSILON === monto` así que no cambia nada en el dominio.
 */
export function redondear(monto: number): number {
  return Math.round((monto + Number.EPSILON) * 100) / 100
}

export function montoFijo(p: { monto: number }): number {
  return redondear(p.monto)
}

/**
 * Un porcentaje sobre la base, con techo y piso.
 *
 * El techo es lo que distingue al IHSS: se cotiza sobre el techo aunque el sueldo sea el doble. Una
 * base negativa devuelve cero en vez de un monto negativo, que en una deducción sería un pago.
 */
export function porcentajeSobreBase(
  base: number,
  p: { tasa: number; techo: number | null; piso: number },
): number {
  if (!Number.isFinite(base)) {
    throw new Error('La base de cálculo no es un número utilizable')
  }
  if (p.techo !== null && p.piso > p.techo) {
    throw new ErrorDeCatalogo(
      'El piso no puede ser mayor que el techo. Revisa la configuración del concepto',
    )
  }
  if (base <= 0) return 0
  const conPiso = Math.max(base, p.piso)
  const aplicable = p.techo === null ? conPiso : Math.min(conPiso, p.techo)
  return redondear(aplicable * p.tasa)
}

/**
 * Un porcentaje sobre lo que pasa de un umbral. Es la forma del RAP, que aplica sobre el excedente
 * del techo del IHSS y no sobre el sueldo entero.
 */
export function porcentajeSobreExcedente(
  base: number,
  p: { tasa: number; umbral: number },
): number {
  if (!Number.isFinite(base)) {
    throw new Error('La base de cálculo no es un número utilizable')
  }
  const excedente = base - p.umbral
  if (excedente <= 0) return 0
  return redondear(excedente * p.tasa)
}

/**
 * La tabla progresiva del ISR.
 *
 * Cada tramo cobra su cuota fija más la tasa sobre lo que la base pasa del piso del tramo. El borde
 * exacto entra al tramo que empieza ahí, no al que termina: es la convención de la tabla del SAR y
 * la diferencia se nota en el sueldo que cae justo en el límite.
 *
 * LANZA con la tabla vacía en vez de devolver cero. Cero sería "no le toca pagar ISR", y una tabla
 * que no se cargó no es lo mismo que un sueldo exento.
 *
 * Valida que los tramos sean contiguos sin huecos ni solapes, y que solo el último pueda tener
 * hasta nulo.
 */
export function tramosProgresivos(base: number, tramos: Tramo[]): number {
  if (!Number.isFinite(base)) {
    throw new Error('La base de cálculo no es un número utilizable')
  }
  if (tramos.length === 0) {
    throw new Error('Concepto progresivo sin tramos cargados: falta configurar la tabla')
  }

  // Ordenar por desde para validar y buscar
  const tramosOrdenados = [...tramos].sort((a, b) => a.desde - b.desde)

  // Validar continuidad y hasta nulo solo al final
  for (let i = 0; i < tramosOrdenados.length; i++) {
    const tramo = tramosOrdenados[i]
    const esUltimo = i === tramosOrdenados.length - 1

    if (!esUltimo && tramo.hasta === null) {
      throw new ErrorDeCatalogo(
        `El tramo con desde=${tramo.desde} tiene hasta nulo pero no es el último. ` +
        `Solo el último tramo puede tener hasta nulo.`,
      )
    }

    // Validar contigüidad con el siguiente
    if (i < tramosOrdenados.length - 1) {
      const siguiente = tramosOrdenados[i + 1]
      // Si no es último y llegamos aquí, hasta no puede ser null (se lanzó arriba)
      // Verificamos explícitamente para que TypeScript lo vea
      if (tramo.hasta !== null) {
        if (tramo.hasta < siguiente.desde) {
          throw new ErrorDeCatalogo(
            `Hay un hueco entre el tramo desde=${tramo.desde} hasta=${tramo.hasta} ` +
            `y el siguiente desde=${siguiente.desde}. Los tramos deben ser contiguos.`,
          )
        }
        if (tramo.hasta > siguiente.desde) {
          throw new ErrorDeCatalogo(
            `Hay un solape entre el tramo desde=${tramo.desde} hasta=${tramo.hasta} ` +
            `y el siguiente desde=${siguiente.desde}. El hasta debe ser igual al siguiente desde.`,
          )
        }
      }
    }
  }

  // Validar que la base no supera el hasta del último tramo (si no es nulo)
  const ultimoTramo = tramosOrdenados[tramosOrdenados.length - 1]
  if (ultimoTramo.hasta !== null && base > ultimoTramo.hasta) {
    throw new ErrorDeCatalogo(
      `La base ${base} supera el techo del último tramo (${ultimoTramo.hasta}). ` +
      `La tabla no cubre este ingreso.`,
    )
  }

  if (base <= 0) return 0

  const tramo = tramosOrdenados
    .filter(t => base >= t.desde)
    .sort((a, b) => b.desde - a.desde)[0]

  if (!tramo) return 0
  return redondear(tramo.cuotaFija + (base - tramo.desde) * tramo.tasa)
}

/**
 * La parte de una base que corresponde a los días causados.
 *
 * Es la forma de los décimos y de quien entra o sale a mitad de período. Se topa en el entero: más
 * días causados que días del período es un error de datos, y pagar de más por un error de datos es
 * peor que pagar el entero.
 */
export function proporcionalPorDias(
  base: number,
  p: { diasCausados: number; diasDelPeriodo: number },
): number {
  if (!Number.isFinite(base)) {
    throw new Error('La base de cálculo no es un número utilizable')
  }
  if (p.diasDelPeriodo <= 0) {
    throw new Error('Concepto proporcional con un periodo de cero dias')
  }
  if (p.diasCausados <= 0) return 0
  const proporcion = Math.min(p.diasCausados / p.diasDelPeriodo, 1)
  return redondear(base * proporcion)
}

/**
 * El escalón que corresponde a una antigüedad: vacaciones, preaviso, cesantía.
 *
 * Devuelve cero antes del primer escalón —quien no cumplió el primer año todavía no causó el
 * derecho— y se queda en el último de ahí en adelante.
 */
export function tablaPorAntiguedad(
  anios: number,
  escala: { desdeAnios: number; valor: number }[],
): number {
  if (!Number.isFinite(anios)) {
    throw new Error('La antigüedad no es un número utilizable')
  }
  if (escala.length === 0) {
    throw new Error('Concepto por antiguedad sin escala cargada')
  }
  const escalon = escala
    .filter(e => anios >= e.desdeAnios)
    .sort((a, b) => b.desdeAnios - a.desdeAnios)[0]
  return escalon ? escalon.valor : 0
}
