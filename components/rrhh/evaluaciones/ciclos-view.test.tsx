// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { CicloResumen } from '@/lib/rrhh/evaluaciones/ciclos-server'
import { CiclosView } from './ciclos-view'

const m = vi.hoisted(() => ({
  crearCiclo: vi.fn(), abrirCiclo: vi.fn(), sincronizarAsignaciones: vi.fn(), cerrarCiclo: vi.fn(), refresh: vi.fn(),
}))
vi.mock('@/lib/rrhh/evaluaciones/ciclos-actions', () => ({
  crearCiclo: m.crearCiclo, abrirCiclo: m.abrirCiclo,
  sincronizarAsignaciones: m.sincronizarAsignaciones, cerrarCiclo: m.cerrarCiclo,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

const sin = { auto: 0, lider: 0, equipo: 0, enviadas: 0 }
const CICLOS: CicloResumen[] = [
  { id: 'c1', empresaId: 'e1', nombre: 'Ciclo 2026 S1', inicio: '2026-06-01', cierre: '2026-06-30', estado: 'borrador', abiertoEl: null, cerradoEl: null, asignaciones: sin },
  { id: 'c2', empresaId: 'e2', nombre: 'Ciclo 2026 S2', inicio: '2026-11-01', cierre: '2026-12-15', estado: 'abierto', abiertoEl: '2026-11-01T10:00:00Z', cerradoEl: null,
    asignaciones: { auto: 10, lider: 9, equipo: 20, enviadas: 12 } },
  { id: 'c3', empresaId: 'e1', nombre: 'Ciclo 2025', inicio: '2025-06-01', cierre: '2025-06-30', estado: 'cerrado', abiertoEl: '2025-06-01T10:00:00Z', cerradoEl: '2025-07-01T10:00:00Z',
    asignaciones: { auto: 5, lider: 5, equipo: 8, enviadas: 18 } },
]
const EMPRESAS = [{ id: 'e1', nombre: 'MPL Seguros' }, { id: 'e2', nombre: 'MPL Asesores' }]
const fila = (n: string) => screen.getByRole('listitem', { name: n })

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  m.crearCiclo.mockResolvedValue({ ok: true, ids: ['x'] })
  m.abrirCiclo.mockResolvedValue({ ok: true, asignaciones: 5 })
  m.sincronizarAsignaciones.mockResolvedValue({ ok: true, nuevas: 2 })
  m.cerrarCiclo.mockResolvedValue({ ok: true })
})

describe('CiclosView', () => {
  it('lista los ciclos con su estado y los conteos por tipo', () => {
    render(<CiclosView ciclos={CICLOS} empresas={EMPRESAS} />)
    const c2 = fila('Ciclo 2026 S2')
    expect(within(c2).getByText('Abierto')).toBeInTheDocument()
    expect(within(c2).getByText(/10 autoevaluaciones/)).toBeInTheDocument()
    expect(within(c2).getByText(/9 al líder/)).toBeInTheDocument()
    expect(within(c2).getByText(/20 al equipo/)).toBeInTheDocument()
    expect(within(fila('Ciclo 2026 S1')).getByText('Borrador')).toBeInTheDocument()
    expect(within(fila('Ciclo 2025')).getByText('Cerrado')).toBeInTheDocument()
  })

  it('los botones salen según el estado', () => {
    render(<CiclosView ciclos={CICLOS} empresas={EMPRESAS} />)
    const b = within(fila('Ciclo 2026 S1'))
    expect(b.getByRole('button', { name: 'Abrir ciclo' })).toBeInTheDocument()
    expect(b.queryByRole('button', { name: 'Cerrar ciclo' })).not.toBeInTheDocument()
    expect(b.queryByRole('button', { name: 'Actualizar asignaciones' })).not.toBeInTheDocument()
    const a = within(fila('Ciclo 2026 S2'))
    expect(a.queryByRole('button', { name: 'Abrir ciclo' })).not.toBeInTheDocument()
    expect(a.getByRole('button', { name: 'Cerrar ciclo' })).toBeInTheDocument()
    expect(a.getByRole('button', { name: 'Actualizar asignaciones' })).toBeInTheDocument()
    expect(within(fila('Ciclo 2025')).queryAllByRole('button')).toHaveLength(0)
  })

  it('abrir pide confirmación, llama a la acción y refresca', async () => {
    render(<CiclosView ciclos={CICLOS} empresas={EMPRESAS} />)
    await userEvent.click(within(fila('Ciclo 2026 S1')).getByRole('button', { name: 'Abrir ciclo' }))
    expect(window.confirm).toHaveBeenCalled()
    expect(m.abrirCiclo).toHaveBeenCalledWith('c1')
    expect(m.refresh).toHaveBeenCalled()
  })

  it('si se cancela la confirmación de abrir no pasa nada', async () => {
    vi.mocked(window.confirm).mockReturnValue(false)
    render(<CiclosView ciclos={CICLOS} empresas={EMPRESAS} />)
    await userEvent.click(within(fila('Ciclo 2026 S1')).getByRole('button', { name: 'Abrir ciclo' }))
    expect(m.abrirCiclo).not.toHaveBeenCalled()
  })

  it('cerrar pide confirmación y llama a cerrarCiclo', async () => {
    render(<CiclosView ciclos={CICLOS} empresas={EMPRESAS} />)
    await userEvent.click(within(fila('Ciclo 2026 S2')).getByRole('button', { name: 'Cerrar ciclo' }))
    expect(window.confirm).toHaveBeenCalled()
    expect(m.cerrarCiclo).toHaveBeenCalledWith('c2')
  })

  it('actualizar asignaciones llama a sincronizarAsignaciones sin confirmar', async () => {
    render(<CiclosView ciclos={CICLOS} empresas={EMPRESAS} />)
    await userEvent.click(within(fila('Ciclo 2026 S2')).getByRole('button', { name: 'Actualizar asignaciones' }))
    expect(m.sincronizarAsignaciones).toHaveBeenCalledWith('c2')
    expect(await screen.findByRole('status')).toHaveTextContent('2')
  })

  it('el error de una acción se muestra en pantalla y no refresca', async () => {
    m.abrirCiclo.mockResolvedValue({ ok: false, error: 'Ya hay un ciclo abierto en esta empresa: ciérralo antes de abrir otro' })
    render(<CiclosView ciclos={CICLOS} empresas={EMPRESAS} />)
    await userEvent.click(within(fila('Ciclo 2026 S1')).getByRole('button', { name: 'Abrir ciclo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya hay un ciclo abierto')
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('crear un ciclo manda nombre, fechas y empresas elegidas', async () => {
    render(<CiclosView ciclos={CICLOS} empresas={EMPRESAS} />)
    const form = screen.getByRole('form', { name: 'Nuevo ciclo' })
    await userEvent.type(within(form).getByRole('textbox', { name: 'Nombre del ciclo' }), 'Ciclo 2027')
    await userEvent.type(within(form).getByLabelText('Inicio'), '2027-01-10')
    await userEvent.type(within(form).getByLabelText('Cierre'), '2027-01-31')
    await userEvent.click(within(form).getByRole('checkbox', { name: 'MPL Asesores' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Crear ciclo' }))
    expect(m.crearCiclo).toHaveBeenCalledWith({
      nombre: 'Ciclo 2027', inicio: '2027-01-10', cierre: '2027-01-31', empresaIds: ['e2'],
    })
    expect(m.refresh).toHaveBeenCalled()
  })

  it('sin empresa elegida muestra el aviso y no llama a la acción', async () => {
    render(<CiclosView ciclos={CICLOS} empresas={EMPRESAS} />)
    const form = screen.getByRole('form', { name: 'Nuevo ciclo' })
    await userEvent.type(within(form).getByRole('textbox', { name: 'Nombre del ciclo' }), 'Ciclo 2027')
    await userEvent.type(within(form).getByLabelText('Inicio'), '2027-01-10')
    await userEvent.type(within(form).getByLabelText('Cierre'), '2027-01-31')
    await userEvent.click(within(form).getByRole('button', { name: 'Crear ciclo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Elige al menos una empresa')
    expect(m.crearCiclo).not.toHaveBeenCalled()
  })

  it('crear en varias empresas manda el payload exacto', async () => {
    render(<CiclosView ciclos={CICLOS} empresas={EMPRESAS} />)
    const form = screen.getByRole('form', { name: 'Nuevo ciclo' })
    await userEvent.type(within(form).getByRole('textbox', { name: 'Nombre del ciclo' }), 'Ciclo 2027')
    await userEvent.type(within(form).getByLabelText('Inicio'), '2027-01-10')
    await userEvent.type(within(form).getByLabelText('Cierre'), '2027-01-31')
    await userEvent.click(within(form).getByRole('checkbox', { name: 'MPL Seguros' }))
    await userEvent.click(within(form).getByRole('checkbox', { name: 'MPL Asesores' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Crear ciclo' }))
    expect(m.crearCiclo).toHaveBeenCalledWith({
      nombre: 'Ciclo 2027', inicio: '2027-01-10', cierre: '2027-01-31', empresaIds: ['e1', 'e2'],
    })
  })

  it('el error de crearCiclo se muestra', async () => {
    m.crearCiclo.mockResolvedValue({ ok: false, error: 'Elige una fecha de inicio válida' })
    render(<CiclosView ciclos={CICLOS} empresas={EMPRESAS} />)
    const form = screen.getByRole('form', { name: 'Nuevo ciclo' })
    await userEvent.click(within(form).getByRole('checkbox', { name: 'MPL Seguros' }))
    await userEvent.type(within(form).getByRole('textbox', { name: 'Nombre del ciclo' }), 'X')
    await userEvent.click(within(form).getByRole('button', { name: 'Crear ciclo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Elige una fecha de inicio válida')
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('en consolidado muestra la empresa, sin botones de acción y con la indicación', () => {
    render(<CiclosView ciclos={CICLOS} empresas={EMPRESAS} consolidado />)
    expect(within(fila('Ciclo 2026 S1')).getByText(/MPL Seguros/)).toBeInTheDocument()
    expect(within(fila('Ciclo 2026 S2')).getByText(/MPL Asesores/)).toBeInTheDocument()
    for (const n of ['Ciclo 2026 S1', 'Ciclo 2026 S2', 'Ciclo 2025']) {
      expect(within(fila(n)).queryAllByRole('button')).toHaveLength(0)
    }
    expect(within(fila('Ciclo 2026 S1')).getByText('Elige una empresa para abrir o cerrar este ciclo')).toBeInTheDocument()
    expect(within(fila('Ciclo 2026 S2')).getByText('Elige una empresa para abrir o cerrar este ciclo')).toBeInTheDocument()
  })

  it('la lista de ciclos muestra «Resultados» solo en ciclos cerrados', () => {
    const { unmount } = render(<CiclosView ciclos={CICLOS} empresas={EMPRESAS} />)
    expect(within(fila('Ciclo 2025')).getByRole('link', { name: /Resultados/ }))
      .toHaveAttribute('href', '/portales/rrhh/evaluaciones/c3/resultados')
    expect(within(fila('Ciclo 2026 S1')).queryByRole('link', { name: /Resultados/ })).not.toBeInTheDocument()
    expect(within(fila('Ciclo 2026 S2')).queryByRole('link', { name: /Resultados/ })).not.toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /Resultados/ })).toHaveLength(1)
    unmount()
    // En el consolidado también: la lectura resuelve la empresa de la fila del ciclo.
    render(<CiclosView ciclos={CICLOS} empresas={EMPRESAS} consolidado />)
    expect(within(fila('Ciclo 2025')).getByRole('link', { name: /Resultados/ }))
      .toHaveAttribute('href', '/portales/rrhh/evaluaciones/c3/resultados')
  })

  it('el texto de confirmar abrir no promete avisos', async () => {
    render(<CiclosView ciclos={CICLOS} empresas={EMPRESAS} />)
    await userEvent.click(within(fila('Ciclo 2026 S1')).getByRole('button', { name: 'Abrir ciclo' }))
    const txt = vi.mocked(window.confirm).mock.calls[0]![0] as string
    expect(txt).toContain('se generan las evaluaciones de cada persona')
    expect(txt).not.toContain('se avisa')
  })
})
