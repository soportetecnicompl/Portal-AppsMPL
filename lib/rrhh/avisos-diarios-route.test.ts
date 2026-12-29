import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const m = vi.hoisted(() => ({
  vencimientos: vi.fn(),
  firmas: vi.fn(),
  mezcla: vi.fn(),
  purga: vi.fn(),
  casos: vi.fn(),
  plazos: vi.fn(),
  jefaturas: vi.fn(),
}))
vi.mock('@/lib/rrhh/avisos-server', () => ({
  correrAvisosDeVencimiento: m.vencimientos,
  correrRecordatoriosDeFirma: m.firmas,
  correrAvisosDePlazoDeProcesos: m.plazos,
}))
vi.mock('@/lib/rrhh/alerta-jefatura-server', () => ({ correrAlertaJefatura: m.jefaturas }))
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
  m.plazos.mockReset().mockResolvedValue({ enviados: 0, fallidos: [], yaAvisados: 0, evaluados: 0 })
  m.jefaturas.mockReset().mockResolvedValue({ umbral: null, avisos: 0, personas: 0, sinDestinatario: 0, fallidos: 0 })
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

  it('la alerta a las jefaturas corre para todas las empresas, y si falla no tumba lo demás', async () => {
    const cuerpo = await (await llamar('Bearer s3creto')).json()
    expect(m.jefaturas).toHaveBeenCalledWith(cuerpo.hoy, null)
    m.jefaturas.mockRejectedValue(new Error('Ana Prueba'))
    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(200)
    expect((await res.json()).jefaturas).toEqual({ error: 'La alerta a las jefaturas falló' })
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

  /**
   * H25, el hallazgo que motivó todo esto: hasta el 2026-11-20 esta ruta imprimía `fallidos`
   * entero, y `fallidos` es `{ nombre, email, error, clase }[]`. O sea que cada día a las 13:00
   * UTC, cada persona a la que no se le pudo mandar un aviso dejaba su nombre y su correo en los
   * logs de Vercel. Nadie los leía; quedaban igual.
   */
  it('con envíos fallidos: al log van números por clase, nunca un nombre ni un correo', async () => {
    m.vencimientos.mockResolvedValue({
      enviados: 0,
      evaluados: 2,
      omitidos: [],
      fallidos: [
        { nombre: 'Ana Prueba', email: 'ana@mpl.hn', error: 'sin empresa', clase: 'sin-empresa' },
        { nombre: 'Beto Prueba', email: 'beto@mpl.hn', error: 'Resend caído', clase: 'envio' },
      ],
    })
    m.firmas.mockResolvedValue({
      enviados: 0,
      evaluados: 1,
      omitidos: [],
      fallidos: [{ nombre: 'Caro Prueba', email: 'caro@mpl.hn', error: 'Resend caído', clase: 'envio' }],
    })

    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(200)

    // El detalle sigue en el cuerpo, que lo ve quien llama con el secreto del cron, y en el
    // resultado del botón de RRHH, que corre con sesión.
    expect(JSON.stringify(await res.json())).toContain('ana@mpl.hn')

    const impreso = JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls)
    expect(impreso).toContain('[avisos] envíos fallidos: total=3 sin-empresa=1 reserva=0 envio=2')
    // La comprobación que de verdad cierra H25: ni un arroba, ni un nombre.
    expect(impreso).not.toContain('@')
    for (const n of ['Ana', 'Beto', 'Caro']) expect(impreso).not.toContain(n)
  })

  /**
   * El log dice por qué falló cada envío, en etiquetas fijas: sin la dirección ni el texto de Resend,
   * que puede traerla. Es lo que faltaba para saber, desde Vercel, qué falla cada día.
   */
  it('con envíos fallidos: al log va también el MOTIVO de cada uno, sin datos de nadie', async () => {
    m.vencimientos.mockResolvedValue({
      enviados: 0,
      evaluados: 2,
      omitidos: [],
      fallidos: [
        { nombre: 'Ana Prueba', email: 'ana@mpl.hn', error: 'Resend rechazó el envío: ana@mpl.hn', clase: 'envio', motivo: 'solicitud-invalida' },
        { nombre: 'Beto Prueba', email: 'beto@mpl.hn', error: 'Resend caído', clase: 'envio', motivo: 'servicio-de-correo' },
      ],
    })
    m.firmas.mockResolvedValue({
      enviados: 0,
      evaluados: 1,
      omitidos: [],
      fallidos: [
        { nombre: 'Caro Prueba', email: 'caro@mpl.hn', error: 'x', clase: 'envio', motivo: 'solicitud-invalida' },
        // Una clase que no es de envío no aporta motivo: el correo ni se intentó.
        { nombre: 'Dani Prueba', email: 'dani@mpl.hn', error: 'sin empresa', clase: 'sin-empresa' },
      ],
    })

    await llamar('Bearer s3creto')

    const impreso = JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls)
    expect(impreso).toContain('envio=3')
    expect(impreso).toContain('motivos-de-envio=solicitud-invalida:2,servicio-de-correo:1')
    expect(impreso).not.toContain('@')
    for (const n of ['Ana', 'Beto', 'Caro', 'Dani', 'rechazó', 'caído']) expect(impreso).not.toContain(n)
  })

  it('un fallido de envío sin motivo cuenta como desconocido', async () => {
    m.firmas.mockResolvedValue({
      enviados: 0,
      evaluados: 1,
      omitidos: [],
      fallidos: [{ nombre: 'Caro Prueba', email: 'caro@mpl.hn', error: 'x', clase: 'envio' }],
    })
    await llamar('Bearer s3creto')
    const impreso = JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls)
    expect(impreso).toContain('motivos-de-envio=desconocido:1')
  })

  it('sin envíos fallidos no se agrega ningún motivo', async () => {
    m.firmas.mockResolvedValue({
      enviados: 0,
      evaluados: 1,
      omitidos: [],
      fallidos: [{ nombre: 'Caro Prueba', email: 'caro@mpl.hn', error: 'sin empresa', clase: 'sin-empresa' }],
    })
    await llamar('Bearer s3creto')
    const impreso = JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls)
    expect(impreso).toContain('[avisos] envíos fallidos: total=1')
    expect(impreso).not.toContain('motivos-de-envio')
  })

  it('con rondas fallidas: el 200 las lleva en el cuerpo y al log va solo cuántas', async () => {
    m.mezcla.mockResolvedValue({ mezcladas: 1, fallidas: ['ronda-x'] })
    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(200)
    // El cuerpo sí lleva los ids: lo ve quien llama con el secreto del cron.
    expect((await res.json()).mezcla).toEqual({ mezcladas: 1, fallidas: ['ronda-x'] })
    // El log no. Una lista de ids junto a una hora es un hilo del que se tira, y el log queda en
    // Vercel fuera del control de acceso del portal. Ver lib/rrhh/registro-avisos.ts.
    expect(console.error).toHaveBeenCalledWith('[avisos] pulse-mezcla: 1')
    expect(JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls))
      .not.toContain('ronda-x')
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

  it('si la purga lanza, igual devuelve 200 con los avisos y un error genérico, y el detalle NO va al log', async () => {
    m.purga.mockRejectedValue(new Error('relation "rrhh_notificaciones" does not exist'))
    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(200)
    const cuerpo = await res.json()
    expect(cuerpo.vencimientos).toEqual({ enviados: 1, fallidos: [] })
    expect(cuerpo.mezcla).toEqual({ mezcladas: 3, fallidas: [] })
    expect(cuerpo.notificaciones).toEqual({ error: 'La purga de notificaciones falló' })
    expect(JSON.stringify(cuerpo)).not.toContain('rrhh_notificaciones')
    // Antes el detalle iba al log a propósito. Ya no: el mensaje de una función SQL por PostgREST
    // puede traer la fila entera. Al log va la etapa y nada más.
    expect(console.error).toHaveBeenCalledWith('[avisos] falló: notificaciones-purga')
    expect(JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls))
      .not.toContain('rrhh_notificaciones')
  })

  it('si la purga devuelve error, el cuerpo lleva el genérico, el log solo la etapa, y sigue 200', async () => {
    m.purga.mockResolvedValue({ error: 'p_dias inválido' })
    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(200)
    const cuerpo = await res.json()
    expect(cuerpo.notificaciones).toEqual({ error: 'La purga de notificaciones falló' })
    expect(JSON.stringify(cuerpo)).not.toContain('p_dias')
    expect(console.error).toHaveBeenCalledWith('[avisos] falló: notificaciones-purga')
    expect(JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls))
      .not.toContain('p_dias')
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

describe('los avisos de plazo de los procesos (sexto paso)', () => {
  it('corren con el hoy del servidor y para todo el grupo (ámbito null), y van en el cuerpo', async () => {
    m.plazos.mockResolvedValue({ enviados: 2, fallidos: [], yaAvisados: 1, evaluados: 4 })
    const res = await llamar('Bearer s3creto')
    const cuerpo = await res.json()
    expect(res.status).toBe(200)
    expect(m.plazos).toHaveBeenCalledWith(cuerpo.hoy, null)
    expect(cuerpo.plazos).toEqual({ enviados: 2, fallidos: [], yaAvisados: 1, evaluados: 4 })
  })

  it('si lanzan, la respuesta sigue 200, el cuerpo lleva un texto genérico y el log solo la etapa', async () => {
    m.plazos.mockRejectedValue(new Error('relation "rrhh_procesos" does not exist'))
    const res = await llamar('Bearer s3creto')
    const cuerpo = await res.json()
    expect(res.status).toBe(200)
    expect(cuerpo.plazos).toEqual({ error: 'Los avisos de plazo de los procesos fallaron' })
    expect(cuerpo.vencimientos).toBeDefined()
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('rrhh_procesos')
  })

  it('sin el secreto no corren', async () => {
    await llamar('Bearer otro')
    expect(m.plazos).not.toHaveBeenCalled()
  })
})
