// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const m = vi.hoisted(() => ({ obtenerUrlDescarga: vi.fn() }))
vi.mock('@/lib/rrhh/documentos-actions', () => m)

import { VisorDocumento } from './visor-documento'

const EMP = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'

function pintar(doc: { nombre_original: string; tipo_mime: string }, onCerrar = vi.fn()) {
  render(<VisorDocumento employeeId={EMP} documento={{ id: 'd1', ...doc }} onCerrar={onCerrar} />)
  return onCerrar
}

beforeEach(() => {
  m.obtenerUrlDescarga.mockReset()
  URL.createObjectURL = vi.fn(() => 'blob:http://localhost/abc')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('VisorDocumento', () => {
  it('una imagen se muestra con un <img> con la URL', async () => {
    m.obtenerUrlDescarga.mockResolvedValue({ ok: true, url: 'https://bucket/foto.png' })
    pintar({ nombre_original: 'foto.png', tipo_mime: 'image/png' })
    const img = await screen.findByRole('img', { name: 'foto.png' })
    expect(img.getAttribute('src')).toBe('https://bucket/foto.png')
    expect(screen.getByRole('dialog', { name: 'foto.png' }).getAttribute('aria-modal')).toBe('true')
  })

  it('un HEIC dice que no tiene vista previa, ofrece Descargar y no pone iframe', async () => {
    m.obtenerUrlDescarga.mockResolvedValue({ ok: true, url: 'https://bucket/foto.heic' })
    const { baseElement } = render(
      <VisorDocumento employeeId={EMP} documento={{ id: 'd2', nombre_original: 'foto.heic', tipo_mime: 'image/heic' }}
        onCerrar={vi.fn()} />,
    )
    expect(screen.getByText(/no tiene vista previa/i)).toBeTruthy()
    await waitFor(() => expect(screen.getByRole('button', { name: /descargar/i })).toHaveProperty('disabled', false))
    expect(baseElement.querySelector('iframe')).toBeNull()
  })

  it('un PDF se pide como archivo y va a un iframe con src blob:', async () => {
    m.obtenerUrlDescarga.mockResolvedValue({ ok: true, url: 'https://bucket/c.pdf' })
    const fetchSim = vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(['%PDF'], { type: 'application/pdf' }) })
    vi.stubGlobal('fetch', fetchSim)
    pintar({ nombre_original: 'c.pdf', tipo_mime: 'application/pdf' })
    const marco = await screen.findByTitle('c.pdf')
    expect(fetchSim).toHaveBeenCalledWith('https://bucket/c.pdf')
    expect(marco.getAttribute('src')).toMatch(/^blob:/)
  })

  it('libera el blob al cerrar', async () => {
    m.obtenerUrlDescarga.mockResolvedValue({ ok: true, url: 'https://bucket/c.pdf' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(['x']) }))
    const { unmount } = render(
      <VisorDocumento employeeId={EMP} documento={{ id: 'd3', nombre_original: 'c.pdf', tipo_mime: 'application/pdf' }}
        onCerrar={vi.fn()} />,
    )
    await screen.findByTitle('c.pdf')
    unmount()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/abc')
  })

  it('si no se puede obtener la URL muestra el error', async () => {
    m.obtenerUrlDescarga.mockResolvedValue({ ok: false, error: 'No tienes permiso' })
    pintar({ nombre_original: 'foto.png', tipo_mime: 'image/png' })
    expect(await screen.findByText('No tienes permiso')).toBeTruthy()
  })

  it('si el PDF no carga muestra el error y Abrir en pestaña nueva', async () => {
    m.obtenerUrlDescarga.mockResolvedValue({ ok: true, url: 'https://bucket/c.pdf' })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('red')))
    pintar({ nombre_original: 'c.pdf', tipo_mime: 'application/pdf' })
    expect(await screen.findByRole('alert')).toBeTruthy()
    const enlace = screen.getByRole('link', { name: /abrir en pestaña nueva/i })
    expect(enlace.getAttribute('href')).toBe('https://bucket/c.pdf')
  })

  it('Esc y el botón Cerrar llaman a onCerrar', async () => {
    m.obtenerUrlDescarga.mockResolvedValue({ ok: true, url: 'https://bucket/foto.png' })
    const onCerrar = pintar({ nombre_original: 'foto.png', tipo_mime: 'image/png' })
    await screen.findByRole('img')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onCerrar).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: /cerrar/i }))
    expect(onCerrar).toHaveBeenCalledTimes(2)
  })
})
