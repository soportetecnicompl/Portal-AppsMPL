// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const m = vi.hoisted(() => ({
  requireCasos: vi.fn(),
  getMisCasos: vi.fn(),
  getBandeja: vi.fn(),
  registrarFallo: vi.fn(),
}))
vi.mock('@/lib/rrhh/casos/guard-casos', () => ({ requireCasos: m.requireCasos }))
vi.mock('@/lib/rrhh/casos/casos-server', () => ({ getMisCasos: m.getMisCasos, getBandeja: m.getBandeja }))
vi.mock('@/lib/rrhh/casos/registro', () => ({ registrarFallo: m.registrarFallo }))
vi.mock('@/lib/rrhh/casos/atencion-actions', () => ({}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/components/migaja', () => ({ Migaja: () => null }))

import CasosPage from '@/app/portales/rrhh/casos/page'

const ID1 = '3f8b7c2e-1a4d-4c9e-8b2a-9f1e5d6c7a8b'
const ID2 = '9c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f'
const AVISO = 'No se pudo cargar tu bandeja. Inténtalo más tarde.'

let consola: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset()
  m.requireCasos.mockResolvedValue({ email: 'yo@mpl.hn' })
  m.getMisCasos.mockResolvedValue([
    { id: ID1, tipo: 'queja', estado: 'nuevo', creadoDia: '2026-10-15', actualizadoDia: '2026-10-15' },
  ])
  m.getBandeja.mockResolvedValue([{
    id: ID2, tipo: 'acoso', semana: '2026-10-19', conNombre: false, estado: 'nuevo',
    relacion: 'receptor', designados: [], declarado: false,
  }])
  consola = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => consola.mockRestore())

describe('página de Casos', () => {
  it('con la bandeja leída muestra "Casos que atiendes" y "Mis casos"', async () => {
    render(await CasosPage())
    expect(screen.getByRole('list', { name: 'Casos que atiendes' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Mis casos' })).toBeInTheDocument()
    expect(screen.queryByText(AVISO)).toBeNull()
    expect(m.registrarFallo).not.toHaveBeenCalled()
  })

  it('si getBandeja lanza, la portada sigue: Reportar, Seguir y Mis casos, con un aviso genérico', async () => {
    m.getBandeja.mockRejectedValue(new Error('Failing row contains (ana@mpl.hn, acoso)'))
    render(await CasosPage())
    expect(screen.getByRole('link', { name: /reportar un caso/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /seguir con un código/i })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Mis casos' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Casos que atiendes' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(AVISO)
    expect(document.body.textContent).not.toMatch(/Failing row|ana@mpl\.hn/)
    // Solo la etapa: nunca el error.
    expect(m.registrarFallo.mock.calls).toEqual([['bandeja']])
    expect(consola).not.toHaveBeenCalled()
  })
})
