// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Campana, NotificacionesProvider, useContadorPendientes } from './notificaciones'

const m = vi.hoisted(() => ({
  ruta: '/portales/rrhh',
  push: vi.fn(),
  contar: vi.fn(),
  listar: vi.fn(),
  marcar: vi.fn(),
  marcarTodas: vi.fn(),
  orden: [] as string[],
}))
vi.mock('@/lib/rrhh/notificaciones-actions', () => ({
  contarMisPendientes: m.contar,
  listarMisNotificaciones: m.listar,
  marcarNotificacionLeida: m.marcar,
  marcarTodasLeidas: m.marcarTodas,
}))
vi.mock('next/navigation', () => ({
  usePathname: () => m.ruta,
  useRouter: () => ({ push: m.push }),
}))

const AVISOS = [
  { id: '3f2b8c1e-4a5d-4e6f-8a7b-9c0d1e2f3a4b', tipo: 'solicitud_nueva', titulo: 'Ana Pérez pidió vacaciones', href: '/portales/rrhh/solicitudes/1', creada: '2026-10-16T15:00:00Z', leida: false },
  { id: '7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d', tipo: 'tramite_nuevo', titulo: 'Constancia de trabajo', href: '/portales/rrhh/tramites/2', creada: '2026-10-15T15:00:00Z', leida: true },
]

function montar(contadorInicial: number) {
  const user = userEvent.setup()
  const arbol = () => (
    <NotificacionesProvider contadorInicial={contadorInicial}>
      <Campana />
    </NotificacionesProvider>
  )
  const r = render(arbol())
  return { user, rerender: () => r.rerender(arbol()) }
}

beforeEach(() => {
  m.ruta = '/portales/rrhh'
  m.orden = []
  m.push.mockReset().mockImplementation(() => { m.orden.push('push') })
  m.contar.mockReset().mockResolvedValue(0)
  m.listar.mockReset().mockResolvedValue({ ok: true, avisos: AVISOS })
  m.marcar.mockReset().mockImplementation(async () => { m.orden.push('marcar'); return { ok: true } })
  m.marcarTodas.mockReset().mockResolvedValue({ ok: true, marcadas: 1 })
})

