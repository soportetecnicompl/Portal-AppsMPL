import { describe, it, expect } from 'vitest'
import { normalizarLlavePrivada } from './llave'

const CUERPO = 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQ'
const PEM = `-----BEGIN PRIVATE KEY-----\n${CUERPO}\n-----END PRIVATE KEY-----\n`

describe('normalizarLlavePrivada', () => {
  it('convierte los \\n escapados que deja una variable de entorno', () => {
    const escapada = PEM.replace(/\n/g, '\\n')
    expect(normalizarLlavePrivada(escapada)).toBe(PEM)
  })

  // `trim()` es deliberado: una llave pegada en una variable de entorno junta espacios y saltos
  // de sobra en los extremos. Lo que no se puede tocar son los saltos INTERNOS, que es lo que
  // este caso fija. El `\n` final de un PEM no hace falta para firmar.
  it('conserva los saltos de línea internos y solo recorta los extremos', () => {
    expect(normalizarLlavePrivada(PEM)).toBe(PEM.trim())
    expect(normalizarLlavePrivada(PEM)).toContain(`-----\n${CUERPO}\n-----`)
  })

  it('quita las comillas con que algunos paneles envuelven el valor', () => {
    expect(normalizarLlavePrivada(`"${PEM.replace(/\n/g, '\\n')}"`)).toBe(PEM)
  })

  it('sin variable, el mensaje dice qué falta y dónde', () => {
    expect(() => normalizarLlavePrivada(undefined)).toThrowError(/GOOGLE_SA_PRIVATE_KEY/)
  })

  it('con la variable vacía, también', () => {
    expect(() => normalizarLlavePrivada('   ')).toThrowError(/GOOGLE_SA_PRIVATE_KEY/)
  })

  // Sin esto, una llave mal pegada revienta adentro de la firma criptográfica con un error
  // que no menciona ni la variable ni Google.
  it('una llave que no es PEM falla con un mensaje accionable, no en la firma', () => {
    expect(() => normalizarLlavePrivada('esto-no-es-una-llave')).toThrowError(/BEGIN PRIVATE KEY/)
  })
})
