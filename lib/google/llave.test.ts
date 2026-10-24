import { describe, it, expect } from 'vitest'
import { normalizarLlavePrivada, SCOPES, SCOPES_ADMIN, SCOPE_CALENDARIO } from './llave'

// Esta lista es la que el administrador de Google pega en la consola de cada tenant. Cambiarla
// sin cambiar este test es justo el descuido que el test existe para atrapar.
describe('SCOPES', () => {
  it('son exactamente los cuatro que se autorizan en la consola', () => {
    expect([...SCOPES]).toEqual([
      'https://www.googleapis.com/auth/admin.directory.user',
      'https://www.googleapis.com/auth/admin.directory.user.security',
      'https://www.googleapis.com/auth/apps.licensing',
      'https://www.googleapis.com/auth/calendar.events',
    ])
  })

  it('los de administración son los tres de siempre, sin Calendar', () => {
    expect([...SCOPES_ADMIN]).toEqual([
      'https://www.googleapis.com/auth/admin.directory.user',
      'https://www.googleapis.com/auth/admin.directory.user.security',
      'https://www.googleapis.com/auth/apps.licensing',
    ])
  })

  it('el de Calendar es solo eventos, no el calendario completo', () => {
    expect(SCOPE_CALENDARIO).toBe('https://www.googleapis.com/auth/calendar.events')
  })
})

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
