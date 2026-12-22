import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  CODIGOS_SISTEMA, codigoLibre, DATOS_DE_MUESTRA, esDeSistema, marcadoresDe, validarTexto,
} from './texto'

const HOJA = 'hoja_responsabilidad_equipos'
const DEVOL = 'devolucion_equipos'
const NL = String.fromCharCode(10, 10)

function textoDevolucionSembrado(): string {
  const sql = readFileSync('supabase/migrations/20261210100000_devolucion_equipos.sql', 'utf8')
  return /\$texto\$([\s\S]*?)\$texto\$/.exec(sql)![1]
}

function textoSembrado(): string {
  const sql = readFileSync('supabase/migrations/20261205000000_hoja_equipos.sql', 'utf8')
  return /\$texto\$([\s\S]*?)\$texto\$/.exec(sql)![1]
}

describe('códigos de sistema', () => {
  it('reconoce la hoja y no un código libre', () => {
    expect(CODIGOS_SISTEMA).toEqual([HOJA, DEVOL])
    expect(esDeSistema(HOJA)).toBe(true)
    expect(esDeSistema(DEVOL)).toBe(true)
    expect(esDeSistema('libre_carta')).toBe(false)
  })

  it('marcadoresDe distingue la hoja del resto', () => {
    expect(marcadoresDe(HOJA)).toEqual([
      'fecha', 'persona_nombre', 'empresa_nombre', 'departamento_cobro', 'equipos', 'encargado_nombre',
    ])
    expect(marcadoresDe(DEVOL)).toEqual(['fecha', 'persona_nombre', 'empresa_nombre', 'equipos', 'encargado_nombre'])
    expect(marcadoresDe('libre_carta')).toEqual(['fecha', 'persona_nombre', 'empresa_nombre'])
  })
})

describe('validarTexto', () => {
  it('acepta el texto real de la hoja v1', () => {
    expect(validarTexto(HOJA, 'Hoja de responsabilidad', textoSembrado())).toEqual([])
  })

  it('acepta un texto libre válido', () => {
    expect(validarTexto('libre_carta', 'Carta', 'Hola {{persona_nombre}}, de **{{empresa_nombre}}** el {{fecha}}')).toEqual([])
  })

  it('rechaza título vacío', () => {
    expect(validarTexto('libre_carta', '   ', 'Hola').join(' ')).toMatch(/título/i)
  })

  it('rechaza texto vacío', () => {
    expect(validarTexto('libre_carta', 'Carta', '  ').join(' ')).toMatch(/texto/i)
  })

  it('rechaza más de 20 000 caracteres', () => {
    expect(validarTexto('libre_carta', 'Carta', 'a'.repeat(20001)).join(' ')).toMatch(/20[ .]?000/)
    expect(validarTexto('libre_carta', 'Carta', 'a'.repeat(20000))).toEqual([])
  })

  it('rechaza ** sin cerrar', () => {
    expect(validarTexto('libre_carta', 'Carta', 'Hola **mundo').join(' ')).toMatch(/negrita/i)
  })

  it('rechaza un marcador vacío', () => {
    expect(validarTexto('libre_carta', 'Carta', 'Hola {{}}').join(' ')).toMatch(/vacío/)
  })

  it('rechaza un marcador desconocido', () => {
    const e = validarTexto('libre_carta', 'Carta', 'Hola {{otra_cosa}}').join(' ')
    expect(e).toMatch(/otra_cosa/)
  })

  it('rechaza un marcador de la hoja usado en un texto libre', () => {
    expect(validarTexto('libre_carta', 'Carta', 'Cobra {{departamento_cobro}}').join(' ')).toMatch(/departamento_cobro/)
    expect(validarTexto('libre_carta', 'Carta', 'Atiende {{encargado_nombre}}').join(' ')).toMatch(/encargado_nombre/)
    expect(validarTexto('libre_carta', 'Carta', 'Equipos' + NL + '{{equipos}}').join(' ')).toMatch(/equipos/)
  })

  it('en la hoja exige {{equipos}}', () => {
    expect(validarTexto(HOJA, 'Hoja', 'Solo texto').join(' ')).toMatch(/\{\{equipos\}\}/)
  })

  it('en la hoja rechaza {{equipos}} repetido', () => {
    const t = ['Uno', '{{equipos}}', 'Dos', '{{equipos}}'].join(NL)
    expect(validarTexto(HOJA, 'Hoja', t).join(' ')).toMatch(/más de una vez/)
  })

  it('en la hoja rechaza {{equipos}} mezclado con otro texto', () => {
    expect(validarTexto(HOJA, 'Hoja', 'Equipos: {{equipos}}').join(' ')).toMatch(/solo en su párrafo/)
  })

  it('acumula título y texto vacíos', () => {
    expect(validarTexto('libre_carta', '', '')).toHaveLength(2)
  })
})

