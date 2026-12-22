// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react'

const m = vi.hoisted(() => ({
  cambiarFechaProceso: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock('@/lib/rrhh/procesos-actions', () => ({ cambiarFechaProceso: m.cambiarFechaProceso }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

import { CambiarFechaProceso } from './cambiar-fecha-proceso'

type Props = Partial<React.ComponentProps<typeof CambiarFechaProceso>>
const pintar = (p: Props = {}) => render(
  <CambiarFechaProceso procesoId="p1" fechaObjetivo="2026-12-19" puedeEditar consolidado={false}
    cerrado={false} avisaAIt {...p} />,
)

beforeEach(() => { Object.values(m).forEach(f => f.mockReset()) })
afterEach(() => cleanup())

describe('CambiarFechaProceso', () => {
  it('con permiso, una empresa y el proceso abierto ofrece el botón y no abre el editor solo', () => {
    pintar()
    expect(screen.getByRole('button', { name: /cambiar fecha/i })).toBeTruthy()
    expect(screen.queryByLabelText(/nueva fecha/i)).toBeNull()
  })

  it('sin permiso de edición no muestra nada', () => {
    const { container } = pintar({ puedeEditar: false })
    expect(container.textContent).toBe('')
  })

  it('con el proceso cerrado no muestra nada', () => {
    const { container } = pintar({ cerrado: true })
    expect(container.textContent).toBe('')
  })

  it('en el consolidado no hay botón, solo la nota de elegir una empresa', () => {
    pintar({ consolidado: true })
    expect(screen.queryByRole('button', { name: /cambiar fecha/i })).toBeNull()
    expect(screen.getByRole('note').textContent).toMatch(/elige una sola empresa/i)
  })

  it('abre el editor con la fecha actual y avisa que IT recibirá correo cuando le quedan tareas', () => {
    pintar()
    fireEvent.click(screen.getByRole('button', { name: /cambiar fecha/i }))
    const campo = screen.getByLabelText(/nueva fecha/i) as HTMLInputElement
    expect(campo.value).toBe('2026-12-19')
    expect(screen.getByText(/IT recibirá un aviso por correo/i)).toBeTruthy()
  })

  it('no menciona a IT cuando no le quedan tareas o no es un ingreso', () => {
    pintar({ avisaAIt: false })
    fireEvent.click(screen.getByRole('button', { name: /cambiar fecha/i }))
    expect(screen.queryByText(/IT recibirá/i)).toBeNull()
  })

  it('sin fecha previa el campo empieza vacío y no deja guardar vacío', async () => {
    pintar({ fechaObjetivo: null })
    fireEvent.click(screen.getByRole('button', { name: /cambiar fecha/i }))
    const campo = screen.getByLabelText(/nueva fecha/i) as HTMLInputElement
    expect(campo.value).toBe('')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /guardar fecha/i })) })
    expect(m.cambiarFechaProceso).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/elige una fecha/i)
  })

  it('guarda con la acción del servidor, refresca y cierra el editor', async () => {
    m.cambiarFechaProceso.mockResolvedValue({ ok: true })
    pintar()
    fireEvent.click(screen.getByRole('button', { name: /cambiar fecha/i }))
    fireEvent.change(screen.getByLabelText(/nueva fecha/i), { target: { value: '2026-12-28' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /guardar fecha/i })) })
    expect(m.cambiarFechaProceso).toHaveBeenCalledWith('p1', '2026-12-28')
    expect(m.refresh).toHaveBeenCalled()
    expect(screen.queryByLabelText(/nueva fecha/i)).toBeNull()
  })

  it('si el servidor rechaza, muestra su error y deja el editor abierto sin refrescar', async () => {
    m.cambiarFechaProceso.mockResolvedValue({ ok: false, error: 'Un proceso cerrado no cambia de fecha' })
    pintar()
    fireEvent.click(screen.getByRole('button', { name: /cambiar fecha/i }))
    fireEvent.change(screen.getByLabelText(/nueva fecha/i), { target: { value: '2026-12-28' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /guardar fecha/i })) })
    expect(screen.getByRole('alert').textContent).toMatch(/proceso cerrado/i)
    expect(m.refresh).not.toHaveBeenCalled()
    expect(screen.getByLabelText(/nueva fecha/i)).toBeTruthy()
  })

  it('cancelar cierra el editor sin llamar al servidor', () => {
    pintar()
    fireEvent.click(screen.getByRole('button', { name: /cambiar fecha/i }))
    fireEvent.click(screen.getByRole('button', { name: /cancelar/i }))
    expect(screen.queryByLabelText(/nueva fecha/i)).toBeNull()
    expect(m.cambiarFechaProceso).not.toHaveBeenCalled()
  })
})
