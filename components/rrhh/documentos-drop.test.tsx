// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act, fireEvent } from '@testing-library/react'

const m = vi.hoisted(() => ({
  crearUrlSubida: vi.fn(),
  registrarDocumento: vi.fn(),
  eliminarDocumento: vi.fn(),
  obtenerUrlDescarga: vi.fn(),
}))
vi.mock('@/lib/rrhh/documentos-actions', () => m)
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

import { DocumentosDrop } from './documentos-drop'

const EMP = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'

function pintar(p: { puedeEditar?: boolean; consolidado?: boolean } = {}) {
  return render(
    <DocumentosDrop
      employeeId={EMP}
      documentos={[]}
      hoy="2026-08-21"
      puedeEditar={p.puedeEditar ?? true}
      puedeEliminar={false}
      consolidado={p.consolidado ?? false}
    />,
  )
}

beforeEach(() => {
  Object.values(m).forEach(f => f.mockReset())
})
afterEach(() => {
  vi.useRealTimers()
})

describe('DocumentosDrop: por qué no se puede subir', () => {
  it('en vista consolidada muestra el motivo y deshabilita subir', () => {
    pintar({ consolidado: true })
    expect(screen.getByRole('note').textContent).toContain('empresa')
    expect(screen.getByRole('button', { name: /subir archivo/i })).toHaveProperty('disabled', true)
  })

  it('sin permiso muestra el motivo y no hay formulario', () => {
    pintar({ puedeEditar: false })
    expect(screen.getByRole('note').textContent).toContain('permiso')
    expect(screen.queryByRole('button', { name: /subir archivo/i })).toBeNull()
  })

  it('con permiso y una empresa no hay motivo', () => {
    pintar()
    expect(screen.queryByRole('note')).toBeNull()
    expect(screen.getByRole('button', { name: /subir archivo/i })).toHaveProperty('disabled', false)
  })
})

describe('DocumentosDrop: avisos de error', () => {
  it('un error del servidor sigue visible pasados 6 s hasta pulsar Cerrar', async () => {
    vi.useFakeTimers()
    m.crearUrlSubida.mockResolvedValue({ ok: false, error: 'No tienes permiso sobre este colaborador' })
    const { container } = pintar()
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    const archivo = new File(['x'], 'cedula.pdf', { type: 'application/pdf' })
    await act(async () => { fireEvent.change(input, { target: { files: [archivo] } }) })

    expect(screen.getByText('No tienes permiso sobre este colaborador')).toBeTruthy()
    await act(async () => { vi.advanceTimersByTime(6000) })
    expect(screen.getByText('No tienes permiso sobre este colaborador')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /cerrar/i }))
    expect(screen.queryByText('No tienes permiso sobre este colaborador')).toBeNull()
  })

  async function subirArchivo(container: HTMLElement) {
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    const archivo = new File(['x'], 'cedula.pdf', { type: 'application/pdf' })
    await act(async () => { fireEvent.change(input, { target: { files: [archivo] } }) })
  }

  it('un éxito solo se borra solo a los 5 s', async () => {
    vi.useFakeTimers()
    m.crearUrlSubida.mockResolvedValue({ ok: true, url: 'https://bucket/x', path: 'p' })
    m.registrarDocumento.mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }))
    const { container } = pintar()
    await subirArchivo(container)
    expect(screen.getByText('cedula.pdf agregado')).toBeTruthy()
    await act(async () => { vi.advanceTimersByTime(5000) })
    expect(screen.queryByText('cedula.pdf agregado')).toBeNull()
    vi.unstubAllGlobals()
  })

  it('el temporizador de un éxito anterior no borra un error posterior', async () => {
    vi.useFakeTimers()
    m.crearUrlSubida
      .mockResolvedValueOnce({ ok: true, url: 'https://bucket/x', path: 'p' })
      .mockResolvedValueOnce({ ok: false, error: 'Falló la segunda subida' })
    m.registrarDocumento.mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }))
    const { container } = pintar()
    await subirArchivo(container)
    expect(screen.getByText('cedula.pdf agregado')).toBeTruthy()

    await act(async () => { vi.advanceTimersByTime(2000) })
    await subirArchivo(container)
    expect(screen.getByText('Falló la segunda subida')).toBeTruthy()

    // 6 s desde el éxito: el temporizador viejo ya habría disparado.
    await act(async () => { vi.advanceTimersByTime(4000) })
    expect(screen.getByText('Falló la segunda subida')).toBeTruthy()
    vi.unstubAllGlobals()
  })
})
