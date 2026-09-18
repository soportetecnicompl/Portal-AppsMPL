import { ErrorDeCatalogo } from '../tipos'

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
 * Dos decimales, con el medio centavo hacia arriba.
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
  if (base <= 0) return 0
  if (p.techo !== null && p.piso > p.techo) {
    throw new ErrorDeCatalogo(
      'El piso no puede ser mayor que el techo. Revisa la configuración del concepto',
    )
  }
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
