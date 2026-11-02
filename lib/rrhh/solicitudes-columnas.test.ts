import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})

const { doble } = await import('./pulse/doble-supabase')
const { getSolicitudes } = await import('./solicitudes')
const { alcanceTodos } = await import('./alcance')
const { ambitoUna } = await import('@/lib/empresas/ambito')

describe('getSolicitudes', () => {
  it('trae el flujo, las horas, el sueldo y quién aprobó como jefe: la bandeja y el historial los usan', async () => {
    doble.reiniciar()
    doble.lecturas.set('rrhh_solicitudes', { data: [], error: null })
    await getSolicitudes(ambitoUna('emp-mpl'), alcanceTodos())
    const columnas = doble.de('rrhh_solicitudes', 'select')[0]!.columnas.split(',')
    for (const c of ['flujo', 'hora_desde', 'hora_hasta', 'sueldo_propuesto', 'sueldo_confirmado', 'jefe_aprobo_email', 'destino']) {
      expect(columnas, c).toContain(c)
    }
  })
})
