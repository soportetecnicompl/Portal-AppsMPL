// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import type { MiCasoEnLista } from '@/lib/rrhh/casos/tipos'
import { CasosInicio } from './casos-inicio'

// La bandeja (bandeja-casos.test.tsx) trae las acciones de RRHH: aquí no se llaman.
vi.mock('@/lib/rrhh/casos/atencion-actions', () => ({}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

const ID1 = '3f8b7c2e-1a4d-4c9e-8b2a-9f1e5d6c7a8b'
const ID2 = '9c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f'

const caso = (p: Partial<MiCasoEnLista> = {}): MiCasoEnLista => ({
  id: ID1, tipo: 'queja', estado: 'en_atencion', creadoDia: '2026-10-15', actualizadoDia: '2026-10-18', ...p,
})

describe('CasosInicio', () => {
  it('Reportar y Seguir con un código son enlaces de 44 px en el celular', () => {
    render(<CasosInicio misCasos={[]} bandeja={[]} />)
    for (const n of [/reportar un caso/i, /seguir con un código/i])
      expect(screen.getByRole('link', { name: n }).className).toMatch(/min-h-11 md:min-h-0/)
  })

  it('Reportar lleva a /casos/reportar y Seguir a /casos/seguimiento, sin nada más en la URL', () => {
    render(<CasosInicio misCasos={[]} bandeja={[]} />)
    expect(screen.getByRole('link', { name: /reportar un caso/i }).getAttribute('href')).toBe('/portales/rrhh/casos/reportar')
    expect(screen.getByRole('link', { name: /seguir con un código/i }).getAttribute('href')).toBe('/portales/rrhh/casos/seguimiento')
  })

  it('lista mis casos con tipo, estado y día', () => {
    render(<CasosInicio misCasos={[caso(), caso({ id: ID2, tipo: 'acoso', estado: 'resuelto', creadoDia: '2026-09-02' })]} bandeja={[]} />)
    const lista = screen.getByRole('list', { name: /mis casos/i })
    const items = within(lista).getAllByRole('listitem')
    expect(items).toHaveLength(2)

    expect(within(items[0]).getByText('Queja')).toBeInTheDocument()
    expect(within(items[0]).getByText('En atención')).toBeInTheDocument()
    expect(within(items[0]).getByText(/15 de octubre de 2026/)).toBeInTheDocument()
    expect(within(items[0]).getByRole('link').getAttribute('href')).toBe(`/portales/rrhh/casos/mis/${ID1}`)

    expect(within(items[1]).getByText('Acoso')).toBeInTheDocument()
    expect(within(items[1]).getByText('Resuelto')).toBeInTheDocument()
    expect(within(items[1]).getByText(/2 de septiembre de 2026/)).toBeInTheDocument()
    expect(within(items[1]).getByRole('link').getAttribute('href')).toBe(`/portales/rrhh/casos/mis/${ID2}`)
  })

  it('cada tarjeta es un enlace de 44 px en el celular con un nombre que dice tipo, estado y día', () => {
    render(<CasosInicio misCasos={[caso()]} bandeja={[]} />)
    const enlace = within(screen.getByRole('list', { name: /mis casos/i })).getByRole('link')
    expect(enlace.className).toMatch(/min-h-11 md:min-h-0/)
    expect(enlace).toHaveAccessibleName(/Queja.*En atención.*15 de octubre de 2026/)
  })

  it('sin casos propios muestra EstadoVacio', () => {
    render(<CasosInicio misCasos={[]} bandeja={[]} />)
    expect(screen.queryByRole('list', { name: /mis casos/i })).toBeNull()
    expect(screen.getByText('No tienes casos reportados con tu nombre')).toBeInTheDocument()
  })
})
