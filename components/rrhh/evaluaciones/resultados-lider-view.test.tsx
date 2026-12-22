// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { render, screen, within } from '@testing-library/react'
import type { ResultadosVista } from '@/lib/rrhh/evaluaciones/resultados-server'
import type { ResultadoPregunta } from '@/lib/rrhh/evaluaciones/resultados-lider'
import { AVISO_POCAS_RESPUESTAS } from '@/lib/rrhh/evaluaciones/resultados-lider'
import { ResultadosLiderView } from './resultados-lider-view'

const CICLO = { id: 'c1', nombre: 'Ciclo 2026', estado: 'cerrado' as const }
const LIDER = { id: 'l1', nombre: 'Luis Jefe' }

const pregunta = (o: Partial<ResultadoPregunta>): ResultadoPregunta => ({
  preguntaId: 'q1', seccion: 'Liderazgo', texto: 'Pregunta uno', tipo: 'niveles',
  niveles: ['Rara vez', 'A veces', 'Siempre'], promedio: 2.4, respondieron: 5,
  distribucion: [
    { valor: 1, etiqueta: 'Rara vez', cantidad: 1 },
    { valor: 2, etiqueta: 'A veces', cantidad: 2 },
    { valor: 3, etiqueta: 'Siempre', cantidad: 2 },
  ],
  comentarios: [], comentariosOcultos: 0, ...o,
})

const conResultados: ResultadosVista = {
  ciclo: CICLO, lider: LIDER,
  resultado: {
    suficiente: true, respondieron: 5,
    secciones: [
      {
        seccion: 'Liderazgo', promedio: 2.4,
        preguntas: [
          pregunta({}),
          pregunta({ preguntaId: 'q2', texto: 'Pregunta dos', promedio: null, respondieron: null, distribucion: null }),
        ],
      },
      {
        seccion: 'Comunicación', promedio: null,
        preguntas: [pregunta({
          preguntaId: 'q3', seccion: 'Comunicación', texto: 'Qué mejorarías', tipo: 'texto', niveles: [],
          promedio: null, respondieron: null, distribucion: null, comentarios: ['Escucha poco', 'Muy claro'],
        })],
      },
    ],
  },
}

describe('ResultadosLiderView', () => {
  it('muestra solo el aviso cuando no hay resultados suficientes y no pinta ningún número', () => {
    const { container } = render(<ResultadosLiderView datos={{
      ciclo: CICLO, lider: LIDER, resultado: { suficiente: false, mensaje: AVISO_POCAS_RESPUESTAS },
    }} />)
    expect(screen.getByText(AVISO_POCAS_RESPUESTAS)).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Luis Jefe')
    expect(screen.getByText(/Ciclo 2026/)).toBeTruthy()
    expect(container.textContent).not.toMatch(/respondieron|Nivel|Comentarios|Promedio/)
    const sinTitulo = container.textContent!.replace('Ciclo 2026', '')
    expect(sinTitulo).not.toMatch(/\d/)
  })

  it('muestra el aviso de ciclo no cerrado', () => {
    render(<ResultadosLiderView datos={{
      ciclo: { ...CICLO, estado: 'abierto' }, lider: LIDER,
      resultado: { disponible: false, mensaje: 'Los resultados se publican cuando el ciclo se cierra' },
    }} />)
    expect(screen.getByText('Los resultados se publican cuando el ciclo se cierra')).toBeTruthy()
    expect(screen.queryByText(/respondieron/)).toBeNull()
  })

  it('con resultados muestra personas, promedios por sección y por pregunta, distribución accesible y comentarios con la nota de orden aleatorio', () => {
    render(<ResultadosLiderView datos={conResultados} />)
    expect(screen.getByText('5 personas respondieron')).toBeTruthy()

    const seccion = screen.getByRole('region', { name: 'Liderazgo' })
    expect(within(seccion).getByText('Promedio de la sección: 2.4')).toBeTruthy()

    const tarjeta = screen.getByRole('article', { name: 'Pregunta uno' })
    expect(within(tarjeta).getByText('Promedio: 2.4')).toBeTruthy()
    expect(within(tarjeta).getByText('Nivel Rara vez: 1')).toBeTruthy()
    expect(within(tarjeta).getByText('Nivel A veces: 2')).toBeTruthy()
    expect(within(tarjeta).getByText('Nivel Siempre: 2')).toBeTruthy()

    expect(screen.getByRole('heading', { name: 'Comentarios' })).toBeTruthy()
    expect(screen.getByText('Se muestran sin nombre y en orden aleatorio')).toBeTruthy()
    expect(screen.getByText('Escucha poco')).toBeTruthy()
    expect(screen.getByText('Muy claro')).toBeTruthy()
  })

  it('una pregunta sin promedio dice Sin datos suficientes', () => {
    render(<ResultadosLiderView datos={conResultados} />)
    const tarjeta = screen.getByRole('article', { name: 'Pregunta dos' })
    expect(within(tarjeta).getByText('Sin datos suficientes')).toBeTruthy()
    expect(within(tarjeta).queryByText(/Nivel/)).toBeNull()
  })

  it('una sección solo de preguntas de texto no muestra la línea de promedio; una numérica sin promedio sí', () => {
    render(<ResultadosLiderView datos={conResultados} />)
    const texto = screen.getByRole('region', { name: 'Comunicación' })
    expect(within(texto).queryByText(/Promedio de la sección/)).toBeNull()
    const numerica = screen.getByRole('region', { name: 'Liderazgo' })
    expect(within(numerica).getByText('Promedio de la sección: 2.4')).toBeTruthy()
  })

  it('una sección con preguntas numéricas y promedio null dice sin datos suficientes', () => {
    render(<ResultadosLiderView datos={{
      ciclo: CICLO, lider: LIDER,
      resultado: {
        suficiente: true, respondieron: 5,
        secciones: [{
          seccion: 'Liderazgo', promedio: null,
          preguntas: [pregunta({ promedio: null, respondieron: null, distribucion: null })],
        }],
      },
    }} />)
    expect(screen.getByText('Promedio de la sección: sin datos suficientes')).toBeTruthy()
  })

  it('la vista solo hace import type de módulos de servidor', () => {
    const src = readFileSync('components/rrhh/evaluaciones/resultados-lider-view.tsx', 'utf8')
    expect(src).not.toMatch(/import (?!type)[^\n]*resultados-server/)
    expect(src).not.toMatch(/import (?!type)[^\n]*-server['"]/)
    expect(src).not.toMatch(/import ['"]server-only['"]/)
  })
})
