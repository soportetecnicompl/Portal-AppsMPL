// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const { resetearGoogle } = vi.hoisted(() => ({ resetearGoogle: vi.fn() }))

vi.mock('../permission-context', () => ({ usePerms: () => ({ role: 'admin' as const }) }))
vi.mock('@/lib/it-manager/google-actions', () => ({
  altaGoogle: vi.fn(), correoSugerido: vi.fn(), suspenderGoogle: vi.fn(),
  reactivarGoogle: vi.fn(), resetearGoogle, codigosGoogle: vi.fn(),
  cerrarSesionesGoogle: vi.fn(),
}))

import { PanelCuentaGoogle } from './panel-cuenta'

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

const respuesta = (cuerpo: unknown, ok = true, status = 200) =>
  ({ ok, status, json: async () => cuerpo }) as unknown as Response

describe('PanelCuentaGoogle', () => {
  // Review Focus 1: es el estado inicial de TODAS las empresas.
  it('sin tenant configurado, lo dice sin parecer un error', async () => {
    fetchMock.mockResolvedValue(respuesta({ conectado: false }))
    render(<PanelCuentaGoogle employeeId="emp-1" />)
    expect(await screen.findByText(/no tiene Google Workspace conectado/i)).toBeTruthy()
  })

  // Review Focus 2: Google caído no puede dejar sin ficha al empleado.
  it('si Google no responde, muestra el aviso y el botón de reintentar', async () => {
    fetchMock.mockResolvedValue(respuesta({ error: 'Google respondió 503: sin detalle' }, false, 502))
    render(<PanelCuentaGoogle employeeId="emp-1" />)
    expect(await screen.findByText(/no se pudo consultar/i)).toBeTruthy()
    expect(screen.getByRole('button', { name: /reintentar/i })).toBeTruthy()
  })

  it('si la red se cae del todo, tampoco rompe', async () => {
    fetchMock.mockRejectedValue(new Error('Failed to fetch'))
    render(<PanelCuentaGoogle employeeId="emp-1" />)
    expect(await screen.findByText(/no se pudo consultar/i)).toBeTruthy()
  })

  it('una cuenta activa muestra su estado', async () => {
    fetchMock.mockResolvedValue(respuesta({
      conectado: true, existe: true, dominio: 'mpl.hn', correo: 'ana.paz@mpl.hn',
      suspendido: false, esAdmin: false, tiene2FA: true,
      ultimoAcceso: '2026-09-01T12:00:00.000Z', ou: '/', licencia: 'Enterprise Plus',
    }))
    render(<PanelCuentaGoogle employeeId="emp-1" />)
    expect(await screen.findByText('ana.paz@mpl.hn')).toBeTruthy()
    expect(screen.getByText('Activa')).toBeTruthy()
    expect(screen.getByText('Enterprise Plus')).toBeTruthy()
  })

  // "No pude preguntar" y "no tiene" no pueden verse iguales.
  it('si no se pudo leer la licencia, no dice "Sin licencia asignada" y no ofrece asignar ni quitar', async () => {
    fetchMock.mockResolvedValue(respuesta({
      conectado: true, existe: true, dominio: 'mpl.hn', correo: 'ana.paz@mpl.hn',
      suspendido: false, esAdmin: false, tiene2FA: true, ultimoAcceso: null, ou: '/',
      licencia: null, skuId: null, licenciaNoLeida: true,
      skusDisponibles: [{ skuId: '1010020027', skuName: 'Business Standard' }],
    }))
    render(<PanelCuentaGoogle employeeId="emp-1" />)

    expect((await screen.findAllByText(/no se pudo consultar la licencia/i)).length).toBeGreaterThan(0)
    expect(screen.queryByText(/sin licencia asignada/i)).toBeNull()
    expect(screen.queryByRole('button', { name: /asignar licencia/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /quitar licencia/i })).toBeNull()
  })

  it('sin licencia de verdad sigue diciendo "Sin licencia asignada"', async () => {
    fetchMock.mockResolvedValue(respuesta({
      conectado: true, existe: true, dominio: 'mpl.hn', correo: 'ana.paz@mpl.hn',
      suspendido: false, esAdmin: false, tiene2FA: true, ultimoAcceso: null, ou: '/',
      licencia: null, skuId: null, licenciaNoLeida: false,
    }))
    render(<PanelCuentaGoogle employeeId="emp-1" />)

    expect(await screen.findByText(/sin licencia asignada/i)).toBeTruthy()
    expect(screen.queryByText(/no se pudo consultar la licencia/i)).toBeNull()
  })

  it('una cuenta que no existe invita a darla de alta', async () => {
    fetchMock.mockResolvedValue(respuesta({ conectado: true, existe: false, dominio: 'mpl.hn' }))
    render(<PanelCuentaGoogle employeeId="emp-1" />)
    expect(await screen.findByText(/no tiene cuenta/i)).toBeTruthy()
  })

  it('nunca muestra 1970 como último acceso', async () => {
    fetchMock.mockResolvedValue(respuesta({
      conectado: true, existe: true, dominio: 'mpl.hn', correo: 'ana.paz@mpl.hn',
      suspendido: false, esAdmin: false, tiene2FA: false, ultimoAcceso: null, ou: '/', licencia: null,
    }))
    render(<PanelCuentaGoogle employeeId="emp-1" />)
    expect(await screen.findByText(/nunca/i)).toBeTruthy()
    expect(screen.queryByText(/1970/)).toBeNull()
  })

  it('la contraseña del reseteo sigue en pantalla después de refrescar', async () => {
    fetchMock.mockResolvedValue(respuesta({
      conectado: true, existe: true, dominio: 'mpl.hn', correo: 'ana.paz@mpl.hn',
      suspendido: false, esAdmin: false, tiene2FA: true,
      ultimoAcceso: '2026-09-01T12:00:00.000Z', ou: '/', licencia: 'Enterprise Plus',
    }))
    resetearGoogle.mockResolvedValue({ data: { correo: 'ana.paz@mpl.hn', contrasena: 'Ab3-Xy7_Qw9#Zr2%' } })
    const user = userEvent.setup()

    render(<PanelCuentaGoogle employeeId="emp-1" />)
    await user.click(await screen.findByRole('button', { name: /restablecer contraseña/i }))
    await user.click(screen.getByRole('button', { name: /^restablecer$/i }))

    expect(await screen.findByText('Ab3-Xy7_Qw9#Zr2%')).toBeTruthy()
  })

  it('el aviso de la contraseña escrita sobrevive al refresco', async () => {
    fetchMock.mockResolvedValue(respuesta({
      conectado: true, existe: true, dominio: 'mpl.hn', correo: 'ana.paz@mpl.hn',
      suspendido: false, esAdmin: false, tiene2FA: true,
      ultimoAcceso: '2026-09-01T12:00:00.000Z', ou: '/', licencia: 'Enterprise Plus',
    }))
    resetearGoogle.mockResolvedValue({
      data: { correo: 'ana.paz@mpl.hn', contrasena: 'Elegida-123#', generada: false },
    })
    const user = userEvent.setup()

    render(<PanelCuentaGoogle employeeId="emp-1" />)
    await user.click(await screen.findByRole('button', { name: /restablecer contraseña/i }))
    await user.click(screen.getByRole('radio', { name: /escribir una/i }))
    await user.type(screen.getByLabelText(/contraseña nueva/i), 'Elegida-123#')
    await user.click(screen.getByRole('button', { name: /^restablecer$/i }))

    expect(await screen.findByText(/contraseña restablecida/i)).toBeTruthy()
  })
})
