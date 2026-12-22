import { describe, expect, it } from 'vitest'
import { MAX_TITULO, claveDesdeTitulo, tareaTieneDocumento, validarTareaFirma } from './checklist-firmas'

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
    expect(r).toEqual({ ok: true, valor: { ...base, titulo: 'Firma', descripcion: 'd', plantillaNombre: 'Reglamento', plantillaTipo: 'pdf', plantillaCodigo: '' } })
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
  it('sin plantillaTipo se asume pdf y devuelve código vacío', () => {
    const r = validarTareaFirma(base)
    expect(r.ok && r.valor.plantillaTipo).toBe('pdf')
    expect(r.ok && r.valor.plantillaCodigo).toBe('')
  })
  it('acepta texto válido y devuelve plantillaNombre vacío', () => {
    const r = validarTareaFirma({ ...base, plantillaTipo: 'texto', plantillaNombre: 'x', plantillaCodigo: 'libre_politica_ti' })
    expect(r).toEqual({
      ok: true,
      valor: { ...base, plantillaTipo: 'texto', plantillaNombre: '', plantillaCodigo: 'libre_politica_ti' },
    })
  })
  it('rechaza texto con código de sistema o vacío', () => {
    const a = validarTareaFirma({ ...base, plantillaTipo: 'texto', plantillaCodigo: 'hoja_responsabilidad_equipos' })
    expect(a).toEqual({ ok: false, error: 'Elige la plantilla de texto.' })
    expect(validarTareaFirma({ ...base, plantillaTipo: 'texto', plantillaCodigo: '' }).ok).toBe(false)
  })
  it('rechaza un tipo de documento desconocido', () => {
    expect(validarTareaFirma({ ...base, plantillaTipo: 'otro' })).toEqual({ ok: false, error: 'Tipo de documento inválido.' })
  })
})

describe('tareaTieneDocumento', () => {
  it('pdf con nombre, o solo con id legado, tiene documento', () => {
    expect(tareaTieneDocumento({ plantilla_firma_tipo: 'pdf', plantilla_firma_nombre: 'Reglamento' })).toBe(true)
    expect(tareaTieneDocumento({ plantilla_firma_id: 'abc' })).toBe(true)
  })
  it('pdf vacío no tiene documento', () => {
    expect(tareaTieneDocumento({ plantilla_firma_tipo: 'pdf', plantilla_firma_nombre: '  ' })).toBe(false)
    expect(tareaTieneDocumento({})).toBe(false)
  })
  it('texto exige código libre_', () => {
    expect(tareaTieneDocumento({ plantilla_firma_tipo: 'texto', plantilla_firma_codigo: 'libre_politica_ti' })).toBe(true)
    expect(tareaTieneDocumento({ plantilla_firma_tipo: 'texto', plantilla_firma_codigo: '' })).toBe(false)
    expect(tareaTieneDocumento({ plantilla_firma_tipo: 'texto', plantilla_firma_codigo: 'hoja_responsabilidad_equipos' })).toBe(false)
    expect(tareaTieneDocumento({ plantilla_firma_tipo: 'texto', plantilla_firma_nombre: 'Algo' })).toBe(false)
  })
})
