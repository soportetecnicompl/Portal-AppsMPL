// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react'

const m = vi.hoisted(() => ({ iniciarProceso: vi.fn(), push: vi.fn(), refresh: vi.fn() }))
vi.mock('@/lib/rrhh/procesos-actions', () => ({ iniciarProceso: m.iniciarProceso }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: m.push, refresh: m.refresh }) }))

import { ProcesosDeLaFicha } from './procesos-de-la-ficha'

function pintar() {
  return render(
    <ProcesosDeLaFicha employeeId="e1" nombre="Ana" startDate="2026-12-10" activo hoy="2026-12-04"
      abiertos={[]} puedeIniciar correoPersonal="ana@gmail.com" />,
  )
}

async function iniciarBaja() {
  fireEvent.click(screen.getByRole('button', { name: /iniciar baja/i }))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /iniciar la baja/i })) })
}

beforeEach(() => Object.values(m).forEach(f => f.mockReset()))
afterEach(cleanup)

describe('ProcesosDeLaFicha — avisos de las firmas', () => {
  it('sin avisos va directo al proceso', async () => {
    m.iniciarProceso.mockResolvedValue({ ok: true, id: 'p1', yaExistia: false, avisos: [] })
    pintar()
    await iniciarBaja()
    expect(m.push).toHaveBeenCalledWith('/portales/rrhh/procesos/p1')
  })

  it('con avisos NO navega: los muestra en un alert con el enlace al proceso', async () => {
    m.iniciarProceso.mockResolvedValue({
      ok: true, id: 'p1', yaExistia: false, avisos: ['"Firmar el reglamento": Falta el correo personal'],
    })
    pintar()
    await iniciarBaja()
    expect(m.push).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('Falta el correo personal')
    expect(screen.getByRole('link', { name: /ir al proceso/i }).getAttribute('href')).toBe('/portales/rrhh/procesos/p1')
  })

  it('un error del servidor sigue saliendo como error, sin avisos', async () => {
    m.iniciarProceso.mockResolvedValue({ ok: false, error: 'Ese colaborador está fuera de tu alcance' })
    pintar()
    await iniciarBaja()
    expect(screen.queryByRole('link', { name: /ir al proceso/i })).toBeNull()
    expect(screen.getByText(/fuera de tu alcance/)).toBeTruthy()
  })
})
