// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react'

const m = vi.hoisted(() => ({ iniciarProceso: vi.fn(), push: vi.fn() }))
vi.mock('@/lib/rrhh/procesos-actions', () => ({ iniciarProceso: m.iniciarProceso }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: m.push, refresh: vi.fn() }) }))

import { IniciarBaja } from './iniciar-baja'

const PERSONAS = [{ id: 'e1', nombre: 'Ana Pérez' }, { id: 'e2', nombre: 'Luis Mejía' }]

beforeEach(() => Object.values(m).forEach(f => f.mockReset()))
afterEach(cleanup)

function abrir() {
  render(<IniciarBaja personas={PERSONAS} hoy="2026-12-15" />)
  fireEvent.click(screen.getByRole('button', { name: /iniciar una baja/i }))
}

describe('IniciarBaja', () => {
  it('no ofrece iniciar hasta elegir a la persona', () => {
    abrir()
    expect(screen.getByRole('button', { name: /iniciar la baja/i })).toBeDisabled()
  })

  it('inicia la baja de la persona elegida con la fecha de salida y abre el proceso', async () => {
    m.iniciarProceso.mockResolvedValue({ ok: true, id: 'p9', yaExistia: false, avisos: [] })
    abrir()
    fireEvent.change(screen.getByLabelText('Persona'), { target: { value: 'e2' } })
    fireEvent.change(screen.getByLabelText('Fecha de salida'), { target: { value: '2026-12-31' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /iniciar la baja/i })) })
    expect(m.iniciarProceso).toHaveBeenCalledWith('e2', 'offboarding', '2026-12-31')
    expect(m.push).toHaveBeenCalledWith('/portales/rrhh/procesos/p9')
  })

  it('si el servidor la rechaza, muestra el motivo y no navega', async () => {
    m.iniciarProceso.mockResolvedValue({ ok: false, error: 'Ya tiene una baja abierta.' })
    abrir()
    fireEvent.change(screen.getByLabelText('Persona'), { target: { value: 'e1' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /iniciar la baja/i })) })
    expect(screen.getByRole('alert')).toHaveTextContent('Ya tiene una baja abierta.')
    expect(m.push).not.toHaveBeenCalled()
  })
})
