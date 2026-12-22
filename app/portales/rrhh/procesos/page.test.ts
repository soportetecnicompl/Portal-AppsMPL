import { beforeEach, describe, expect, it, vi } from 'vitest'
import { alcanceTodos } from '@/lib/rrhh/alcance'
import { ambitoUna } from '@/lib/empresas/ambito'
import { buildPerms, type RrhhRole } from '@/lib/rrhh/permissions'

/** El enlace «Checklist de firmas» de la cabecera de Procesos: solo para admin_rrhh. */

const m = vi.hoisted(() => ({ rol: 'admin_rrhh' as string }))

vi.mock('@/lib/rrhh/guard', () => ({
  requireRrhhPerms: async () => ({
    email: 'rrhh@mpl.hn',
    perms: buildPerms(m.rol as RrhhRole),
    alcance: alcanceTodos(),
    ambito: ambitoUna('emp-mpl'),
  }),
}))
vi.mock('@/lib/rrhh/procesos-server', () => ({ getProcesos: async () => [] }))
vi.mock('@/lib/rrhh/queries', () => ({ getColaboradores: async () => [] }))
vi.mock('@/components/rrhh/procesos-view', () => ({ ProcesosView: function ProcesosView() { return null } }))
vi.mock('@/components/migaja', () => ({ Migaja: function Migaja() { return null } }))
vi.mock('next/link', () => ({ default: function Link() { return null } }))
vi.mock('next/navigation', () => ({ redirect: () => { throw new Error('redirect') } }))

import ProcesosPage from './page'

beforeEach(() => { m.rol = 'admin_rrhh' })

describe('/portales/rrhh/procesos', () => {
  it('el admin ve el enlace a la checklist de firmas', async () => {
    const arbol = await ProcesosPage({ searchParams: Promise.resolve({}) })
    const txt = JSON.stringify(arbol)
    expect(txt).toContain('/portales/rrhh/procesos/checklist')
    expect(txt).toContain('Checklist de firmas')
  })

  it.each(['analista_rrhh', 'jefatura'])('%s no ve el enlace', async rol => {
    m.rol = rol
    const arbol = await ProcesosPage({ searchParams: Promise.resolve({}) })
    expect(JSON.stringify(arbol)).not.toContain('/portales/rrhh/procesos/checklist')
  })
})
