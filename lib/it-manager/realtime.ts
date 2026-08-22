import 'server-only'

const TOPIC = 'it-manager'

/**
 * Notifica a los clientes del portal IT Manager que hubo un cambio, para que
 * refresquen. Usa un canal PÚBLICO de Broadcast de Supabase Realtime con un
 * mensaje SIN datos (solo un ping): a diferencia de `postgres_changes`, no
 * requiere que `anon` tenga permiso de lectura sobre las tablas, así que no
 * expone PII tras el bloqueo de la clave anónima (migración de seguridad C1).
 *
 * Es best-effort: si el envío falla, la mutación no debe romperse.
 */
export async function notifyITManagerChange(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return

  try {
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        messages: [{ topic: TOPIC, event: 'changed', payload: {} }],
      }),
      cache: 'no-store',
    })
  } catch {
    // best-effort: un fallo de realtime no debe romper la mutación
  }
}
