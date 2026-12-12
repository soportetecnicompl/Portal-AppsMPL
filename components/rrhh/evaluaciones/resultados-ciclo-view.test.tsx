// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { render, screen, within } from '@testing-library/react'
import type { LideresDelCiclo } from '@/lib/rrhh/evaluaciones/resultados-server'
import { ResultadosCicloView } from './resultados-ciclo-view'

const RUTA = '/portales/rrhh/evaluaciones/c1/resultados'
const CICLO = { id: 'c1', nombre: 'Ciclo 2026', estado: 'cerrado' as const }

describe('ResultadosCicloView', () => {
  it('la lista de líderes marca Con resultados y solo enlaza esos, sin mostrar cuántas respuestas hay', () => {
    const datos: LideresDelCiclo = {
      ciclo: CICLO,
      lideres: [
        { id: 'l1', nombre: 'Ana Gómez', conResultados: true },
        { id: 'l2', nombre: 'Beto Ruiz', conResultados: false },
        { id: 'l3', nombre: '', conResultados: true },
      ],
    }
    const { container } = render(<ResultadosCicloView datos={datos} rutaBase={RUTA} />)
    expect(screen.getByRole('heading', { level: 1 })).toBeTruthy()
    expect(screen.getByText('Ciclo 2026')).toBeTruthy()

    const ana = screen.getByText('Ana Gómez').closest('li')!
    expect(within(ana).getByText('Con resultados')).toBeTruthy()
    expect(within(ana).getByRole('link', { name: /Ver/ }).getAttribute('href')).toBe(`${RUTA}/l1`)

    const beto = screen.getByText('Beto Ruiz').closest('li')!
    expect(within(beto).getByText('Sin suficientes respuestas')).toBeTruthy()
    expect(within(beto).queryByRole('link')).toBeNull()

    // R1: sin nombre en el padrón, nunca enlace.
    const sin = screen.getByText('Sin nombre en el padrón').closest('li')!
    expect(within(sin).queryByRole('link')).toBeNull()

    expect(screen.getAllByRole('link', { name: /Ver/ })).toHaveLength(1)
    expect(container.textContent!.replace('Ciclo 2026', '')).not.toMatch(/\d/)
  })

  it('con lideres vacío dice que los resultados se publican al cerrar el ciclo', () => {
    render(<ResultadosCicloView datos={{ ciclo: { ...CICLO, estado: 'abierto' }, lideres: [] }} rutaBase={RUTA} />)
    expect(screen.getByText('Los resultados se publican cuando el ciclo se cierra')).toBeTruthy()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('con lideres vacío y el ciclo cerrado dice que nadie evaluó a un líder', () => {
    render(<ResultadosCicloView datos={{ ciclo: CICLO, lideres: [] }} rutaBase={RUTA} />)
    expect(screen.getByText('Nadie evaluó a un líder en este ciclo')).toBeTruthy()
    expect(screen.queryByText('Los resultados se publican cuando el ciclo se cierra')).toBeNull()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('la vista solo hace import type de módulos de servidor', () => {
    const src = readFileSync('components/rrhh/evaluaciones/resultados-ciclo-view.tsx', 'utf8')
    expect(src).not.toMatch(/import (?!type)[^\n]*-server['"]/)
    expect(src).not.toMatch(/import ['"]server-only['"]/)
  })
})
