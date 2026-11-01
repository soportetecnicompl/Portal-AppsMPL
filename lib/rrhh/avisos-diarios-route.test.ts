import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const m = vi.hoisted(() => ({
  vencimientos: vi.fn(),
  firmas: vi.fn(),
  mezcla: vi.fn(),
  purga: vi.fn(),
  casos: vi.fn(),
}))
vi.mock('@/lib/rrhh/avisos-server', () => ({
  correrAvisosDeVencimiento: m.vencimientos,
  correrRecordatoriosDeFirma: m.firmas,
}))
vi.mock('@/lib/rrhh/pulse/mezcla-server', () => ({ mezclarRondasVencidas: m.mezcla }))
vi.mock('@/lib/rrhh/notificaciones-server', () => ({ purgarNotificacionesLeidas: m.purga }))
vi.mock('@/lib/rrhh/casos/avisos-casos-server', () => ({ correrAvisosDeCasos: m.casos }))

import { GET } from '@/app/api/rrhh/avisos-diarios/route'

const llamar = (auth?: string) =>
  GET(new Request('http://localhost/api/rrhh/avisos-diarios', auth ? { headers: { authorization: auth } } : {}))

beforeEach(() => {
  process.env.CRON_SECRET = 's3creto'
  m.vencimientos.mockReset().mockResolvedValue({ enviados: 1, fallidos: [] })
  m.firmas.mockReset().mockResolvedValue({ enviados: 2, fallidos: [] })
  m.mezcla.mockReset().mockResolvedValue({ mezcladas: 3, fallidas: [] })
  m.purga.mockReset().mockResolvedValue({ borradas: 0 })
  m.casos.mockReset().mockResolvedValue({ casos: 2, avisos: 1 })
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
    expect(m.purga).not.toHaveBeenCalled()
    expect(m.casos).not.toHaveBeenCalled()
  })

  it('401 con un secreto equivocado y no corre nada', async () => {
    expect((await llamar('Bearer otro')).status).toBe(401)
    expect(m.vencimientos).not.toHaveBeenCalled()
    expect(m.mezcla).not.toHaveBeenCalled()
    expect(m.purga).not.toHaveBeenCalled()
    expect(m.casos).not.toHaveBeenCalled()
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

  it('con el secreto, purga las leídas y lo informa', async () => {
    m.purga.mockResolvedValue({ borradas: 3 })
    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(200)
    expect((await res.json()).notificaciones).toEqual({ borradas: 3 })
    expect(m.purga).toHaveBeenCalledTimes(1)
  })

  it('si la purga lanza, igual devuelve 200 con los avisos y un error genérico (el detalle, al log)', async () => {
    m.purga.mockRejectedValue(new Error('relation "rrhh_notificaciones" does not exist'))
    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(200)
    const cuerpo = await res.json()
    expect(cuerpo.vencimientos).toEqual({ enviados: 1, fallidos: [] })
    expect(cuerpo.mezcla).toEqual({ mezcladas: 3, fallidas: [] })
    expect(cuerpo.notificaciones).toEqual({ error: 'La purga de notificaciones falló' })
    expect(JSON.stringify(cuerpo)).not.toContain('rrhh_notificaciones')
    expect(console.error).toHaveBeenCalledWith(expect.any(String), 'relation "rrhh_notificaciones" does not exist')
  })

  it('si la purga devuelve error, el cuerpo lleva el genérico, el log el detalle, y sigue 200', async () => {
    m.purga.mockResolvedValue({ error: 'p_dias inválido' })
    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(200)
    const cuerpo = await res.json()
    expect(cuerpo.notificaciones).toEqual({ error: 'La purga de notificaciones falló' })
    expect(JSON.stringify(cuerpo)).not.toContain('p_dias')
    expect(console.error).toHaveBeenCalledWith(expect.any(String), 'p_dias inválido')
  })

  it('si la mezcla lanza, la purga corre igual y su resultado llega al cuerpo', async () => {
    m.mezcla.mockRejectedValue(new Error('x'))
    m.purga.mockResolvedValue({ borradas: 4 })
    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(200)
    expect(m.purga).toHaveBeenCalledTimes(1)
    const cuerpo = await res.json()
    expect(cuerpo.mezcla).toEqual({ error: 'x' })
    expect(cuerpo.notificaciones).toEqual({ borradas: 4 })
  })

  it('si la purga lanza, la mezcla corre igual y su resultado llega al cuerpo', async () => {
    m.purga.mockRejectedValue(new Error('y'))
    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(200)
    expect(m.mezcla).toHaveBeenCalledTimes(1)
    const cuerpo = await res.json()
    expect(cuerpo.mezcla).toEqual({ mezcladas: 3, fallidas: [] })
    expect(cuerpo.notificaciones).toEqual({ error: 'La purga de notificaciones falló' })
  })

  it('si los avisos fallan, la purga corre igual y el 500 trae notificaciones', async () => {
    m.vencimientos.mockRejectedValue(new Error('resend caído'))
    m.purga.mockResolvedValue({ borradas: 2 })
    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(500)
    expect(m.purga).toHaveBeenCalledTimes(1)
    const cuerpo = await res.json()
    expect(cuerpo.notificaciones).toEqual({ borradas: 2 })
    expect(cuerpo.mezcla).toEqual({ mezcladas: 3, fallidas: [] })
  })

  it('corre los avisos de casos y su resultado llega al cuerpo', async () => {
    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(200)
    expect((await res.json()).casos).toEqual({ casos: 2, avisos: 1 })
    expect(m.casos).toHaveBeenCalledTimes(1)
  })

  it('corre los avisos de casos y, si lanzan, sigue 200 con un error genérico', async () => {
    m.casos.mockRejectedValue(new Error('Failing row contains (ana@mpl.hn, acoso)'))
    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(200)
    const cuerpo = await res.json()
    expect(cuerpo.casos).toEqual({ error: 'Los avisos de casos fallaron' })
    expect(cuerpo.vencimientos).toEqual({ enviados: 1, fallidos: [] })
    expect(cuerpo.mezcla).toEqual({ mezcladas: 3, fallidas: [] })
    expect(cuerpo.notificaciones).toEqual({ borradas: 0 })
    expect(JSON.stringify(cuerpo)).not.toContain('ana@mpl.hn')
    // El detalle no va ni al log: la etapa ya la dejó registrarFallo dentro de casos.
    expect(JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls)).not.toContain('ana@mpl.hn')
  })

  it('los avisos de casos corren aunque fallen los otros pasos, y el 500 los trae', async () => {
    m.vencimientos.mockRejectedValue(new Error('resend caído'))
    m.mezcla.mockRejectedValue(new Error('x'))
    m.purga.mockRejectedValue(new Error('y'))
    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(500)
    expect(m.casos).toHaveBeenCalledTimes(1)
    expect((await res.json()).casos).toEqual({ casos: 2, avisos: 1 })
  })
})
