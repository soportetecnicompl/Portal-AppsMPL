import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { doble, supabaseFalso } from './doble-supabase'

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./doble-supabase')
  return { getSupabase: () => supabaseFalso }
})

import { mezclarRondasVencidas } from './mezcla-server'

const HOY = '2026-10-15'
const fila = (id: string, extra: Record<string, unknown> = {}) => ({
  id, estado: 'abierta', cierra: '2026-09-30', mezclada_el: null, empresa_id: 'emp-mpl', ...extra,
})

beforeEach(() => doble.reiniciar())
afterEach(() => vi.restoreAllMocks())

describe('mezclarRondasVencidas (el cron diario)', () => {
  it('mezcla las terminadas sin mezclar de TODAS las empresas, y solo esas', async () => {
    doble.lecturas.set('rrhh_pulse_rondas', {
      data: [
        fila('mpl-fecha'),
        fila('aisa-cerrada', { estado: 'cerrada', empresa_id: 'emp-aisa', cierra: null }),
        fila('ya-mezclada', { estado: 'cerrada', mezclada_el: '2026-10-01T06:00:00Z' }),
        fila('borrador', { estado: 'borrador', cierra: '2026-10-01' }),
        fila('en-fechas', { cierra: '2026-10-15' }),
      ],
      error: null,
    })
    const r = await mezclarRondasVencidas(HOY)
    expect(r).toEqual({ mezcladas: 2, fallidas: [] })
    expect(doble.rpcs).toEqual([
      { nombre: 'rrhh_pulse_mezclar', params: { p_ronda: 'mpl-fecha' } },
      { nombre: 'rrhh_pulse_mezclar', params: { p_ronda: 'aisa-cerrada' } },
    ])
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('una mezcla fallida no frena a las demás, se reporta y el log no lleva más que id y mensaje', async () => {
    doble.lecturas.set('rrhh_pulse_rondas', {
      data: [fila('a'), fila('ronda-b', { estado: 'cerrada' }), fila('c')], error: null,
    })
    vi.spyOn(supabaseFalso, 'rpc').mockImplementation(((nombre: string, params: Record<string, unknown>) => {
      doble.rpcs.push({ nombre, params })
      return Promise.resolve({ data: null, error: params.p_ronda === 'ronda-b' ? { message: 'boom' } : null })
    }) as never)
    const espia = vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = await mezclarRondasVencidas(HOY)
    expect(r).toEqual({ mezcladas: 2, fallidas: ['ronda-b'] })
    expect(doble.rpcs.map(x => x.params.p_ronda)).toEqual(['a', 'ronda-b', 'c'])
    // Exactamente una llamada: el id de la ronda y el mensaje de la base, y nada más.
    expect(espia.mock.calls).toEqual([['Pulse: no se pudo mezclar la ronda', 'ronda-b', 'boom']])
  })

  it('una mezcla que lanza (no solo que devuelve error) tampoco frena a las demás', async () => {
    doble.lecturas.set('rrhh_pulse_rondas', { data: [fila('a'), fila('b')], error: null })
    vi.spyOn(supabaseFalso, 'rpc').mockImplementation(((_n: string, params: Record<string, unknown>) =>
      params.p_ronda === 'a' ? Promise.reject(new Error('red caída')) : Promise.resolve({ data: null, error: null })) as never)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await mezclarRondasVencidas(HOY)).toEqual({ mezcladas: 1, fallidas: ['a'] })
  })

  it('si no se puede leer la lista, lanza (no hay nada que reportar a medias)', async () => {
    doble.lecturas.set('rrhh_pulse_rondas', { data: null, error: { message: 'base en pausa' } })
    await expect(mezclarRondasVencidas(HOY)).rejects.toThrow('base en pausa')
    expect(doble.rpcs).toEqual([])
  })

  it('lee por páginas de 1000 ordenadas: más de 1000 candidatas no se recortan en silencio', async () => {
    const muchas = Array.from({ length: 1001 }, (_, i) => fila(`r${String(i).padStart(4, '0')}`))
    doble.lecturas.set('rrhh_pulse_rondas', { data: muchas, error: null })
    vi.spyOn(supabaseFalso, 'rpc').mockImplementation((() => Promise.resolve({ data: null, error: null })) as never)
    const r = await mezclarRondasVencidas(HOY)
    expect(r.mezcladas).toBe(1001)
    const rangos = doble.de('rrhh_pulse_rondas', 'select').flatMap(a => a.filtros.filter(f => f.startsWith('range:')))
    expect(rangos).toEqual(['range:0-999', 'range:1000-1999'])
    // Sin orden estable la paginación puede repetir u omitir filas entre páginas.
    const ordenes = doble.de('rrhh_pulse_rondas', 'select').flatMap(a => a.filtros.filter(f => f.startsWith('order:')))
    expect(ordenes).toEqual(['order:id', 'order:id'])
  })

  it('con 50 páginas llenas lanza en vez de recortar en silencio, y no mezcla nada', async () => {
    const llena = Array.from({ length: 50 * 1000 }, (_, i) => fila(`r${i}`))
    doble.lecturas.set('rrhh_pulse_rondas', { data: llena, error: null })
    await expect(mezclarRondasVencidas(HOY)).rejects.toThrow(/Hay más de 50000 rondas/)
    expect(doble.rpcs).toEqual([])
  })
})
