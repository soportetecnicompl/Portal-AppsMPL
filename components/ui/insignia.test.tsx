// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Insignia } from './insignia'

describe('Insignia', () => {
  it('por defecto es neutra y muestra su texto', () => {
    render(<Insignia>Operaciones</Insignia>)
    const el = screen.getByText('Operaciones')
    expect(el).toHaveClass('bg-brand-10', 'text-brand-100', 'rounded-full')
  })

  it('cada variante usa el par fondo 10 / texto 150 del token de estado', () => {
    const casos = [
      ['exito', 'bg-success-10', 'text-success-150'],
      ['aviso', 'bg-warning-10', 'text-warning-150'],
      ['error', 'bg-error-10', 'text-error-150'],
      ['info', 'bg-info-10', 'text-info-150'],
      ['acento', 'bg-accent-10', 'text-accent'],
    ] as const
    for (const [variante, fondo, texto] of casos) {
      const { unmount } = render(<Insignia variante={variante}>{variante}</Insignia>)
      expect(screen.getByText(variante)).toHaveClass(fondo, texto)
      unmount()
    }
  })

  it('acepta clases extra sin perder las propias', () => {
    render(<Insignia className="ml-auto">x</Insignia>)
    expect(screen.getByText('x')).toHaveClass('ml-auto', 'rounded-full')
  })
})
