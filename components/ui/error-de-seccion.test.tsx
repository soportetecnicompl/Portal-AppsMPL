// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ErrorDeSeccion } from './error-de-seccion'

describe('ErrorDeSeccion', () => {
  it('llama a onReintentar al pulsar Reintentar', async () => {
    const reintentar = vi.fn()
    render(<ErrorDeSeccion onReintentar={reintentar} />)
    await userEvent.click(screen.getByRole('button', { name: /Reintentar/ }))
    expect(reintentar).toHaveBeenCalledTimes(1)
  })

  it('muestra la referencia solo si existe', () => {
    const { rerender } = render(<ErrorDeSeccion onReintentar={() => {}} referencia="abc123" />)
    expect(screen.getByText('Referencia: abc123')).toBeInTheDocument()
    rerender(<ErrorDeSeccion onReintentar={() => {}} />)
    expect(screen.queryByText(/Referencia:/)).toBeNull()
  })

  it('usa el contacto por defecto y acepta otro', () => {
    const { rerender } = render(<ErrorDeSeccion onReintentar={() => {}} />)
    expect(screen.getByText(/avisa al equipo de IT/)).toBeInTheDocument()
    rerender(<ErrorDeSeccion onReintentar={() => {}} contacto="avisa a Recursos Humanos" />)
    expect(screen.getByText(/avisa a Recursos Humanos/)).toBeInTheDocument()
  })

  it('anuncia el error a lectores de pantalla', () => {
    render(<ErrorDeSeccion onReintentar={() => {}} />)
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })
})
