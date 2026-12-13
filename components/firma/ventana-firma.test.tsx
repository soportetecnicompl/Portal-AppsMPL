// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const m = vi.hoisted(() => ({ firmar: vi.fn() }))
vi.mock('@/lib/firma/firmar', () => ({ firmarPorToken: (...a: unknown[]) => m.firmar(...a) }))
// El lienzo real necesita un <canvas> de verdad (jsdom no lo trae): se sustituye por un doble que
// «traza» y «borra» a través de la misma interfaz (onChange con el PNG o null).
vi.mock('./lienzo-firma', () => ({
  LienzoFirma: ({ onChange }: { onChange: (png: string | null) => void }) => (
    <div>
      <button type="button" onClick={() => onChange('data:image/png;base64,AAAA')}>trazar</button>
      <button type="button" onClick={() => onChange(null)}>borrar-trazo</button>
    </div>
  ),
}))

import { VentanaFirma } from './ventana-firma'

const firmar = () => screen.getByRole('button', { name: /^firmar$/i })
const aceptar = () => screen.getByRole('checkbox', { name: /acepto firmar este documento electrónicamente/i })
const nombre = () => screen.getByLabelText(/nombre completo/i)

beforeEach(() => { m.firmar.mockReset(); m.firmar.mockResolvedValue({ ok: true }) })

describe('VentanaFirma', () => {
  it('tiene pestañas Dibujar y Escribir con roles reales; Dibujar es la inicial', () => {
    render(<VentanaFirma token="tok" nombreDocumento="Reglamento" />)
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map(t => t.textContent)).toEqual(['Dibujar', 'Escribir'])
    expect(screen.getByRole('tab', { name: 'Dibujar' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Escribir' }))
    expect(screen.getByRole('tab', { name: 'Escribir' })).toHaveAttribute('aria-selected', 'true')
  })

  it('Firmar está deshabilitado de inicio', () => {
    render(<VentanaFirma token="tok" nombreDocumento="Reglamento" />)
    expect(firmar()).toBeDisabled()
  })

  it('Escribir: sin aceptar sigue deshabilitado; con nombre y acepto, se habilita', () => {
    render(<VentanaFirma token="tok" nombreDocumento="Reglamento" />)
    fireEvent.click(screen.getByRole('tab', { name: 'Escribir' }))
    fireEvent.change(nombre(), { target: { value: 'Ana Pérez' } })
    expect(firmar()).toBeDisabled()
    fireEvent.click(aceptar())
    expect(firmar()).toBeEnabled()
    fireEvent.change(nombre(), { target: { value: '   ' } })
    expect(firmar()).toBeDisabled()
  })

  it('Dibujar: hace falta el trazo ADEMÁS del nombre y el acepto; borrar el trazo lo vuelve a deshabilitar', () => {
    render(<VentanaFirma token="tok" nombreDocumento="Reglamento" />)
    fireEvent.change(nombre(), { target: { value: 'Ana Pérez' } })
    fireEvent.click(aceptar())
    expect(firmar()).toBeDisabled()
    fireEvent.click(screen.getByText('trazar'))
    expect(firmar()).toBeEnabled()
    fireEvent.click(screen.getByText('borrar-trazo'))
    expect(firmar()).toBeDisabled()
  })

  it('Dibujar → Escribir → Dibujar: el trazo viejo no sobrevive, Firmar vuelve a estar deshabilitado', () => {
    render(<VentanaFirma token="tok" nombreDocumento="Reglamento" />)
    fireEvent.change(nombre(), { target: { value: 'Ana Pérez' } })
    fireEvent.click(aceptar())
    fireEvent.click(screen.getByText('trazar'))
    expect(firmar()).toBeEnabled()
    fireEvent.click(screen.getByRole('tab', { name: 'Escribir' }))
    expect(firmar()).toBeEnabled() // escrita no necesita trazo
    fireEvent.click(screen.getByRole('tab', { name: 'Dibujar' }))
    expect(firmar()).toBeDisabled() // lienzo nuevo, en blanco
  })

  it('en Escribir muestra el nombre en letra manuscrita', () => {
    render(<VentanaFirma token="tok" nombreDocumento="Reglamento" />)
    fireEvent.click(screen.getByRole('tab', { name: 'Escribir' }))
    fireEvent.change(nombre(), { target: { value: 'Ana Pérez' } })
    const vista = screen.getByLabelText(/vista previa de la firma/i)
    expect(vista).toHaveTextContent('Ana Pérez')
    expect(vista.style.fontFamily).toMatch(/cursive|script|hand/i)
  })

  it('firma escrita: envía método, nombre recortado y acepto true', async () => {
    render(<VentanaFirma token="tok-1" nombreDocumento="Reglamento" />)
    fireEvent.click(screen.getByRole('tab', { name: 'Escribir' }))
    fireEvent.change(nombre(), { target: { value: '  Ana Pérez ' } })
    fireEvent.click(aceptar())
    fireEvent.click(firmar())
    await waitFor(() => expect(m.firmar).toHaveBeenCalled())
    expect(m.firmar).toHaveBeenCalledWith('tok-1', { metodo: 'escrita', nombre: 'Ana Pérez', acepto: true })
  })

  it('firma dibujada: envía el PNG del trazo', async () => {
    render(<VentanaFirma token="tok-1" nombreDocumento="Reglamento" />)
    fireEvent.change(nombre(), { target: { value: 'Ana Pérez' } })
    fireEvent.click(screen.getByText('trazar'))
    fireEvent.click(aceptar())
    fireEvent.click(firmar())
    await waitFor(() => expect(m.firmar).toHaveBeenCalled())
    expect(m.firmar).toHaveBeenCalledWith('tok-1', {
      metodo: 'dibujada', nombre: 'Ana Pérez', imagenPng: 'data:image/png;base64,AAAA', acepto: true,
    })
  })

  it('al firmar bien muestra la confirmación y quita el formulario', async () => {
    render(<VentanaFirma token="tok" nombreDocumento="Reglamento" />)
    fireEvent.click(screen.getByRole('tab', { name: 'Escribir' }))
    fireEvent.change(nombre(), { target: { value: 'Ana' } })
    fireEvent.click(aceptar())
    fireEvent.click(firmar())
    expect(await screen.findByText(/documento firmado/i)).toBeInTheDocument()
    expect(screen.queryByRole('tab')).toBeNull()
  })

  it('si falla muestra un aviso GENÉRICO, sin detalles, y deja reintentar', async () => {
    m.firmar.mockResolvedValue({ ok: false })
    render(<VentanaFirma token="tok" nombreDocumento="Reglamento" />)
    fireEvent.click(screen.getByRole('tab', { name: 'Escribir' }))
    fireEvent.change(nombre(), { target: { value: 'Ana' } })
    fireEvent.click(aceptar())
    fireEvent.click(firmar())
    expect(await screen.findByRole('alert')).toHaveTextContent(/no se pudo/i)
    expect(firmar()).toBeEnabled()
  })

  it('los controles táctiles miden al menos 44px (min-h-11)', () => {
    render(<VentanaFirma token="tok" nombreDocumento="Reglamento" />)
    for (const t of screen.getAllByRole('tab')) expect(t.className).toMatch(/min-h-11/)
    expect(firmar().className).toMatch(/min-h-11/)
  })
})
