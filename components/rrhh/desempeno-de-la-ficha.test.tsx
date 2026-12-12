// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { DesempenoDeLaFicha } from './desempeno-de-la-ficha'

const historial = {
  ventanaMeses: 12,
  enVentana: { total: 0 }, historico: { total: 0 },
} as unknown as Parameters<typeof DesempenoDeLaFicha>[0]['historial']

describe('DesempenoDeLaFicha — evaluación enviada', () => {
  const enviada = {
    id: 'e2', periodo: '2026-S1', estado: 'enviada', firmada_el: null,
    progreso: { respondidas: 3, total: 3, faltan: [] }, global: { ok: true, valor: 4 },
  }
  const ficha = (soloLectura: boolean) => (
    <DesempenoDeLaFicha
      evaluaciones={[enviada] as never} amonestaciones={[]} historial={historial} soloLectura={soloLectura} />
  )

  it('en solo lectura una enviada muestra solo «Sin completar (flujo anterior)», sin «Pendiente de firma»', () => {
    render(ficha(true))
    expect(screen.getByText('Sin completar (flujo anterior)')).toBeTruthy()
    expect(screen.queryByText('Pendiente de firma')).toBeNull()
  })

  it('sin solo lectura una enviada conserva «Pendiente de firma»', () => {
    render(ficha(false))
    expect(screen.getByText('Pendiente de firma')).toBeTruthy()
    expect(screen.queryByText('Sin completar (flujo anterior)')).toBeNull()
  })

  it('sin la prop rige la constante real, en solo lectura', () => {
    render(<DesempenoDeLaFicha evaluaciones={[enviada] as never} amonestaciones={[]} historial={historial} />)
    expect(screen.queryByText('Pendiente de firma')).toBeNull()
  })
})

describe('DesempenoDeLaFicha', () => {
  it('la ficha muestra Evaluaciones anteriores sin el enlace Crear una y conserva Ver todas y las amonestaciones', () => {
    const evaluacion = {
      id: 'e1', periodo: '2025-S2', estado: 'firmada', firmada_el: '2026-01-05T10:00:00Z',
      progreso: { respondidas: 3, total: 3, faltan: [] }, global: { ok: true, valor: 4 },
    }
    const amonestacion = {
      id: 'a1', tipo: 'verbal', fecha: '2026-02-01', motivo: 'Tarde', descargo: 'x',
      dias_suspension: 0, documento_id: null,
    }
    const { rerender } = render(
      <DesempenoDeLaFicha
        evaluaciones={[evaluacion] as never} amonestaciones={[amonestacion] as never} historial={historial} />,
    )
    expect(screen.getByRole('heading', { name: 'Evaluaciones anteriores' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Evaluaciones' })).toBeNull()
    expect(screen.getByText(/firmada 2026-01-05/)).toBeTruthy()
    expect(screen.getAllByRole('link', { name: /Ver todas/ })).toHaveLength(2)
    expect(screen.getByRole('heading', { name: 'Amonestaciones' })).toBeTruthy()

    rerender(<DesempenoDeLaFicha evaluaciones={[]} amonestaciones={[]} historial={historial} />)
    expect(screen.queryByText(/Crear una/)).toBeNull()
    expect(screen.getByText('Sin evaluaciones.')).toBeTruthy()
  })
})

describe('DesempenoDeLaFicha con el flujo anterior activo (soloLectura false)', () => {
  it('restaura el encabezado «Evaluaciones» y el enlace «Crear una» / «Ver todas»', () => {
    const { rerender } = render(
      <DesempenoDeLaFicha evaluaciones={[]} amonestaciones={[]} historial={historial} soloLectura={false} />,
    )
    expect(screen.getByRole('heading', { name: 'Evaluaciones' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Evaluaciones anteriores' })).toBeNull()
    expect(screen.getByRole('link', { name: /Crear una/ })).toBeTruthy()

    const ev = { id: 'e1', periodo: '2025-S2', estado: 'firmada', firmada_el: '2026-01-05T10:00:00Z',
      progreso: { respondidas: 1, total: 1, faltan: [] }, global: { ok: true, valor: 4 } }
    rerender(<DesempenoDeLaFicha evaluaciones={[ev] as never} amonestaciones={[]} historial={historial} soloLectura={false} />)
    expect(screen.getAllByRole('link', { name: /Ver todas/ }).length).toBeGreaterThan(0)
    expect(screen.queryByText(/Crear una/)).toBeNull()
  })
})
