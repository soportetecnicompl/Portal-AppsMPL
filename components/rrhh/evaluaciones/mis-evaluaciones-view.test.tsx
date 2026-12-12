// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AsignacionMia, MisEvaluaciones, RecibidaResumen } from '@/lib/rrhh/evaluaciones/mis-evaluaciones-server'
import { MisEvaluacionesView } from './mis-evaluaciones-view'

const asig = (id: string, tipo: AsignacionMia['tipo'], estado: AsignacionMia['estado'], nombre: string, respondidas = 0, total = 4): AsignacionMia => ({
  id, tipo, estado, enviadaEl: estado === 'enviada' ? '2026-12-01T10:00:00Z' : null,
  evaluado: { id: `p-${id}`, nombre, puesto: `Puesto de ${nombre}` }, total, respondidas,
})

const ABIERTO = { id: 'c1', nombre: 'Ciclo 2026', cierre: '2026-12-31', abierto: true }
const YO = { id: 'yo', nombre: 'Ana Maria Lopez' }

const ASIGNACIONES: AsignacionMia[] = [
  asig('a1', 'auto', 'pendiente', 'Ana Maria Lopez'),
  asig('a2', 'lider', 'en_curso', 'Luis Jefe', 2),
  asig('e1', 'equipo', 'pendiente', 'Berta Equipo'),
  asig('e2', 'equipo', 'enviada', 'Carlos Equipo', 4),
  asig('e3', 'equipo', 'enviada', 'Diana Equipo', 4),
]

const datos = (o: Partial<MisEvaluaciones> = {}): MisEvaluaciones => ({
  ciclo: ABIERTO, yo: YO, asignaciones: ASIGNACIONES, recibidas: [], liderazgo: [], ...o,
})
const tarjeta = (nombre: string) => screen.getByRole('listitem', { name: nombre })

