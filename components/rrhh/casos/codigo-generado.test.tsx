// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CodigoGenerado } from './codigo-generado'

const CODIGO = 'ABCD-EFGH-JKLM-NPQR'

describe('CodigoGenerado', () => {
  it('muestra el código y avisa que no se puede recuperar', () => {
    render(<CodigoGenerado codigo={CODIGO} />)
    expect(screen.getByText(CODIGO)).toBeInTheDocument()
    expect(screen.getByText('Guárdalo ahora: es la única vez que lo verás y no se puede recuperar.')).toBeInTheDocument()
  })

  it('Copiar pone el código en el portapapeles y lo confirma', async () => {
    const user = userEvent.setup()
    // user-event instala su propio portapapeles en setup(): el espía va después.
    const escribir = vi.spyOn(navigator.clipboard, 'writeText')
    render(<CodigoGenerado codigo={CODIGO} />)
    expect(screen.getByRole('status')).toHaveTextContent('')
    await user.click(screen.getByRole('button', { name: /copiar/i }))
    expect(escribir).toHaveBeenCalledWith(CODIGO)
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Código copiado'))
  })

  it('si no se puede copiar, pide anotarlo a mano', async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('sin permiso'))
    render(<CodigoGenerado codigo={CODIGO} />)
    await user.click(screen.getByRole('button', { name: /copiar/i }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/no se pudo copiar.*anótalo/i))
  })

  it('el botón Copiar mide 44 px en el celular', () => {
    render(<CodigoGenerado codigo={CODIGO} />)
    expect(screen.getByRole('button', { name: /copiar/i }).className).toMatch(/(^|\s)min-h-11(\s|$)/)
  })
})
