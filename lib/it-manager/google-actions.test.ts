import { describe, it, expect, vi, beforeEach } from 'vitest'

const { requireAccionGoogle, tenantDeEmpresa, crearUsuario, obtenerUsuario, actualizarUsuario,
        generarCodigos, cerrarSesionesGoogleApi, logActivity, empleado } = vi.hoisted(() => ({
  requireAccionGoogle: vi.fn(), tenantDeEmpresa: vi.fn(), crearUsuario: vi.fn(),
  obtenerUsuario: vi.fn(), actualizarUsuario: vi.fn(), generarCodigos: vi.fn(),
  cerrarSesionesGoogleApi: vi.fn(), logActivity: vi.fn(), empleado: vi.fn(),
}))

vi.mock('./google-guard', () => ({ requireAccionGoogle }))
vi.mock('@/lib/google/tenants', () => ({ tenantDeEmpresa, tenantsDeEmpresas: vi.fn() }))
vi.mock('@/lib/google/directorio', () => ({
  crearUsuario,
  obtenerUsuario,
  actualizarUsuario,
  generarCodigos,
  cerrarSesiones: cerrarSesionesGoogleApi,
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

import { suspenderGoogle, reactivarGoogle, cerrarSesionesGoogle } from './google-actions'

const CUENTA = {
  primaryEmail: 'ana.paz@mpl.hn',
  name: { givenName: 'Ana', familyName: 'Paz' },
  suspended: false, isAdmin: false, isDelegatedAdmin: false, isEnrolledIn2Sv: true,
  lastLoginTime: '2026-09-01T12:00:00.000Z', orgUnitPath: '/', creationTime: '2025-01-01T00:00:00.000Z',
}

describe('suspenderGoogle', () => {
  beforeEach(() => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: 'ana.paz@mpl.hn', empresa_id: 'e1' },
    })
    obtenerUsuario.mockResolvedValue(CUENTA)
    actualizarUsuario.mockResolvedValue({ ...CUENTA, suspended: true })
  })

  it('suspende y registra', async () => {
    const res = await suspenderGoogle({ employeeId: 'emp-1' })

    expect(res.success).toBe(true)
    expect(actualizarUsuario).toHaveBeenCalledWith(expect.anything(), 'ana.paz@mpl.hn', { suspended: true })
    expect(logActivity).toHaveBeenCalledWith(
      'jefe@mpl.hn', 'google_user_suspend',
      expect.stringContaining('ana.paz@mpl.hn'), { employeeId: 'emp-1' },
    )
  })

  it('con cerrarSesiones, también cierra las sesiones abiertas', async () => {
    const res = await suspenderGoogle({ employeeId: 'emp-1', cerrarSesiones: true })
    expect(res.success).toBe(true)
    expect(cerrarSesionesGoogleApi).toHaveBeenCalledWith(expect.anything(), 'ana.paz@mpl.hn')
  })

  // Si el signOut falla, la suspensión YA ocurrió: hay que decirlo, no fingir que falló todo.
  it('si falla el cierre de sesiones, avisa que la suspensión sí quedó', async () => {
    cerrarSesionesGoogleApi.mockRejectedValue(new Error('Google respondió 500: Boom'))
    const res = await suspenderGoogle({ employeeId: 'emp-1', cerrarSesiones: true })
    expect(res.error).toContain('quedó suspendida')
    expect(res.error).toContain('Boom')
  })

  // Constraint global: el candado de super admins (§11 del diseño).
  it('se niega a suspender a un super admin de Google', async () => {
    obtenerUsuario.mockResolvedValue({ ...CUENTA, isAdmin: true })
    const res = await suspenderGoogle({ employeeId: 'emp-1' })
    expect(res.error).toContain('administrador')
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })

  it('tampoco a un admin delegado', async () => {
    obtenerUsuario.mockResolvedValue({ ...CUENTA, isDelegatedAdmin: true })
    const res = await suspenderGoogle({ employeeId: 'emp-1' })
    expect(res.error).toContain('administrador')
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })

  // Review Focus 4: employees.email vacío.
  it('con el empleado sin correo, no arma una ruta vacía', async () => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: '', empresa_id: 'e1' },
    })
    const res = await suspenderGoogle({ employeeId: 'emp-1' })
    expect(res.error).toContain('no tiene correo')
    expect(obtenerUsuario).not.toHaveBeenCalled()
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })

  it('si la cuenta no existe en Google, lo dice', async () => {
    obtenerUsuario.mockResolvedValue(null)
    const res = await suspenderGoogle({ employeeId: 'emp-1' })
    expect(res.error).toContain('no existe')
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })

  it('el técnico no puede suspender', async () => {
    requireAccionGoogle.mockRejectedValue(new Error('No tienes permiso para esta acción sobre Google Workspace'))
    const res = await suspenderGoogle({ employeeId: 'emp-1' })
    expect(res.error).toContain('No tienes permiso')
  })
})

describe('reactivarGoogle', () => {
  beforeEach(() => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: 'ana.paz@mpl.hn', empresa_id: 'e1' },
    })
    obtenerUsuario.mockResolvedValue({ ...CUENTA, suspended: true })
    actualizarUsuario.mockResolvedValue(CUENTA)
  })

  it('reactiva y registra con su propio tipo', async () => {
    const res = await reactivarGoogle({ employeeId: 'emp-1' })

    expect(res.success).toBe(true)
    expect(actualizarUsuario).toHaveBeenCalledWith(expect.anything(), 'ana.paz@mpl.hn', { suspended: false })
    expect(logActivity).toHaveBeenCalledWith(
      'jefe@mpl.hn', 'google_user_restore',
      expect.any(String), { employeeId: 'emp-1' },
    )
  })
})

describe('cerrarSesionesGoogle', () => {
  beforeEach(() => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: 'ana.paz@mpl.hn', empresa_id: 'e1' },
    })
    obtenerUsuario.mockResolvedValue(CUENTA)
    cerrarSesionesGoogleApi.mockResolvedValue(undefined)
  })

  it('cierra las sesiones y lo registra', async () => {
    const res = await cerrarSesionesGoogle({ employeeId: 'emp-1' })

    expect(res.success).toBe(true)
    expect(cerrarSesionesGoogleApi).toHaveBeenCalledWith(expect.anything(), 'ana.paz@mpl.hn')
    expect(logActivity).toHaveBeenCalledWith(
      'jefe@mpl.hn', 'google_signout',
      expect.stringContaining('ana.paz@mpl.hn'), { employeeId: 'emp-1' },
    )
  })

  // El candado vale también acá: cerrar las sesiones de un super admin es empujarlo fuera de su
  // propia consola, que es medio camino a quedarse con el tenant.
  it('no cierra las sesiones de un admin de Google', async () => {
    obtenerUsuario.mockResolvedValue({ ...CUENTA, isAdmin: true })

    const res = await cerrarSesionesGoogle({ employeeId: 'emp-1' })

    expect(res.error).toContain('administrador')
    expect(cerrarSesionesGoogleApi).not.toHaveBeenCalled()
  })
})
