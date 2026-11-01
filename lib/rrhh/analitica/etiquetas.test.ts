import { describe, expect, it } from 'vitest'
import { TIPOS_AUSENCIA } from '../estados-solicitud'
import { etiquetaTipo } from './etiquetas'

describe('etiquetaTipo', () => {
  it('todo tipo de TIPOS_AUSENCIA tiene etiqueta propia (no sale la clave cruda)', () => {
    for (const tipo of TIPOS_AUSENCIA) expect(etiquetaTipo(tipo), tipo).not.toBe(tipo)
  })

  it('los dos tipos por horas de los permisos guiados', () => {
    expect(etiquetaTipo('diligencia_personal')).toBe('Diligencia personal')
    expect(etiquetaTipo('salida_trabajo')).toBe('Salida por trabajo')
  })
})
