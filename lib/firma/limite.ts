import 'server-only'
import { getSupabase } from '@/lib/supabase/server'

// Límite de intentos por IP sobre el enlace público de firma: 10 por ventana de 15 minutos.
// Cuenta TODO acceso al enlace (abrir la página y enviar la firma): una persona normal usa 2 o 3.

export const MAX_INTENTOS = 10
export const VENTANA_MS = 15 * 60 * 1000

/** Largo máximo de la IP guardada: un `x-forwarded-for` hostil no puede llenar la tabla. */
const MAX_IP = 64

/**
 * Registra un intento y dice si todavía está dentro del tope.
 *
 * El incremento lo hace la función SQL `rrhh_firma_registrar_intento` (`insert … on conflict do
 * update set cuenta = cuenta + 1 returning cuenta`): es una sola sentencia atómica, así que diez
 * peticiones en paralelo reciben diez números distintos. Leer y escribir por separado dejaría
 * pasar a todas.
 *
 * FALLA CERRADO: si la base no contesta o la función devuelve algo raro, no se permite. Es un
 * endpoint sin sesión; que la limitación se caiga no puede abrir la puerta.
 */
export async function registrarIntento(ip: string, ahora: Date): Promise<{ permitido: boolean }> {
  const clave = (typeof ip === 'string' ? ip.trim() : '').slice(0, MAX_IP) || 'desconocida'
  const ventana = new Date(Math.floor(ahora.getTime() / VENTANA_MS) * VENTANA_MS).toISOString()
  try {
    const { data, error } = await getSupabase().rpc('rrhh_firma_registrar_intento', {
      p_ip: clave,
      p_ventana: ventana,
    })
    if (error || typeof data !== 'number') return { permitido: false }
    return { permitido: data <= MAX_INTENTOS }
  } catch {
    return { permitido: false }
  }
}
