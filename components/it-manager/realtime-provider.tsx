'use client'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { getSupabaseClient } from '@/lib/supabase/client'

// Escucha un ping de Broadcast (canal público, sin datos) que el servidor emite
// tras cada mutación de it-manager (ver lib/it-manager/realtime.ts). Reemplaza la
// suscripción `postgres_changes`, que exigía a la clave anónima permiso de lectura
// sobre las tablas y por tanto filtraba PII. Aquí no viaja ningún dato: solo se
// dispara un refresh.
export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter()

  useEffect(() => {
    const sb = getSupabaseClient()
    const channel = sb
      .channel('it-manager')
      .on('broadcast', { event: 'changed' }, () => router.refresh())
      .subscribe()

    return () => { sb.removeChannel(channel) }
  }, [router])

  return <>{children}</>
}
