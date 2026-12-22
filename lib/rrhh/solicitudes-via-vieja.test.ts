import { beforeEach, describe, expect, it, vi } from 'vitest'
import { doble } from './pulse/doble-supabase'
import { ANA, EMP, T1 } from './tramites/fixtures'

/**
 * NOTA I6 del ledger: la vía de una etapa (`crearSolicitud`) ya no crea vacaciones ni Home Office a
 * quien no tiene `canEdit`: esos se piden por "Nueva solicitud" (flujo 2, con etapa de RRHH). RRHH,
 * capturando por otra persona, sigue pudiendo.
 */

const OTRA = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'
const m = vi.hoisted(() => ({
  role: 'jefatura',
  yo: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d' as string | null,
  /** Con valor, `getDisponible` lanza este mensaje: una lectura del saldo que falla. */
  saldoFalla: null as string | null,
}))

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
    miColaboradorId: async (email: string) => (email === 'quien@mpl.hn' ? m.yo : null),
  }
})
vi.mock('./solicitudes', () => ({
  getFeriados: async () => ({ fechas: new Set<string>(), aniosConMoviles: new Set([2026]) }),
  getSolicitud: async () => null,
}))
vi.mock('./saldo-server', () => ({
  getDisponible: async () => {
    if (m.saldoFalla) throw new Error(m.saldoFalla)
    return 30
  },
}))
vi.mock('./politicas', () => ({ getPoliticaAnticipacion: async () => null }))
vi.mock('./anticipacion', () => ({ validarAnticipacion: () => ({ ok: true, excepcion: '' }) }))

const { crearSolicitud } = await import('./solicitudes-actions')

const datos = (tipo: 'vacaciones' | 'home_office' | 'permiso_con_sueldo' | 'permiso_sin_sueldo') => ({
  employeeId: ANA, tipo, desde: '2026-11-02', hasta: '2026-11-06', motivo: '',
})

beforeEach(() => {
  m.role = 'jefatura'
  m.yo = OTRA
  m.saldoFalla = null
  doble.reiniciar()
  doble.escrituras.set('rrhh_solicitudes', { data: [{ id: T1 }], error: null })
  doble.lecturas.set('employees', { data: [{ empresa_id: EMP }], error: null })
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

  // Subir el permiso de otra persona es de RRHH: la jefatura pide el suyo por «Nueva solicitud».
  it('la jefatura (canApprove sin canEdit) NO registra un permiso de OTRA persona de su equipo', async () => {
    const r = await crearSolicitud(datos('permiso_con_sueldo'))
    expect(!r.ok && r.error).toContain('Nueva solicitud')
    expect(doble.de('rrhh_solicitudes', 'insert')).toEqual([])
  })

  it('la jefatura no se registra un permiso a sí misma por esta vía', async () => {
    m.yo = ANA
    const r = await crearSolicitud(datos('permiso_con_sueldo'))
    expect(!r.ok && r.error).toContain('Nueva solicitud')
    expect(doble.de('rrhh_solicitudes', 'insert')).toEqual([])
  })

  it('un colaborador que llama directo con un permiso se rechaza, sea propio o no', async () => {
    m.role = 'colaborador'
    for (const yo of [ANA, OTRA]) {
      m.yo = yo
      const r = await crearSolicitud(datos('permiso_sin_sueldo'))
      expect(r.ok).toBe(false)
    }
    expect(doble.de('rrhh_solicitudes', 'insert')).toEqual([])
  })

  it('si el saldo no se puede calcular, las vacaciones no se crean a ciegas', async () => {
    m.role = 'admin_rrhh'
    m.saldoFalla = 'SECRETO-DE-LA-BASE'
    const consola = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await crearSolicitud(datos('vacaciones'))).toEqual({ ok: false, error: 'No se pudo calcular el saldo de vacaciones, así que no se puede validar la solicitud. Inténtalo de nuevo en un momento.' })
    expect(doble.de('rrhh_solicitudes', 'insert')).toEqual([])
    consola.mockRestore()
    // Un permiso no consume saldo: no lo necesita y se crea igual.
    expect(await crearSolicitud(datos('permiso_con_sueldo'))).toEqual({ ok: true, id: T1 })
  })

  it('RRHH con canEdit sigue capturando vacaciones por otra persona', async () => {
    m.role = 'admin_rrhh'
    expect(await crearSolicitud(datos('vacaciones'))).toEqual({ ok: true, id: T1 })
  })

  it('analista_rrhh (canEdit sin canApprove) tampoco se pide vacaciones ni Home Office a sí misma', async () => {
    m.role = 'analista_rrhh'
    m.yo = ANA
    for (const tipo of ['vacaciones', 'home_office'] as const) {
      const r = await crearSolicitud(datos(tipo))
      expect(!r.ok && r.error).toContain('Nueva solicitud')
    }
    expect(doble.de('rrhh_solicitudes', 'insert')).toEqual([])
  })

  it('admin_rrhh no captura sus propias vacaciones por la vía vieja', async () => {
    m.role = 'admin_rrhh'
    m.yo = ANA
    for (const tipo of ['vacaciones', 'home_office'] as const) {
      const r = await crearSolicitud(datos(tipo))
      expect(r.ok).toBe(false)
      expect(!r.ok && r.error).toContain('Nueva solicitud')
    }
    expect(doble.de('rrhh_solicitudes', 'insert')).toEqual([])
    // Un permiso propio sí: lo registra RRHH (canEdit), y lo aprueba otra persona.
    expect(await crearSolicitud(datos('permiso_con_sueldo'))).toEqual({ ok: true, id: T1 })
  })
})
