/**
 * Navegación por teclado del patrón de pestañas de WAI-ARIA.
 *
 * Es la parte que se puede equivocar (el envolver de la última a la primera y
 * el caso de una pestaña activa que ya no está en la lista), así que vive acá
 * como función pura en vez de dentro del hook: el hook solo mueve el foco.
 */
export function siguientePestana<T extends string>(
  ids: readonly T[],
  activa: string,
  tecla: string,
): T | null {
  if (ids.length === 0) return null

  const i = ids.indexOf(activa as T)

  switch (tecla) {
    case 'Home':
      return ids[0]
    case 'End':
      return ids[ids.length - 1]
    case 'ArrowRight':
      // Si la activa no está en la lista, se arranca por la primera en vez de
      // aterrizar en un índice arbitrario.
      return i === -1 ? ids[0] : ids[(i + 1) % ids.length]
    case 'ArrowLeft':
      return i === -1 ? ids[0] : ids[(i - 1 + ids.length) % ids.length]
    default:
      return null
  }
}
