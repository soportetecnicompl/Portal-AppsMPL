'use client'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { getSupabaseClient } from '@/lib/supabase/client'

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter()

  useEffect(() => {
    const sb = getSupabaseClient()
    const channel = sb
      .channel('it-manager-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'employees' },         () => router.refresh())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'assets' },            () => router.refresh())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'licenses' },          () => router.refresh())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'license_assignments'},() => router.refresh())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'activity_log' },      () => router.refresh())
      .subscribe()

    return () => { sb.removeChannel(channel) }
  }, [router])

  return <>{children}</>
}
