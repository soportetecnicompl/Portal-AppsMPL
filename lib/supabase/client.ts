'use client'
import { createClient } from '@supabase/supabase-js'

let instance: ReturnType<typeof createClient> | null = null

export function getSupabaseClient() {
  if (!instance) {
    instance = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    )
  }
  return instance
}

/**
 * Cliente para subir con `uploadToSignedUrl`: la autorización viene del token
 * firmado que emite el servidor, no de la clave anónima, y el bucket sigue
 * siendo privado. Sin sesión persistente: solo se usa para la subida.
 */
export function getSupabaseBrowser() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } },
  )
}
