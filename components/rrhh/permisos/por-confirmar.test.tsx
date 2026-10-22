// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { PorConfirmar } from './por-confirmar'

const D = 'a1111111-1111-4111-8111-111111111111'
const V = 'a2222222-2222-4222-8222-222222222222'

describe('PorConfirmar', () => {
  it('la diligencia es sueldo por confirmar y otro tipo es la etapa de RRHH', () => {
    render(<PorConfirmar resultado={{
      ok: true,
      items: [
        { id: D, colaborador: 'Ana Pérez', tipo: 'diligencia_personal', dia: '2026-10-21' },
        { id: V, colaborador: 'Beto Díaz', tipo: 'vacaciones', dia: '2026-11-02' },
      ],
    }} />)
    const [dil, vac] = screen.getAllByRole('listitem')
    expect(within(dil!).getByText('Sueldo por confirmar')).toBeTruthy()
    expect(dil!.textContent).toContain('Diligencia personal · 2026-10-21')
    expect(within(vac!).getByText('Etapa de RRHH')).toBeTruthy()
  })

  it('si la lectura falló muestra un aviso fijo, sin tumbar nada', () => {
    render(<PorConfirmar resultado={{ ok: false }} />)
    expect(screen.getByRole('alert').textContent).toContain('No se pudo leer lo que espera a RRHH')
  })

  it('sin nada pendiente no pinta nada', () => {
    const { container } = render(<PorConfirmar resultado={{ ok: true, items: [] }} />)
    expect(container.innerHTML).toBe('')
  })
})
