// @vitest-environment jsdom
import { createRef } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Button, clasesBoton } from './button'

describe('Button', () => {
  it('por defecto es primario, md y type=button', () => {
    render(<Button>Guardar</Button>)
    const b = screen.getByRole('button', { name: 'Guardar' })
    expect(b).toHaveAttribute('type', 'button')
    expect(b).toHaveClass('bg-brand-hover', 'text-ink-0', 'px-4', 'py-2', 'text-sm', 'rounded-sm', 'font-semibold')
  })

  it.each([
    ['secundario', ['bg-ink-0', 'text-brand-100', 'border', 'border-brand-20']],
    ['terciario', ['bg-brand-10', 'text-brand-100']],
    ['destructivo', ['bg-error-100', 'text-ink-0']],
  ] as const)('la variante %s lleva sus clases', (variante, clases) => {
    render(<Button variante={variante}>X</Button>)
    expect(screen.getByRole('button')).toHaveClass(...clases)
  })

  it('el tamaño tactil mide al menos 44px de alto en el celular y en computador vuelve a ser como sm', () => {
    render(<Button tamano="tactil">Aprobar</Button>)
    expect(screen.getByRole('button')).toHaveClass('min-h-11', 'px-4', 'text-sm', 'md:min-h-0', 'md:px-3', 'md:py-1.5', 'md:text-xs')
  })

  it('sm sigue igual (computador)', () => {
    render(<Button tamano="sm">X</Button>)
    expect(screen.getByRole('button')).toHaveClass('px-3', 'py-1.5', 'text-xs')
  })

  it('el tamaño sm es más chico', () => {
    render(<Button tamano="sm">X</Button>)
    expect(screen.getByRole('button')).toHaveClass('px-3', 'py-1.5', 'text-xs')
  })

  it('el tamaño lg es para el botón principal de una pantalla', () => {
    render(<Button tamano="lg">X</Button>)
    expect(screen.getByRole('button')).toHaveClass('px-6', 'py-3', 'text-sm')
  })

  it('agrega el className de quien lo usa sin perder el suyo', () => {
    render(<Button className="ml-auto">X</Button>)
    expect(screen.getByRole('button')).toHaveClass('ml-auto', 'bg-brand-hover')
  })

  it('dispara onClick y se activa con el teclado', async () => {
    const alClic = vi.fn()
    render(<Button onClick={alClic}>Ir</Button>)
    await userEvent.click(screen.getByRole('button', { name: 'Ir' }))
    screen.getByRole('button', { name: 'Ir' }).focus()
    await userEvent.keyboard('{Enter}')
    expect(alClic).toHaveBeenCalledTimes(2)
  })

  it('deshabilitado no dispara onClick y lleva las clases de deshabilitado', async () => {
    const alClic = vi.fn()
    render(<Button disabled onClick={alClic}>Ir</Button>)
    const b = screen.getByRole('button')
    await userEvent.click(b)
    expect(alClic).not.toHaveBeenCalled()
    expect(b).toHaveClass('disabled:bg-coral-60', 'disabled:text-coral-30', 'disabled:cursor-not-allowed')
  })

  it('cargando deshabilita, marca aria-busy, cambia el icono por un spinner y no dispara onClick', async () => {
    const alClic = vi.fn()
    const { container } = render(
      <Button cargando icono={<span data-testid="icono" />} onClick={alClic}>Guardar</Button>,
    )
    const b = screen.getByRole('button', { name: /Guardar/ })
    expect(b).toBeDisabled()
    expect(b).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByTestId('icono')).toBeNull()
    expect(container.querySelector('.animate-spin')).not.toBeNull()
    await userEvent.click(b)
    expect(alClic).not.toHaveBeenCalled()
  })

  it('sin cargando muestra el icono y no marca aria-busy', () => {
    render(<Button icono={<span data-testid="icono" />}>Guardar</Button>)
    expect(screen.getByTestId('icono')).toBeInTheDocument()
    expect(screen.getByRole('button')).not.toHaveAttribute('aria-busy')
  })

  it('dentro de un form no envía salvo que se pida type="submit"', async () => {
    const alEnviar = vi.fn((e: React.FormEvent) => e.preventDefault())
    render(
      <form onSubmit={alEnviar}>
        <Button>Nada</Button>
        <Button type="submit">Enviar</Button>
      </form>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Nada' }))
    expect(alEnviar).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }))
    expect(alEnviar).toHaveBeenCalledTimes(1)
  })

  it('reenvía la ref al <button>', () => {
    const ref = createRef<HTMLButtonElement>()
    render(<Button ref={ref}>X</Button>)
    expect(ref.current).toBeInstanceOf(HTMLButtonElement)
  })

  it('tiene un anillo de foco visible', () => {
    render(<Button>X</Button>)
    expect(screen.getByRole('button')).toHaveClass('focus-visible:ring-2', 'focus-visible:ring-brand')
  })
})

describe('clasesBoton', () => {
  it('da las mismas clases que el componente, para enlaces con apariencia de botón', () => {
    render(<Button variante="secundario" tamano="sm" className="x">B</Button>)
    const clases = clasesBoton({ variante: 'secundario', tamano: 'sm', className: 'x' })
    expect(screen.getByRole('button').className).toBe(clases)
  })

  it('sin argumentos equivale a primario md', () => {
    expect(clasesBoton()).toContain('bg-brand-hover')
    expect(clasesBoton()).toContain('px-4')
  })
})
