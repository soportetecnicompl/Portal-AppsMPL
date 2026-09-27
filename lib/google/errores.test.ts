import { describe, it, expect } from 'vitest'
import { traducirError, leerFallo } from './errores'

describe('traducirError', () => {
  it('el 409 de duplicado nombra el dominio', () => {
    const msg = traducirError({ status: 409, razon: 'duplicate', mensaje: 'Entity already exists.' }, 'mpl.hn')
    expect(msg).toBe('Ya existe una cuenta con ese correo en mpl.hn')
  })

  it('el 403 manda a revisar la delegación', () => {
    const msg = traducirError({ status: 403, razon: 'forbidden', mensaje: 'Not Authorized' }, 'aisa.hn')
    expect(msg).toContain('aisa.hn')
    expect(msg).toContain('delegación')
  })

  it('el 404 dice que la cuenta no existe', () => {
    expect(traducirError({ status: 404, razon: 'notFound', mensaje: 'Resource Not Found' }, 'mpl.hn'))
      .toBe('Esa cuenta no existe en mpl.hn')
  })

  it('el 400 de contraseña inválida habla de la política del dominio', () => {
    expect(traducirError({ status: 400, razon: 'invalid', mensaje: 'Invalid Input: password' }, 'mpl.hn'))
      .toBe('La contraseña no cumple la política del dominio')
  })

  it('el 412 apunta a que falta la verificación en dos pasos', () => {
    const msg = traducirError({ status: 412, razon: 'conditionNotMet', mensaje: 'User is not enrolled in 2sv' }, 'mpl.hn')
    expect(msg).toContain('verificación en dos pasos')
  })

  // La fila que más importa: un error desconocido NO se traga.
  it('un error desconocido muestra el código y el texto crudo de Google', () => {
    expect(traducirError({ status: 503, razon: 'backendError', mensaje: 'Backend Error' }, 'mpl.hn'))
      .toBe('Google respondió 503: Backend Error')
  })

  it('un error desconocido sin mensaje igual muestra el código', () => {
    expect(traducirError({ status: 500, razon: '', mensaje: '' }, 'mpl.hn'))
      .toBe('Google respondió 500: sin detalle')
  })
})

describe('leerFallo', () => {
  it('saca la razón del primer error del cuerpo de Google', () => {
    const cuerpo = { error: { code: 409, message: 'Entity already exists.', errors: [{ reason: 'duplicate' }] } }
    expect(leerFallo(409, cuerpo)).toEqual({ status: 409, razon: 'duplicate', mensaje: 'Entity already exists.' })
  })

  it('sobrevive a un cuerpo que no es el que Google documenta', () => {
    expect(leerFallo(502, '<html>bad gateway</html>')).toEqual({ status: 502, razon: '', mensaje: '' })
  })
})
