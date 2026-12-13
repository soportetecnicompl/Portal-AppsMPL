import { describe, expect, it } from 'vitest'
import {
  cicloAbierto,
  generarAsignaciones,
  tiposSinPreguntas,
  validarPregunta,
  type EntradaPregunta,
} from './dominio'

const base: EntradaPregunta = {
  seccionId: 's1',
  texto: '  ¿Cumple los plazos?  ',
  textoOtro: '  ¿Cumple los plazos de su equipo?  ',
  tipo: 'niveles',
  niveles: [' Cumplí ', 'Parcial', 'No cumplí', 'Superé'],
  obligatoria: true,
  permiteSinInfo: false,
  aplicaAuto: true,
  aplicaLider: true,
  aplicaEquipo: true,
}

describe('validarPregunta', () => {
  it('acepta una pregunta de niveles válida con 4 etiquetas y recorta espacios', () => {
    const r = validarPregunta(base)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.valor.texto).toBe('¿Cumple los plazos?')
      expect(r.valor.textoOtro).toBe('¿Cumple los plazos de su equipo?')
      expect(r.valor.niveles).toEqual(['Cumplí', 'Parcial', 'No cumplí', 'Superé'])
    }
  })

  it('rechaza niveles con etiquetas repetidas sin distinguir mayúsculas («Cumplí» y «cumplí»)', () => {
    const r = validarPregunta({ ...base, niveles: ['Cumplí', 'cumplí', 'Otro'] })
    expect(r.ok).toBe(false)
  })

  it('rechaza 1 nivel y 7 niveles, y una etiqueta vacía', () => {
    expect(validarPregunta({ ...base, niveles: ['Uno'] }).ok).toBe(false)
    expect(validarPregunta({ ...base, niveles: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }).ok).toBe(false)
    expect(validarPregunta({ ...base, niveles: ['a', '   ', 'c'] }).ok).toBe(false)
  })

  it('rechaza tipo texto con niveles no vacíos', () => {
    const r = validarPregunta({ ...base, tipo: 'texto', obligatoria: false, niveles: ['a', 'b'] })
    expect(r.ok).toBe(false)
  })

  it('rechaza una pregunta que no aplica a ningún tipo', () => {
    const r = validarPregunta({ ...base, aplicaAuto: false, aplicaLider: false, aplicaEquipo: false })
    expect(r.ok).toBe(false)
  })

  it('rechaza texto vacío y texto de más de 600 caracteres', () => {
    expect(validarPregunta({ ...base, texto: '   ' }).ok).toBe(false)
    expect(validarPregunta({ ...base, texto: 'a'.repeat(601) }).ok).toBe(false)
    expect(validarPregunta({ ...base, texto: 'a'.repeat(600) }).ok).toBe(true)
  })

  it('rechaza texto con obligatoria y permiteSinInfo a la vez', () => {
    const r = validarPregunta({
      ...base,
      tipo: 'texto',
      niveles: [],
      obligatoria: true,
      permiteSinInfo: true,
    })
    expect(r.ok).toBe(false)
  })
})

describe('generarAsignaciones', () => {
  it('da autoevaluación a todas, y líder+equipo para cada pareja persona/jefe presentes: con A (sin jefe), B (jefe A), C (jefe A) devuelve 7 asignaciones: auto×3, lider(B→A), lider(C→A), equipo(A→B), equipo(A→C)', () => {
    const r = generarAsignaciones([
      { id: 'A', jefeId: null },
      { id: 'B', jefeId: 'A' },
      { id: 'C', jefeId: 'A' },
    ])
    expect(r).toHaveLength(7)
    expect(r.filter((a) => a.tipo === 'auto')).toHaveLength(3)
    expect(r).toContainEqual({ tipo: 'lider', evaluadorId: 'B', evaluadoId: 'A' })
    expect(r).toContainEqual({ tipo: 'lider', evaluadorId: 'C', evaluadoId: 'A' })
    expect(r).toContainEqual({ tipo: 'equipo', evaluadorId: 'A', evaluadoId: 'B' })
    expect(r).toContainEqual({ tipo: 'equipo', evaluadorId: 'A', evaluadoId: 'C' })
  })

  it('ignora un jefeId que no está en el conjunto y un jefeId igual a su propio id', () => {
    const r = generarAsignaciones([
      { id: 'A', jefeId: 'Z' },
      { id: 'B', jefeId: 'B' },
    ])
    expect(r).toHaveLength(2)
    expect(r.every((a) => a.tipo === 'auto')).toBe(true)
  })

  it('no duplica aunque la entrada traiga la misma persona dos veces', () => {
    const r = generarAsignaciones([
      { id: 'A', jefeId: null },
      { id: 'B', jefeId: 'A' },
      { id: 'B', jefeId: 'A' },
    ])
    expect(r).toHaveLength(4)
  })
})

describe('tiposSinPreguntas', () => {
  it("devuelve ['lider'] cuando hay asignaciones de líder pero ninguna pregunta aplica a líder", () => {
    const asignaciones = generarAsignaciones([
      { id: 'A', jefeId: null },
      { id: 'B', jefeId: 'A' },
    ])
    const r = tiposSinPreguntas(
      [{ aplicaAuto: true, aplicaLider: false, aplicaEquipo: true }],
      asignaciones,
    )
    expect(r).toEqual(['lider'])
  })
})

describe('cicloAbierto', () => {
  it('es falso en borrador, falso cerrado, falso con hoy posterior a cierre, verdadero el mismo día del cierre', () => {
    expect(cicloAbierto({ estado: 'borrador', cierre: '2026-12-31' }, '2026-12-11')).toBe(false)
    expect(cicloAbierto({ estado: 'cerrado', cierre: '2026-12-31' }, '2026-12-11')).toBe(false)
    expect(cicloAbierto({ estado: 'abierto', cierre: '2026-12-10' }, '2026-12-11')).toBe(false)
    expect(cicloAbierto({ estado: 'abierto', cierre: '2026-12-11' }, '2026-12-11')).toBe(true)
  })
})
