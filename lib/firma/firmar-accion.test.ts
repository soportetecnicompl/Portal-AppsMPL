import { beforeEach, describe, expect, it, vi } from 'vitest'

// Las acciones públicas leen la IP y el user agent de los ENCABEZADOS, no de un argumento.
const m = vi.hoisted(() => ({
  cabeceras: new Map<string, string>(),
  llamadas: [] as { fn: string; args: unknown[] }[],
}))
vi.mock('next/headers', () => ({ headers: async () => ({ get: (k: string) => m.cabeceras.get(k) ?? null }) }))
vi.mock('./firmar-server', () => ({
  solicitudPublica: async (...args: unknown[]) => { m.llamadas.push({ fn: 'obtener', args }); return { ok: false } },
  firmarConContexto: async (...args: unknown[]) => { m.llamadas.push({ fn: 'firmar', args }); return { ok: false } },
}))

const { obtenerSolicitudPublica, firmarPorToken } = await import('./firmar')

beforeEach(() => { m.cabeceras.clear(); m.llamadas.length = 0 })

describe('acciones públicas de firma', () => {
  it('la IP es el PRIMER valor de x-forwarded-for y el UA sale del encabezado', async () => {
    m.cabeceras.set('x-forwarded-for', ' 203.0.113.7 , 10.0.0.1')
    m.cabeceras.set('user-agent', 'UA-prueba')
    await firmarPorToken('t', { metodo: 'escrita', nombre: 'Ana', acepto: true })
    expect(m.llamadas[0].args[2]).toEqual({ ip: '203.0.113.7', userAgent: 'UA-prueba' })
  })

  it('sin encabezados cae a un cubo común, no a "sin límite"', async () => {
    await obtenerSolicitudPublica('t')
    expect(m.llamadas[0].args[1]).toEqual({ ip: 'desconocida', userAgent: '' })
  })

  it('el cliente no puede mandar el contexto: la firma de la acción es (token, datos)', () => {
    expect(firmarPorToken.length).toBe(2)
    expect(obtenerSolicitudPublica.length).toBe(1)
  })
})
