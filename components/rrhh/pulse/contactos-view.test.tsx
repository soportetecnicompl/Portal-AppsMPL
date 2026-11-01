// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fechaCorta } from '@/lib/formato'
import type { ContactoPulse } from '@/lib/rrhh/pulse/resultados-server'
import { ContactosView } from './contactos-view'

const m = vi.hoisted(() => ({ atenderContactoPulse: vi.fn(), refresh: vi.fn() }))
vi.mock('@/lib/rrhh/pulse/admin-actions', () => ({ atenderContactoPulse: m.atenderContactoPulse }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

const CONTACTOS: ContactoPulse[] = [
  { id: 'c1', ronda: 'Clima de octubre', persona: 'Ana Pérez', mensaje: 'Quiero hablar de mi carga', estado: 'nuevo', creado: '2026-10-10', atendidoPor: '' },
  { id: 'c2', ronda: 'Clima de octubre', persona: 'Luis Mejía', mensaje: '', estado: 'atendido', creado: '2026-10-09', atendidoPor: 'rrhh@mpl.hn' },
]

beforeEach(() => {
  vi.clearAllMocks()
  m.atenderContactoPulse.mockResolvedValue({ ok: true })
})

describe('ContactosView', () => {
  it('sin solicitudes lo dice', () => {
    render(<ContactosView contactos={[]} />)
    expect(screen.getByText('No hay solicitudes de contacto.')).toBeInTheDocument()
  })

  it('cada solicitud trae a la persona, la ronda, la fecha legible y su mensaje, y avisa que no se cruza con respuestas', () => {
    render(<ContactosView contactos={CONTACTOS} />)
    const ana = screen.getByRole('listitem', { name: 'Ana Pérez' })
    expect(within(ana).getByText('Quiero hablar de mi carga')).toBeInTheDocument()
    expect(within(ana).getByText(`Clima de octubre · ${fechaCorta('2026-10-10T12:00:00Z')}`)).toBeInTheDocument()
    expect(ana.textContent).not.toContain('2026-10-10')
    expect(screen.getByText(/No se cruzan con sus respuestas/)).toBeInTheDocument()
  })

  it('marcar atendida llama a la acción y refresca; una atendida dice quién la atendió', async () => {
    render(<ContactosView contactos={CONTACTOS} />)
    await userEvent.click(within(screen.getByRole('listitem', { name: 'Ana Pérez' })).getByRole('button', { name: 'Marcar atendida' }))
    expect(m.atenderContactoPulse).toHaveBeenCalledWith('c1')
    expect(m.refresh).toHaveBeenCalled()
    const luis = screen.getByRole('listitem', { name: 'Luis Mejía' })
    expect(within(luis).getByText('Atendida por rrhh@mpl.hn')).toBeInTheDocument()
    expect(within(luis).queryByRole('button')).toBeNull()
  })

  it('un error del servidor se muestra', async () => {
    m.atenderContactoPulse.mockResolvedValue({ ok: false, error: 'Esa solicitud no existe' })
    render(<ContactosView contactos={CONTACTOS} />)
    await userEvent.click(screen.getByRole('button', { name: 'Marcar atendida' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Esa solicitud no existe')
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('un segundo clic mientras corre no repite la acción', async () => {
    m.atenderContactoPulse.mockReturnValue(new Promise(() => {}))
    render(<ContactosView contactos={CONTACTOS} />)
    const boton = screen.getByRole('button', { name: 'Marcar atendida' })
    await userEvent.click(boton)
    await userEvent.click(boton)
    expect(m.atenderContactoPulse).toHaveBeenCalledTimes(1)
  })
})
