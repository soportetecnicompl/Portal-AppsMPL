// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const { resetearGoogle, suspenderGoogle, reactivarGoogle, codigosGoogle, altaGoogle, correoSugerido } =
  vi.hoisted(() => ({
    resetearGoogle: vi.fn(), suspenderGoogle: vi.fn(), reactivarGoogle: vi.fn(),
    codigosGoogle: vi.fn(), altaGoogle: vi.fn(), correoSugerido: vi.fn(),
  }))

vi.mock('@/lib/it-manager/google-actions', () => ({
  resetearGoogle, suspenderGoogle, reactivarGoogle, codigosGoogle, altaGoogle, correoSugerido,
  cerrarSesionesGoogle: vi.fn(),
}))

const rol = { actual: 'admin' as 'admin' | 'tecnico' | 'viewer' }
vi.mock('../permission-context', () => ({ usePerms: () => ({ role: rol.actual }) }))

import { AccionesCuentaGoogle } from './acciones-cuenta'

const ACTIVA = {
  conectado: true, existe: true, dominio: 'mpl.hn', correo: 'ana.paz@mpl.hn',
  suspendido: false, esAdmin: false, tiene2FA: true,
  ultimoAcceso: '2026-09-01T12:00:00.000Z', ou: '/', licencia: 'Enterprise Plus',
}

beforeEach(() => {
  vi.clearAllMocks()
  rol.actual = 'admin'
})

describe('AccionesCuentaGoogle', () => {
  it('el admin ve suspender, resetear y códigos', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    expect(screen.getByRole('button', { name: /suspender/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /restablecer contraseña/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /códigos/i })).toBeTruthy()
  })

  it('el técnico NO ve suspender, pero sí resetear', () => {
    rol.actual = 'tecnico'
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /suspender/i })).toBeNull()
    expect(screen.getByRole('button', { name: /restablecer contraseña/i })).toBeTruthy()
  })

  it('el viewer no ve ninguna acción', () => {
    rol.actual = 'viewer'
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('una cuenta que es admin en Google no ofrece acciones', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ ...ACTIVA, esAdmin: true }} alRefrescar={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /suspender/i })).toBeNull()
    expect(screen.getByText(/administrador en Google/i)).toBeTruthy()
  })

  it('una cuenta suspendida ofrece reactivar, no suspender', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ ...ACTIVA, suspendido: true }} alRefrescar={vi.fn()} />)
    expect(screen.getByRole('button', { name: /reactivar/i })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^suspender/i })).toBeNull()
  })

  it('el reseteo muestra la contraseña una sola vez y avisa que no se vuelve a ver', async () => {
    resetearGoogle.mockResolvedValue({ data: { correo: 'ana.paz@mpl.hn', contrasena: 'Ab3-Xy7_Qw9#Zr2%' } })
    const user = userEvent.setup()

    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))

    expect(await screen.findByText('Ab3-Xy7_Qw9#Zr2%')).toBeTruthy()
    expect(screen.getByText(/no se vuelve a mostrar/i)).toBeTruthy()
  })

  it('el error de la acción se muestra tal cual vino del servidor', async () => {
    resetearGoogle.mockResolvedValue({ error: 'Esa cuenta es administrador en Google.' })
    const user = userEvent.setup()

    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))

    expect(await screen.findByText(/es administrador en Google/i)).toBeTruthy()
  })

  it('los códigos avisan que invalidan los anteriores ANTES de generarlos', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    expect(screen.getByText(/invalida los códigos anteriores/i)).toBeTruthy()
  })

  it('sin 2FA, el botón de códigos está deshabilitado y explica por qué', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ ...ACTIVA, tiene2FA: false }} alRefrescar={vi.fn()} />)
    const boton = screen.getByRole('button', { name: /códigos/i }) as HTMLButtonElement
    expect(boton.disabled).toBe(true)
    expect(screen.getByText(/verificación en dos pasos/i)).toBeTruthy()
  })

  it('una cuenta inexistente ofrece el alta, y solo al admin', () => {
    const sinCuenta = { conectado: true, existe: false, dominio: 'mpl.hn' }
    const { unmount } = render(<AccionesCuentaGoogle employeeId="emp-1" estado={sinCuenta} alRefrescar={vi.fn()} />)
    expect(screen.getByRole('button', { name: /crear cuenta/i })).toBeTruthy()
    unmount()

    rol.actual = 'tecnico'
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={sinCuenta} alRefrescar={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /crear cuenta/i })).toBeNull()
  })

  it('tras una acción exitosa refresca el estado', async () => {
    suspenderGoogle.mockResolvedValue({ success: true })
    const alRefrescar = vi.fn()
    const user = userEvent.setup()

    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={alRefrescar} />)
    await user.click(screen.getByRole('button', { name: /suspender/i }))

    expect(alRefrescar).toHaveBeenCalled()
  })

  it('si falla el correo sugerido, no intenta el alta', async () => {
    correoSugerido.mockResolvedValue({ error: 'Esa empresa no tiene Google Workspace conectado.' })
    const user = userEvent.setup()

    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ conectado: true, existe: false, dominio: 'mpl.hn' }} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /crear cuenta/i }))

    expect(await screen.findByText(/no tiene Google Workspace/i)).toBeTruthy()
    expect(altaGoogle).not.toHaveBeenCalled()
  })
})
