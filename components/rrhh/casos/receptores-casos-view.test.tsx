// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { CandidatoReceptor, ReceptorVisible } from '@/lib/rrhh/casos/tipos'
import { ReceptoresCasosView } from './receptores-casos-view'

const m = vi.hoisted(() => ({
  agregarReceptorCasos: vi.fn(),
  quitarReceptorCasos: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock('@/lib/rrhh/casos/receptores-actions', () => ({
  agregarReceptorCasos: m.agregarReceptorCasos,
  quitarReceptorCasos: m.quitarReceptorCasos,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

const E1 = '0a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d'
const E2 = '1b2c3d4e-5f60-4b7c-9d8e-9f0a1b2c3d4e'
const RITA = '2c3d4e5f-6071-4c8d-8e9f-0a1b2c3d4e5f'
const RAUL = '3d4e5f60-7182-4d9e-9f0a-1b2c3d4e5f60'
const ROSA = '4e5f6071-8293-4eaf-8a1b-2c3d4e5f6071'
const BETO = '5f607182-93a4-4fb0-9b2c-3d4e5f607182'
const CARLA = '60718293-a4b5-4c01-8c3d-4e5f60718293'
const R1 = '71829304-b5c6-4d12-9d4e-5f6071829304'
const R2 = '82930415-c6d7-4e23-8e5f-607182930415'
const R3 = '93041526-d7e8-4f34-9f60-718293041526'

const EMPRESAS = [{ id: E1, nombre: 'MPL' }, { id: E2, nombre: 'AISA' }]
const RECEPTORES: ReceptorVisible[] = [
  { id: R1, empresaId: E1, employeeId: RITA, nombre: 'Rita Receptora', vigente: true },
  { id: R2, empresaId: E1, employeeId: RAUL, nombre: 'Raúl Ramos', vigente: false },
  { id: R3, empresaId: E2, employeeId: ROSA, nombre: 'Rosa Reyes', vigente: true },
]
const CANDIDATOS: CandidatoReceptor[] = [
  { employeeId: BETO, nombre: 'Beto Bonilla', empresaId: E1 },
  // Ya es receptora en E1: la acción lo rechazaría, así que no se ofrece.
  { employeeId: RITA, nombre: 'Rita Receptora', empresaId: E1 },
  { employeeId: CARLA, nombre: 'Carla Castro', empresaId: E2 },
]

const ver = () => render(<ReceptoresCasosView receptores={RECEPTORES} candidatos={CANDIDATOS} empresas={EMPRESAS} />)
const empresa = (nombre: string) => screen.getByRole('region', { name: `Receptores de ${nombre}` })

beforeEach(() => {
  vi.clearAllMocks()
  m.agregarReceptorCasos.mockResolvedValue({ ok: true })
  m.quitarReceptorCasos.mockResolvedValue({ ok: true })
})

describe('ReceptoresCasosView', () => {
  it('agrupa por empresa y marca a quien ya no cumple', () => {
    ver()
    const mpl = empresa('MPL')
    const aisa = empresa('AISA')
    const filasMpl = within(within(mpl).getByRole('list', { name: /receptores/i })).getAllByRole('listitem')
    expect(filasMpl.map(f => f.textContent)).toEqual([
      expect.stringContaining('Rita Receptora'),
      expect.stringContaining('Raúl Ramos'),
    ])
    expect(filasMpl[0]).not.toHaveTextContent(/ya no cumple/i)
    expect(filasMpl[1]).toHaveTextContent(/ya no cumple/i)
    expect(within(aisa).getByText('Rosa Reyes')).toBeInTheDocument()
    expect(within(aisa).queryByText('Rita Receptora')).not.toBeInTheDocument()
    expect(within(mpl).queryByText('Rosa Reyes')).not.toBeInTheDocument()
  })

  it('una empresa sin receptores lo dice', () => {
    render(<ReceptoresCasosView receptores={[]} candidatos={[]} empresas={EMPRESAS} />)
    expect(within(empresa('AISA')).getByText(/todavía no tiene receptores/i)).toBeInTheDocument()
  })

  it('Quitar pide confirmación antes de llamar a la acción', async () => {
    ver()
    const u = userEvent.setup()
    const quitar = within(empresa('MPL')).getByRole('button', { name: 'Quitar a Rita Receptora' })
    await u.click(quitar)
    expect(m.quitarReceptorCasos).not.toHaveBeenCalled()
    const dialogo = screen.getByRole('alertdialog', { name: /quitar a rita receptora/i })
    expect(dialogo).toHaveTextContent('MPL')
    expect(dialogo).toContainElement(document.activeElement as HTMLElement)

    // Escape cancela sin llamar y devuelve el foco al botón.
    await u.keyboard('{Escape}')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(quitar).toHaveFocus()
    expect(m.quitarReceptorCasos).not.toHaveBeenCalled()

    await u.click(quitar)
    await u.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Quitar' }))
    expect(m.quitarReceptorCasos).toHaveBeenCalledWith(R1)
    expect(m.quitarReceptorCasos).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(m.refresh).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  })

  it('el Tab no sale del diálogo de Quitar, ni hacia adelante ni hacia atrás', async () => {
    ver()
    const u = userEvent.setup()
    await u.click(within(empresa('MPL')).getByRole('button', { name: 'Quitar a Rita Receptora' }))
    const dialogo = screen.getByRole('alertdialog')
    const cancelar = within(dialogo).getByRole('button', { name: 'Cancelar' })
    const quitar = within(dialogo).getByRole('button', { name: 'Quitar' })
    expect(cancelar).toHaveFocus()
    await u.tab()
    expect(quitar).toHaveFocus()
    await u.tab()
    expect(cancelar).toHaveFocus()
    await u.tab({ shift: true })
    expect(quitar).toHaveFocus()
  })

  it('tras quitar, el foco va al encabezado de la empresa y se queda ahí cuando la fila desaparece', async () => {
    const { rerender } = ver()
    const u = userEvent.setup()
    await u.click(within(empresa('MPL')).getByRole('button', { name: 'Quitar a Rita Receptora' }))
    await u.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Quitar' }))
    const encabezado = within(empresa('MPL')).getByRole('heading', { name: 'MPL' })
    await waitFor(() => expect(encabezado).toHaveFocus())
    // El refresh trae la lista sin Rita: su botón ya no existe.
    rerender(<ReceptoresCasosView receptores={RECEPTORES.filter(r => r.id !== R1)} candidatos={CANDIDATOS} empresas={EMPRESAS} />)
    expect(within(empresa('MPL')).queryByRole('button', { name: 'Quitar a Rita Receptora' })).toBeNull()
    expect(encabezado).toHaveFocus()
  })

  it('un error de la acción se anuncia con role="alert"', async () => {
    m.quitarReceptorCasos.mockResolvedValue({ ok: false, error: 'Ese receptor no existe' })
    ver()
    const u = userEvent.setup()
    const quitar = within(empresa('MPL')).getByRole('button', { name: 'Quitar a Raúl Ramos' })
    await u.click(quitar)
    await u.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Quitar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ese receptor no existe')
    expect(m.refresh).not.toHaveBeenCalled()
    // Si no se quitó, el foco vuelve a su botón.
    await waitFor(() => expect(quitar).toHaveFocus())
  })

  it('dice que la lista sigue a la empresa elegida arriba', () => {
    ver()
    expect(screen.getByText(/sigue a la empresa elegida arriba/i)).toBeInTheDocument()
  })

  it('una acción que lanza se anuncia con un aviso fijo', async () => {
    m.agregarReceptorCasos.mockRejectedValue(new Error('detalle de la base'))
    ver()
    const u = userEvent.setup()
    const mpl = empresa('MPL')
    await u.click(within(mpl).getByRole('button', { name: /agregar receptor/i }))
    await u.click(within(mpl).getByRole('button', { name: 'Agregar a Beto Bonilla' }))
    const alerta = await screen.findByRole('alert')
    expect(alerta).toHaveTextContent('No se pudo cambiar la lista de receptores, inténtalo de nuevo')
    expect(alerta).not.toHaveTextContent('detalle de la base')
  })

  it('Agregar busca entre los candidatos de esa empresa que todavía no son receptores', async () => {
    ver()
    const u = userEvent.setup()
    const mpl = empresa('MPL')
    expect(within(mpl).queryByRole('searchbox')).not.toBeInTheDocument()
    await u.click(within(mpl).getByRole('button', { name: /agregar receptor/i }))
    const ofrecidos = () => within(mpl).queryAllByRole('button', { name: /^Agregar a / }).map(b => b.getAttribute('aria-label'))
    // Ni la ya receptora (Rita) ni la candidata de otra empresa (Carla).
    expect(ofrecidos()).toEqual(['Agregar a Beto Bonilla'])

    await u.type(within(mpl).getByRole('searchbox', { name: /buscar persona/i }), 'zzz')
    expect(ofrecidos()).toEqual([])
    expect(within(mpl).getByText(/nadie coincide/i)).toBeInTheDocument()
    await u.clear(within(mpl).getByRole('searchbox', { name: /buscar persona/i }))
    await u.type(within(mpl).getByRole('searchbox', { name: /buscar persona/i }), 'bonilla')
    await u.click(within(mpl).getByRole('button', { name: 'Agregar a Beto Bonilla' }))
    expect(m.agregarReceptorCasos).toHaveBeenCalledWith(BETO)
    await waitFor(() => expect(m.refresh).toHaveBeenCalled())
  })

  it('la búsqueda no distingue mayúsculas ni tildes', async () => {
    render(<ReceptoresCasosView receptores={[]} candidatos={[{ employeeId: RAUL, nombre: 'Raúl Ramos', empresaId: E1 }]} empresas={EMPRESAS} />)
    const u = userEvent.setup()
    const mpl = empresa('MPL')
    await u.click(within(mpl).getByRole('button', { name: /agregar receptor/i }))
    await u.type(within(mpl).getByRole('searchbox', { name: /buscar persona/i }), 'RAUL')
    expect(within(mpl).getByRole('button', { name: 'Agregar a Raúl Ramos' })).toBeInTheDocument()
  })

  it('dice que editar la lista no da acceso a los casos', () => {
    ver()
    expect(screen.getByText(/no te deja ver ningún caso/i)).toBeInTheDocument()
  })
})
