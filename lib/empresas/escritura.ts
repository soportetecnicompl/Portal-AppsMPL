// Una escritura ACOTADA por ámbito que no tocó ninguna fila NO es un éxito.
//
// ── El problema que resuelve, y por qué necesita un módulo ──
// `aplicarAmbito` sobre un `update` hace lo correcto —no deja escribir fuera de la empresa— pero
// lo hace en SILENCIO: PostgREST devuelve `error: null` cuando el filtro no encontró nada, igual
// que cuando actualizó la fila. Quien llama lee `if (error) …` y devuelve `{ ok: true }` sobre una
// escritura que nunca ocurrió. Peor: las acciones que además dejan un renglón en `rrhh_movimientos`
// terminan con una bitácora que afirma un cambio que no pasó.
//
// El único modo de distinguir los dos casos es pedirle a PostgREST las filas afectadas
// (`.select(...)` sobre el propio `update`) y contarlas. Esta función es ese conteo, aparte del IO
// para que la decisión —qué cuenta como escritura fallida y qué mensaje se da— se pueda probar.
//
// Es puro a propósito, mismo molde que `ambito.ts`: recibe la forma mínima de la respuesta de
// PostgREST y no la importa de supabase-js.

/** Lo mínimo que se necesita de la respuesta de un `update(...).select(...)` de PostgREST. */
export interface RespuestaDeEscritura {
  data: unknown[] | null
  error: { message: string } | null
}

/**
 * El mensaje de una escritura acotada que no tocó ninguna fila. Exportado para que quien necesita
 * distinguir «el filtro no encontró la fila» de «la base falló» (el estado que cambió mientras tanto,
 * en los permisos por etapas) compare contra el MISMO texto en vez de copiarlo.
 */
export const mensajeSinFilas = (sujeto: string) => `${sujeto} no existe o está fuera de tu ámbito`

/**
 * El mensaje de error de una escritura acotada, o `null` si de verdad escribió.
 *
 * Devuelve una cadena y no un `Resultado` porque en este repo conviven dos formas del resultado de
 * una acción (`{ error }` y `{ ok: false, error }`); cada llamador envuelve el mensaje en la suya.
 *
 * `sujeto` es el sustantivo con el que arranca el mensaje —"Ese colaborador", "Ese departamento"—
 * para que el texto diga QUÉ no se encontró. El final es siempre el mismo, "no existe o está fuera
 * de tu ámbito", y es deliberadamente ambiguo: distinguir "no existe" de "existe en otra empresa"
 * convertiría el mensaje en un oráculo para averiguar quién está en el grupo.
 *
 * `data: null` se trata como cero filas. Pasa cuando quien llama olvidó el `.select()`, y en ese
 * caso fallar cerrado es lo correcto: el error se ve en la primera prueba, mientras que dar por
 * buena la escritura devolvería justo el éxito silencioso que esto viene a cerrar.
 */
export function errorDeEscrituraAcotada(
  respuesta: RespuestaDeEscritura,
  sujeto: string,
): string | null {
  if (respuesta.error) return respuesta.error.message
  if (!respuesta.data || respuesta.data.length === 0) {
    return mensajeSinFilas(sujeto)
  }
  return null
}
