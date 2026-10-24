import { describe, it, expect } from 'vitest'
import {
  ESTADO_RONDA_META, SIN_FILTROS, TAMANO_PAGINA, estadoVisible, filtrarRondas, hayFiltros,
  opcionesDeFiltro, primeras, rangoAbreviado, verMas, type RondaFiltrable,
} from './rondas-filtros'

const HOY = '2026-10-23'
const r = (o: Partial<RondaFiltrable> & { id: string }): RondaFiltrable & { id: string } => ({
  nombre: `Ronda ${o.id}`, estado: 'borrador', abre: null, cierra: null,
  destino: 'Toda la empresa', corte: 'departamento', ...o,
})

const RONDAS = [
  r({ id: 'a', nombre: 'Clima de octubre', estado: 'abierta', abre: '2026-10-01', cierra: '2026-10-31', destino: 'Operaciones' }),
  r({ id: 'b', nombre: 'Clima de septiembre', estado: 'cerrada', abre: '2026-09-01', cierra: '2026-09-15', corte: 'sede' }),
  r({ id: 'c', nombre: 'Encuesta de ÉXITO', estado: 'borrador', destino: 'Sede TGU', corte: 'sede' }),
  r({ id: 'd', nombre: 'Clima vencido', estado: 'abierta', abre: '2026-10-01', cierra: '2026-10-10', destino: 'Operaciones' }),
]
const ids = (fs: { id: string }[]) => fs.map(f => f.id)

describe('estadoVisible', () => {
  it('una abierta cuyo cierre ya pasó es "terminada"; el día del cierre todavía es "abierta"', () => {
    expect(estadoVisible(RONDAS[3]!, HOY)).toBe('terminada')
    expect(estadoVisible({ ...RONDAS[3]!, cierra: HOY }, HOY)).toBe('abierta')
    expect(estadoVisible(RONDAS[1]!, HOY)).toBe('cerrada')
    expect(estadoVisible(RONDAS[2]!, HOY)).toBe('borrador')
  })

  it('cada estado tiene su texto y un color propio: cerrada verde, abierta azul, borrador gris', () => {
    expect(ESTADO_RONDA_META.cerrada.label).toBe('Cerrada')
    expect(ESTADO_RONDA_META.cerrada.bg).toContain('success')
    expect(ESTADO_RONDA_META.abierta.bg).toContain('info')
    expect(ESTADO_RONDA_META.borrador.bg).toContain('ink')
    expect(ESTADO_RONDA_META.terminada.label).toBe('Terminada')
    const fondos = Object.values(ESTADO_RONDA_META).map(m => m.bg)
    expect(new Set(fondos).size).toBe(fondos.length)
  })
})

describe('filtrarRondas', () => {
  it('sin filtros devuelve todas, en su orden', () => {
    expect(ids(filtrarRondas(RONDAS, SIN_FILTROS, HOY))).toEqual(['a', 'b', 'c', 'd'])
    expect(hayFiltros(SIN_FILTROS)).toBe(false)
  })

  it('filtra por estado visible: "abierta" no incluye la terminada por fecha', () => {
    expect(ids(filtrarRondas(RONDAS, { ...SIN_FILTROS, estado: 'abierta' }, HOY))).toEqual(['a'])
    expect(ids(filtrarRondas(RONDAS, { ...SIN_FILTROS, estado: 'terminada' }, HOY))).toEqual(['d'])
  })

  it('filtra por destino y por corte', () => {
    expect(ids(filtrarRondas(RONDAS, { ...SIN_FILTROS, destino: 'Operaciones' }, HOY))).toEqual(['a', 'd'])
    expect(ids(filtrarRondas(RONDAS, { ...SIN_FILTROS, corte: 'sede' }, HOY))).toEqual(['b', 'c'])
  })

  it('el texto busca en el nombre sin distinguir mayúsculas ni tildes, y los espacios de los bordes no cuentan', () => {
    expect(ids(filtrarRondas(RONDAS, { ...SIN_FILTROS, texto: '  exito ' }, HOY))).toEqual(['c'])
    expect(ids(filtrarRondas(RONDAS, { ...SIN_FILTROS, texto: 'CLIMA' }, HOY))).toEqual(['a', 'b', 'd'])
    expect(hayFiltros({ ...SIN_FILTROS, texto: '   ' })).toBe(false)
  })

  it('los filtros se combinan con Y', () => {
    const f = { ...SIN_FILTROS, destino: 'Operaciones', estado: 'terminada' as const, texto: 'clima' }
    expect(ids(filtrarRondas(RONDAS, f, HOY))).toEqual(['d'])
    expect(hayFiltros(f)).toBe(true)
    expect(ids(filtrarRondas(RONDAS, { ...f, corte: 'sede' }, HOY))).toEqual([])
  })
})

