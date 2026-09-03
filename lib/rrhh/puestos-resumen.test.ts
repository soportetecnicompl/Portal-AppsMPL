import { describe, it, expect } from 'vitest'
import {
  RESUMEN_VACIO, etiquetaContrato, resumirPuestos,
  type ContratoDePuesto, type PersonaDePuesto,
} from './puestos-resumen'

const p = (id: string, puesto_id: string | null): PersonaDePuesto => ({ id, puesto_id })
const c = (employee_id: string, tipo = 'permanente', jornada = 'completa'): ContratoDePuesto =>
  ({ employee_id, tipo, jornada })

describe('resumirPuestos', () => {
  it('cuenta las personas de cada puesto', () => {
    const r = resumirPuestos([p('a', 'dev'), p('b', 'dev'), p('c', 'ux')], [])
    expect(r.get('dev')!.personas).toBe(2)
    expect(r.get('ux')!.personas).toBe(1)
  })

  it('ignora a quien no tiene puesto asignado', () => {
    const r = resumirPuestos([p('a', null), p('b', 'dev')], [])
    expect(r.size).toBe(1)
    expect(r.get('dev')!.personas).toBe(1)
  })

  it('agrupa por tipo de contrato', () => {
    const r = resumirPuestos(
      [p('a', 'dev'), p('b', 'dev'), p('c', 'dev')],
      [c('a'), c('b'), c('c', 'temporal')],
    )
    expect(r.get('dev')!.porTipo).toEqual([
      { tipo: 'permanente', cuantas: 2 },
      { tipo: 'temporal', cuantas: 1 },
    ])
  })

  it('ordena de mayor a menor, y a igual cantidad por nombre', () => {
    const r = resumirPuestos(
      [p('a', 'x'), p('b', 'x'), p('c', 'x'), p('d', 'x')],
      [c('a', 'temporal'), c('b', 'permanente'), c('c', 'servicios'), c('d', 'servicios')],
    )
    expect(r.get('x')!.porTipo.map(t => t.tipo)).toEqual(['servicios', 'permanente', 'temporal'])
  })

  it('cuenta aparte a quien NO tiene contrato vigente', () => {
    // Un hueco del expediente. Sumarlo en silencio a un tipo lo escondería de quien lo debe llenar.
    const r = resumirPuestos([p('a', 'dev'), p('b', 'dev')], [c('a')])
    expect(r.get('dev')).toMatchObject({ personas: 2, sinContrato: 1 })
    expect(r.get('dev')!.porTipo).toEqual([{ tipo: 'permanente', cuantas: 1 }])
  })

  it('los tipos más los sin contrato suman las personas: nadie se pierde ni se cuenta dos veces', () => {
    const personas = [p('a', 'x'), p('b', 'x'), p('c', 'x'), p('d', 'x')]
    const r = resumirPuestos(personas, [c('a'), c('b', 'temporal')]).get('x')!
    const suma = r.porTipo.reduce((n, t) => n + t.cuantas, 0) + r.sinContrato
    expect(suma).toBe(r.personas)
  })

  it('cuenta las jornadas parciales', () => {
    const r = resumirPuestos(
      [p('a', 'x'), p('b', 'x')], [c('a', 'permanente', 'parcial'), c('b')])
    expect(r.get('x')!.parciales).toBe(1)
  })

  it('dos contratos vigentes de la misma persona cuentan UNO', () => {
    // La base no impide dos vigentes. Contarlos los dos inflaría el total por encima de la
    // cantidad de personas, y la suma dejaría de cuadrar.
    const r = resumirPuestos([p('a', 'x')], [c('a', 'permanente'), c('a', 'temporal')]).get('x')!
    expect(r.personas).toBe(1)
    expect(r.porTipo.reduce((n, t) => n + t.cuantas, 0)).toBe(1)
  })

  it('entre dos contratos vigentes gana el PRIMERO de la lista', () => {
    // El desempate es arbitrario: con dos vigentes los datos ya están mal y no hay criterio
    // correcto. Se fija igual para que cambiarlo sea una decisión deliberada y no un efecto
    // colateral — sin este test, `has()` y un `set` pelado se ven equivalentes y no lo son para
    // lo que la pantalla muestra.
    const r = resumirPuestos([p('a', 'x')], [c('a', 'permanente'), c('a', 'temporal')]).get('x')!
    expect(r.porTipo).toEqual([{ tipo: 'permanente', cuantas: 1 }])
  })

  it('el conteo por tipo NUNCA supera la cantidad de personas', () => {
    // La invariante que de verdad importa, dicha como propiedad y no como un caso: si el resumen
    // recorriera los contratos en vez de las personas, dos vigentes inflarían el total.
    const personas = [p('a', 'x'), p('b', 'x')]
    const contratos = [c('a'), c('a', 'temporal'), c('b'), c('b', 'servicios'), c('b', 'pasantia')]
    const r = resumirPuestos(personas, contratos).get('x')!
    expect(r.porTipo.reduce((n, t) => n + t.cuantas, 0) + r.sinContrato).toBe(r.personas)
  })

  it('un contrato de alguien que no está en el padrón no inventa un puesto', () => {
    const r = resumirPuestos([p('a', 'x')], [c('a'), c('fantasma', 'temporal')])
    expect(r.size).toBe(1)
    expect(r.get('x')!.porTipo).toEqual([{ tipo: 'permanente', cuantas: 1 }])
  })

  it('sólo devuelve puestos con gente: el resto usa RESUMEN_VACIO', () => {
    const r = resumirPuestos([p('a', 'x')], [])
    expect(r.get('otro')).toBeUndefined()
    expect(RESUMEN_VACIO.personas).toBe(0)
  })

  it('con el padrón vacío devuelve un mapa vacío', () => {
    expect(resumirPuestos([], [c('a')]).size).toBe(0)
  })
})

describe('etiquetaContrato', () => {
  it('traduce los cuatro tipos del CHECK', () => {
    expect(etiquetaContrato('pasantia')).toBe('pasantía')
    expect(etiquetaContrato('permanente')).toBe('permanente')
  })

  it('un tipo desconocido se muestra tal cual, no desaparece', () => {
    // El CHECK de la tabla puede crecer antes que este archivo. Devolver '' volvería la fila
    // invisible, que es el mismo error que `metaTipoAusencia` ya evita en el calendario.
    expect(etiquetaContrato('obra_determinada')).toBe('obra_determinada')
  })
})
