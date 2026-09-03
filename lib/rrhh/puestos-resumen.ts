// Qué hay DETRÁS de cada puesto: cuánta gente lo ocupa y con qué contratos.
//
// Módulo PURO. Entra el padrón y los contratos vigentes, sale un resumen por puesto.
//
// ── Por qué se deriva y no se guarda ──
// `rrhh_puestos` no tiene —ni va a tener— una columna "cuántas personas" ni "qué contratos". Un
// contador denormalizado es la forma más común de que un catálogo empiece a mentir: alguien mueve
// a una persona de puesto, el contador no se entera, y desde ahí los dos números discrepan sin que
// nadie sepa cuál es el bueno. Es la misma decisión que el saldo de vacaciones.
//
// ── Por qué el tipo de contrato es del PUESTO y no de la persona ──
// No lo es, y por eso este módulo se llama "resumen". `rrhh_contratos` cuelga de `employees`, no
// de `rrhh_puestos`: un contrato es de una persona. Lo que se muestra al lado del puesto es la
// composición REAL de quienes lo ocupan hoy — "3 personas: 2 permanentes, 1 temporal" — que es lo
// que hace falta para saber cómo se está usando ese puesto. No es una regla del puesto: si mañana
// entra alguien con otro tipo de contrato, el resumen cambia, y está bien que cambie.

/** Lo mínimo que hace falta de una persona del padrón. */
export interface PersonaDePuesto {
  id: string
  puesto_id: string | null
}

/** Lo mínimo que hace falta de un contrato vigente. */
export interface ContratoDePuesto {
  employee_id: string
  tipo: string
  jornada: string
}

export interface ResumenPuesto {
  personas: number
  /** Cuántas personas por tipo de contrato, ordenado de mayor a menor. */
  porTipo: { tipo: string; cuantas: number }[]
  /** Cuántas trabajan a jornada parcial. Cero es el caso normal y por eso se reporta aparte. */
  parciales: number
  /**
   * Personas del puesto SIN contrato vigente.
   *
   * Se cuenta y se muestra en vez de ignorarse: alguien ocupando un puesto sin contrato registrado
   * es un hueco del expediente, y sumarlo en silencio a "sin tipo" lo escondería justo de quien
   * tiene que llenarlo.
   */
  sinContrato: number
}

/**
 * El resumen de cada puesto, indexado por `puesto_id`.
 *
 * Sólo aparecen los puestos que tienen al menos una persona: quien llama usa `?? RESUMEN_VACIO`
 * para el resto. Devolver una entrada por puesto obligaría a pasarle también el catálogo, y este
 * módulo no necesita saber qué puestos existen — sólo quién ocupa cuál.
 */
export function resumirPuestos(
  personas: readonly PersonaDePuesto[],
  contratos: readonly ContratoDePuesto[],
): Map<string, ResumenPuesto> {
  // Un contrato por persona: si hubiera dos vigentes —que la base no impide— gana el primero, y
  // contar los dos inflaría el total por encima de la cantidad de personas.
  const contratoDe = new Map<string, ContratoDePuesto>()
  for (const c of contratos) if (!contratoDe.has(c.employee_id)) contratoDe.set(c.employee_id, c)

  const acumulado = new Map<string, { personas: number; tipos: Map<string, number>; parciales: number; sinContrato: number }>()

  for (const p of personas) {
    if (!p.puesto_id) continue
    let a = acumulado.get(p.puesto_id)
    if (!a) {
      a = { personas: 0, tipos: new Map(), parciales: 0, sinContrato: 0 }
      acumulado.set(p.puesto_id, a)
    }
    a.personas++

    const c = contratoDe.get(p.id)
    if (!c) { a.sinContrato++; continue }
    a.tipos.set(c.tipo, (a.tipos.get(c.tipo) ?? 0) + 1)
    if (c.jornada === 'parcial') a.parciales++
  }

  const resumen = new Map<string, ResumenPuesto>()
  for (const [puestoId, a] of acumulado) {
    resumen.set(puestoId, {
      personas: a.personas,
      // De mayor a menor, y a igual cantidad por nombre: el orden no puede depender del orden en
      // que llegaron las filas, o la lista se reacomoda sola entre recargas.
      porTipo: [...a.tipos.entries()]
        .map(([tipo, cuantas]) => ({ tipo, cuantas }))
        .sort((x, y) => y.cuantas - x.cuantas || x.tipo.localeCompare(y.tipo)),
      parciales: a.parciales,
      sinContrato: a.sinContrato,
    })
  }
  return resumen
}

export const RESUMEN_VACIO: ResumenPuesto = {
  personas: 0, porTipo: [], parciales: 0, sinContrato: 0,
}

/** Etiquetas de los cuatro tipos del CHECK de `rrhh_contratos.tipo`. */
export const ETIQUETA_CONTRATO: Record<string, string> = {
  permanente: 'permanente',
  temporal: 'temporal',
  servicios: 'servicios',
  pasantia: 'pasantía',
}

/** El tipo tal cual si no se conoce: un CHECK que crezca no debe volver la fila invisible. */
export const etiquetaContrato = (tipo: string) => ETIQUETA_CONTRATO[tipo] ?? tipo
