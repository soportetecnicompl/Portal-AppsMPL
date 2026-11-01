import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { rondaTerminada } from './destino'
import type { EstadoRonda } from './tipos'

/**
 * La mezcla diaria del Pulse, para TODAS las empresas. La llama el cron de avisos diarios
 * (`app/api/rrhh/avisos-diarios/route.ts`) como su tercer paso.
 *
 * Una ronda que termina POR FECHA (abierta con `cierra` ya pasado) no pasa por "Cerrar": sin esto
 * quedaría sin mezclar —participación y respuestas enlazables por `xmin`— hasta que alguien la
 * cerrara o abriera su página. `rrhh_pulse_mezclar` es idempotente y se rehúsa con una ronda que
 * no terminó, así que correrla de más no hace daño.
 *
 * ── Sin ámbito, a propósito ──
 * Es el mismo caso que `avisos-server.ts`: no hay sesión de la que resolver una empresa y el proceso
 * corre para todo el grupo. Por eso lee con `.from()` directo (archivo exento en `tablas.ts`, con su
 * conteo) y no con `clienteConAmbito`. No hay fuga: el resultado solo trae ids de rondas, que
 * viajan al cron y al log; ninguna respuesta ni ninguna persona.
 *
 * ── Consola ──
 * Solo el mensaje de la base y el id de la ronda (no es un dato personal). Nunca respuestas ni gente.
 * La regla del módulo es "ids de ronda sí; personas y respuestas nunca": `admin-server.ts` evita
 * incluso el id porque ahí el log sale de una acción de una persona, y acá el id es lo único que
 * permite saber qué ronda quedó sin mezclar cuando nadie estaba mirando el cron.
 */

const PAGINA = 1000 // el `max_rows` de PostgREST
const MAX_PAGINAS = 50 // tope duro: 50 000 rondas sin mezclar no es un estado normal, es un fallo

export interface ResultadoMezcla {
  mezcladas: number
  fallidas: string[]
}

type FilaCandidata = { id: string; estado: EstadoRonda; abre: string | null; cierra: string | null; mezclada_el: string | null }

/** Las rondas no mezcladas que pueden haber terminado, leídas por páginas estables (orden por id). */
async function leerCandidatas(): Promise<FilaCandidata[]> {
  const todas: FilaCandidata[] = []
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    const desde = pagina * PAGINA
    const { data, error } = await getSupabase()
      .from('rrhh_pulse_rondas')
      .select('id,estado,abre,cierra,mezclada_el')
      .in('estado', ['abierta', 'cerrada'])
      .is('mezclada_el', null)
      .order('id')
      .range(desde, desde + PAGINA - 1)
    if (error) throw new Error(`No se pudieron leer las rondas del Pulse por mezclar: ${error.message}`)
    const filas = (data ?? []) as unknown as FilaCandidata[]
    todas.push(...filas)
    if (filas.length < PAGINA) return todas
  }
  throw new Error(`Hay más de ${MAX_PAGINAS * PAGINA} rondas del Pulse sin mezclar: se corta para no recortar en silencio`)
}

/** Mezcla, una por una, las rondas ya terminadas y sin mezclar. Una que falla no frena a las demás. */
export async function mezclarRondasVencidas(hoy: string): Promise<ResultadoMezcla> {
  // El filtro de la base es grueso (estado + sin mezclar); la regla fina de "terminada" se aplica
  // acá, con la misma función que usa el resto del módulo.
  const pendientes = (await leerCandidatas()).filter(r => r.mezclada_el === null && rondaTerminada(r, hoy))

  let mezcladas = 0
  const fallidas: string[] = []
  for (const r of pendientes) {
    try {
      const { error } = await getSupabase().rpc('rrhh_pulse_mezclar', { p_ronda: r.id })
      if (error) throw new Error(error.message)
      mezcladas++
    } catch (e) {
      fallidas.push(r.id)
      console.error('Pulse: no se pudo mezclar la ronda', r.id, e instanceof Error ? e.message : 'error desconocido')
    }
  }
  return { mezcladas, fallidas }
}
