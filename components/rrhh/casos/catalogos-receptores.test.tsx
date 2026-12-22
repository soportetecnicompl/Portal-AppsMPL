// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

/**
 * La sección "Receptores de casos" de Catálogos (app/portales/rrhh/catalogos/page.tsx), por
 * comportamiento: solo el super admin activo la ve y solo para él se leen los receptores; si algo
 * de esa sección falla, Catálogos sigue en pie.
 */

const m = vi.hoisted(() => ({
  esSuperAdminActivo: vi.fn(),
  getReceptores: vi.fn(),
  getCandidatosReceptor: vi.fn(),
  vista: vi.fn(),
}))
vi.mock('@/lib/rrhh/casos/receptores-server', () => ({
  esSuperAdminActivo: m.esSuperAdminActivo,
  getReceptores: m.getReceptores,
  getCandidatosReceptor: m.getCandidatosReceptor,
}))
vi.mock('@/components/rrhh/casos/receptores-casos-view', () => ({
  ReceptoresCasosView: (p: unknown) => {
    m.vista(p)
    return <section aria-label="Vista de receptores" />
  },
}))

const E1 = '0a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d'
const E2 = '1b2c3d4e-5f60-4b7c-9d8e-9f0a1b2c3d4e'
const AMBITO = { tipo: 'una', empresaId: E1 }