describe('validarTexto: devolución de equipos', () => {
  const TIT = 'Constancia de devolución de equipos'

  it('acepta el texto sembrado por la migración', () => {
    expect(validarTexto(DEVOL, TIT, textoDevolucionSembrado())).toEqual([])
  })

  it('acepta {{equipos}} solo en su párrafo', () => {
    expect(validarTexto(DEVOL, TIT, ['Yo {{persona_nombre}}', '{{equipos}}', 'Recibe {{encargado_nombre}}'].join(NL))).toEqual([])
  })

  it('exige {{equipos}}', () => {
    expect(validarTexto(DEVOL, TIT, 'Solo texto').join(' ')).toMatch(/El texto no tiene el marcador \{\{equipos\}\}/)
  })

  it('rechaza {{equipos}} repetido', () => {
    expect(validarTexto(DEVOL, TIT, ['Uno', '{{equipos}}', 'Dos', '{{equipos}}'].join(NL)).join(' ')).toMatch(/más de una vez/)
  })

  it('rechaza {{departamento_cobro}} y lista los permitidos', () => {
    const e = validarTexto(DEVOL, TIT, ['Cobra {{departamento_cobro}}', '{{equipos}}'].join(NL))
    expect(e).toHaveLength(1)
    expect(e[0]).toMatch(/\{\{departamento_cobro\}\} no existe en esta plantilla/)
    expect(e[0]).toContain('{{encargado_nombre}}')
    expect(e[0]).not.toContain('{{departamento_cobro}}, ')
  })

  it('la hoja sigue aceptando {{departamento_cobro}}', () => {
    expect(validarTexto(HOJA, 'Hoja', ['Cobra {{departamento_cobro}}', '{{equipos}}'].join(NL))).toEqual([])
  })

  it('un código libre sigue prohibiendo {{equipos}}', () => {
    expect(validarTexto('libre_x', 'X', ['Hola', '{{equipos}}'].join(NL)).join(' ')).toMatch(/equipos/)
  })
})

describe('codigoLibre', () => {
  it('genera slug sin tildes ni símbolos', () => {
    expect(codigoLibre('Carta de Compromiso')).toBe('libre_carta_de_compromiso')
    expect(codigoLibre('  Acuerdo ñandú: ¡Año 2026!  ')).toBe('libre_acuerdo_nandu_ano_2026')
  })

  it('limita a 60 caracteres', () => {
    expect(codigoLibre('a'.repeat(100)).length).toBeLessThanOrEqual(60)
    expect(codigoLibre('a'.repeat(100)).startsWith('libre_')).toBe(true)
  })

  it('lanza si queda vacío', () => {
    expect(() => codigoLibre('   ')).toThrow()
    expect(() => codigoLibre('¡¡¡')).toThrow()
  })
})

describe('DATOS_DE_MUESTRA', () => {
  it('trae persona, empresa y un equipo', () => {
    expect(DATOS_DE_MUESTRA.personaNombre).toBeTruthy()
    expect(DATOS_DE_MUESTRA.empresaNombre).toBeTruthy()
    expect(DATOS_DE_MUESTRA.equipos).toHaveLength(1)
  })
})

describe('validarTexto: largo del título', () => {
  it('120 caracteres pasa y 121 se rechaza', () => {
    expect(validarTexto(HOJA, 'a'.repeat(120), textoSembrado())).toEqual([])
    expect(validarTexto(HOJA, 'a'.repeat(121), textoSembrado())).toEqual(['El título no puede pasar de 120 caracteres'])
  })
})
