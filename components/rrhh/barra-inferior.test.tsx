// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Home, Users } from 'lucide-react'
import type { SeccionMenu } from '@/components/portal-sidebar'
import { BarraInferiorRrhh } from './barra-inferior'
import { BuscadorProvider } from './buscador'
import { NotificacionesProvider } from './notificaciones'

vi.mock('@/lib/rrhh/buscador-actions', () => ({ buscarRrhh: vi.fn() }))
vi.mock('@/lib/rrhh/notificaciones-actions', () => ({
  contarMisPendientes: vi.fn(async () => 0),
  listarMisNotificaciones: vi.fn(async () => ({ ok: true, avisos: [] })),
  marcarNotificacionLeida: vi.fn(),
  marcarTodasLeidas: vi.fn(),
}))

/** `usePathname` se simula: de él sale cuál botón queda marcado como página actual. */
const m = vi.hoisted(() => ({ ruta: '/portales/rrhh' }))
vi.mock('next/navigation', () => ({ usePathname: () => m.ruta, useRouter: () => ({ push: vi.fn() }) }))

const SECCIONES: SeccionMenu[] = [
  {
    title: 'Personas',
    items: [
      { label: 'Colaboradores', href: '/portales/rrhh/colaboradores', icon: Users },
      { label: 'Organigrama', href: '/portales/rrhh/organigrama', icon: Users },
    ],
  },
  {
    title: 'Tiempo',
    items: [{ label: 'Vacaciones', href: '/portales/rrhh/vacaciones', icon: Home }],
  },
]

const INICIO = '/portales/rrhh/inicio'

beforeEach(() => {
  m.ruta = '/portales/rrhh'
})

