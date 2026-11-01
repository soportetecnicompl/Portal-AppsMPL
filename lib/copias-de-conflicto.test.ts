import { describe, it, expect } from 'vitest'
import { esCopiaDeConflicto } from './copias-de-conflicto'

describe('esCopiaDeConflicto', () => {
  it('reconoce la copia que deja OneDrive con el nombre de la máquina', () => {
    expect(esCopiaDeConflicto('page-NEFI-PC.tsx')).toBe(true)
  })

  it('reconoce la de la otra máquina del usuario', () => {
    expect(esCopiaDeConflicto('queries-Dell-29.ts')).toBe(true)
  })

  it('reconoce la copia cuando el sufijo cae en medio del nombre', () => {
    expect(esCopiaDeConflicto('.env-NEFI-PC.local')).toBe(true)
  })

  it('no le importa cómo esté escrito el nombre de la máquina', () => {
    expect(esCopiaDeConflicto('page-nefi-pc.tsx')).toBe(true)
  })

  it('deja pasar un archivo normal', () => {
    expect(esCopiaDeConflicto('page.tsx')).toBe(false)
  })

  it('no confunde un guion cualquiera con una copia', () => {
    expect(esCopiaDeConflicto('actions-consolidado.test.ts')).toBe(false)
  })

  it('no marca un archivo que solo menciona la máquina sin el guion', () => {
    expect(esCopiaDeConflicto('NEFI-PC.md')).toBe(false)
  })
})
