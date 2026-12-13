import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { buildPerms, type RrhhRole } from '@/lib/rrhh/permissions'

const m = vi.hoisted(() => ({
  rol: 'admin_rrhh' as string,
  tareas: vi.fn(),
  catalogo: vi.fn(),
  textos: vi.fn(),
}))

vi.mock('@/lib/rrhh/guard', () => ({
  requireRrhhPerms: async () => ({ email: 'rrhh@mpl.hn', perms: buildPerms(m.rol as RrhhRole), empresas: [{ id: 'e1', nombre: 'Alfa', activo: true }] }),
}))
vi.mock('@/lib/rrhh/checklist-firmas-server', () => ({
  getTareasFirmaChecklist: (...a: unknown[]) => m.tareas(...a),
  getCatalogoNombres: (...a: unknown[]) => m.catalogo(...a),
  getCatalogoTextos: (...a: unknown[]) => m.textos(...a),
}))
vi.mock('@/components/rrhh/checklist-firmas', () => ({ ChecklistFirmas: function ChecklistFirmas() { return null } }))
vi.mock('@/components/migaja', () => ({ Migaja: function Migaja() { return null } }))
vi.mock('@/components/ui/estado-vacio', () => ({ EstadoVacio: function EstadoVacio() { return null } }))

import ChecklistPage from './page'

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
  m.tareas.mockReset()
  m.catalogo.mockReset()
  m.textos.mockReset()
  m.textos.mockResolvedValue({ ok: true, textos: [{ codigo: 'libre_acta', titulo: 'Acta', empresas: [], faltaEn: [] }] })
  m.tareas.mockResolvedValue({ ok: true, tareas: [{ id: 't1' }] })
  m.catalogo.mockResolvedValue({ ok: true, nombres: [{ nombre: 'Reglamento', empresas: [], faltaEn: [] }] })
})

describe('/portales/rrhh/procesos/checklist', () => {
  it.each(['analista_rrhh', 'jefatura', 'colaborador', 'auditor'])('%s: motivo y no se lee nada', async rol => {
    m.rol = rol
    const arbol = await ChecklistPage()
    expect(m.tareas).not.toHaveBeenCalled()
    expect(m.catalogo).not.toHaveBeenCalled()
    expect(m.textos).not.toHaveBeenCalled()
    expect(buscar(arbol, 'ChecklistFirmas')).toBeNull()
    expect(buscar(arbol, 'EstadoVacio')!.props).toMatchObject({
      titulo: 'Solo el administrador de RRHH puede editar la checklist',
    })
  })

  it('el admin ve el editor con lo leído', async () => {
    const arbol = await ChecklistPage()
    expect(buscar(arbol, 'ChecklistFirmas')!.props).toMatchObject({
      tareas: [{ id: 't1' }], catalogo: [{ nombre: 'Reglamento' }],
      textos: [{ codigo: 'libre_acta' }],
    })
  })

  it('si falla la lectura de tareas muestra el error en un alert', async () => {
    m.tareas.mockResolvedValue({ ok: false, error: 'tareas caídas' })
    const arbol = await ChecklistPage()
    expect(buscar(arbol, 'ChecklistFirmas')).toBeNull()
    expect(JSON.stringify(arbol)).toContain('tareas caídas')
    expect(JSON.stringify(arbol)).toContain('alert')
  })

  it('si falla la lectura del catálogo muestra el error en un alert', async () => {
    m.catalogo.mockResolvedValue({ ok: false, error: 'catálogo caído' })
    const arbol = await ChecklistPage()
    expect(buscar(arbol, 'ChecklistFirmas')).toBeNull()
    expect(JSON.stringify(arbol)).toContain('catálogo caído')
  })

  it('si falla la lectura de los textos muestra el error en un alert', async () => {
    m.textos.mockResolvedValue({ ok: false, error: 'textos caídos' })
    const arbol = await ChecklistPage()
    expect(buscar(arbol, 'ChecklistFirmas')).toBeNull()
    expect(JSON.stringify(arbol)).toContain('textos caídos')
  })
})