describe('Campana', () => {
  it('la campana muestra el contador y 9+ desde 10', () => {
    const { rerender } = render(
      <NotificacionesProvider contadorInicial={3}>
        <Campana />
      </NotificacionesProvider>,
    )
    const boton = screen.getByRole('button', { name: 'Notificaciones: 3 pendientes' })
    expect(boton).toHaveAttribute('aria-haspopup', 'dialog')
    expect(boton).toHaveTextContent('3')
    rerender(
      <NotificacionesProvider contadorInicial={12}>
        <Campana />
      </NotificacionesProvider>,
    )
    const otro = screen.getByRole('button', { name: 'Notificaciones: 12 pendientes' })
    expect(otro).toHaveTextContent('9+')
    expect(otro).not.toHaveTextContent('12')
  })

  it('en 0 no hay insignia', () => {
    montar(0)
    const boton = screen.getByRole('button', { name: 'Notificaciones: 0 pendientes' })
    expect(boton.textContent).toBe('')
  })

  it('abrir lista los avisos y tocar uno lo marca leído y navega', async () => {
    const { user } = montar(2)
    await user.click(screen.getByRole('button', { name: /Notificaciones/ }))
    const panel = screen.getByRole('dialog', { name: 'Notificaciones' })
    expect(m.listar).toHaveBeenCalledTimes(1)
    const aviso = await within(panel).findByRole('button', { name: /Ana Pérez pidió vacaciones/ })
    await user.click(aviso)
    await waitFor(() => expect(m.push).toHaveBeenCalledWith('/portales/rrhh/solicitudes/1'))
    expect(m.marcar).toHaveBeenCalledWith(AVISOS[0].id)
    expect(m.orden).toEqual(['marcar', 'push'])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('marcar todas llama a la acción y apaga las negritas', async () => {
    const { user } = montar(2)
    await user.click(screen.getByRole('button', { name: /Notificaciones/ }))
    const panel = screen.getByRole('dialog', { name: 'Notificaciones' })
    const noLeido = await within(panel).findByRole('button', { name: /Ana Pérez pidió vacaciones/ })
    expect(noLeido.innerHTML).toContain('font-semibold')
    await user.click(within(panel).getByRole('button', { name: 'Marcar todas como leídas' }))
    expect(m.marcarTodas).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(panel.querySelector('.font-semibold')).toBeNull())
  })

  it('sin avisos dice que no hay y enlaza a todos los pendientes', async () => {
    m.listar.mockResolvedValue({ ok: true, avisos: [] })
    const { user } = montar(0)
    await user.click(screen.getByRole('button', { name: /Notificaciones/ }))
    const panel = screen.getByRole('dialog', { name: 'Notificaciones' })
    expect(await within(panel).findByText('No tenés avisos.')).toBeInTheDocument()
    expect(within(panel).getByRole('link', { name: 'Ver todos los pendientes' })).toHaveAttribute('href', '/portales/rrhh/pendientes')
  })

  it('Esc cierra y el foco vuelve a la campana; el clic afuera también cierra', async () => {
    const { user } = montar(1)
    const boton = screen.getByRole('button', { name: /Notificaciones/ })
    await user.click(boton)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(boton)

    await user.click(boton)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.click(document.body)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('al navegar se vuelve a contar', async () => {
    m.contar.mockResolvedValue(7)
    const { rerender } = montar(2)
    expect(m.contar).not.toHaveBeenCalled()
    m.ruta = '/portales/rrhh/vacaciones'
    rerender()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Notificaciones: 7 pendientes' })).toHaveTextContent('7'))
    expect(m.contar).toHaveBeenCalledTimes(1)
  })

  it('si la lista falla, lo dice (y no que no hay avisos)', async () => {
    m.listar.mockResolvedValue({ ok: false })
    const { user } = montar(0)
    await user.click(screen.getByRole('button', { name: /Notificaciones/ }))
    const panel = screen.getByRole('dialog', { name: 'Notificaciones' })
    expect(await within(panel).findByText('No se pudieron cargar los avisos.')).toBeInTheDocument()
    expect(within(panel).queryByText('No tenés avisos.')).toBeNull()
  })

  it('si la acción de listar se rechaza, también dice que no se pudieron cargar', async () => {
    m.listar.mockRejectedValue(new Error('red caída'))
    const { user } = montar(0)
    await user.click(screen.getByRole('button', { name: /Notificaciones/ }))
    expect(await screen.findByText('No se pudieron cargar los avisos.')).toBeInTheDocument()
  })

  it('si marcar todas falla, muestra el error y las negritas quedan', async () => {
    m.marcarTodas.mockResolvedValue({ ok: false, error: 'No se pudo comprobar tu acceso. Inténtalo de nuevo.' })
    const { user } = montar(2)
    await user.click(screen.getByRole('button', { name: /Notificaciones/ }))
    const panel = screen.getByRole('dialog', { name: 'Notificaciones' })
    await within(panel).findByRole('button', { name: /Ana Pérez pidió vacaciones/ })
    await user.click(within(panel).getByRole('button', { name: 'Marcar todas como leídas' }))
    expect(await within(panel).findByText('No se pudo comprobar tu acceso. Inténtalo de nuevo.')).toBeInTheDocument()
    expect(panel.querySelector('.font-semibold')).not.toBeNull()
  })

  it('aria-expanded sigue al panel', async () => {
    const { user } = montar(1)
    const boton = screen.getByRole('button', { name: /Notificaciones/ })
    expect(boton).toHaveAttribute('aria-expanded', 'false')
    await user.click(boton)
    expect(boton).toHaveAttribute('aria-expanded', 'true')
    await user.click(boton)
    expect(boton).toHaveAttribute('aria-expanded', 'false')
  })

  it('un aviso con un href que no es interno no navega (ni con barra invertida)', async () => {
    m.listar.mockResolvedValue({ ok: true, avisos: [{ ...AVISOS[0], href: '/\\evil.example' }] })
    const { user } = montar(1)
    await user.click(screen.getByRole('button', { name: /Notificaciones/ }))
    await user.click(await screen.findByRole('button', { name: /Ana Pérez pidió vacaciones/ }))
    await waitFor(() => expect(m.marcar).toHaveBeenCalledTimes(1))
    expect(m.push).not.toHaveBeenCalled()
  })

  it('si el conteo falla (null), se queda el último número y no anuncia 0', async () => {
    m.contar.mockResolvedValue(null)
    const { rerender } = montar(2)
    m.ruta = '/portales/rrhh/vacaciones'
    rerender()
    await waitFor(() => expect(m.contar).toHaveBeenCalledTimes(1))
    await Promise.resolve()
    expect(screen.getByRole('button', { name: 'Notificaciones: 2 pendientes' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('2 pendientes')
  })

  it('si el conteo se rechaza (red caída), se queda el número, no hay rechazo sin manejar y el siguiente cuenta', async () => {
    const sinManejar = vi.fn()
    process.on('unhandledRejection', sinManejar)
    try {
      m.contar.mockRejectedValueOnce(new Error('Failed to fetch')).mockResolvedValueOnce(6)
      const { rerender } = montar(2)
      m.ruta = '/portales/rrhh/vacaciones'
      rerender()
      await waitFor(() => expect(m.contar).toHaveBeenCalledTimes(1))
      await new Promise(r => setTimeout(r, 0))
      expect(screen.getByRole('button', { name: 'Notificaciones: 2 pendientes' })).toBeInTheDocument()
      expect(screen.getByRole('status')).toHaveTextContent('2 pendientes')

      m.ruta = '/portales/rrhh/tramites'
      rerender()
      await waitFor(() => expect(screen.getByRole('button', { name: 'Notificaciones: 6 pendientes' })).toBeInTheDocument())
      await new Promise(r => setTimeout(r, 0))
      expect(sinManejar).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', sinManejar)
    }
  })

  it('dos navegaciones seguidas: gana la última aunque la primera responda después', async () => {
    let resolverPrimera: (n: number) => void = () => {}
    m.contar
      .mockImplementationOnce(() => new Promise<number>(r => { resolverPrimera = r }))
      .mockResolvedValueOnce(5)
    const { rerender } = montar(2)
    m.ruta = '/portales/rrhh/vacaciones'
    rerender()
    m.ruta = '/portales/rrhh/tramites'
    rerender()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Notificaciones: 5 pendientes' })).toBeInTheDocument())
    resolverPrimera(9)
    await Promise.resolve()
    await Promise.resolve()
    expect(screen.getByRole('button', { name: 'Notificaciones: 5 pendientes' })).toBeInTheDocument()
    expect(m.contar).toHaveBeenCalledTimes(2)
  })

  it('adopta un contadorInicial nuevo del servidor aunque antes haya contado al navegar', async () => {
    m.contar.mockResolvedValue(7)
    const arbol = (n: number) => (
      <NotificacionesProvider contadorInicial={n}>
        <Campana />
      </NotificacionesProvider>
    )
    const r = render(arbol(2))
    m.ruta = '/portales/rrhh/vacaciones'
    r.rerender(arbol(2))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Notificaciones: 7 pendientes' })).toBeInTheDocument())
    r.rerender(arbol(4))
    expect(screen.getByRole('button', { name: 'Notificaciones: 4 pendientes' })).toBeInTheDocument()
  })

  it('el contador se anuncia en una región viva', () => {
    montar(4)
    expect(screen.getByRole('status')).toHaveTextContent('4 pendientes')
  })

  it('useContadorPendientes es null fuera del provider', () => {
    let visto: number | null | undefined
    function Sonda() {
      visto = useContadorPendientes()
      return null
    }
    render(<Sonda />)
    expect(visto).toBeNull()
  })
})
