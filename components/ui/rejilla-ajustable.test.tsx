// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { RejillaAjustable } from './rejilla-ajustable'
import { instalarAlmacenEnMemoria } from '@/test/almacen-memoria'

const CLAVE = 'mpl_tarjetas_prueba'
const rejilla = () => document.querySelector('[data-orientacion]') as HTMLElement

describe('RejillaAjustable', () => {
  beforeEach(() => { instalarAlmacenEnMemoria() })

  it('sin preferencia guardada: vertical y normal', () => {
    render(<RejillaAjustable clave="prueba"><div>hijo</div></RejillaAjustable>)
    expect(rejilla()).toHaveAttribute('data-orientacion', 'vertical')
    expect(rejilla()).toHaveAttribute('data-tamano', 'normal')
    expect(screen.getByText('hijo')).toBeInTheDocument()
  })

  it('cambiar orientación y tamaño actualiza la rejilla y se guarda', () => {
    render(<RejillaAjustable clave="prueba"><div>hijo</div></RejillaAjustable>)
    fireEvent.click(screen.getByRole('button', { name: 'Tarjetas horizontales' }))
    fireEvent.click(screen.getByRole('button', { name: 'Compacto' }))
    expect(rejilla()).toHaveAttribute('data-orientacion', 'horizontal')
    expect(rejilla()).toHaveAttribute('data-tamano', 'compacto')
    expect(rejilla().className).toContain('xl:grid-cols-5')
    expect(JSON.parse(window.localStorage.getItem(CLAVE)!)).toEqual({ orientacion: 'horizontal', tamano: 'compacto' })
  })

  it('lee lo guardado antes y marca el botón activo', () => {
    window.localStorage.setItem(CLAVE, JSON.stringify({ orientacion: 'horizontal', tamano: 'grande' }))
    render(<RejillaAjustable clave="prueba"><div>hijo</div></RejillaAjustable>)
    expect(rejilla()).toHaveAttribute('data-tamano', 'grande')
    expect(screen.getByRole('button', { name: 'Grande' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Normal' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('una preferencia guardada rota no tumba la pantalla', () => {
    window.localStorage.setItem(CLAVE, '{roto')
    render(<RejillaAjustable clave="prueba"><div>hijo</div></RejillaAjustable>)
    expect(rejilla()).toHaveAttribute('data-tamano', 'normal')
  })
})
