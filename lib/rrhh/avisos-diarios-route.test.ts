import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const m = vi.hoisted(() => ({
  vencimientos: vi.fn(),
  firmas: vi.fn(),
  mezcla: vi.fn(),
}))
vi.mock('@/lib/rrhh/avisos-server', () => ({
  correrAvisosDeVencimiento: m.vencimientos,
  correrRecordatoriosDeFirma: m.firmas,
}))
vi.mock('@/lib/rrhh/pulse/mezcla-server', () => ({ mezclarRondasVencidas: m.mezcla }))

import { GET } from '@/app/api/rrhh/avisos-diarios/route'

const llamar = (auth?: string) =>
  GET(new Request('http://localhost/api/rrhh/avisos-diarios', auth ? { headers: { authorization: auth } } : {}))

beforeEach(() => {
  process.env.CRON_SECRET = 's3creto'
  m.vencimientos.mockReset().mockResolvedValue({ enviados: 1, fallidos: [] })
  m.firmas.mockReset().mockResolvedValue({ enviados: 2, fallidos: [] })
  m.mezcla.mockReset().mockResolvedValue({ mezcladas: 3, fallidas: [] })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  delete process.env.CRON_SECRET
  vi.restoreAllMocks()
})

describe('GET /api/rrhh/avisos-diarios', () => {
  it('503 sin CRON_SECRET y no corre nada', async () => {
    delete process.env.CRON_SECRET
    expect((await llamar('Bearer s3creto')).status).toBe(503)
    expect(m.mezcla).not.toHaveBeenCalled()
  })

  it('401 con un secreto equivocado y no corre nada', async () => {
    expect((await llamar('Bearer otro')).status).toBe(401)
    expect(m.vencimientos).not.toHaveBeenCalled()
    expect(m.mezcla).not.toHaveBeenCalled()
  })

  it('200 con el secreto: trae vencimientos, firmas y mezcla', async () => {
    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(200)
    const cuerpo = await res.json()
    expect(cuerpo.mezcla).toEqual({ mezcladas: 3, fallidas: [] })
    expect(cuerpo.vencimientos).toBeDefined()
    expect(cuerpo.firmas).toBeDefined()
    expect(m.mezcla).toHaveBeenCalledWith(cuerpo.hoy)
  })

  it('si la mezcla lanza, igual devuelve 200 con los avisos y el error de la mezcla', async () => {
    m.mezcla.mockRejectedValue(new Error('base en pausa'))
    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(200)
    const cuerpo = await res.json()
    expect(cuerpo.vencimientos).toEqual({ enviados: 1, fallidos: [] })
    expect(cuerpo.firmas).toEqual({ enviados: 2, fallidos: [] })
    expect(cuerpo.mezcla).toEqual({ error: 'base en pausa' })
  })

  it('con rondas fallidas: el 200 las lleva en el cuerpo y las registra', async () => {
    m.mezcla.mockResolvedValue({ mezcladas: 1, fallidas: ['ronda-x'] })
    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(200)
    expect((await res.json()).mezcla).toEqual({ mezcladas: 1, fallidas: ['ronda-x'] })
    expect(console.error).toHaveBeenCalledWith(expect.any(String), ['ronda-x'])
  })

  it('si los avisos fallan, responde 500 como siempre pero la mezcla corre igual', async () => {
    m.vencimientos.mockRejectedValue(new Error('resend caído'))
    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(500)
    expect(m.mezcla).toHaveBeenCalledTimes(1)
    const cuerpo = await res.json()
    expect(cuerpo.error).toBe('resend caído')
    expect(cuerpo.mezcla).toEqual({ mezcladas: 3, fallidas: [] })
  })
})
