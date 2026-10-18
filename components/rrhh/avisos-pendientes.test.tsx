// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const m = vi.hoisted(() => ({ marcar: vi.fn(), marcarTodas: vi.fn() }))
vi.mock('@/lib/rrhh/notificaciones-actions', () => ({
  marcarNotificacionLeida: m.marcar,
  marcarTodasLeidas: m.marcarTodas,
  contarMisPendientes: vi.fn(),
  listarMisNotificaciones: vi.fn(),
}))
vi.mock('next/navigation', () => ({
  usePathname: () => '/portales/rrhh/pendientes',
  useRouter: () => ({ push: vi.fn() }),
}))

import { AvisosPendientes } from './avisos-pendientes'

const AVISOS = [
  { id: '3f2b8c1e-4a5d-4e6f-8a7b-9c0d1e2f3a4b', titulo: 'Tu solicitud fue rechazada', href: '/portales/rrhh/mis-vacaciones', creada: '2026-10-16T15:00:00Z', leida: false },
  { id: '7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d', titulo: 'Nuevo trámite pendiente: Constancia', href: '/portales/rrhh/tramites/2', creada: '2026-10-15T15:00:00Z', leida: true },
  { id: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f', titulo: 'Aviso con ruta ajena', href: 'https://otro.sitio/x', creada: '2026-10-14T15:00:00Z', leida: true },
]

beforeEach(() => {
  m.marcar.mockReset().mockResolvedValue({ ok: true })
  m.marcarTodas.mockReset().mockResolvedValue({ ok: true, marcadas: 1 })
})

describe('AvisosPendientes (el celular)', () => {
  it('la sección solo existe bajo md', () => {
    const { container } = render(<AvisosPendientes avisos={AVISOS} />)
    const seccion = container.querySelector('section')!
    expect(seccion.className.split(/\s+/)).toContain('md:hidden')
    expect(screen.getByRole('heading', { name: 'Avisos' })).toBeTruthy()
  })

  it('cada aviso es un enlace táctil a su href interno, con título y fecha', () => {
    render(<AvisosPendientes avisos={AVISOS} />)
    const a = screen.getByRole('link', { name: /Tu solicitud fue rechazada/ })
    expect(a.getAttribute('href')).toBe('/portales/rrhh/mis-vacaciones')
    expect(a.className.split(/\s+/)).toContain('min-h-11')
    expect(a.textContent).toContain('2026-10-16')
    expect(screen.getByRole('link', { name: /Nuevo trámite pendiente: Constancia/ }).getAttribute('href'))
      .toBe('/portales/rrhh/tramites/2')
  })

  it('una ruta que no es interna no se vuelve enlace', () => {
    render(<AvisosPendientes avisos={AVISOS} />)
    expect(screen.getByText('Aviso con ruta ajena')).toBeTruthy()
    expect(screen.queryByRole('link', { name: /ruta ajena/ })).toBeNull()
  })

  it('los no leídos se destacan y se anuncian; los leídos no', () => {
    render(<AvisosPendientes avisos={AVISOS} />)
    const nuevo = screen.getByRole('link', { name: /Tu solicitud fue rechazada/ })
    expect(nuevo.textContent).toContain('Sin leer')
    expect(screen.getByText('Tu solicitud fue rechazada').className).toContain('font-semibold')
    const leido = screen.getByRole('link', { name: /Nuevo trámite pendiente/ })
    expect(leido.textContent).not.toContain('Sin leer')
    expect(screen.getByText('Nuevo trámite pendiente: Constancia').className).not.toContain('font-semibold')
  })

  it('abrir un aviso lo marca leído con la acción (solo el id)', async () => {
    const user = userEvent.setup()
    render(<AvisosPendientes avisos={AVISOS} />)
    await user.click(screen.getByRole('link', { name: /Tu solicitud fue rechazada/ }))
    expect(m.marcar).toHaveBeenCalledWith(AVISOS[0]!.id)
  })

  it('"Marcar todas como leídas" apaga los no leídos y queda deshabilitado, sin desmontarse (el foco no se pierde)', async () => {
    const user = userEvent.setup()
    render(<AvisosPendientes avisos={AVISOS} />)
    const boton = screen.getByRole('button', { name: 'Marcar todas como leídas' }) as HTMLButtonElement
    expect(boton.disabled).toBe(false)
    await user.click(boton)
    expect(m.marcarTodas).toHaveBeenCalledTimes(1)
    await waitFor(() => expect((screen.getByRole('button', { name: 'Marcar todas como leídas' }) as HTMLButtonElement).disabled).toBe(true))
    expect(screen.getByRole('button', { name: 'Marcar todas como leídas' })).toBe(boton)
    expect(document.activeElement).toBe(boton)
    expect(screen.getByRole('link', { name: /Tu solicitud fue rechazada/ }).textContent).not.toContain('Sin leer')
  })

  it('la región de estado del error está siempre montada y solo cambia su texto', async () => {
    m.marcarTodas.mockResolvedValue({ ok: false, error: 'No se pudieron marcar las notificaciones. Inténtalo de nuevo en un momento.' })
    const user = userEvent.setup()
    render(<AvisosPendientes avisos={AVISOS} />)
    const region = screen.getByRole('status')
    expect(region.textContent).toBe('')
    await user.click(screen.getByRole('button', { name: 'Marcar todas como leídas' }))
    await waitFor(() => expect(region.textContent).toContain('No se pudieron marcar'))
    expect(screen.getByRole('status')).toBe(region)
  })

  it('si marcar todas falla, dice un texto neutro y conserva los no leídos', async () => {
    m.marcarTodas.mockResolvedValue({ ok: false, error: 'No se pudieron marcar las notificaciones. Inténtalo de nuevo en un momento.' })
    const user = userEvent.setup()
    render(<AvisosPendientes avisos={AVISOS} />)
    await user.click(screen.getByRole('button', { name: 'Marcar todas como leídas' }))
    expect(await screen.findByText(/No se pudieron marcar las notificaciones/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Marcar todas como leídas' })).toBeTruthy()
  })

  it('sin avisos: "No tenés avisos." y sin el botón', () => {
    render(<AvisosPendientes avisos={[]} />)
    expect(screen.getByText('No tenés avisos.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Marcar todas como leídas' })).toBeNull()
  })

  it('si la lectura falló (null): texto neutro, nunca "No tenés avisos."', () => {
    render(<AvisosPendientes avisos={null} />)
    expect(screen.getByText('No se pudieron cargar los avisos.')).toBeTruthy()
    expect(screen.queryByText('No tenés avisos.')).toBeNull()
  })
})
