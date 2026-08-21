import { describe, it, expect, vi, afterEach } from 'vitest'
import { normalizarReclamosSF, buscarPolizas } from './polizas'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('normalizarReclamosSF', () => {
  it('devuelve vacío cuando el campo no viene', () => {
    expect(normalizarReclamosSF(undefined)).toEqual([])
  })

  it('devuelve vacío cuando el campo no es un arreglo', () => {
    expect(normalizarReclamosSF({ numero: '1' })).toEqual([])
  })

  it('normaliza un reclamo completo', () => {
    const r = normalizarReclamosSF([{
      numero: '00001234',
      estado: 'Cerrado',
      diagnostico: 'Rinitis',
      monto: 1500,
      total_reclamado: 1500,
      valor_reclamado: 1500,
      importe_pago: 1200,
      deducible: 200,
      coaseguro: 100,
      fecha: '2026-05-10T00:00:00.000Z',
      asegurado: 'Juan Pérez',
    }])
    expect(r).toHaveLength(1)
    expect(r[0].numero).toBe('00001234')
    expect(r[0].importe_pago).toBe(1200)
  })

  it('rellena con valores neutros los campos que falten, sin romperse', () => {
    const r = normalizarReclamosSF([{ numero: '99' }])
    expect(r[0]).toEqual({
      numero: '99',
      estado: 'Sin estado',
      diagnostico: '',
      monto: 0,
      total_reclamado: 0,
      valor_reclamado: 0,
      importe_pago: 0,
      deducible: 0,
      coaseguro: 0,
      fecha: '',
      asegurado: '',
    })
  })

  it('descarta entradas que no son objetos', () => {
    expect(normalizarReclamosSF([null, 'x', 5])).toEqual([])
  })

  it('convierte montos que llegan como texto', () => {
    const r = normalizarReclamosSF([{ numero: '1', monto: '2500.50' }])
    expect(r[0].monto).toBe(2500.5)
  })
})

describe('buscarPolizas — autenticación del webhook', () => {
  it('manda la cabecera secreta al servicio de pólizas', async () => {
    vi.stubEnv('CONSULTAR_POLIZAS_URL', 'https://n8n.example/webhook/consultar-polizas')
    vi.stubEnv('N8N_WEBHOOK_SECRET', 'secreto-de-prueba')
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [] })
    vi.stubGlobal('fetch', fetchMock)

    const r = await buscarPolizas('0801-1990-12345')
    expect(r).toEqual({ ok: true, polizas: [] })
    const [, init] = fetchMock.mock.calls[0]
    expect(init.headers['x-mpl-webhook-secret']).toBe('secreto-de-prueba')
    expect(init.headers['Content-Type']).toBe('application/json')
  })

  it('no llama al servicio si falta el secreto', async () => {
    vi.stubEnv('CONSULTAR_POLIZAS_URL', 'https://n8n.example/webhook/consultar-polizas')
    vi.stubEnv('N8N_WEBHOOK_SECRET', '')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const r = await buscarPolizas('0801-1990-12345')
    expect(r).toEqual({ ok: false, error: 'Configuración faltante: N8N_WEBHOOK_SECRET' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('buscarPolizas — término de búsqueda', () => {
  it('manda el término como `termino`, que el flujo entiende junto al viejo `identidad`', async () => {
    vi.stubEnv('CONSULTAR_POLIZAS_URL', 'https://n8n.example/webhook/consultar-polizas')
    vi.stubEnv('N8N_WEBHOOK_SECRET', 'secreto-de-prueba')
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [] })
    vi.stubGlobal('fetch', fetchMock)

    const r = await buscarPolizas('  lara watson  ')
    expect(r).toEqual({ ok: true, polizas: [] })
    const [, init] = fetchMock.mock.calls[0]
    expect(JSON.parse(init.body)).toEqual({ termino: 'lara watson' })
  })

  it('rechaza términos de menos de 3 caracteres sin llamar al servicio', async () => {
    vi.stubEnv('CONSULTAR_POLIZAS_URL', 'https://n8n.example/webhook/consultar-polizas')
    vi.stubEnv('N8N_WEBHOOK_SECRET', 'secreto-de-prueba')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const r = await buscarPolizas(' ab ')
    expect(r).toEqual({
      ok: false,
      error: 'Escribe al menos 3 caracteres: una identidad, un número de póliza o un nombre',
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