describe('opcionesDeFiltro', () => {
  it('ofrece solo lo que existe en los datos, en orden fijo de estados y destinos alfabéticos sin repetir', () => {
    const o = opcionesDeFiltro(RONDAS.slice(0, 2), HOY, SIN_FILTROS)
    expect(o.estados).toEqual(['abierta', 'cerrada'])
    expect(o.destinos).toEqual(['Operaciones', 'Toda la empresa'])
    expect(o.cortes).toEqual(['departamento', 'sede'])
    const todas = opcionesDeFiltro(RONDAS, HOY, SIN_FILTROS)
    expect(todas.estados).toEqual(['borrador', 'abierta', 'terminada', 'cerrada'])
    expect(todas.destinos).toEqual(['Operaciones', 'Sede TGU', 'Toda la empresa'])
  })

  it('conserva la opción elegida aunque ya no quede ninguna fila con ella', () => {
    const o = opcionesDeFiltro([RONDAS[0]!], HOY, { ...SIN_FILTROS, estado: 'borrador', destino: 'Sede TGU', corte: 'sede' })
    expect(o.estados).toEqual(['borrador', 'abierta'])
    expect(o.destinos).toEqual(['Operaciones', 'Sede TGU'])
    expect(o.cortes).toEqual(['departamento', 'sede'])
  })
})

describe('"Ver más"', () => {
  const filas = Array.from({ length: 45 }, (_, i) => i)

  it('muestra de a 20 y dice cuántas quedan', () => {
    expect(TAMANO_PAGINA).toBe(20)
    expect(primeras(filas, 20)).toEqual({ visibles: filas.slice(0, 20), restantes: 25 })
    expect(primeras(filas.slice(0, 7), 20)).toEqual({ visibles: filas.slice(0, 7), restantes: 0 })
  })

  it('cada clic suma 20, sin pasarse del total ni bajar de una página', () => {
    expect(verMas(20, 45)).toBe(40)
    expect(verMas(40, 45)).toBe(45)
    expect(verMas(45, 45)).toBe(45)
    expect(verMas(20, 5)).toBe(20)
    expect(primeras(filas, verMas(40, 45)).restantes).toBe(0)
  })
})

describe('rangoAbreviado', () => {
  it('mismo mes y año: solo el día al principio', () => {
    expect(rangoAbreviado('2026-10-23', '2026-10-31')).toBe('23–31 oct 2026')
  })

  it('mismo día: una sola fecha', () => {
    expect(rangoAbreviado('2026-10-05', '2026-10-05')).toBe('5 oct 2026')
  })

  it('distinto mes, mismo año: el año una vez', () => {
    expect(rangoAbreviado('2026-10-23', '2026-11-05')).toBe('23 oct – 5 nov 2026')
  })

  it('distinto año: cada fecha completa', () => {
    expect(rangoAbreviado('2026-12-20', '2027-01-10')).toBe('20 dic 2026 – 10 ene 2027')
  })

  it('sin fechas, o con una sola', () => {
    expect(rangoAbreviado(null, null)).toBe('Sin fechas')
    expect(rangoAbreviado('2026-09-01', null)).toBe('Desde 1 sep 2026')
    expect(rangoAbreviado(null, '2026-02-28')).toBe('Hasta 28 feb 2026')
  })

  it('una fecha mal formada no se inventa: se muestra como raya', () => {
    expect(rangoAbreviado('2026-13-01', '2026-10-31')).toBe('— – 31 oct 2026')
  })
})