describe('BarraInferiorRrhh', () => {
  it('tiene Inicio, Pendientes y Menú, cada uno con nombre', () => {
    render(<BarraInferiorRrhh secciones={SECCIONES} inicioHref={INICIO} />)
    expect(screen.getByRole('link', { name: 'Inicio' })).toHaveAttribute('href', INICIO)
    expect(screen.getByRole('link', { name: /Pendientes/ })).toHaveAttribute('href', '/portales/rrhh/pendientes')
    expect(screen.getByRole('button', { name: 'Menú' })).toBeInTheDocument()
  })

  it('Menú abre un diálogo con las entradas de las secciones y Volver al portal', async () => {
    const user = userEvent.setup()
    render(<BarraInferiorRrhh secciones={SECCIONES} inicioHref={INICIO} />)
    await user.click(screen.getByRole('button', { name: 'Menú' }))
    const dialogo = screen.getByRole('dialog', { name: 'Menú de Recursos Humanos' })
    for (const nombre of ['Colaboradores', 'Organigrama', 'Vacaciones']) {
      expect(within(dialogo).getByRole('link', { name: nombre })).toBeInTheDocument()
    }
    expect(within(dialogo).getByRole('link', { name: /Volver al portal/ })).toHaveAttribute('href', '/portales')
  })

  it('se cierra con Esc y el foco vuelve al botón Menú', async () => {
    const user = userEvent.setup()
    render(<BarraInferiorRrhh secciones={SECCIONES} inicioHref={INICIO} />)
    const boton = screen.getByRole('button', { name: 'Menú' })
    await user.click(boton)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(boton)
  })

  it('se cierra al elegir un enlace', async () => {
    const user = userEvent.setup()
    render(<BarraInferiorRrhh secciones={SECCIONES} inicioHref={INICIO} />)
    await user.click(screen.getByRole('button', { name: 'Menú' }))
    await user.click(screen.getByRole('link', { name: 'Organigrama' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('marca la página actual', () => {
    m.ruta = '/portales/rrhh/pendientes'
    render(<BarraInferiorRrhh secciones={SECCIONES} inicioHref={INICIO} />)
    expect(screen.getByRole('link', { name: /Pendientes/ })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Inicio' })).not.toHaveAttribute('aria-current')
  })

  it('Inicio apunta a la portada de quien mira y se marca ahí; en Pendientes no', () => {
    m.ruta = '/portales/rrhh/inicio'
    const { rerender } = render(<BarraInferiorRrhh secciones={SECCIONES} inicioHref={INICIO} />)
    expect(screen.getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page')
    m.ruta = '/portales/rrhh/pendientes'
    rerender(<BarraInferiorRrhh secciones={SECCIONES} inicioHref={INICIO} />)
    expect(screen.getByRole('link', { name: 'Inicio' })).not.toHaveAttribute('aria-current')
  })

  it('el panel marca la entrada de la página actual con aria-current', async () => {
    const user = userEvent.setup()
    m.ruta = '/portales/rrhh/colaboradores/abc'
    render(<BarraInferiorRrhh secciones={SECCIONES} inicioHref={INICIO} />)
    await user.click(screen.getByRole('button', { name: 'Menú' }))
    const dialogo = screen.getByRole('dialog')
    expect(within(dialogo).getByRole('link', { name: 'Colaboradores' })).toHaveAttribute('aria-current', 'page')
    expect(within(dialogo).getByRole('link', { name: 'Organigrama' })).not.toHaveAttribute('aria-current')
  })

  it('el foco inicial cae en Cerrar', async () => {
    const user = userEvent.setup()
    render(<BarraInferiorRrhh secciones={SECCIONES} inicioHref={INICIO} />)
    await user.click(screen.getByRole('button', { name: 'Menú' }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cerrar' }))
  })

  it('se cierra con "Cerrar" y con el fondo, y el foco vuelve al botón Menú', async () => {
    const user = userEvent.setup()
    const { container } = render(<BarraInferiorRrhh secciones={SECCIONES} inicioHref={INICIO} />)
    const boton = screen.getByRole('button', { name: 'Menú' })
    await user.click(boton)
    await user.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(boton)

    await user.click(boton)
    const fondo = container.querySelector('div[aria-hidden="true"]') as HTMLElement
    await user.click(fondo)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(boton)
  })

  it('al elegir un enlace del panel, el foco vuelve al botón Menú', async () => {
    const user = userEvent.setup()
    render(<BarraInferiorRrhh secciones={SECCIONES} inicioHref={INICIO} />)
    const boton = screen.getByRole('button', { name: 'Menú' })
    await user.click(boton)
    await user.click(screen.getByRole('link', { name: 'Organigrama' }))
    expect(document.activeElement).toBe(boton)
  })

  it('la trampa de foco: Tab desde el último pasa al primero y Shift+Tab desde el primero, al último', async () => {
    const user = userEvent.setup()
    render(<BarraInferiorRrhh secciones={SECCIONES} inicioHref={INICIO} />)
    await user.click(screen.getByRole('button', { name: 'Menú' }))
    const dialogo = screen.getByRole('dialog')
    const primero = within(dialogo).getByRole('button', { name: 'Cerrar' })
    const ultimo = within(dialogo).getByRole('link', { name: /Volver al portal/ })
    ultimo.focus()
    await user.keyboard('{Tab}')
    expect(document.activeElement).toBe(primero)
    await user.keyboard('{Shift>}{Tab}{/Shift}')
    expect(document.activeElement).toBe(ultimo)
  })

  it('sin provider no hay botón Buscar', () => {
    render(<BarraInferiorRrhh secciones={SECCIONES} inicioHref={INICIO} />)
    expect(screen.queryByRole('button', { name: 'Buscar' })).toBeNull()
  })

  it('con provider, Buscar abre el cuadro', async () => {
    const user = userEvent.setup()
    render(
      <BuscadorProvider>
        <BarraInferiorRrhh secciones={SECCIONES} inicioHref={INICIO} />
      </BuscadorProvider>,
    )
    const boton = screen.getByRole('button', { name: 'Buscar' })
    expect(boton).toHaveAttribute('aria-haspopup', 'dialog')
    await user.click(boton)
    expect(screen.getByRole('dialog', { name: 'Buscar en Recursos Humanos' })).toBeInTheDocument()
  })

  it('Pendientes lleva la insignia con el contador', () => {
    const { rerender } = render(
      <NotificacionesProvider contadorInicial={4}>
        <BarraInferiorRrhh secciones={SECCIONES} inicioHref={INICIO} />
      </NotificacionesProvider>,
    )
    const enlace = screen.getByRole('link', { name: 'Pendientes: 4 por atender' })
    expect(enlace).toHaveAttribute('href', '/portales/rrhh/pendientes')
    expect(enlace).toHaveTextContent('4')
    rerender(
      <NotificacionesProvider contadorInicial={0}>
        <BarraInferiorRrhh secciones={SECCIONES} inicioHref={INICIO} />
      </NotificacionesProvider>,
    )
    expect(screen.getByRole('link', { name: 'Pendientes' })).toHaveTextContent(/^Pendientes$/)
  })

  it('se cierra solo cuando cambia la ruta', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<BarraInferiorRrhh secciones={SECCIONES} inicioHref={INICIO} />)
    await user.click(screen.getByRole('button', { name: 'Menú' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    m.ruta = '/portales/rrhh/vacaciones'
    rerender(<BarraInferiorRrhh secciones={SECCIONES} inicioHref={INICIO} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('selector de espacio en el panel Menú', () => {
  it('con selectorEspacio, el panel lo muestra arriba de las secciones', async () => {
    render(
      <NotificacionesProvider contadorInicial={0}>
        <BuscadorProvider>
          <BarraInferiorRrhh secciones={SECCIONES} inicioHref="/portales/rrhh/inicio" selectorEspacio={<span>SELECTOR</span>} />
        </BuscadorProvider>
      </NotificacionesProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Menú' }))
    const panel = screen.getByRole('dialog')
    const selector = within(panel).getByText('SELECTOR')
    const primeraSeccion = within(panel).getByText('Personas')
    expect(selector.compareDocumentPosition(primeraSeccion) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('sin selectorEspacio, el panel no cambia', async () => {
    render(
      <NotificacionesProvider contadorInicial={0}>
        <BuscadorProvider>
          <BarraInferiorRrhh secciones={SECCIONES} inicioHref="/portales/rrhh/inicio" />
        </BuscadorProvider>
      </NotificacionesProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Menú' }))
    expect(within(screen.getByRole('dialog')).queryByText('SELECTOR')).toBeNull()
  })
})
