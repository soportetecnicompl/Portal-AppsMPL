// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  SelectorDiaHoras, minutosEntre, type DiaHoras,
} from '@/components/rrhh/permisos/selector-dia-horas'

/** El selector es controlado: este envoltorio hace de formulario. */
function Envoltorio({ maxHoras, onChange }: { maxHoras?: number; onChange?: (v: DiaHoras) => void }) {
  const [valor, setValor] = useState<DiaHoras>({ dia: 'hoy', horaDesde: '', horaHasta: '' })
  return (
    <SelectorDiaHoras
      valor={valor}
      hoy="2026-10-22"
      manana="2026-10-23"
      maxHoras={maxHoras}
      onChange={v => { setValor(v); onChange?.(v) }}
    />
  )
}

describe('minutosEntre', () => {
  it('cuenta los minutos entre dos horas del mismo día', () => {
    expect(minutosEntre('08:30', '11:00')).toBe(150)
  })
  it('un fin igual o anterior al inicio, o una hora vacía, no tiene duración', () => {
    expect(minutosEntre('10:00', '10:00')).toBeNull()
    expect(minutosEntre('10:00', '09:00')).toBeNull()
    expect(minutosEntre('', '09:00')).toBeNull()
    expect(minutosEntre('08:00:30', '09:00')).toBeNull()
  })
})

describe('SelectorDiaHoras', () => {
  it('Hoy y Mañana son botones con su fecha real y marcan cuál está elegido', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<Envoltorio onChange={onChange} />)
    const hoy = screen.getByRole('button', { name: /^Hoy/ })
    const manana = screen.getByRole('button', { name: /^Mañana/ })
    expect(hoy).toHaveTextContent('jue 22 oct')
    expect(manana).toHaveTextContent('vie 23 oct')
    expect(hoy).toHaveAttribute('aria-pressed', 'true')
    expect(manana).toHaveAttribute('aria-pressed', 'false')
    await user.click(manana)
    expect(onChange).toHaveBeenLastCalledWith({ dia: 'manana', horaDesde: '', horaHasta: '' })
    expect(manana).toHaveAttribute('aria-pressed', 'true')
    expect(manana.className).toContain('min-h-11')
  })

  it('la fecha del botón es la del día recibido, también un domingo', () => {
    render(<SelectorDiaHoras valor={{ dia: 'hoy', horaDesde: '', horaHasta: '' }} onChange={() => {}}
                             hoy="2026-10-24" manana="2026-10-25" />)
    expect(screen.getByRole('button', { name: /^Hoy/ })).toHaveTextContent('sáb 24 oct')
    expect(screen.getByRole('button', { name: /^Mañana/ })).toHaveTextContent('dom 25 oct')
  })

  it('las horas son inputs de hora con etiqueta y sin step (no mandan segundos)', () => {
    render(<Envoltorio />)
    for (const nombre of ['Desde', 'Hasta']) {
      const input = screen.getByLabelText(nombre)
      expect(input).toHaveAttribute('type', 'time')
      expect(input).not.toHaveAttribute('step')
      expect(input.className).toContain('min-h-11')
      expect(input.className).toContain('md:min-h-0')
    }
  })

  it('calcula y muestra la duración', () => {
    const onChange = vi.fn()
    render(<Envoltorio onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '08:30' } })
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '11:00' } })
    expect(onChange).toHaveBeenLastCalledWith({ dia: 'hoy', horaDesde: '08:30', horaHasta: '11:00' })
    expect(screen.getByText('Duración: 2 h 30 min')).toBeTruthy()
  })

  it('la duración no se anuncia en cada cambio; el problema sí', () => {
    render(<Envoltorio maxHoras={1} />)
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '08:00' } })
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '10:00' } })
    expect(screen.getByText('Duración: 2 h').closest('[aria-live], [role="alert"], [role="status"]')).toBeNull()
    expect(screen.getByText('Puede durar como máximo 1 hora.').closest('[aria-live="polite"]')).not.toBeNull()
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '07:00' } })
    expect(screen.getByText('La hora de fin debe ser posterior a la de inicio.').closest('[aria-live="polite"]'))
      .not.toBeNull()
  })

  it('avisa si el fin no es posterior al inicio', () => {
    render(<Envoltorio />)
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '10:00' } })
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '09:00' } })
    expect(screen.getByText('La hora de fin debe ser posterior a la de inicio.')).toBeTruthy()
    expect(screen.queryByText(/^Duración/)).toBeNull()
  })

  it('avisa cuando la duración pasa del máximo', () => {
    render(<Envoltorio maxHoras={4} />)
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '08:00' } })
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '12:00' } })
    expect(screen.queryByText(/como máximo/)).toBeNull()
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '12:01' } })
    expect(screen.getByText('Puede durar como máximo 4 horas.')).toBeTruthy()
  })

  it('sin máximo no hay aviso de máximo', () => {
    render(<Envoltorio />)
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '07:00' } })
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '17:00' } })
    expect(screen.getByText('Duración: 10 h')).toBeTruthy()
    expect(screen.queryByText(/como máximo/)).toBeNull()
  })
})
