/**
 * El conjunto de personas que ESTA persona puede ver: el resultado de `getColaboradores(ámbito,
 * alcance)`. Toda lectura de una tabla satélite se filtra por él en memoria, además de aplicar el
 * alcance en la consulta, porque no todas las lecturas existentes aplican el ámbito de empresa.
 */
export function idsDelConjunto(personas: readonly { id: string }[]): Set<string> {
  return new Set(personas.map(p => p.id))
}

/** Un conjunto vacío deja pasar NADA. Nunca se interpreta como "sin filtro". */
export function soloDelConjunto<T extends { employee_id: string }>(
  filas: readonly T[], ids: ReadonlySet<string>,
): T[] {
  return filas.filter(f => ids.has(f.employee_id))
}
