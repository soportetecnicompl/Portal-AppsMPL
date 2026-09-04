import { describe, it, expect } from 'vitest'
import {
  CAMPOS_PROPIOS, CAMPOS_SOLO_RRHH, LIMITE_CONTACTO, LIMITE_DIRECCION,
  alcanceDeEdicion, sanearContacto, sanearIdentidad,
} from './autoservicio'

describe('quién puede editar qué', () => {
  it('RRHH edita todo el expediente', () => {
    expect(alcanceDeEdicion({ esPropio: false, canEdit: true })).toBe('todo')
  })

  it('el colaborador edita sólo sus campos de contacto', () => {
    expect(alcanceDeEdicion({ esPropio: true, canEdit: false })).toBe('propios')
  })

  /**
   * Una jefatura tiene alcance de EQUIPO y no tiene `canEdit`: ve la dirección de su gente y no
   * la cambia. Es el caso que hace que la regla no pueda escribirse "quien lo ve, lo edita".
   */
  it('una jefatura no edita el expediente de su equipo', () => {
    expect(alcanceDeEdicion({ esPropio: false, canEdit: false })).toBe('nada')
  })

  it('RRHH sobre su propio expediente sigue editando todo', () => {
    expect(alcanceDeEdicion({ esPropio: true, canEdit: true })).toBe('todo')
  })
})

describe('las dos listas de campos', () => {
  /**
   * La línea no es "personal contra empresa": la identidad y el RTN son personalísimos y aun así
   * los escribe RRHH, porque son con lo que se paga y se cotiza. Este test es lo que hace que
   * mover un campo de una lista a la otra sea una decisión y no un descuido.
   */
  it('los identificadores con los que se paga NO son editables por la persona', () => {
    for (const campo of ['identidad', 'rtn', 'num_ihss', 'num_rap', 'fecha_nacimiento']) {
      expect(CAMPOS_SOLO_RRHH).toContain(campo)
      expect(CAMPOS_PROPIOS as readonly string[]).not.toContain(campo)
    }
  })

  it('ningún campo está en las dos listas', () => {
    const propias = new Set<string>(CAMPOS_PROPIOS)
    expect(CAMPOS_SOLO_RRHH.filter(c => propias.has(c))).toEqual([])
  })

  it('ninguna de las dos incluye compensación', () => {
    const todas = [...CAMPOS_PROPIOS, ...CAMPOS_SOLO_RRHH] as readonly string[]
    expect(todas).not.toContain('banco')
    expect(todas).not.toContain('cuenta_bancaria')
  })
})

describe('sanearContacto', () => {
  it('deja pasar los campos permitidos, recortados', () => {
    const r = sanearContacto({ telefono_personal: '  9999-8888  ', direccion: 'Col. Palmira' })
    expect(r).toEqual({ ok: true, datos: { telefono_personal: '9999-8888', direccion: 'Col. Palmira' } })
  })

  /**
   * La defensa de verdad. Una server action es un endpoint HTTP: el objeto puede traer `identidad`
   * aunque la pantalla no la muestre. Se filtra por lista blanca, así que una columna nueva de la
   * tabla nace cerrada.
   */
  it('descarta cualquier campo que no sea de contacto', () => {
    const r = sanearContacto({
      direccion: 'Col. Palmira',
      identidad: '0801199912345',
      cuenta_bancaria: '123456',
      employee_id: 'otro-uuid',
      rol: 'admin_rrhh',
    })
    expect(r).toEqual({ ok: true, datos: { direccion: 'Col. Palmira' } })
  })

  /** El upsert sólo escribe lo que se le pasa: mandar medio formulario no borra la otra mitad. */
  it('los campos ausentes no viajan, así que no se pisan', () => {
    const r = sanearContacto({ direccion: 'Nueva' })
    expect(r).toEqual({ ok: true, datos: { direccion: 'Nueva' } })
  })

  it('una cadena vacía sí viaja: es la forma de borrar un dato', () => {
    const r = sanearContacto({ contacto_emergencia_telefono: '   ' })
    expect(r).toEqual({ ok: true, datos: { contacto_emergencia_telefono: '' } })
  })

  it('rechaza un valor que no sea texto', () => {
    expect(sanearContacto({ direccion: 42 })).toEqual({
      error: 'El campo direccion tiene que ser texto',
    })
  })

  it('rechaza un texto más largo que el tope, con el nombre del campo', () => {
    const r = sanearContacto({ telefono_personal: 'x'.repeat(LIMITE_CONTACTO + 1) })
    expect(r).toEqual({ error: `El teléfono no puede pasar de ${LIMITE_CONTACTO} caracteres` })
  })

  it('la dirección tiene su propio tope, más ancho que el de los demás', () => {
    expect(LIMITE_DIRECCION).toBeGreaterThan(LIMITE_CONTACTO)
    expect(sanearContacto({ direccion: 'x'.repeat(LIMITE_DIRECCION) })).toHaveProperty('ok', true)
    expect(sanearContacto({ direccion: 'x'.repeat(LIMITE_DIRECCION + 1) }))
      .toEqual({ error: `La dirección no puede pasar de ${LIMITE_DIRECCION} caracteres` })
  })

  it('el tope se mide después de recortar: los espacios no gastan cupo', () => {
    const justo = ' '.repeat(50) + 'x'.repeat(LIMITE_CONTACTO) + ' '.repeat(50)
    expect(sanearContacto({ telefono_personal: justo })).toHaveProperty('ok', true)
  })

  it('sin nada que guardar devuelve un objeto vacío, no un error', () => {
    expect(sanearContacto({})).toEqual({ ok: true, datos: {} })
  })
})

describe('sanearIdentidad', () => {
  it('deja pasar los campos de identidad, recortados', () => {
    const r = sanearIdentidad({ identidad: ' 0801199912345 ', genero: 'F' })
    expect(r).toEqual({ ok: true, datos: { identidad: '0801199912345', genero: 'F' } })
  })

  it('no deja pasar campos de contacto: para eso está la otra acción', () => {
    expect(sanearIdentidad({ direccion: 'Col. Palmira', rtn: '08011999123450' }))
      .toEqual({ ok: true, datos: { rtn: '08011999123450' } })
  })

  /**
   * `identidad` es UNIQUE. Guardar `''` haría que dos expedientes sin identidad colisionaran entre
   * sí; en Postgres varios NULL no colisionan, que es lo que hace falta mientras la mayoría del
   * padrón no la tenga cargada.
   */
  it('un identificador vacío se guarda como null, no como cadena vacía', () => {
    const r = sanearIdentidad({ identidad: '', rtn: '  ', fecha_nacimiento: '' })
    expect(r).toEqual({ ok: true, datos: { identidad: null, rtn: null, fecha_nacimiento: null } })
  })

  /**
   * `genero` y `estado_civil` son `not null` con un CHECK que incluye la cadena vacía: mandarles
   * null los rechazaría la base. Su forma de estar en blanco es `''`.
   */
  it('el género y el estado civil vacíos se guardan como cadena vacía', () => {
    expect(sanearIdentidad({ genero: '', estado_civil: '' }))
      .toEqual({ ok: true, datos: { genero: '', estado_civil: '' } })
  })

  it('rechaza un texto más largo que el tope', () => {
    expect(sanearIdentidad({ rtn: 'x'.repeat(LIMITE_CONTACTO + 1) }))
      .toEqual({ error: `El RTN no puede pasar de ${LIMITE_CONTACTO} caracteres` })
  })
})
