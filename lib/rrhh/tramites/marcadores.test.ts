import { describe, it, expect } from 'vitest'
import { montoDeContrato } from '../contrato-documento'
import { sinPendientes } from '../marcadores'
import {
  clavesDelModelo, DATOS_DE_EJEMPLO, fechaLarga, MARCADORES_CONSTANCIA, NUMERO_AL_EMITIR, resolverConstancia,
  SUELDO_OCULTO, sueldoDeConstancia,
  type DatosConstancia,
} from './marcadores'

const DATOS: DatosConstancia = {
  nombre: 'Ana Pérez', identidad: '0801-1990-12345', puesto: 'Analista', departamento: 'Operaciones',
  empresa: 'Mercadeo y Publicidad Latina S.A.', fecha_ingreso: '3 de marzo de 2021',
  fecha_emision: '15 de octubre de 2026', numero: '2026-0007',
}
const SUELDO = sueldoDeConstancia(25000, 'HNL')
const TODAS = MARCADORES_CONSTANCIA.map(m => `{{${m.clave}}}`).join(' | ')

describe('los marcadores de la constancia', () => {
  it('son los nueve del spec, y el sueldo solo en el modelo con sueldo', () => {
    expect(MARCADORES_CONSTANCIA.map(m => m.clave)).toEqual([
      'nombre', 'identidad', 'puesto', 'departamento', 'empresa', 'fecha_ingreso', 'fecha_emision', 'numero', 'sueldo',
    ])
    expect(clavesDelModelo('constancia_sin_sueldo').has('sueldo')).toBe(false)
    expect(clavesDelModelo('constancia_con_sueldo').size).toBe(9)
  })

  it('el modelo con sueldo resuelve todo, sueldo incluido', () => {
    const r = resolverConstancia(TODAS, 'constancia_con_sueldo', { ...DATOS, sueldo: SUELDO })
    expect(sinPendientes(r)).toBe(true)
    expect(r.cuerpo).toContain(`HNL ${montoDeContrato(25000)}`)
    expect(r.cuerpo).not.toContain('{{')
  })

  it('en el modelo sin sueldo, {{sueldo}} es desconocido AUNQUE el dato venga, y no se imprime', () => {
    const r = resolverConstancia('Gana {{sueldo}}', 'constancia_sin_sueldo', { ...DATOS, sueldo: SUELDO })
    expect(r.desconocidos).toEqual(['sueldo'])
    expect(r.cuerpo).not.toContain(montoDeContrato(25000))
    expect(sinPendientes(r)).toBe(false)
  })

  it('con sueldo y sin contrato vigente: el sueldo falta, no sale en blanco', () => {
    const r = resolverConstancia('Gana {{sueldo}}', 'constancia_con_sueldo', { ...DATOS, sueldo: '' })
    expect(r.faltantes).toEqual(['sueldo'])
    expect(r.cuerpo).toBe('Gana «FALTA: sueldo»')
  })

  it('con sueldo y sin la clave sueldo en los datos: también falta', () => {
    const r = resolverConstancia('Gana {{sueldo}}', 'constancia_con_sueldo', DATOS)
    expect(r.faltantes).toEqual(['sueldo'])
  })

  it('faltantes y desconocidos niegan la emisión', () => {
    const r = resolverConstancia('{{nombre}} {{identidad}} {{colaboradr}}', 'constancia_sin_sueldo', { ...DATOS, identidad: '' })
    expect(r.faltantes).toEqual(['identidad'])
    expect(r.desconocidos).toEqual(['colaboradr'])
    expect(sinPendientes(r)).toBe(false)
  })

  it('una constancia con un marcador mal formado no está lista', () => {
    const r = resolverConstancia('{{nómbre}}', 'constancia_sin_sueldo', DATOS)
    expect(r.desconocidos).toEqual(['nómbre'])
    expect(sinPendientes(r)).toBe(false)
  })

  it('un dato con llaves no se vuelve a expandir', () => {
    const r = resolverConstancia('{{nombre}}', 'constancia_con_sueldo', { ...DATOS, nombre: '{{sueldo}}', sueldo: SUELDO })
    expect(r.cuerpo).toBe('{{sueldo}}')
  })

  it('los datos de ejemplo resuelven las dos plantillas completas', () => {
    expect(sinPendientes(resolverConstancia(TODAS, 'constancia_con_sueldo', DATOS_DE_EJEMPLO))).toBe(true)
    const sin = TODAS.replace(' | {{sueldo}}', '')
    expect(sinPendientes(resolverConstancia(sin, 'constancia_sin_sueldo', DATOS_DE_EJEMPLO))).toBe(true)
  })

  it('el sueldo y el número de ejemplo son marcas ocultas, no cifras', () => {
    expect(DATOS_DE_EJEMPLO.sueldo).toBe(SUELDO_OCULTO)
    expect(NUMERO_AL_EMITIR).not.toMatch(/\d/)
  })
})

describe('fechaLarga', () => {
  it('en letras, sin zona horaria de por medio', () => {
    expect(fechaLarga('2026-10-15')).toBe('15 de octubre de 2026')
    expect(fechaLarga('2021-03-03')).toBe('3 de marzo de 2021')
    expect(fechaLarga('2026-03-05')).toBe('5 de marzo de 2026')
    expect(fechaLarga('2026-01-01')).toBe('1 de enero de 2026')
    expect(fechaLarga('2026-12-31')).toBe('31 de diciembre de 2026')
  })

  it('el día bisiesto existe solo en año bisiesto', () => {
    expect(fechaLarga('2028-02-29')).toBe('29 de febrero de 2028')
    expect(fechaLarga('2026-02-29')).toBe('')
    expect(fechaLarga('1900-02-29')).toBe('')
    expect(fechaLarga('2000-02-29')).toBe('29 de febrero de 2000')
  })

  it('rechaza años menores de 1000', () => {
    expect(fechaLarga('0999-05-01')).toBe('')
    expect(fechaLarga('0000-01-01')).toBe('')
    expect(fechaLarga('1000-01-01')).toBe('1 de enero de 1000')
  })

  it('vacía si no hay fecha o no es una fecha', () => {
    for (const x of [
      null, undefined, '', '2026-13-01', '2026-00-10', '2026-10-00', '2026-04-31', '2026-02-31',
      '15/10/2026', '2026-10-15T10:00:00Z',
    ]) expect(fechaLarga(x)).toBe('')
  })
})

describe('sueldoDeConstancia', () => {
  it('moneda y monto tal como en el expediente; vacío si falta cualquiera', () => {
    expect(SUELDO).toBe(`HNL ${montoDeContrato(25000)}`)
    expect(sueldoDeConstancia(null, 'HNL')).toBe('')
    expect(sueldoDeConstancia(undefined, 'HNL')).toBe('')
    expect(sueldoDeConstancia(25000, '  ')).toBe('')
    expect(sueldoDeConstancia(25000, null)).toBe('')
  })

  it('un salario cero, negativo o no numérico nunca se imprime: vacío', () => {
    for (const s of [0, -1, NaN, Infinity, 0.004, 0.0049]) expect(sueldoDeConstancia(s, 'HNL')).toBe('')
  })

  it('la moneda viene del dato; un código desconocido no se adivina ni revienta', () => {
    expect(sueldoDeConstancia(100, 'USD')).toBe(`USD ${montoDeContrato(100)}`)
    expect(sueldoDeConstancia(100, 'xyz')).toBe(`xyz ${montoDeContrato(100)}`)
  })
})
