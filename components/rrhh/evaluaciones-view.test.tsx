// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/lib/rrhh/desempeno-actions', () => ({
  crearEvaluacion: vi.fn(), eliminarEvaluacion: vi.fn(), enviarEvaluacion: vi.fn(),
  firmarEvaluacion: vi.fn(), guardarRespuesta: vi.fn(),
}))

import { EvaluacionesView } from './evaluaciones-view'

const comp = { id: 'c1', nombre: 'Puntualidad', peso: 1 }
const base = {
  periodo: '2026-S1', evaluador_email: 'jefe@mpl.hn', firmada_el: null,
  global: { ok: false, motivo: 'sin_respuestas' },
  progreso: { respondidas: 0, total: 1, faltan: [] },
  respuestas: [], catalogo: [comp],
  plan_accion: '', comentario_evaluador: '', comentario_colaborador: '',
  autoevaluacion_enviada_el: null,
}

function props(soloLectura: boolean, extra: Record<string, unknown> = {}) {
  return {
    evaluaciones: [
      { ...base, id: 'v1', colaborador: 'Ana Pérez', colaborador_email: 'ana@mpl.hn', estado: 'borrador' },
      { ...base, id: 'v2', colaborador: 'Beto Ruiz', colaborador_email: 'yo@mpl.hn', estado: 'enviada' },
      {
        ...base, id: 'v3', colaborador: 'Cris Soto', colaborador_email: 'cris@mpl.hn', estado: 'firmada',
        firmada_el: '2026-03-04T10:00:00Z', global: { ok: true, valor: 4 },
        progreso: { respondidas: 1, total: 1, faltan: [] },
        respuestas: [
          { id: 'r1', competencia_nombre: 'Puntualidad', calificacion: 4, origen: 'evaluador' },
          { id: 'r2', competencia_nombre: 'Puntualidad', calificacion: 2, origen: 'colaborador' },
        ],
      },
    ],
    colaboradores: [], miEmail: 'yo@mpl.hn', politicaAuto: { activa: false, visibleAntes: false },
    puedeCrear: true, puedeBorrar: true, soloLectura, ...extra,
  } as unknown as Parameters<typeof EvaluacionesView>[0]
}

function abrir(n: RegExp) {
  fireEvent.click(screen.getByRole('button', { name: n }))
}

// La etiqueta también aparece en el panorama «En qué van»; estas pruebas cuentan solo las de las filas.
const enFilas = (els: HTMLElement[]) => els.filter(el => el.closest('button'))

const TODAS = [/Ana Pérez/, /Beto Ruiz/, /Cris Soto/]

describe('EvaluacionesView vacía y comparación velada', () => {
  it('sin evaluaciones, en solo lectura no dice que se crean ni que el colaborador firma', () => {
    render(<EvaluacionesView {...props(true, { evaluaciones: [] })} />)
    expect(screen.getByText('Sin evaluaciones anteriores.')).toBeTruthy()
    expect(screen.queryByText(/Se crea una por persona/)).toBeNull()
  })

  it('sin evaluaciones y sin solo lectura conserva el texto de siempre', () => {
    render(<EvaluacionesView {...props(false, { evaluaciones: [] })} />)
    expect(screen.getByText('No hay evaluaciones.')).toBeTruthy()
    expect(screen.getByText(/Se crea una por persona y período/)).toBeTruthy()
  })

  it('con la autoevaluación velada, en solo lectura no promete verla al enviar la tuya', () => {
    const conAuto = { autoevaluacion_enviada_el: '2026-01-01T00:00:00Z' }
    const ev = (extra: Record<string, unknown>) => ({
      evaluaciones: [{ ...props(true).evaluaciones[0], ...conAuto }], ...extra,
    })
    render(<EvaluacionesView {...props(true, { ...ev({}), politicaAuto: { activa: true, visibleAntes: false } })} />)
    abrir(/Ana Pérez/)
    expect(screen.queryByText(/cuando envíes la tuya/)).toBeNull()
    expect(screen.getByText(/no se completó en el flujo anterior/)).toBeTruthy()
  })

  it('con la autoevaluación velada y sin solo lectura conserva «cuando envíes la tuya»', () => {
    const conAuto = { autoevaluacion_enviada_el: '2026-01-01T00:00:00Z' }
    render(<EvaluacionesView {...props(false, {
      evaluaciones: [{ ...props(false).evaluaciones[0], ...conAuto }],
      politicaAuto: { activa: true, visibleAntes: false },
    })} />)
    abrir(/Ana Pérez/)
    expect(screen.getByText(/cuando envíes la tuya/)).toBeTruthy()
  })
})

