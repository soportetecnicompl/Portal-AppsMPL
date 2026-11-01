import { describe, it, expect } from 'vitest'
import { errorDeEscrituraAcotada } from './escritura'

/**
 * El éxito silencioso es la falla que estos tests fijan.
 *
 * Un `update` acotado por ámbito que no encuentra la fila devuelve `error: null` y `data: []`, que
 * es indistinguible de un éxito para quien solo mira `error`. Si alguien "simplifica" esta función
 * a `return respuesta.error?.message ?? null`, todo sigue compilando y pasando el resto de la
 * suite, y vuelve el bug de escribir en la bitácora un cambio que nunca ocurrió.
 */
describe('errorDeEscrituraAcotada', () => {
  it('una escritura que tocó su fila no es un error', () => {
    expect(errorDeEscrituraAcotada({ data: [{ id: 'e1' }], error: null }, 'Ese colaborador'))
      .toBeNull()
  })

  it('cero filas es un error, no un exito silencioso', () => {
    expect(errorDeEscrituraAcotada({ data: [], error: null }, 'Ese colaborador'))
      .toBe('Ese colaborador no existe o está fuera de tu ámbito')
  })

  it('data en null tambien falla cerrado', () => {
    // Pasa cuando quien llama se olvidó el `.select()`. Darlo por bueno sería exactamente el
    // agujero que esta función cierra.
    expect(errorDeEscrituraAcotada({ data: null, error: null }, 'Ese departamento'))
      .toBe('Ese departamento no existe o está fuera de tu ámbito')
  })

  it('el error de la base gana y se devuelve tal cual', () => {
    expect(errorDeEscrituraAcotada({ data: null, error: { message: 'timeout' } }, 'Ese puesto'))
      .toBe('timeout')
  })

  it('el mensaje no distingue "no existe" de "es de otra empresa"', () => {
    // Distinguirlos convertiría el mensaje en un oráculo para averiguar quién está en el grupo.
    const fuera = errorDeEscrituraAcotada({ data: [], error: null }, 'Ese colaborador')
    expect(fuera).not.toMatch(/otra empresa|existe en/i)
    expect(fuera).toContain('no existe o está fuera de tu ámbito')
  })
})
