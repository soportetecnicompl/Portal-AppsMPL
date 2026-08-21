/**
 * Reglas de los equipos vinculados: qué puede colgar de qué, y qué arrastra
 * asignar o liberar un equipo principal.
 *
 * Módulo PURO: recibe la lista de equipos, así que no sabe de la base y se
 * prueba sin ella. Es la lógica que más se puede equivocar de la función — un
 * candidato mal calculado deja armar una cadena que la cascada no sabe
 * recorrer, y una consecuencia mal redactada le quita el monitor a alguien sin
 * avisar.
 *
 * La jerarquía es de UN nivel: un hijo nunca tiene hijos. La base lo garantiza
 * con el trigger `assets_un_solo_nivel`; acá se asume.
 */

export interface EquipoVinculable {
  id: string
  parent_id: string | null
  brand: string
  model: string
  serie: string
  assigned_to_id: string | null
  employee?: { first_name: string; last_name: string } | null
}

/**
 * "Dell P2419 · M1", sin separadores colgando cuando falta el modelo o la serie.
 *
 * Pide solo los tres campos que usa, a propósito: así se puede llamar con la
 * fila recortada que devuelve un `select('brand,model,serie')` sin inventar los
 * demás campos.
 */
export function etiquetaEquipo(e: Pick<EquipoVinculable, 'brand' | 'model' | 'serie'>): string {
  const nombre = [e.brand, e.model].filter(Boolean).join(' ')
  return e.serie ? `${nombre} · ${e.serie}` : nombre
}

/** Los hijos directos de un equipo. Al ser un solo nivel, no hay nietos. */
export function hijosDe<T extends { id: string; parent_id: string | null }>(
  equipos: T[],
  padreId: string,
): T[] {
  return equipos.filter(e => e.parent_id === padreId)
}

function tieneHijos(equipos: { parent_id: string | null }[], id: string): boolean {
  return equipos.some(e => e.parent_id === id)
}

/**
 * ¿Puede `candidatoId` pasar a colgar de `padreId`?
 *
 * Cuatro razones para decir no, y las cuatro existen por la regla de un nivel:
 * es el mismo equipo, el candidato ya cuelga de alguien, el candidato ya tiene
 * hijos (entonces es padre y no puede ser hijo), o el padre propuesto ya cuelga
 * de otro.
 */
export function puedeSerHijo(
  equipos: EquipoVinculable[],
  candidatoId: string,
  padreId: string,
): boolean {
  if (candidatoId === padreId) return false

  const candidato = equipos.find(e => e.id === candidatoId)
  const padre = equipos.find(e => e.id === padreId)
  if (!candidato || !padre) return false

  if (candidato.parent_id !== null) return false
  if (tieneHijos(equipos, candidato.id)) return false
  if (padre.parent_id !== null) return false

  return true
}

/** Los equipos que pueden pasar a colgar de `padreId`. */
export function candidatosAHijo<T extends EquipoVinculable>(equipos: T[], padreId: string): T[] {
  return equipos.filter(e => puedeSerHijo(equipos, e.id, padreId))
}

/** Los equipos de los que `hijoId` podría colgar. */
export function candidatosAPadre<T extends EquipoVinculable>(equipos: T[], hijoId: string): T[] {
  return equipos.filter(e => puedeSerHijo(equipos, hijoId, e.id))
}

function nombreDe(e: EquipoVinculable): string {
  return e.employee ? `${e.employee.first_name} ${e.employee.last_name}` : 'otra persona'
}

/**
 * Frases para el diálogo de confirmación al asignar el equipo principal.
 *
 * Un hijo que ya está con alguien se redacta distinto a propósito: confirmar se
 * lo quita a esa persona, y eso no debe pasar en silencio.
 */
export function consecuenciasAlAsignar(equipos: EquipoVinculable[], padreId: string): string[] {
  return hijosDe(equipos, padreId).map(h =>
    h.assigned_to_id
      ? `${etiquetaEquipo(h)} se le quita a ${nombreDe(h)}`
      : `Se asigna también ${etiquetaEquipo(h)}`,
  )
}

/** Frases para el diálogo al liberar: solo los hijos que hoy están asignados. */
export function consecuenciasAlLiberar(equipos: EquipoVinculable[], padreId: string): string[] {
  return hijosDe(equipos, padreId)
    .filter(h => h.assigned_to_id)
    .map(h => `Se libera también ${etiquetaEquipo(h)}`)
}
