import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  solicitudes: [] as unknown[],
  acciones: { porId: {} as Record<string, { acciones: string[] }>, incompleto: false },
  falla: false,
}))
vi.mock('@/lib/rrhh/solicitudes', () => ({
  getSolicitudes: async () => { if (m.falla) throw new Error('boom'); return m.solicitudes },
}))
vi.mock('@/lib/rrhh/permisos-guiado/acciones-server', () => ({ accionesDeSolicitudes: async () => m.acciones }))

import { contarAtrasadas } from './atrasadas-server'

const ctx = { ambito: {}, alcance: { tipo: 'todos' } } as never
const fila = (id: string, o: Record<string, unknown> = {}) =>
  ({ id, estado: 'pendiente', flujo: 2, created_at: '2026-12-01T12:00:00Z', employee_id: 'e', ...o })

beforeEach(() => {
  m.solicitudes = []
  m.acciones = { porId: {}, incompleto: false }
  m.falla = false
})

describe('contarAtrasadas', () => {
  it('cuenta las de la jefatura con más de 3 días', async () => {
    m.solicitudes = [fila('a'), fila('b', { created_at: '2026-12-14T12:00:00Z' }), fila('c', { flujo: 1 })]
    expect(await contarAtrasadas(ctx, '2026-12-15')).toBe(1)
  })

  it('no cuenta las que RRHH puede aprobar como jefe (no hay jefe vigente: no esperan a nadie más)', async () => {
    m.solicitudes = [fila('a'), fila('b')]
    m.acciones = { porId: { a: { acciones: ['aprobar_jefe', 'rechazar'] } }, incompleto: false }
    expect(await contarAtrasadas(ctx, '2026-12-15')).toBe(1)
  })

  it('si no se pudo comprobar la cadena de mando, no afirma un número', async () => {
    m.solicitudes = [fila('a')]
    m.acciones = { porId: {}, incompleto: true }
    expect(await contarAtrasadas(ctx, '2026-12-15')).toBeNull()
  })

  it('si la lectura falla, devuelve null y no lanza', async () => {
    m.falla = true
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await contarAtrasadas(ctx, '2026-12-15')).toBeNull()
    log.mockRestore()
  })
})
