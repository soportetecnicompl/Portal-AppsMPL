import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { alcanceEquipo, alcanceTodos } from '@/lib/rrhh/alcance'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { buildPerms, type RrhhRole } from '@/lib/rrhh/permissions'

/**
 * La página de la bandeja de firmas. Es un Server Component: se la llama como función y se mira el
 * árbol que devuelve. Lo que importa: sin `canEdit` NO se lee nada (la bandeja no comprueba el permiso
 * por sí misma), y con él se le pasan SU ámbito y SU alcance, los del guard.
 */

const m = vi.hoisted(() => ({
  rol: 'admin_rrhh' as string,
  tipo: 'todos' as 'todos' | 'equipo',
  consolidado: false,
  bandeja: vi.fn(),
  plantillas: vi.fn(),
}))

vi.mock('@/lib/rrhh/guard', () => ({
  requireRrhhPerms: async () => ({
    email: 'rrhh@mpl.hn',
    perms: buildPerms(m.rol as RrhhRole),
    alcance: m.tipo === 'todos' ? alcanceTodos() : alcanceEquipo(['x']),
    ambito: m.consolidado ? ambitoVarias(['emp-mpl', 'emp-aisa']) : ambitoUna('emp-mpl'),
  }),
}))
vi.mock('@/lib/firma/server', () => ({
  getBandejaFirmas: (...a: unknown[]) => m.bandeja(...a),
  getPlantillasActivas: (...a: unknown[]) => m.plantillas(...a),
}))
vi.mock('@/components/firma/bandeja-firmas', () => ({ BandejaFirmas: function BandejaFirmas() { return null } }))
vi.mock('@/components/migaja', () => ({ Migaja: function Migaja() { return null } }))
vi.mock('@/components/ui/estado-vacio', () => ({ EstadoVacio: function EstadoVacio() { return null } }))

import FirmasPage from './page'

/** Recorre el árbol de elementos buscando uno por el nombre de su función. */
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
  m.tipo = 'todos'
  m.consolidado = false
  m.bandeja.mockReset()
  m.plantillas.mockReset()
  m.bandeja.mockResolvedValue({ ok: true, filas: [{ id: 's1' }] })
  m.plantillas.mockResolvedValue({ ok: true, plantillas: [{ id: 'p1' }] })
})

describe('/portales/rrhh/firmas', () => {
  it.each(['auditor', 'jefatura', 'colaborador'])('sin canEdit (%s) muestra el aviso y no lee nada', async rol => {
    m.rol = rol
    const arbol = await FirmasPage()
    expect(m.bandeja).not.toHaveBeenCalled()
    expect(m.plantillas).not.toHaveBeenCalled()
    expect(buscar(arbol, 'EstadoVacio')).not.toBeNull()
    expect(buscar(arbol, 'BandejaFirmas')).toBeNull()
  })

  it('con canEdit lee la bandeja con el ámbito y el alcance del guard', async () => {
    const arbol = await FirmasPage()
    expect(m.bandeja).toHaveBeenCalledTimes(1)
    const [ambito, alcance] = m.bandeja.mock.calls[0]!
    expect(ambito).toEqual(ambitoUna('emp-mpl'))
    expect(alcance).toEqual(alcanceTodos())
    const bandeja = buscar(arbol, 'BandejaFirmas')!
    expect(bandeja.props).toMatchObject({ filas: [{ id: 's1' }], plantillas: [{ id: 'p1' }], consolidado: false })
  })

  it('con alcance de equipo no lee las plantillas y el panel queda oculto (null)', async () => {
    m.tipo = 'equipo'
    const arbol = await FirmasPage()
    expect(m.plantillas).not.toHaveBeenCalled()
    expect(buscar(arbol, 'BandejaFirmas')!.props).toMatchObject({ plantillas: null })
    expect(m.bandeja.mock.calls[0]![1]).toEqual(alcanceEquipo(['x']))
  })

  it('en el consolidado avisa a la bandeja', async () => {
    m.consolidado = true
    expect(buscar(await FirmasPage(), 'BandejaFirmas')!.props).toMatchObject({ consolidado: true })
  })

  it('si la bandeja falla muestra el error en un alert y no la bandeja', async () => {
    m.bandeja.mockResolvedValue({ ok: false, error: 'No se pudo leer la bandeja de firmas: boom' })
    const arbol = await FirmasPage()
    expect(buscar(arbol, 'BandejaFirmas')).toBeNull()
    expect(JSON.stringify(arbol)).toContain('boom')
  })

  it('un error al leer las plantillas se pasa a la bandeja sin tumbarla', async () => {
    m.plantillas.mockResolvedValue({ ok: false, error: 'plantillas caídas' })
    const props = buscar(await FirmasPage(), 'BandejaFirmas')!.props as Record<string, unknown>
    expect(props.plantillas).toEqual([])
    expect(props.errorPlantillas).toBe('plantillas caídas')
  })
})
