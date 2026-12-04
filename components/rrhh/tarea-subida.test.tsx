// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react'

const m = vi.hoisted(() => ({
  crearUrlSubida: vi.fn(),
  registrarDocumento: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock('@/lib/rrhh/documentos-actions', () => ({
  crearUrlSubida: m.crearUrlSubida,
  registrarDocumento: m.registrarDocumento,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

import { TareaSubida } from './tarea-subida'

const EMP = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const tarea = (extra: Record<string, unknown> = {}) => ({
  id: 't1', titulo: 'Subir el DNI', tipoDocumento: 'identidad', estado: 'pendiente' as const, ...extra,
})

function pintar(p: { puedeEditar?: boolean; consolidado?: boolean; estado?: 'pendiente' | 'completada' } = {}) {
  return render(
    <TareaSubida
      tarea={tarea({ estado: p.estado ?? 'pendiente' })}
      employeeId={EMP}
      puedeEditar={p.puedeEditar ?? true}
      consolidado={p.consolidado ?? false}
    />,
  )
}

const pdf = () => new File(['x'], 'dni.pdf', { type: 'application/pdf' })
const elegir = (container: HTMLElement, f: File) => {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement
  return act(async () => { fireEvent.change(input, { target: { files: [f] } }) })
}

beforeEach(() => {
  Object.values(m).forEach(f => f.mockReset())
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('TareaSubida', () => {
  it('muestra el tipo de documento pedido', () => {
    pintar()
    expect(screen.getByText(/documento de identidad/i)).toBeTruthy()
  })

  it('en consolidado muestra el motivo y no deja elegir archivo', () => {
    pintar({ consolidado: true })
    expect(screen.getByRole('note').textContent).toContain('empresa')
    expect((screen.getByRole('button', { name: /subir/i }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('sin permiso muestra el motivo y no hay botón de subir', () => {
    pintar({ puedeEditar: false })
    expect(screen.getByRole('note').textContent).toContain('permiso')
    expect(screen.queryByRole('button', { name: /subir/i })).toBeNull()
  })

  it('con el documento ya subido muestra ese estado y no el selector', () => {
    const { container } = pintar({ estado: 'completada' })
    expect(screen.getByText(/documento subido/i)).toBeTruthy()
    expect(container.querySelector('input[type="file"]')).toBeNull()
  })

  it('tras subir, registra con la tarea y refresca', async () => {
    m.crearUrlSubida.mockResolvedValue({ ok: true, path: 'p', url: 'https://subida.test/p', token: 't' })
    m.registrarDocumento.mockResolvedValue({ ok: true, id: 'd1' })
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 })
    vi.stubGlobal('fetch', fetchMock)
    const { container } = pintar()
    await elegir(container, pdf())
    expect(fetchMock).toHaveBeenCalledWith('https://subida.test/p', expect.objectContaining({ method: 'PUT' }))
    expect(m.registrarDocumento).toHaveBeenCalledWith(EMP, expect.objectContaining({
      storagePath: 'p', procesoTareaId: 't1', tipo: 'identidad',
    }))
    expect(m.refresh).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status')).toBeTruthy()
  })

  it('si el servidor rechaza, muestra el error y no refresca', async () => {
    m.crearUrlSubida.mockResolvedValue({ ok: false, error: 'Archivo demasiado grande' })
    const { container } = pintar()
    await elegir(container, pdf())
    expect(screen.getByRole('alert').textContent).toContain('demasiado grande')
    expect(m.refresh).not.toHaveBeenCalled()
  })
})