describe('MisEvaluacionesView', () => {
  it('saluda con el primer nombre y resume lo pendiente', () => {
    render(<MisEvaluacionesView datos={datos()} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Hola, Ana')
    expect(screen.getByText('Tienes 3 evaluaciones pendientes')).toBeInTheDocument()
  })

  it('en singular y en cero', () => {
    const { unmount } = render(<MisEvaluacionesView datos={datos({ asignaciones: [asig('a1', 'auto', 'en_curso', 'Ana', 1)] })} />)
    expect(screen.getByText('Tienes 1 evaluación pendiente')).toBeInTheDocument()
    unmount()
    render(<MisEvaluacionesView datos={datos({ asignaciones: [asig('a1', 'auto', 'enviada', 'Ana', 4)] })} />)
    expect(screen.getByText('No tienes evaluaciones pendientes')).toBeInTheDocument()
  })

  it('las pills van en singular con una sola', () => {
    render(<MisEvaluacionesView datos={datos({ asignaciones: [asig('a1', 'auto', 'enviada', 'Ana', 4), asig('a2', 'lider', 'pendiente', 'Luis Jefe')] })} />)
    expect(screen.getByText('1 completada')).toBeInTheDocument()
    expect(screen.getByText('1 pendiente')).toBeInTheDocument()
  })

  it('las pills y el anillo reflejan completadas y pendientes', () => {
    render(<MisEvaluacionesView datos={datos()} />)
    expect(screen.getByText('2 completadas')).toBeInTheDocument()
    expect(screen.getByText('3 pendientes')).toBeInTheDocument()
    const anillo = screen.getByRole('img', { name: '2 de 5 evaluaciones completadas, 40 por ciento' })
    expect(anillo).toBeInTheDocument()
    expect(screen.getByText('40%')).toBeInTheDocument()
    expect(screen.getByText('2 de 5')).toBeInTheDocument()
  })

  it('muestra las tres secciones con subtítulo y las tarjetas con su botón según el estado', () => {
    render(<MisEvaluacionesView datos={datos()} />)
    for (const t of ['Tu autoevaluación', 'Evalúa a tu líder', 'Evalúa a tu equipo']) {
      expect(screen.getByRole('heading', { name: t })).toBeInTheDocument()
    }
    expect(within(tarjeta('Ana Maria Lopez')).getByRole('link', { name: /Empezar/ })).toBeInTheDocument()
    expect(within(tarjeta('Luis Jefe')).getByRole('link', { name: /Continuar/ })).toBeInTheDocument()
    expect(within(tarjeta('Berta Equipo')).getByRole('link', { name: /Empezar/ })).toBeInTheDocument()
    expect(within(tarjeta('Luis Jefe')).getByText('Puesto de Luis Jefe')).toBeInTheDocument()
    expect(within(tarjeta('Luis Jefe')).getByRole('img', { name: '2 de 4 preguntas respondidas' })).toBeInTheDocument()
    expect(within(tarjeta('Luis Jefe')).getByText('LJ')).toBeInTheDocument()
  })

  it('las enviadas van abajo en «Completadas» con «Ver mis respuestas»', () => {
    render(<MisEvaluacionesView datos={datos()} />)
    const completadas = screen.getByRole('region', { name: 'Completadas' })
    expect(within(completadas).getByText('Carlos Equipo')).toBeInTheDocument()
    expect(within(completadas).getByText('Diana Equipo')).toBeInTheDocument()
    expect(within(completadas).getAllByRole('link', { name: /Ver mis respuestas/ })).toHaveLength(2)
    expect(within(completadas).queryByText('Berta Equipo')).not.toBeInTheDocument()
  })

  it('cada enlace apunta a su asignación', () => {
    render(<MisEvaluacionesView datos={datos()} />)
    expect(within(tarjeta('Luis Jefe')).getByRole('link')).toHaveAttribute('href', '/portales/rrhh/mis-evaluaciones/a2')
    expect(within(tarjeta('Carlos Equipo')).getByRole('link')).toHaveAttribute('href', '/portales/rrhh/mis-evaluaciones/e2')
  })

  it('los filtros son botones con aria-pressed y cuentan las asignaciones de cada tipo', () => {
    render(<MisEvaluacionesView datos={datos()} />)
    const todas = screen.getByRole('button', { name: /^Todas/ })
    expect(todas).toHaveAttribute('aria-pressed', 'true')
    expect(todas).toHaveTextContent('5')
    expect(screen.getByRole('button', { name: /^Mi autoevaluación/ })).toHaveTextContent('1')
    expect(screen.getByRole('button', { name: /^Mi equipo/ })).toHaveTextContent('3')
    expect(screen.getByRole('button', { name: /^Mi líder/ })).toHaveTextContent('1')
  })

  it('elegir un filtro deja solo las secciones de ese tipo y marca el botón', async () => {
    const u = userEvent.setup()
    render(<MisEvaluacionesView datos={datos()} />)
    await u.click(screen.getByRole('button', { name: /^Mi equipo/ }))
    expect(screen.getByRole('button', { name: /^Mi equipo/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /^Todas/ })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('heading', { name: 'Evalúa a tu equipo' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Tu autoevaluación' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Evalúa a tu líder' })).not.toBeInTheDocument()
    expect(screen.queryByText('Luis Jefe')).not.toBeInTheDocument()
    // Las completadas también se filtran.
    expect(within(screen.getByRole('region', { name: 'Completadas' })).getByText('Carlos Equipo')).toBeInTheDocument()

    await u.click(screen.getByRole('button', { name: /^Mi líder/ }))
    expect(screen.getByText('Luis Jefe')).toBeInTheDocument()
    expect(screen.queryByText('Berta Equipo')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Completadas' })).not.toBeInTheDocument()

    // El resumen global no cambia con el filtro.
    expect(screen.getByText('2 completadas')).toBeInTheDocument()
  })

  it('ciclo cerrado: avisa que ya cerró y solo ofrece «Ver mis respuestas»', () => {
    render(<MisEvaluacionesView datos={datos({ ciclo: { ...ABIERTO, abierto: false } })} />)
    expect(screen.getByText('El ciclo ya cerró')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Empezar/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Continuar/ })).not.toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /Ver mis respuestas/ })).toHaveLength(5)
  })

  it('sin ciclo: estado vacío', () => {
    render(<MisEvaluacionesView datos={datos({ ciclo: null, asignaciones: [] })} />)
    expect(screen.getByText('No hay una evaluación abierta por ahora.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Todas/ })).not.toBeInTheDocument()
  })

  it('ciclo abierto sin asignaciones: lo dice sin mostrar un anillo en cero', () => {
    render(<MisEvaluacionesView datos={datos({ asignaciones: [] })} />)
    expect(screen.getByText('No tienes evaluaciones asignadas en este ciclo.')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: /completadas/ })).not.toBeInTheDocument()
  })

  describe('evaluación de tu líder sobre ti', () => {
    const rec = (id: string, o: Partial<RecibidaResumen> = {}): RecibidaResumen => ({
      id, cicloNombre: 'Ciclo 2026', lider: { id: 'l1', nombre: 'Marta Líder' },
      enviadaEl: '2026-12-05T18:00:00Z', firmada: false, esLaMasReciente: true, ...o,
    })

    it('muestra la sección con «Ver y firmar» para la más reciente sin firmar, enlazada a la ruta nueva', () => {
      render(<MisEvaluacionesView datos={datos({ recibidas: [rec('r1')] })} />)
      expect(screen.getByRole('heading', { name: 'Evaluación de tu líder sobre ti' })).toBeInTheDocument()
      const t = screen.getByRole('listitem', { name: 'Evaluación de Marta Líder' })
      expect(within(t).getByText('Marta Líder')).toBeInTheDocument()
      expect(within(t).getByText(/5 de diciembre de 2026/)).toBeInTheDocument()
      expect(within(t).getByRole('link', { name: /Ver y firmar/ })).toHaveAttribute('href', '/portales/rrhh/mis-evaluaciones/recibida/r1')
    })

    it('«Ver» para las firmadas o las que ya no son la más reciente', () => {
      render(<MisEvaluacionesView datos={datos({ recibidas: [
        rec('r1', { firmada: true }),
        rec('r2', { esLaMasReciente: false, lider: { id: 'l2', nombre: 'Pedro Antes' }, cicloNombre: 'Ciclo 2025' }),
      ] })} />)
      const a = screen.getByRole('listitem', { name: 'Evaluación de Marta Líder' })
      expect(within(a).getByRole('link', { name: /^Ver\b/ })).toHaveAttribute('href', '/portales/rrhh/mis-evaluaciones/recibida/r1')
      expect(within(a).getByText('Firmada')).toBeInTheDocument()
      const b = screen.getByRole('listitem', { name: 'Evaluación de Pedro Antes' })
      expect(within(b).getByText('Ciclo 2025')).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: /Ver y firmar/ })).not.toBeInTheDocument()
    })

    it('sin recibidas no muestra la sección', () => {
      render(<MisEvaluacionesView datos={datos({ recibidas: [] })} />)
      expect(screen.queryByRole('heading', { name: 'Evaluación de tu líder sobre ti' })).not.toBeInTheDocument()
    })
  })

  describe('lo que tu equipo opina de tu liderazgo', () => {
    const TITULO = 'Lo que tu equipo opina de tu liderazgo'

    it('la lista muestra la sección y el enlace correcto, y no la muestra sin liderazgo', () => {
      const { unmount } = render(<MisEvaluacionesView datos={datos({ liderazgo: [
        { cicloId: 'c9', cicloNombre: 'Ciclo 2025' },
        { cicloId: 'c8', cicloNombre: 'Ciclo 2024' },
      ] })} />)
      const seccion = screen.getByRole('region', { name: TITULO })
      const t = within(seccion).getByRole('listitem', { name: 'Ciclo 2025' })
      expect(within(t).getByText('Ciclo 2025')).toBeInTheDocument()
      expect(within(t).getByRole('link', { name: /Ver resultados/ }))
        .toHaveAttribute('href', '/portales/rrhh/mis-evaluaciones/liderazgo/c9')
      expect(within(seccion).getByRole('listitem', { name: 'Ciclo 2024' })).toBeInTheDocument()
      expect(within(seccion).getAllByRole('link', { name: /Ver resultados/ })).toHaveLength(2)
      // Lo ya probado sigue igual.
      expect(screen.getByText('Tienes 3 evaluaciones pendientes')).toBeInTheDocument()
      expect(screen.getByRole('region', { name: 'Completadas' })).toBeInTheDocument()
      unmount()

      render(<MisEvaluacionesView datos={datos()} />)
      expect(screen.queryByRole('heading', { name: TITULO })).not.toBeInTheDocument()
      expect(screen.queryByRole('link', { name: /Ver resultados/ })).not.toBeInTheDocument()
    })

    it('también aparece sin ciclo vigente', () => {
      render(<MisEvaluacionesView datos={datos({ ciclo: null, asignaciones: [], liderazgo: [{ cicloId: 'c9', cicloNombre: 'Ciclo 2025' }] })} />)
      expect(screen.getByRole('link', { name: /Ver resultados/ })).toHaveAttribute('href', '/portales/rrhh/mis-evaluaciones/liderazgo/c9')
    })
  })

  it('no revela cuántas evaluaciones al líder han enviado otras personas: la vista solo recibe las propias', () => {
    const src = readFileSync('components/rrhh/evaluaciones/mis-evaluaciones-view.tsx', 'utf8')
    expect(src).not.toMatch(/evaluador_id|evaluadorId/)
    expect(src).not.toMatch(/import (?!type)[^\n]*mis-evaluaciones-server/)
  })
})
