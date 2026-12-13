import { describe, expect, it } from 'vitest'
import { MAX_TITULO, claveDesdeTitulo, validarTareaFirma } from './checklist-firmas'

const base = {
  tipo: 'onboarding', carril: 'rrhh', titulo: 'Firma del reglamento', descripcion: 'Leer y firmar',
  orden: 3, obligatoria: true, bloqueaCierre: false, plantillaNombre: 'Reglamento',
}

describe('claveDesdeTitulo', () => {
  it('normaliza a minúsculas, sin acentos ni símbolos', () => {
    expect(claveDesdeTitulo('Firma del reglamento')).toBe('firma_del_reglamento')
    expect(claveDesdeTitulo('  Firma del Reglamento (2026) ')).toBe('firma_del_reglamento_2026')
    expect(claveDesdeTitulo('Aceptación de políticas')).toBe('aceptacion_de_politicas')
  })
  it('limita a 60 caracteres', () => {
    expect(claveDesdeTitulo('a'.repeat(100)).length).toBe(60)
  })
  it('devuelve vacío si solo hay símbolos', () => {
    expect(claveDesdeTitulo('¡¡ ?? --')).toBe('')
  })
})

describe('validarTareaFirma', () => {
  it('acepta una entrada completa y recorta espacios', () => {
    const r = validarTareaFirma({ ...base, titulo: '  Firma  ', descripcion: ' d ', plantillaNombre: ' Reglamento ' })
    expect(r).toEqual({ ok: true, valor: { ...base, titulo: 'Firma', descripcion: 'd', plantillaNombre: 'Reglamento' } })
  })
  it.each([
    ['título vacío', { titulo: '   ' }],
    ['título largo', { titulo: 'x'.repeat(MAX_TITULO + 1) }],
    ['tipo inválido', { tipo: 'otro' }],
    ['orden decimal', { orden: 1.5 }],
    ['orden negativo', { orden: -1 }],
    ['nombre vacío', { plantillaNombre: '   ' }],
    ['carril inválido', { carril: 'legal' }],
  ])('rechaza %s', (_n, parche) => {
    expect(validarTareaFirma({ ...base, ...parche }).ok).toBe(false)
  })
  it('rechaza lo que no es objeto', () => {
    expect(validarTareaFirma(null).ok).toBe(false)
    expect(validarTareaFirma('x').ok).toBe(false)
  })
  it('acepta título de exactamente MAX_TITULO', () => {
    expect(validarTareaFirma({ ...base, titulo: 'x'.repeat(MAX_TITULO) }).ok).toBe(true)
  })
})
