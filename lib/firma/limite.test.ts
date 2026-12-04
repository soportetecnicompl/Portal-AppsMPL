import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Límite de intentos por IP del enlace público de firma.
 *
 * El contador lo incrementa UNA función SQL atómica (`rrhh_firma_registrar_intento`): aquí se doblega
 * con un contador en memoria que se comporta igual (cada llamada recibe un número distinto).
 */
const m = vi.hoisted(() => ({
  cuentas: new Map<string, number>(),
  llamadas: [] as { nombre: string; params: Record<string, unknown> }[],
  error: null as { message: string } | null,
}))

vi.mock('@/lib/supabase/server', () => ({
  getSupabase: () => ({
    rpc: async (nombre: string, params: Record<string, unknown>) => {
      m.llamadas.push({ nombre, params })
      if (m.error) return { data: null, error: m.error }
      const clave = `${params.p_ip}|${params.p_ventana}`
      const n = (m.cuentas.get(clave) ?? 0) + 1
      m.cuentas.set(clave, n)
      return { data: n, error: null }
    },
  }),
}))

const { registrarIntento, MAX_INTENTOS, VENTANA_MS } = await import('./limite')

const T0 = new Date('2026-12-04T10:00:00.000Z')

beforeEach(() => {
  m.cuentas.clear()
  m.llamadas.length = 0
  m.error = null
})

describe('registrarIntento', () => {
  it('permite los primeros 10 intentos y bloquea el 11', async () => {
    const r: boolean[] = []
    for (let i = 0; i < 11; i++) r.push((await registrarIntento('1.2.3.4', T0)).permitido)
    expect(r.slice(0, 10).every(Boolean)).toBe(true)
    expect(r[10]).toBe(false)
    expect(MAX_INTENTOS).toBe(10)
  })

  it('cuenta por IP: otra IP arranca de cero', async () => {
    for (let i = 0; i < 11; i++) await registrarIntento('1.2.3.4', T0)
    expect((await registrarIntento('5.6.7.8', T0)).permitido).toBe(true)
  })

  it('la ventana es de 15 minutos y alineada: dentro del mismo cuarto de hora se suma, en el siguiente no', async () => {
    for (let i = 0; i < 10; i++) await registrarIntento('1.2.3.4', T0)
    const mismaVentana = new Date(T0.getTime() + 14 * 60_000)
    expect((await registrarIntento('1.2.3.4', mismaVentana)).permitido).toBe(false)
    const siguiente = new Date(T0.getTime() + VENTANA_MS)
    expect((await registrarIntento('1.2.3.4', siguiente)).permitido).toBe(true)
    const ventanas = new Set(m.llamadas.map(l => l.params.p_ventana))
    expect(ventanas.size).toBe(2)
    for (const v of ventanas) expect(new Date(String(v)).getTime() % VENTANA_MS).toBe(0)
  })

  it('llama a la función atómica (no lee y escribe por separado)', async () => {
    await registrarIntento('1.2.3.4', T0)
    expect(m.llamadas).toHaveLength(1)
    expect(m.llamadas[0].nombre).toBe('rrhh_firma_registrar_intento')
  })

  it('si la base falla, NO permite (falla cerrado)', async () => {
    m.error = { message: 'boom' }
    expect(await registrarIntento('1.2.3.4', T0)).toEqual({ permitido: false })
  })

  it('una IP vacía o enorme no rompe ni abre un cubo por petición', async () => {
    const larga = 'x'.repeat(5000)
    await registrarIntento(larga, T0)
    expect(String(m.llamadas[0].params.p_ip).length).toBeLessThanOrEqual(64)
    await registrarIntento('', T0)
    expect(String(m.llamadas[1].params.p_ip).length).toBeGreaterThan(0)
  })
})
