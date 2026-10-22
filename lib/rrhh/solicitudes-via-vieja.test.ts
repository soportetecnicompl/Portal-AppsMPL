import { beforeEach, describe, expect, it, vi } from 'vitest'
import { doble } from './pulse/doble-supabase'
import { ANA, T1 } from './tramites/fixtures'

/**
 * NOTA I6 del ledger: la vía de una etapa (`crearSolicitud`) ya no crea vacaciones ni Home Office a
 * quien no tiene `canEdit`: esos se piden por "Nueva solicitud" (flujo 2, con etapa de RRHH). RRHH,
 * capturando por otra persona, sigue pudiendo.
 */

const m = vi.hoisted(() => ({ role: 'jefatura' }))

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('next/server', () => ({ after: () => undefined }))
vi.mock('./notificaciones-server', () => ({ notificar: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('@/lib/fechas', () => ({ fechaEnHonduras: () => '2026-10-17' }))
vi.mock('./guard', async () => {
  const { buildPerms } = await import('./permissions')
  const { alcanceTodos } = await import('./alcance')
  const { ambitoUna } = await import('@/lib/empresas/ambito')
  return {
    requireRrhhPerms: async () => ({
      email: 'quien@mpl.hn', perms: buildPerms(m.role as never), alcance: alcanceTodos(), ambito: ambitoUna('emp-mpl'),
    }),
  }
})
vi.mock('./solicitudes', () => ({
  getFeriados: async () => ({ fechas: new Set<string>(), aniosConMoviles: new Set([2026]) }),
  getSolicitud: async () => null,
}))
vi.mock('./saldo-server', () => ({ getDisponible: async () => 30 }))
vi.mock('./politicas', () => ({ getPoliticaAnticipacion: async () => null }))
vi.mock('./anticipacion', () => ({ validarAnticipacion: () => ({ ok: true, excepcion: '' }) }))

const { crearSolicitud } = await import('./solicitudes-actions')

const datos = (tipo: 'vacaciones' | 'home_office' | 'permiso_con_sueldo') => ({
  employeeId: ANA, tipo, desde: '2026-11-02', hasta: '2026-11-06', motivo: '',
})

beforeEach(() => {
  doble.reiniciar()
  doble.escrituras.set('rrhh_solicitudes', { data: [{ id: T1 }], error: null })
})

describe('crearSolicitud y los tipos de los permisos guiados', () => {
  it('sin canEdit, vacaciones y Home Office se rechazan sin escribir y llevan a Nueva solicitud', async () => {
    for (const tipo of ['vacaciones', 'home_office'] as const) {
      const r = await crearSolicitud(datos(tipo))
      expect(r.ok).toBe(false)
      expect(!r.ok && r.error).toContain('Nueva solicitud')
    }
    expect(doble.de('rrhh_solicitudes', 'insert')).toEqual([])
  })

  it('sin canEdit, un permiso de los de siempre se sigue creando', async () => {
    expect(await crearSolicitud(datos('permiso_con_sueldo'))).toEqual({ ok: true, id: T1 })
  })

  it('RRHH con canEdit sigue capturando vacaciones por otra persona', async () => {
    m.role = 'admin_rrhh'
    try {
      expect(await crearSolicitud(datos('vacaciones'))).toEqual({ ok: true, id: T1 })
    } finally {
      m.role = 'jefatura'
    }
  })
})
