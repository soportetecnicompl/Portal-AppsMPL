// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { LienzoFirma } from './lienzo-firma'

// jsdom no trae canvas: se sustituye getContext/toDataURL por dobles mínimos.
const ctx = {
  scale: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
  save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), clearRect: vi.fn(),
}
let ancho = 300

beforeEach(() => {
  for (const f of Object.values(ctx)) if (typeof f === "function") f.mockClear()
  ancho = 300
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never
  HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,AAAA'
  HTMLCanvasElement.prototype.getBoundingClientRect = () => ({ width: ancho, height: 160, left: 0, top: 0, right: ancho, bottom: 160, x: 0, y: 0, toJSON() {} })
})

const lienzo = () => screen.getByRole('img', { name: /dibujar la firma/i })
const ptr = (extra: Record<string, unknown>) => ({ pointerId: 1, isPrimary: true, button: 0, clientX: 5, clientY: 5, ...extra })

describe('LienzoFirma', () => {
  it('un trazo con el puntero primario y el botón izquierdo exporta el PNG al soltar', () => {
    const onChange = vi.fn()
    render(<LienzoFirma onChange={onChange} />)
    fireEvent.pointerDown(lienzo(), ptr({}))
    fireEvent.pointerMove(lienzo(), ptr({ clientX: 20 }))
    fireEvent.pointerUp(lienzo(), ptr({}))
    expect(onChange).toHaveBeenCalledWith('data:image/png;base64,AAAA')
  })

  it('ignora el clic derecho y los punteros no primarios', () => {
    const onChange = vi.fn()
    render(<LienzoFirma onChange={onChange} />)
    fireEvent.pointerDown(lienzo(), ptr({ button: 2 }))
    fireEvent.pointerDown(lienzo(), ptr({ isPrimary: false }))
    fireEvent.pointerUp(lienzo(), ptr({}))
    expect(ctx.stroke).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('Borrar avisa con null', () => {
    const onChange = vi.fn()
    render(<LienzoFirma onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: /borrar/i }))
    expect(onChange).toHaveBeenCalledWith(null)
  })

  it('cambiar el ancho (girar el dispositivo) redimensiona y borra el trazo con null; el mismo ancho no', () => {
    const onChange = vi.fn()
    render(<LienzoFirma onChange={onChange} />)
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(onChange).not.toHaveBeenCalled()
    ancho = 500
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(onChange).toHaveBeenCalledWith(null)
  })

  it('tiene touch-action: none', () => {
    render(<LienzoFirma onChange={() => {}} />)
    expect(lienzo().style.touchAction).toBe('none')
  })
})
