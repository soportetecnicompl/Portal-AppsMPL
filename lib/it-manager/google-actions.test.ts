import { describe, it, expect, vi, beforeEach } from 'vitest'

const { requireAccionGoogle, tenantDeEmpresa, crearUsuario, logActivity, empleado } = vi.hoisted(() => ({
  requireAccionGoogle: vi.fn(),
  tenantDeEmpresa: vi.fn(),
  crearUsuario: vi.fn(),
  logActivity: vi.fn(),
  empleado: vi.fn(),
}))

vi.mock('./google-guard', () => ({ requireAccionGoogle }))
vi.mock('@/lib/google/tenants', () => ({ tenantDeEmpresa, tenantsDeEmpresas: vi.fn() }))
vi.mock('@/lib/google/directorio', () => ({
  crearUsuario,
  obtenerUsuario: vi.fn(),
  actualizarUsuario: vi.fn(),
  generarCodigos: vi.fn(),
  cerrarSesiones: vi.fn(),
  ErrorGoogle: class extends Error {},
}))
vi.mock('./actions', () => ({ logActivity }))
vi.mock('@/lib/supabase/server', () => ({
  getSupabase: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: empleado }) }),
      update: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }),
    }),
  }),
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('./realtime', () => ({ notifyITManagerChange: vi.fn() }))

import { altaGoogle } from './google-actions'

const TENANT = {
  id: 't1', empresa_id: 'e1', dominio: 'mpl.hn',
  admin_subject: 'servicios@mpl.hn', ou_por_defecto: '/', activo: true,
}

beforeEach(() => {
  vi.clearAllMocks()
  requireAccionGoogle.mockResolvedValue({ email: 'jefe@mpl.hn', perms: { role: 'admin' } })
  tenantDeEmpresa.mockResolvedValue(TENANT)
  empleado.mockResolvedValue({
    data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: '', empresa_id: 'e1' },
  })
  crearUsuario.mockResolvedValue({ primaryEmail: 'ana.paz@mpl.hn' })
})

describe('altaGoogle', () => {
  it('crea la cuenta y devuelve la contraseña una sola vez', async () => {
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@mpl.hn' })

    expect(res.error).toBeUndefined()
    expect(res.data?.correo).toBe('ana.paz@mpl.hn')
    expect(res.data?.contrasena).toHaveLength(16)
  })

  it('la contraseña NO viaja al registro de actividad', async () => {
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@mpl.hn' })

    const textoRegistrado = JSON.stringify(logActivity.mock.calls)
    expect(textoRegistrado).not.toContain(res.data!.contrasena)
    expect(logActivity).toHaveBeenCalledWith(
      'jefe@mpl.hn', 'google_user_create',
      expect.stringContaining('ana.paz@mpl.hn'), { employeeId: 'emp-1' },
    )
  })

  // Review Focus 1: es el estado inicial de todas las empresas.
  it('sin tenant configurado, explica en vez de romper', async () => {
    tenantDeEmpresa.mockResolvedValue(null)
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@mpl.hn' })
    expect(res.error).toContain('no tiene Google Workspace')
    expect(crearUsuario).not.toHaveBeenCalled()
  })

  it('sin permiso, no llega a Google', async () => {
    requireAccionGoogle.mockRejectedValue(new Error('No tienes permiso para esta acción sobre Google Workspace'))
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@mpl.hn' })
    expect(res.error).toContain('No tienes permiso')
    expect(crearUsuario).not.toHaveBeenCalled()
  })

  it('un correo fuera del dominio del tenant se rechaza antes de salir a la red', async () => {
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@gmail.com' })
    expect(res.error).toContain('mpl.hn')
    expect(crearUsuario).not.toHaveBeenCalled()
  })

  it('el error de Google llega traducido al resultado', async () => {
    crearUsuario.mockRejectedValue(new Error('Ya existe una cuenta con ese correo en mpl.hn'))
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@mpl.hn' })
    expect(res.error).toBe('Ya existe una cuenta con ese correo en mpl.hn')
  })
})
