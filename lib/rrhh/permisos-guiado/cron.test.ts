import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * El cron diario de Google Calendar de los permisos guiados (Task 14):
 * `GET /api/rrhh/eventos-calendario`. Misma puerta que el de avisos diarios (CRON_SECRET en
 * `Authorization: Bearer`, falla cerrado) y una respuesta que solo lleva conteos.
 */

const m = vi.hoisted(() => ({
  reintentar: vi.fn(),
  barrer: vi.fn(),
  orden: [] as string[],
}))
vi.mock('@/lib/rrhh/permisos-guiado/eventos-server', () => ({
  reintentarEventos: m.reintentar,
  barrerSolicitudesSinEventos: m.barrer,
}))

const ruta = await import('@/app/api/rrhh/eventos-calendario/route')

const llamar = (auth?: string) => ruta.GET(new Request(
  'http://localhost/api/rrhh/eventos-calendario', auth === undefined ? {} : { headers: { authorization: auth } },
))

let consola: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  process.env.CRON_SECRET = 's3creto'
  m.orden.length = 0
  m.reintentar.mockReset().mockImplementation(async () => { m.orden.push('reintentar'); return { procesados: 3 } })
  m.barrer.mockReset().mockImplementation(async () => { m.orden.push('barrer'); return { barridas: 2 } })
  consola = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  delete process.env.CRON_SECRET
  consola.mockRestore()
})

describe('GET /api/rrhh/eventos-calendario', () => {
  it('sin el secreto del cron configurado responde 503 y no corre nada', async () => {
    for (const valor of [undefined, '', '   ']) {
      if (valor === undefined) delete process.env.CRON_SECRET
      else process.env.CRON_SECRET = valor
      expect((await llamar('Bearer s3creto')).status).toBe(503)
    }
    expect(m.reintentar).not.toHaveBeenCalled()
    expect(m.barrer).not.toHaveBeenCalled()
  })

  it('sin el secreto del cron responde 401 y no consume trabajo', async () => {
    for (const auth of [undefined, '', 'Bearer otro', 's3creto', 'bearer s3creto', 'Bearer s3creto2', 'Bearer  s3creto', 'Basic s3creto']) {
      const res = await llamar(auth)
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ error: 'No autorizado' })
    }
    expect(m.reintentar).not.toHaveBeenCalled()
    expect(m.barrer).not.toHaveBeenCalled()
  })

  it('con el secreto procesa y devuelve solo un conteo', async () => {
    const res = await llamar('Bearer s3creto')

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ eventos: { procesados: 3, barridas: 2 } })
    expect(m.reintentar).toHaveBeenCalledWith(100)
    expect(m.barrer).toHaveBeenCalledWith(100)
    // Primero el reintento: el barrido solo mira lo que no tiene filas, así una fila recién creada
    // por el barrido no gasta un segundo intento el mismo día.
    expect(m.orden).toEqual(['reintentar', 'barrer'])
  })

  it('si no hay empresas activas la corrida no puede empezar: 500 con el motivo de configuración, no un 200 con ceros', async () => {
    const motivo = 'No hay empresas activas, así que la cola de Google Calendar no puede correr. Es un problema de configuración.'
    m.reintentar.mockResolvedValue({ procesados: 0, errorDeCorrida: motivo })
    m.barrer.mockResolvedValue({ barridas: 0, errorDeCorrida: motivo })

    const res = await llamar('Bearer s3creto')

    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: motivo })
  })

  it('basta con que lo marque uno de los dos pasos', async () => {
    m.barrer.mockResolvedValue({ barridas: 0, errorDeCorrida: 'configuración' })
    const res = await llamar('Bearer s3creto')
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'configuración' })
  })

  it('el secreto con espacios alrededor en la variable se recorta, como en avisos diarios', async () => {
    process.env.CRON_SECRET = '  s3creto  '
    expect((await llamar('Bearer s3creto')).status).toBe(200)
  })

  it('un error interno no filtra detalles, y el fallo del reintento no impide el barrido', async () => {
    m.reintentar.mockRejectedValue(new Error('secreto de la base'))

    const res = await llamar('Bearer s3creto')

    expect(res.status).toBe(500)
    const texto = await res.text()
    expect(JSON.parse(texto)).toEqual({ error: 'La sincronización con Google Calendar falló' })
    expect(texto).not.toContain('secreto de la base')
    expect(JSON.stringify(consola.mock.calls)).not.toContain('secreto de la base')
    expect(consola).toHaveBeenCalled()
    expect(m.barrer).toHaveBeenCalledWith(100)
  })

  it('el fallo del barrido no deshace el reintento ni filtra detalles', async () => {
    m.barrer.mockRejectedValue(new Error('secreto de la base'))

    const res = await llamar('Bearer s3creto')

    expect(res.status).toBe(500)
    const texto = await res.text()
    expect(JSON.parse(texto)).toEqual({ error: 'La sincronización con Google Calendar falló' })
    expect(JSON.stringify(consola.mock.calls)).not.toContain('secreto de la base')
    expect(m.reintentar).toHaveBeenCalledWith(100)
  })

  it('solo exporta GET (cualquier otro método responde 405) y no se cachea', () => {
    expect(Object.keys(ruta).sort()).toEqual(['GET', 'dynamic'])
    expect(ruta.dynamic).toBe('force-dynamic')
  })
})

describe('vercel.json', () => {
  it('declara el cron nuevo sin quitar el de avisos diarios', async () => {
    const config = JSON.parse(await readFile(join(process.cwd(), 'vercel.json'), 'utf8')) as {
      crons: { path: string; schedule: string }[]
    }
    expect(config.crons).toEqual([
      { path: '/api/rrhh/avisos-diarios', schedule: '0 13 * * *' },
      { path: '/api/rrhh/eventos-calendario', schedule: '30 13 * * *' },
    ])
  })
})
