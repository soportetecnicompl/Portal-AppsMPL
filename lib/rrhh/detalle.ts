import { antiguedad } from './organigrama'

/**
 * Dependientes, educación e historial laboral: el detalle del expediente.
 *
 * Este archivo es PURO — la parte que toca la base vive en detalle-server.ts. Ninguna de las tres
 * tablas contiene compensación: son datos personales y los protege el ALCANCE, no
 * `canSeeCompensation`. `rrhh_historial_laboral` no guarda el salario de empleos anteriores a
 * propósito: no le sirve a MPL y solo agrandaría la superficie de datos sensibles.
 */

export interface DependienteBase {
  nombre: string
  porcentaje: number | null
  es_beneficiario: boolean
  activo: boolean
}

type Resultado = { ok: true } | { ok: false; error: string }

/** A centavos para sumar sin flotantes: la columna es numeric(5,2). */
const aCentesimas = (n: number) => Math.round(n * 100)

/**
 * Los porcentajes de los beneficiarios designados suman exactamente 100.
 *
 * La base NO puede imponerlo: su CHECK acota el porcentaje de UNA fila, pero un CHECK no puede
 * mirar las otras. Es la misma clase de regla que el ciclo del organigrama.
 *
 * Y no es formalismo: si no suman 100, el día que haya que pagar un beneficio queda una parte sin
 * dueño — que es exactamente el día en que nadie quiere descubrir el error.
 *
 * La suma se hace en centésimas y no en flotantes porque 33.34 + 33.33 + 33.33 en punto flotante
 * no da 100 exacto, y un reparto legítimo se rechazaría por un problema de representación.
 */
export function validarBeneficiarios(dependientes: readonly DependienteBase[]): Resultado {
  const designados = dependientes.filter(d => d.activo && d.es_beneficiario)
  if (designados.length === 0) return { ok: true }

  const sinPorcentaje = designados.filter(d => d.porcentaje === null || d.porcentaje === undefined)
  if (sinPorcentaje.length > 0) {
    return {
      ok: false,
      error: `Falta el porcentaje de ${sinPorcentaje.map(d => d.nombre).join(', ')}. ` +
        'Todos los beneficiarios designados necesitan uno.',
    }
  }

  const suma = designados.reduce((s, d) => s + aCentesimas(d.porcentaje!), 0)
  if (suma !== 10_000) {
    const legible = (suma / 100).toFixed(2).replace(/\.00$/, '')
    return {
      ok: false,
      error: `Los porcentajes de los beneficiarios suman ${legible}% y tienen que sumar 100%.`,
    }
  }
  return { ok: true }
}

/** Resumen para la interfaz: cuántos beneficiarios hay y si el reparto está completo. */
export function resumirBeneficiarios(dependientes: readonly DependienteBase[]) {
  const designados = dependientes.filter(d => d.activo && d.es_beneficiario)
  const suma = designados.reduce((s, d) => s + aCentesimas(d.porcentaje ?? 0), 0) / 100
  return {
    cuantos: designados.length,
    suma,
    // Sin designados no está incompleto: no hay nada que repartir todavía.
    completo: designados.length === 0 || aCentesimas(suma) === 10_000,
  }
}

/**
 * Edad en años cumplidos. Reutiliza `antiguedad`, que ya resuelve el calendario, los años
 * bisiestos y el caso del 29 de febrero — una edad y una antigüedad son el mismo cálculo.
 */
export function edadDe(fechaNacimiento: string | null | undefined, hoy: string): number | null {
  return antiguedad(fechaNacimiento, hoy)?.anios ?? null
}
