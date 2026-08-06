import { describe, it, expect, vi, afterEach } from 'vitest'
import { cabecerasWebhook, CABECERA_SECRETO } from './webhook-auth'

afterEach(() => vi.unstubAllEnvs())

describe('cabecerasWebhook', () => {
  it('devuelve la cabecera cuando el secreto está configurado', () => {
    vi.stubEnv('N8N_WEBHOOK_SECRET', 'secreto-de-prueba')
    expect(cabecerasWebhook()).toEqual({
      ok: true,
      headers: { [CABECERA_SECRETO]: 'secreto-de-prueba' },
    })
  })

  it('falla con mensaje claro cuando falta el secreto', () => {
    vi.stubEnv('N8N_WEBHOOK_SECRET', '')
    expect(cabecerasWebhook()).toEqual({
      ok: false,
      error: 'Configuración faltante: N8N_WEBHOOK_SECRET',
    })
  })
})