describe('EvaluacionesView en solo lectura', () => {
  it('con soloLectura no hay botones de crear, calificar, enviar, borrar ni firmar', () => {
    render(<EvaluacionesView {...props(true)} />)
    expect(screen.queryByRole('button', { name: /Nueva evaluación/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Crear borrador/ })).toBeNull()
    for (const n of TODAS) {
      abrir(n)
      // La escala se ve (es lectura) pero ningún número se puede pulsar.
      screen.getAllByRole('button', { name: /Puntualidad: \d/ })
        .forEach(b => expect((b as HTMLButtonElement).disabled).toBe(true))
      expect(screen.queryByRole('button', { name: /Enviar al colaborador/ })).toBeNull()
      expect(screen.queryByRole('button', { name: /Borrar borrador/ })).toBeNull()
      expect(screen.queryByRole('button', { name: /Firmar mi evaluación/ })).toBeNull()
    }
  })

  it('con soloLectura una evaluación sin completar muestra su etiqueta y una firmada conserva su fecha y su comparación', () => {
    render(<EvaluacionesView {...props(true, { politicaAuto: { activa: true, visibleAntes: true } })} />)
    expect(enFilas(screen.getAllByText('Sin completar (flujo anterior)'))).toHaveLength(2)
    expect(screen.getByText(/firmada 2026-03-04/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Cris Soto/ }))
    expect(screen.getByText('Jefatura')).toBeTruthy()
    expect(screen.getByText('La persona')).toBeTruthy()
  })

  it('con soloLectura una evaluación enviada muestra solo «Sin completar (flujo anterior)», sin el chip de pendiente de firma', () => {
    render(<EvaluacionesView {...props(true)} />)
    // La fila de Beto (enviada): su botón no lleva el chip, solo la etiqueta de sin completar.
    const fila = screen.getByRole('button', { name: /Beto Ruiz/ })
    expect(fila.textContent).toContain('Sin completar (flujo anterior)')
    expect(fila.textContent).not.toMatch(/pendiente de firma/i)
    expect(enFilas(screen.getAllByText('Sin completar (flujo anterior)'))).toHaveLength(2)
  })

  it('con soloLectura el panorama «En qué van» dice «Sin completar (flujo anterior)» y no «pendiente de firma»', () => {
    render(<EvaluacionesView {...props(true)} />)
    const panorama = screen.getByText('En qué van').closest('section') as HTMLElement
    expect(panorama.textContent).toContain('Sin completar (flujo anterior)')
    expect(panorama.textContent).not.toMatch(/pendiente de firma/i)
  })

  it('sin soloLectura el panorama conserva «Enviada — pendiente de firma»', () => {
    render(<EvaluacionesView {...props(false)} />)
    const panorama = screen.getByText('En qué van').closest('section') as HTMLElement
    expect(panorama.textContent).toContain('Enviada — pendiente de firma')
    expect(panorama.textContent).not.toContain('Sin completar (flujo anterior)')
  })

  it('sin soloLectura una evaluación enviada conserva su chip de pendiente de firma', () => {
    render(<EvaluacionesView {...props(false)} />)
    expect(screen.getAllByText('Enviada — pendiente de firma').length).toBeGreaterThan(0)
  })

  it('sin soloLectura la vista se comporta como antes', () => {
    render(<EvaluacionesView {...props(false)} />)
    expect(screen.getByRole('button', { name: /Nueva evaluación/ })).toBeTruthy()
    abrir(/Ana Pérez/)
    expect(screen.getByRole('button', { name: /Enviar al colaborador/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Borrar borrador/ })).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Puntualidad: 3' }) as HTMLButtonElement).disabled).toBe(false)
    abrir(/Beto Ruiz/)
    expect(screen.getByRole('button', { name: /Firmar mi evaluación/ })).toBeTruthy()
    expect(screen.queryByText('Sin completar (flujo anterior)')).toBeNull()
  })
})
