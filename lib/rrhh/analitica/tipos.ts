/** Un rango de fechas ISO, ambos extremos incluidos. */
export interface Rango {
  desde: string
  hasta: string
}

/**
 * Lo que la analítica necesita de una persona. Un `Colaborador` (lib/rrhh/types.ts) es asignable a
 * esto: se declara aparte para que los tests armen personas sin inventar nombres ni correos.
 */
export interface PersonaAnalitica {
  id: string
  empresa_id: string | null
  departamento_id: string | null
  sede: string
  estado_laboral: string
  start_date: string | null
  end_date: string | null
}