vi.mock('@/lib/rrhh/guard', () => ({
  requireRrhhPerms: async () => ({
    email: 'super@mpl.hn',
    perms: { role: 'super_admin', canEdit: true, canDelete: true, canSeeCompensation: false },
    alcance: { tipo: 'todos' },
    ambito: AMBITO,
    empresas: [
      { id: E1, nombre: 'MPL', razon_social: 'x', rtn: 'x', codigo: 'MPL' },
      { id: E2, nombre: 'AISA', razon_social: 'y', rtn: 'y', codigo: 'AISA' },
    ],
  }),
}))
vi.mock('next/navigation', () => ({ redirect: vi.fn(), useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/lib/rrhh/menu', () => ({ alcanceVe: () => true }))
vi.mock('@/lib/rrhh/queries', () => ({ getColaboradores: async () => [] }))
vi.mock('@/lib/rrhh/catalogos', () => ({
  contarPorDepartamento: async () => new Map(),
  getCentrosCosto: async () => [],
  getDepartamentos: async () => [],
  getEmpresas: async () => [],
  getPuestos: async () => [],
  getResumenPuestos: async () => new Map(),
}))
vi.mock('@/lib/rrhh/politicas', () => ({ getPoliticas: async () => [] }))
vi.mock('@/lib/rrhh/contratos-documento-server', () => ({ getPlantillasContrato: async () => [] }))
vi.mock('@/lib/rrhh/incapacidades-server', () => ({ getParametrosIncapacidad: async () => [] }))
vi.mock('@/lib/rrhh/permissions', () => ({ puedeAdministrarPulse: () => false, puedeResolverTramites: () => false }))
vi.mock('@/lib/rrhh/tramites/plantillas-server', () => ({ getPlantillasConstancia: async () => [] }))
vi.mock('@/lib/rrhh/pulse/admin-server', () => ({ getPreguntasCatalogo: async () => [] }))
vi.mock('@/lib/rrhh/permisos-guiado/calendario-config-server', () => ({ leerCalendariosParaCatalogos: async () => null }))
vi.mock('@/components/rrhh/permisos/calendario-config', () => ({ CalendarioConfig: () => null }))
vi.mock('@/components/migaja', () => ({ Migaja: () => null }))
vi.mock('@/components/rrhh/catalogos-view', () => ({ CatalogosView: () => <section aria-label="Catálogos" /> }))
vi.mock('@/components/rrhh/politicas-view', () => ({ PoliticasView: () => null }))
vi.mock('@/components/rrhh/plantilla-contrato-view', () => ({ PlantillaContratoView: () => null }))
vi.mock('@/components/rrhh/parametros-legales-view', () => ({ ParametrosLegalesView: () => null }))
vi.mock('@/components/rrhh/tramites/plantillas-constancia-view', () => ({ PlantillasConstanciaView: () => null }))
vi.mock('@/components/rrhh/pulse/preguntas-pulse-view', () => ({ PreguntasPulseView: () => null }))
vi.mock('@/lib/empresas/ambito', () => ({
  alcanzaAEmpresa: (a: typeof AMBITO, id: string) => a.empresaId === id,
}))

import CatalogosPage from '@/app/portales/rrhh/catalogos/page'

const AVISO = 'No se pudo leer la lista de receptores de casos. Recarga la página para intentarlo de nuevo.'
const RECEPTORES = [{ id: 'r1', empresaId: E1, employeeId: 'p1', nombre: 'Rita', vigente: true }]
const CANDIDATOS = [{ employeeId: 'p2', nombre: 'Beto', empresaId: E1 }]

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset()
  m.esSuperAdminActivo.mockResolvedValue(true)
  m.getReceptores.mockResolvedValue(RECEPTORES)
  m.getCandidatosReceptor.mockResolvedValue(CANDIDATOS)
})

// Catálogos sigue en pie aunque su pestaña no sea la abierta (queda montada, oculta).
const catalogosSigue = () => expect(screen.getByRole('region', { name: 'Catálogos', hidden: true })).toBeInTheDocument()
// Los receptores viven en la pestaña «Casos».
const pestanaCasos = { searchParams: Promise.resolve({ seccion: 'casos' }) }

describe('Catálogos: receptores de casos', () => {
  it('el super admin activo ve la sección con la lista, los candidatos y las empresas de su ámbito', async () => {
    render(await CatalogosPage(pestanaCasos))
    expect(m.esSuperAdminActivo).toHaveBeenCalledWith('super@mpl.hn')
    expect(m.getReceptores).toHaveBeenCalledWith(AMBITO)
    expect(m.getCandidatosReceptor).toHaveBeenCalledWith(AMBITO, 'super@mpl.hn')
    expect(screen.getByRole('region', { name: 'Vista de receptores' })).toBeInTheDocument()
    expect(m.vista).toHaveBeenCalledWith({
      receptores: RECEPTORES, candidatos: CANDIDATOS, empresas: [{ id: E1, nombre: 'MPL' }],
    })
    catalogosSigue()
  })

  it('quien no es super admin no ve la sección y no se le lee nada', async () => {
    m.esSuperAdminActivo.mockResolvedValue(false)
    render(await CatalogosPage())
    expect(m.getReceptores).not.toHaveBeenCalled()
    expect(m.getCandidatosReceptor).not.toHaveBeenCalled()
    expect(screen.queryByRole('region', { name: 'Vista de receptores' })).toBeNull()
    expect(screen.queryByText(/receptores de casos/i)).toBeNull()
    catalogosSigue()
  })

  it('si una lectura falla, el super admin ve el aviso fijo y Catálogos sigue', async () => {
    m.getCandidatosReceptor.mockRejectedValue(new Error('Failing row contains (ana@mpl.hn)'))
    render(await CatalogosPage(pestanaCasos))
    expect(screen.getByRole('alert')).toHaveTextContent(AVISO)
    expect(document.body).not.toHaveTextContent('ana@mpl.hn')
    expect(screen.queryByRole('region', { name: 'Vista de receptores' })).toBeNull()
    catalogosSigue()
  })

  it('si esSuperAdminActivo lanza, no hay sección y Catálogos sigue', async () => {
    m.esSuperAdminActivo.mockRejectedValue(new Error('se cayó la base'))
    render(await CatalogosPage())
    expect(m.getReceptores).not.toHaveBeenCalled()
    expect(screen.queryByText(/receptores de casos/i)).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    catalogosSigue()
  })
})

describe('Catálogos: las pestañas', () => {
  it('el super admin tiene la pestaña Casos; quien no lo es, no', async () => {
    const { unmount } = render(await CatalogosPage())
    expect(screen.getByRole('button', { name: 'Casos' })).toBeInTheDocument()
    unmount()
    m.esSuperAdminActivo.mockResolvedValue(false)
    render(await CatalogosPage())
    expect(screen.queryByRole('button', { name: 'Casos' })).toBeNull()
  })

  it('pedir ?seccion=casos sin ser super admin abre la primera pestaña, no la de casos', async () => {
    m.esSuperAdminActivo.mockResolvedValue(false)
    render(await CatalogosPage(pestanaCasos))
    expect(screen.getByRole('button', { name: 'Estructura' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('region', { name: 'Vista de receptores' })).toBeNull()
  })
})
