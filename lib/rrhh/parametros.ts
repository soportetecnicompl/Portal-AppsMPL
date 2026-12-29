/**
 * Cargar un parámetro legal desde el portal, sin pasar por el SQL Editor.
 *
 * ── Por qué NO es lo mismo que una política interna ──
 * `rrhh_politicas` guarda lo que decide la gerencia: se cambia y listo, no hay historia que
 * preservar. `rrhh_parametros_legales` guarda lo que manda una norma, y está VERSIONADA por una
 * razón concreta: una incapacidad de marzo se reparte con la regla que regía en marzo, aunque se
 * registre en agosto. Si cambiar el número pisara el anterior, esa incapacidad pasaría a
 * recalcularse con una regla que no existía cuando ocurrió.
 *
 * ── Corregir y versionar son dos cosas, y hay que elegir ──
 * Es la decisión que este módulo obliga a tomar, y la que más importa:
 *
 *   CORREGIR   — el número estaba mal. Se tecleó 3 donde decía 30. Nunca rigió el 3, así que se
 *                arregla en su lugar y no queda historia: inventar que "del 1 de enero al 15 de
 *                marzo fueron 3 días" sería registrar como hecho algo que no pasó.
 *   VERSIONAR  — la norma cambió. El 3 rigió de verdad hasta cierta fecha y desde ahí rige otro.
 *                Se cierra la vigencia anterior y se abre una nueva.
 *
 * Elegir mal en cualquiera de los dos sentidos corrompe el cálculo de un período pasado, y ninguna
 * pantalla puede adivinar cuál es: sólo lo sabe quien carga el dato.
 *
 * ── La fuente es obligatoria ──
 * Un parámetro legal sin la norma de la que sale no se puede defender ni revisar después. Si quien
 * lo carga no puede decir de dónde salió, el problema no es el formulario: es que todavía no está
 * confirmado, y ése es justamente el estado que el `valor` nulo representa.
 *
 * Módulo PURO: sin Supabase y sin `new Date()`.
 */

export type Intencion = 'corregir' | 'versionar'

export const UNIDADES_PARAMETRO = ['dias_calendario', 'dias_habiles'] as const
export type UnidadParametro = (typeof UNIDADES_PARAMETRO)[number]

export const ETIQUETA_UNIDAD_PARAMETRO: Record<UnidadParametro, string> = {
  dias_calendario: 'días calendario',
  dias_habiles: 'días hábiles',
}

/**
 * Tope de días que puede pagar el patrono antes del subsidio.
 *
 * No pretende ser una regla legal: es el filtro de un tecleo. Los parámetros son `numeric` y un
 * cero de más convierte "3 días" en "30" sin que nada chille. El tope es holgado a propósito —
 * cualquier plazo real de incapacidad cabe muy por debajo.
 */
export const TOPE_DIAS_PARAMETRO = 365

export interface ParametroActual {
  valor: number | null
  vigente_desde: string
}

export interface EntradaCarga {
  /** `null` vuelve el parámetro a "sin confirmar", que es un estado válido y no un borrado. */
  valor: number | null
  unidad: string
  fuente: string
  nota: string
  /** Sólo para versionar: desde cuándo rige el número nuevo. */
  vigenteDesde?: string
}

export type PlanDeCarga =
  /** La fila sembrada sigue en null: se completa en su lugar. No hay nada que versionar. */
  | { modo: 'primera_carga' }
  /** El número estaba mal y nunca rigió: se corrige sin dejar historia. */
  | { modo: 'correccion' }
  /** La norma cambió: se cierra la vigencia anterior y se abre una nueva. */
  | { modo: 'nueva_vigencia'; cierraEl: string; desde: string }

export function esUnidadDeParametro(u: string): u is UnidadParametro {
  return (UNIDADES_PARAMETRO as readonly string[]).includes(u)
}

const MS_DIA = 86_400_000

/** El día anterior a una fecha ISO. La aritmética va en UTC: no hay zona que corra un día. */
export function diaAnterior(iso: string): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) - MS_DIA).toISOString().slice(0, 10)
}

function esFecha(iso: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && Number.isFinite(Date.parse(`${iso}T00:00:00Z`))
}

/**
 * Qué hay que escribir para dejar el parámetro como se pide, o por qué no se puede.
 *
 * Devuelve el PLAN y no ejecuta nada: así la regla —cuándo se corrige y cuándo se versiona— se
 * prueba sin una base de datos, y la acción que escribe no tiene ninguna decisión propia que
 * pueda separarse de ésta.
 */
export function planDeCarga(
  actual: ParametroActual,
  entrada: EntradaCarga,
  intencion: Intencion,
): { ok: true; plan: PlanDeCarga } | { ok: false; error: string } {
  if (!esUnidadDeParametro(entrada.unidad)) {
    return { ok: false, error: 'Esa unidad no existe: tiene que ser días calendario o días hábiles' }
  }

  if (entrada.valor !== null) {
    if (!Number.isInteger(entrada.valor) || entrada.valor < 0) {
      return { ok: false, error: 'Los días tienen que ser un número entero de cero o más' }
    }
    if (entrada.valor > TOPE_DIAS_PARAMETRO) {
      return {
        ok: false,
        error: `${entrada.valor} días es más de lo que cualquier plazo de incapacidad admite ` +
          `(el tope es ${TOPE_DIAS_PARAMETRO}). Revisá si sobra un dígito.`,
      }
    }
    if (entrada.fuente.trim() === '') {
      return {
        ok: false,
        error: 'Escribí de qué norma sale el número —el decreto, el artículo, el acuerdo—. Un ' +
          'parámetro legal sin fuente no se puede revisar después, y si todavía no se sabe de ' +
          'dónde viene, lo correcto es dejarlo sin confirmar.',
      }
    }
  }

  // Sin valor anterior no hay historia que preservar: la fila sembrada se completa donde está,
  // pida lo que pida quien carga. Versionar acá crearía una vigencia cerrada que nunca rigió.
  if (actual.valor === null) return { ok: true, plan: { modo: 'primera_carga' } }

  if (intencion === 'corregir') return { ok: true, plan: { modo: 'correccion' } }

  const desde = (entrada.vigenteDesde ?? '').trim()
  if (!esFecha(desde)) {
    return { ok: false, error: 'Para registrar un cambio de norma hace falta desde qué fecha rige' }
  }
  if (desde <= actual.vigente_desde) {
    return {
      ok: false,
      error: `La vigencia nueva tiene que empezar después del ${actual.vigente_desde}, que es ` +
        `cuando empezó la que está rigiendo. Si lo que querés es arreglar un número mal ` +
        `tecleado, eso es una corrección y no un cambio de norma.`,
    }
  }

  return { ok: true, plan: { modo: 'nueva_vigencia', cierraEl: diaAnterior(desde), desde } }
}

/**
 * Qué le falta a un parámetro para poder usarse, en palabras.
 *
 * `null` cuando está listo. Es la frase que la pantalla muestra al lado de cada uno: sin ella, una
 * fila con el valor vacío se lee igual que una recién creada, y el motivo por el que la
 * incapacidad no reparte queda a dos pantallas de distancia.
 */
export function loQueFalta(p: { valor: number | null; fuente: string }): string | null {
  if (p.valor === null) return 'Falta que Recursos Humanos lo confirme'
  if (p.fuente.trim() === '') return 'Cargado sin decir de qué norma sale'
  return null
}
