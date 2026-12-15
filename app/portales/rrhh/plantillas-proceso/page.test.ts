import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { buildPerms, type RrhhRole } from '@/lib/rrhh/permissions'

const m = vi.hoisted(() => ({ rol: 'admin_rrhh' as string, leer: vi.fn() }))

vi.mock('@/lib/rrhh/guard', () => ({
  requireRrhhPerms: async () => ({ email: 'x@mpl.hn', perms: buildPerms(m.rol as RrhhRole) }),
}))
vi.mock('@/lib/rrhh/plantilla-proceso-actions', () => ({ getPlantillaCompleta: (...a: unknown[]) => m.leer(...a), getPlantillasFirmaActivas: async () => [{ id: 'pf', nombre: 'C' }] }))
vi.mock('@/components/rrhh/plantilla-proceso-editor', () => ({ PlantillaProcesoEditor: function PlantillaProcesoEditor() { return null } }))
vi.mock('@/components/ui/estado-vacio', () => ({ EstadoVacio: function EstadoVacio() { return null } }))

import Pagina from './page'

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

beforeEach(() => { m.rol = 'admin_rrhh'; m.leer.mockReset(); m.leer.mockResolvedValue([{ id: 'a' }]) })

describe('Pasos de los procesos (página)', () => {
  it.each(['auditor', 'colaborador', 'jefatura'])('el rol %s no lee nada y ve el aviso', async rol => {
    m.rol = rol
    const arbol = await Pagina({ searchParams: Promise.resolve({}) })
    expect(m.leer).not.toHaveBeenCalled()
    expect(buscar(arbol, 'EstadoVacio')).not.toBeNull()
    expect(buscar(arbol, 'PlantillaProcesoEditor')).toBeNull()
  })

  it('quien edita ve el editor con los pasos de ingreso por defecto', async () => {
    const arbol = await Pagina({ searchParams: Promise.resolve({}) })
    expect(m.leer).toHaveBeenCalledWith('onboarding')
    expect(buscar(arbol, 'PlantillaProcesoEditor')!.props).toMatchObject({ tipo: 'onboarding', tareas: [{ id: 'a' }], plantillasFirma: [{ id: 'pf', nombre: 'C' }] })
  })

  it('?tipo=offboarding lee los de salida; un valor raro cae en ingreso', async () => {
    await Pagina({ searchParams: Promise.resolve({ tipo: 'offboarding' }) })
    expect(m.leer).toHaveBeenLastCalledWith('offboarding')
    await Pagina({ searchParams: Promise.resolve({ tipo: 'x' }) })
    expect(m.leer).toHaveBeenLastCalledWith('onboarding')
  })
})
