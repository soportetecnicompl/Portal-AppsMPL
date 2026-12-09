// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react'

const m = vi.hoisted(() => ({ habilitarGestor: vi.fn(), refresh: vi.fn() }))
vi.mock('@/lib/plantillas/gestores-actions', () => ({ habilitarGestor: m.habilitarGestor }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

import { PanelGestores } from './panel-gestores'

const GESTORES = [
  { email: 'ana@mpl.hn', nombre: 'Ana Pérez', habilitado: true },
  { email: 'luis@mpl.hn', nombre: 'Luis Soto', habilitado: false },
]

beforeEach(() => { Object.values(m).forEach(f => f.mockReset()) })
afterEach(cleanup)

describe('PanelGestores', () => {
  it('explica el permiso y lista un interruptor por usuario con su estado', () => {
    render(<PanelGestores gestores={GESTORES} />)
    expect(screen.getByText(/editar y aplicar plantillas de esa empresa/i)).not.toBeNull()
    const ana = screen.getByRole('switch', { name: /Ana Pérez/ })
    const luis = screen.getByRole('switch', { name: /Luis Soto/ })
    expect(ana.getAttribute('aria-checked')).toBe('true')
    expect(luis.getAttribute('aria-checked')).toBe('false')
  })

  it('al activar llama a habilitarGestor con el correo y el valor nuevo, y refresca', async () => {
    m.habilitarGestor.mockResolvedValue({ ok: true })
    render(<PanelGestores gestores={GESTORES} />)
    await act(async () => { fireEvent.click(screen.getByRole('switch', { name: /Luis Soto/ })) })
    expect(m.habilitarGestor).toHaveBeenCalledWith('luis@mpl.hn', true)
    expect(m.refresh).toHaveBeenCalled()
  })

  it('al desactivar manda false', async () => {
    m.habilitarGestor.mockResolvedValue({ ok: true })
    render(<PanelGestores gestores={GESTORES} />)
    await act(async () => { fireEvent.click(screen.getByRole('switch', { name: /Ana Pérez/ })) })
    expect(m.habilitarGestor).toHaveBeenCalledWith('ana@mpl.hn', false)
  })

  it('si el servidor rechaza muestra el motivo y el interruptor no cambia', async () => {
    m.habilitarGestor.mockResolvedValue({ ok: false, error: 'Elige una empresa activa' })
    render(<PanelGestores gestores={GESTORES} />)
    await act(async () => { fireEvent.click(screen.getByRole('switch', { name: /Luis Soto/ })) })
    expect(screen.getByRole('alert').textContent).toMatch(/Elige una empresa/)
    expect(screen.getByRole('switch', { name: /Luis Soto/ }).getAttribute('aria-checked')).toBe('false')
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('sin otros usuarios de RRHH muestra el estado vacío', () => {
    render(<PanelGestores gestores={[]} />)
    expect(screen.getByText(/No hay otros usuarios de RRHH/i)).not.toBeNull()
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('si la lectura falló muestra el error', () => {
    render(<PanelGestores gestores={[]} error="No se pudo leer los gestores de plantillas: x" />)
    expect(screen.getByRole('alert').textContent).toMatch(/No se pudo leer/)
  })
})
