/**
 * Las copias de conflicto que deja OneDrive, y por qué el repo tiene que saber de ellas.
 *
 * El repo entero —`.git` incluido— vive en una carpeta de OneDrive y se trabaja desde dos máquinas.
 * Cuando las dos tocan el mismo archivo, OneDrive no avisa: guarda una segunda copia con el nombre
 * de la máquina pegado al final, `page.tsx` → `page-NEFI-PC.tsx`, y sigue como si nada.
 *
 * El 2026-09-18 había 75. Ninguna traía trabajo perdido —74 eran fotos de julio y agosto que
 * seguían en `git log`, la otra un archivo que genera Next— pero todas ROMPÍAN la verificación:
 * ESLint, `tsc` y los tests que recorren el repo con `readdir` las leían como archivos del
 * proyecto. Daban 7 errores de lint y 3 tests en rojo que no eran de nadie, y el ruido tapaba lo
 * que sí importaba.
 *
 * `.gitignore` no alcanza para eso: sirve para no commitearlas, pero ESLint tiene su propio
 * `ignores`, `tsc` su `exclude` y los tests su `readdir`. Cada puerta hay que cerrarla en su
 * idioma; esta función es la que usan las que corren en JavaScript.
 */

/**
 * Las máquinas que sincronizan esta carpeta. Es la lista que hay que tocar cuando entre una nueva:
 * el nombre sale tal cual del sufijo que puso OneDrive.
 */
export const MAQUINAS_ONEDRIVE = ['NEFI-PC', 'Dell-29'] as const

/**
 * ¿Este nombre de archivo es una copia de conflicto?
 *
 * Pide el GUION delante del nombre de la máquina, que es como las nombra OneDrive. Sin esa
 * exigencia, un documento que se llamara `NEFI-PC.md` —notas sobre esa máquina, por ejemplo—
 * quedaría invisible para el lint y para los tests sin que nadie se entere.
 *
 * Compara sin distinguir mayúsculas porque Windows tampoco las distingue, y el sufijo llega escrito
 * como esté puesto el nombre del equipo.
 */
export function esCopiaDeConflicto(nombre: string): boolean {
  const enMinusculas = nombre.toLowerCase()
  return MAQUINAS_ONEDRIVE.some(maquina => enMinusculas.includes(`-${maquina.toLowerCase()}`))
}
