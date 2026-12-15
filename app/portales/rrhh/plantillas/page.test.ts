import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { alcanceTodos } from '@/lib/rrhh/alcance'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { buildPerms, type RrhhRole } from '@/lib/rrhh/permissions'

/**
 * La pantalla de plantillas. Server Component: se la llama como función y se mira el árbol.
 * Lo que importa: sin permiso (ni admin ni gestor habilitado) NO se lee nada; el consolidado no lee
 * las plantillas (mezclaría empresas); y el panel de gestores solo existe para admin_rrhh.
 */

const m = vi.hoisted(() => ({
  rol: 'admin_rrhh' as string,
  gestor: false,
  consolidado: false,
  plantillas: vi.fn(),
  gestores: vi.fn(),
  esGestor: vi.fn(),
  personas: vi.fn(),
  pdfs: vi.fn(),
}))

vi.mock('@/lib/rrhh/guard', () => ({
  requireRrhhPerms: async () => ({
    email: 'rrhh@mpl.hn',
    perms: buildPerms(m.rol as RrhhRole),
    alcance: alcanceTodos(),
    ambito: m.consolidado ? ambitoVarias(['emp-mpl', 'emp-aisa']) : ambitoUna('emp-mpl'),
  }),
}))
vi.mock('@/lib/plantillas/server', () => ({ getPlantillasTexto: (...a: unknown[]) => m.plantillas(...a) }))
vi.mock('@/lib/plantillas/gestores-server', () => ({
  SIN_PERMISO_PLANTILLAS: 'No tienes permiso para gestionar plantillas',
  getGestores: (...a: unknown[]) => m.gestores(...a),
  esGestorDePlantillas: (...a: unknown[]) => m.esGestor(...a),
}))
vi.mock('@/components/plantillas/editor-plantilla', () => ({ EditorPlantillas: function EditorPlantillas() { return null } }))
vi.mock('@/components/plantillas/panel-gestores', () => ({ PanelGestores: function PanelGestores() { return null } }))
vi.mock('@/lib/plantillas/aplicar-server', () => ({ getPersonasAplicables: (...a: unknown[]) => m.personas(...a) }))
vi.mock('@/lib/firma/server', () => ({ getPlantillasActivas: (...a: unknown[]) => m.pdfs(...a) }))
vi.mock('@/components/plantillas/pdf-subidos', () => ({ PdfSubidos: function PdfSubidos() { return null } }))
vi.mock('@/components/migaja', () => ({ Migaja: function Migaja() { return null } }))
vi.mock('@/components/ui/estado-vacio', () => ({ EstadoVacio: function EstadoVacio() { return null } }))

import PlantillasPage from './page'

function buscar(nodo: unknown, nombre: string): ReactElement | null {
  if (!nodo || typeof nodo !== 'object') return null
  const el = nodo as ReactElement<{ children?: unknown }>
  if (typeof el.type === 'function' && (el.type as { name: string }).name === nombre) return el
  const hijos = el.props?.children
  for (const h of Array.isArray(hijos) ? hijos : [hijos]) {
    const r = buscar(h, nombre)
    if (r) return r
  }
  return null
}

beforeEach(() => {
  m.rol = 'admin_rrhh'
  m.gestor = false
  m.consolidado = false
  m.plantillas.mockReset()
  m.gestores.mockReset()
  m.esGestor.mockReset()
  m.personas.mockReset()
  m.pdfs.mockReset()
  m.personas.mockResolvedValue({ ok: true, personas: [{ id: 'p1', nombre: 'Ana', tieneCorreoPersonal: true }] })
  m.pdfs.mockResolvedValue({ ok: true, plantillas: [{ id: 'pdf1', nombre: 'Reglamento', version: 1, creadaEl: 'x' }] })
  m.esGestor.mockImplementation(async () => m.gestor)
  m.plantillas.mockResolvedValue({ ok: true, plantillas: [{ codigo: 'a' }] })
  m.gestores.mockResolvedValue({ ok: true, gestores: [{ email: 'x@mpl.hn', nombre: 'X', habilitado: false }] })
})

