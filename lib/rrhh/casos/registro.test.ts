import { afterEach, describe, expect, it, vi } from 'vitest'
import { registrarFallo, type EtapaCaso } from './registro'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('registrarFallo', () => {
  it('registrarFallo imprime solo la etapa', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    registrarFallo('reportar')
    expect(spy).toHaveBeenCalledWith('[casos] falló: reportar')
    expect(spy.mock.calls[0]).toHaveLength(1)
  })

  it('registrarFallo no acepta un segundo argumento (tipos)', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    // @ts-expect-error — solo la etapa
    registrarFallo('reportar', new Error('x'))
    // Aunque alguien lo fuerce, el segundo argumento no llega a la consola.
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy.mock.calls[0]).toEqual(['[casos] falló: reportar'])
  })

  it('la bandeja es una etapa de la lista', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    registrarFallo('bandeja')
    expect(spy.mock.calls).toEqual([['[casos] falló: bandeja']])
  })

  it('una etapa que no es de la lista no se imprime: podría traer datos del caso', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    registrarFallo('ana@mpl.hn reportó acoso' as EtapaCaso)
    expect(spy.mock.calls).toEqual([['[casos] falló: desconocida']])
  })

  it('no usa otro canal de la consola', () => {
    const otros = (['log', 'info', 'warn', 'debug'] as const).map(m => vi.spyOn(console, m).mockImplementation(() => {}))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    registrarFallo('corrida')
    for (const s of otros) expect(s).not.toHaveBeenCalled()
  })
})
