import { describe, it, expect } from 'vitest'
import { buscarRecetas, lineaTieneRecetaDeBoton } from './receta-boton'

const RECETA = '<button className="px-4 py-2 rounded-sm bg-brand-hover text-ink-0 text-sm font-semibold flex items-center gap-1.5">'

describe('lineaTieneRecetaDeBoton', () => {
  it('detecta la receta completa en una línea', () => {
    expect(lineaTieneRecetaDeBoton(RECETA)).toBe(true)
  })
  it('detecta las variantes con las clases en otro orden', () => {
    expect(lineaTieneRecetaDeBoton('className="bg-brand-hover text-ink-0 px-4 py-2 rounded-sm text-sm font-semibold hover:bg-brand"')).toBe(true)
  })
  it('no confunde un estado activo de pestaña (sin rounded-sm ni font-semibold)', () => {
    expect(lineaTieneRecetaDeBoton("filter === f ? 'bg-brand-hover text-ink-0' : 'text-ink-60'")).toBe(false)
  })
  it('no confunde una insignia redonda', () => {
    expect(lineaTieneRecetaDeBoton("className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${a ? 'bg-brand-hover text-ink-0' : 'bg-ink-10'}`}")).toBe(false)
  })
})

describe('buscarRecetas', () => {
  it('devuelve las líneas (base 1) con finales LF', () => {
    expect(buscarRecetas(`a\n${RECETA}\nb\n${RECETA}`)).toEqual([2, 4])
  })
  it('devuelve las mismas líneas con finales CRLF', () => {
    expect(buscarRecetas(`a\r\n${RECETA}\r\nb\r\n${RECETA}`)).toEqual([2, 4])
  })
  it('un archivo limpio no devuelve nada', () => {
    expect(buscarRecetas('<Button>Guardar</Button>\n')).toEqual([])
  })
})