describe('/portales/rrhh/plantillas', () => {
  it.each(['analista_rrhh', 'jefatura', 'colaborador', 'auditor'])('%s sin ser gestor: motivo y no se lee nada', async rol => {
    m.rol = rol
    const arbol = await PlantillasPage()
    expect(m.plantillas).not.toHaveBeenCalled()
    expect(m.gestores).not.toHaveBeenCalled()
    expect(m.personas).not.toHaveBeenCalled()
    expect(m.pdfs).not.toHaveBeenCalled()
    expect(buscar(arbol, 'EstadoVacio')).not.toBeNull()
    expect(buscar(arbol, 'EditorPlantillas')).toBeNull()
    expect(buscar(arbol, 'PanelGestores')).toBeNull()
  })

  it('un gestor habilitado ve las plantillas pero NO el panel de gestores', async () => {
    m.rol = 'analista_rrhh'
    m.gestor = true
    const arbol = await PlantillasPage()
    expect(m.plantillas).toHaveBeenCalledWith(ambitoUna('emp-mpl'))
    expect(m.gestores).not.toHaveBeenCalled()
    expect(buscar(arbol, 'EditorPlantillas')).not.toBeNull()
    expect(buscar(arbol, 'PanelGestores')).toBeNull()
  })

  it('el admin lee las plantillas y ve el panel de gestores', async () => {
    const arbol = await PlantillasPage()
    expect(m.esGestor).not.toHaveBeenCalled()
    expect(buscar(arbol, 'EditorPlantillas')!.props).toMatchObject({ plantillas: [{ codigo: 'a' }] })
    expect(buscar(arbol, 'PanelGestores')!.props).toMatchObject({ gestores: [{ email: 'x@mpl.hn' }] })
  })

  it('en el consolidado no lee las plantillas ni los gestores y explica por qué', async () => {
    m.consolidado = true
    const arbol = await PlantillasPage()
    expect(m.plantillas).not.toHaveBeenCalled()
    expect(m.gestores).not.toHaveBeenCalled()
    expect(m.personas).not.toHaveBeenCalled()
    expect(m.pdfs).not.toHaveBeenCalled()
    expect(buscar(arbol, 'EditorPlantillas')).toBeNull()
    expect(buscar(arbol, 'EstadoVacio')!.props).toMatchObject({
      texto: 'Elige una empresa en la franja de arriba para ver o editar las plantillas.',
    })
  })

  it('si la lectura de plantillas falla muestra el error en un alert', async () => {
    m.plantillas.mockResolvedValue({ ok: false, error: 'boom' })
    const arbol = await PlantillasPage()
    expect(buscar(arbol, 'EditorPlantillas')).toBeNull()
    expect(JSON.stringify(arbol)).toContain('boom')
  })

  it('si falla la lectura de gestores el panel recibe el error y la pantalla sigue', async () => {
    m.gestores.mockResolvedValue({ ok: false, error: 'gestores caídos' })
    const arbol = await PlantillasPage()
    expect(buscar(arbol, 'EditorPlantillas')).not.toBeNull()
    expect(buscar(arbol, 'PanelGestores')!.props).toMatchObject({ gestores: [], error: 'gestores caídos' })
  })

  it('con una empresa y permiso carga personas y PDF activos y los pasa a los componentes', async () => {
    const arbol = await PlantillasPage()
    expect(m.personas).toHaveBeenCalledWith({ ambito: ambitoUna('emp-mpl'), alcance: alcanceTodos() })
    expect(m.pdfs).toHaveBeenCalledWith(ambitoUna('emp-mpl'))
    expect(buscar(arbol, 'EditorPlantillas')!.props).toMatchObject({ personas: [{ id: 'p1' }] })
    expect(buscar(arbol, 'PdfSubidos')!.props).toMatchObject({
      plantillas: [{ id: 'pdf1' }], personas: [{ id: 'p1' }],
    })
  })

  it('si falla la lectura de personas muestra el error y no hay botones de Aplicar', async () => {
    m.personas.mockResolvedValue({ ok: false, error: 'personas caídas' })
    const arbol = await PlantillasPage()
    expect(JSON.stringify(arbol)).toContain('personas caídas')
    expect(buscar(arbol, 'PdfSubidos')).toBeNull()
    expect(buscar(arbol, 'EditorPlantillas')!.props).toMatchObject({ personas: null })
  })

  it('si falla la lectura de PDF muestra el error y no la sección', async () => {
    m.pdfs.mockResolvedValue({ ok: false, error: 'pdf caídos' })
    const arbol = await PlantillasPage()
    expect(JSON.stringify(arbol)).toContain('pdf caídos')
    expect(buscar(arbol, 'PdfSubidos')).toBeNull()
  })
})
