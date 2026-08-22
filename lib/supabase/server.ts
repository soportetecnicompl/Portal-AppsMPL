import 'server-only'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Una sola instancia por proceso: antes se creaba un cliente nuevo en cada
// llamada, y hay cuatro o cinco por página.
let cliente: SupabaseClient | null = null

export function getSupabase(): SupabaseClient {
  if (!cliente) {
    cliente = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false } },
    )
  }
  return cliente
}
