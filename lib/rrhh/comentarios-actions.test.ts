import { describe, it, expect, vi, beforeEach } from 'vitest'
import { doble } from './tramites/doble-supabase'
import { EMP, EMP_AISA, fila, T1 } from './tramites/fixtures'

/**
 * `borrarComentario`: solo el autor, y en un trámite solo mientras está pendiente (un trámite resuelto
 * es un registro). En solicitudes e incapacidades, como siempre.
 */

const m = vi.hoisted(() => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./tramites/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/lib/rrhh/guard', async () => {
  const { ambitoUna: una } = await import('@/lib/empresas/ambito')
  return { requireRrhhPerms: async () => ({ email: 'ana@mpl.hn', ambito: una('emp-mpl') }) }
})
vi.mock('@/lib/rrhh/incapacidades-server', () => ({ getIncapacidad: async () => null }))
vi.mock('@/lib/rrhh/solicitudes', () => ({ getSolicitud: async () => null }))
vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }))

const { borrarComentario } = await import('./comentarios-actions')
const C = '88888888-8888-4888-8888-888888888888'
const RESUELTO = 'Un trámite resuelto es un registro: sus comentarios no se borran'

beforeEach(() => {
  doble.reiniciar()
  m.revalidatePath.mockClear()
})

function comentario(extra: Record<string, unknown>) {
  doble.lecturas.set('rrhh_comentarios', { data: [{ id: C, autor_email: 'ana@mpl.hn', tramite_id: null, ...extra }], error: null })
}

describe('borrarComentario', () => {
  it('el autor borra el suyo de una solicitud, como siempre (sin mirar trámites)', async () => {
    comentario({ solicitud_id: 'sol' })
    expect(await borrarComentario(C)).toEqual({ ok: true })
    expect(doble.de('rrhh_comentarios', 'delete')).toHaveLength(1)
    expect(doble.de('rrhh_tramites')).toEqual([])
  })

  it('otra persona no lo borra', async () => {
    comentario({ autor_email: 'beto@mpl.hn' })
    expect(await borrarComentario(C)).toEqual({ ok: false, error: 'Sólo quien escribió un comentario puede borrarlo' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('en un trámite pendiente, el autor lo borra', async () => {
    comentario({ tramite_id: T1 })
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    expect(await borrarComentario(C)).toEqual({ ok: true })
    expect(doble.de('rrhh_comentarios', 'delete')).toHaveLength(1)
  })

  it.each(['aprobada', 'rechazada', 'cancelada'] as const)('en un trámite %s no se borra', async estado => {
    comentario({ tramite_id: T1 })
    doble.lecturas.set('rrhh_tramites', { data: [fila({ estado })], error: null })
    expect(await borrarComentario(C)).toEqual({ ok: false, error: RESUELTO })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('el trámite se lee con ámbito: uno de otra empresa no se puede comprobar y no se borra', async () => {
    comentario({ tramite_id: T1 })
    doble.lecturas.set('rrhh_tramites', { data: [fila({ empresa_id: EMP_AISA })], error: null })
    expect((await borrarComentario(C)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
    expect(doble.de('rrhh_tramites', 'select')[0]!.filtros).toContain(`eq:empresa_id=${EMP}`)
  })

  it('si la base no responde, el error se relanza y no se borra', async () => {
    comentario({ tramite_id: T1 })
    doble.lecturas.set('rrhh_tramites', { data: null, error: { message: 'boom' } })
    await expect(borrarComentario(C)).rejects.toThrow('boom')
    expect(doble.escriturasHechas()).toEqual([])
  })
})
