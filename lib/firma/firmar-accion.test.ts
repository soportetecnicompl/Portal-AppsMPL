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
  it('prefiere x-vercel-forwarded-for, luego x-real-ip, luego el primero de x-forwarded-for', async () => {
    m.cabeceras.set('x-forwarded-for', '1.1.1.1, 2.2.2.2')
    m.cabeceras.set('x-real-ip', '3.3.3.3')
    m.cabeceras.set('x-vercel-forwarded-for', '4.4.4.4')
    await obtenerSolicitudPublica('t')
    m.cabeceras.delete('x-vercel-forwarded-for')
    await obtenerSolicitudPublica('t')
    m.cabeceras.delete('x-real-ip')
    await obtenerSolicitudPublica('t')
    expect(m.llamadas.map(l => (l.args[1] as { ip: string }).ip)).toEqual(['4.4.4.4', '3.3.3.3', '1.1.1.1'])
  })

  it('la IP es el PRIMER valor de x-forwarded-for y el UA sale del encabezado', async () => {
    m.cabeceras.set('x-forwarded-for', ' 203.0.113.7 , 10.0.0.1')
    m.cabeceras.set('user-agent', 'UA-prueba')
    await firmarPorToken('t', { metodo: 'escrita', nombre: 'Ana', acepto: true })
    expect(m.llamadas[0].args[2]).toEqual({ ip: '203.0.113.7', userAgent: 'UA-prueba' })
  })

  it('sin encabezados la IP va vacía (el núcleo limita por token, no por un cubo común)', async () => {
    await obtenerSolicitudPublica('t')
    expect(m.llamadas[0].args[1]).toEqual({ ip: '', userAgent: '' })
  })

  it('el cliente no puede mandar el contexto: la firma de la acción es (token, datos)', () => {
    expect(firmarPorToken.length).toBe(2)
    expect(obtenerSolicitudPublica.length).toBe(1)
  })
})
