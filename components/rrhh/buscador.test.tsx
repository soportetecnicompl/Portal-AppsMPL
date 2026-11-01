// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ResultadosBusqueda } from '@/lib/rrhh/buscador'
import { BuscadorProvider, BotonBuscarEscritorio } from './buscador'

const m = vi.hoisted(() => ({ buscar: vi.fn(), push: vi.fn() }))
vi.mock('@/lib/rrhh/buscador-actions', () => ({ buscarRrhh: m.buscar }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: m.push }),
  usePathname: () => '/portales/rrhh',
}))

const VACIOS: ResultadosBusqueda = { pantallas: [], personas: [], solicitudes: [] }
const UNO_POR_GRUPO: ResultadosBusqueda = {
  pantallas: [{ grupo: 'pantallas', clave: 'vacaciones', titulo: 'Vacaciones', detalle: 'Tiempo', href: '/portales/rrhh/vacaciones' }],
  personas: [{ grupo: 'personas', clave: 'p1', titulo: 'Ana Pérez', detalle: 'Contabilidad', href: '/portales/rrhh/colaboradores/p1' }],
  solicitudes: [{ grupo: 'solicitudes', clave: 's1', titulo: 'Constancia de trabajo', detalle: 'Pendiente', href: '/portales/rrhh/tramites/s1' }],
}

function montar() {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  render(
    <BuscadorProvider>
      <BotonBuscarEscritorio />
    </BuscadorProvider>,
  )
  return user
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  m.buscar.mockReset()
  m.push.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('Buscador', () => {
  it('Ctrl+K abre el cuadro con el foco en el campo', () => {
    montar()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    expect(screen.getByRole('dialog', { name: 'Buscar en Recursos Humanos' })).toBeInTheDocument()
    expect(document.activeElement).toBe(screen.getByRole('combobox'))
  })

  it('Cmd+K también', () => {
    montar()
    fireEvent.keyDown(window, { key: 'K', metaKey: true })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('con una letra no llama al servidor', async () => {
    const user = montar()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    await user.type(screen.getByRole('combobox'), 'a')
    await act(async () => { vi.advanceTimersByTime(300) })
    expect(m.buscar).not.toHaveBeenCalled()
    expect(screen.getByText('Escribí al menos 2 letras.')).toBeInTheDocument()
  })

  it('muestra los grupos y Enter navega', async () => {
    m.buscar.mockResolvedValue({ ok: true, resultados: UNO_POR_GRUPO })
    const user = montar()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const campo = screen.getByRole('combobox')
    await user.type(campo, 'an')
    await act(async () => { vi.advanceTimersByTime(300) })
    for (const nombre of ['Pantallas', 'Personas', 'Solicitudes y trámites']) {
      expect(screen.getByRole('group', { name: nombre })).toBeInTheDocument()
    }
    await user.keyboard('{ArrowDown}{ArrowDown}')
    const opciones = screen.getAllByRole('option')
    expect(campo).toHaveAttribute('aria-activedescendant', opciones[1].id)
    await user.keyboard('{Enter}')
    expect(m.push).toHaveBeenCalledWith('/portales/rrhh/colaboradores/p1')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('un grupo vacío no se muestra y sin resultados dice que nada coincide', async () => {
    m.buscar.mockResolvedValue({ ok: true, resultados: VACIOS })
    const user = montar()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    await user.type(screen.getByRole('combobox'), 'zzz')
    await act(async () => { vi.advanceTimersByTime(300) })
    expect(screen.queryByRole('group')).toBeNull()
    expect(screen.getByText('Nada coincide con «zzz».')).toBeInTheDocument()
  })

  it('con ok: false muestra el mensaje de error', async () => {
    m.buscar.mockResolvedValue({ ok: false, error: 'No tenés acceso' })
    const user = montar()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    await user.type(screen.getByRole('combobox'), 'an')
    await act(async () => { vi.advanceTimersByTime(300) })
    expect(screen.getByText('No tenés acceso')).toBeInTheDocument()
  })

  it('Esc cierra y devuelve el foco', async () => {
    const user = montar()
    const boton = screen.getByRole('button', { name: /Buscar/ })
    await user.click(boton)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(boton)
  })

  it('una respuesta vieja no pisa a la nueva', async () => {
    let resolverVieja: (v: unknown) => void = () => {}
    const nueva: ResultadosBusqueda = { ...VACIOS, personas: [UNO_POR_GRUPO.personas[0]] }
    const vieja: ResultadosBusqueda = { ...VACIOS, pantallas: [UNO_POR_GRUPO.pantallas[0]] }
    m.buscar
      .mockImplementationOnce(() => new Promise(r => { resolverVieja = r }))
      .mockResolvedValueOnce({ ok: true, resultados: nueva })
    const user = montar()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const campo = screen.getByRole('combobox')
    await user.type(campo, 'an')
    await act(async () => { vi.advanceTimersByTime(300) })
    await user.type(campo, 'a')
    await act(async () => { vi.advanceTimersByTime(300) })
    expect(screen.getByText('Ana Pérez')).toBeInTheDocument()
    await act(async () => { resolverVieja({ ok: true, resultados: vieja }) })
    expect(screen.getByText('Ana Pérez')).toBeInTheDocument()
    expect(screen.queryByText('Vacaciones')).toBeNull()
  })

  it('si la búsqueda falla muestra un mensaje y deja de decir Buscando', async () => {
    m.buscar.mockRejectedValue(new Error('red'))
    const user = montar()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    await user.type(screen.getByRole('combobox'), 'an')
    await act(async () => { vi.advanceTimersByTime(300) })
    expect(screen.getByText('No se pudo buscar. Intentá de nuevo.')).toBeInTheDocument()
    expect(screen.queryByText('Buscando…')).toBeNull()
  })

  it('Ctrl+K con el cuadro abierto no pierde el foco de quien lo abrió', async () => {
    const user = montar()
    const boton = screen.getByRole('button', { name: /Buscar/ })
    await user.click(boton)
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(boton)
  })

  it('tras un clic en una zona no enfocable, Esc sigue cerrando', async () => {
    const user = montar()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    await user.click(screen.getByText('Escribí al menos 2 letras.'))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('tras un clic en una zona no enfocable, Tab y Shift+Tab no salen del cuadro', async () => {
    const user = montar()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const dialogo = screen.getByRole('dialog')
    await user.click(screen.getByText('Escribí al menos 2 letras.'))
    await user.tab({ shift: true })
    expect(dialogo.contains(document.activeElement)).toBe(true)
    await user.click(screen.getByText('Escribí al menos 2 letras.'))
    await user.tab()
    expect(dialogo.contains(document.activeElement)).toBe(true)
  })

  it('Ctrl+Shift+K y Alt+K no abren el cuadro', () => {
    montar()
    fireEvent.keyDown(window, { key: 'K', ctrlKey: true, shiftKey: true })
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true, altKey: true })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Ctrl+K no abre el cuadro si ya hay otro diálogo modal abierto', () => {
    render(
      <BuscadorProvider>
        <div role="dialog" aria-modal="true" aria-label="Menú de Recursos Humanos" />
      </BuscadorProvider>,
    )
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    expect(screen.queryByRole('dialog', { name: 'Buscar en Recursos Humanos' })).toBeNull()
  })

  it('Enter durante una composición (IME) no navega', async () => {
    m.buscar.mockResolvedValue({ ok: true, resultados: UNO_POR_GRUPO })
    const user = montar()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const campo = screen.getByRole('combobox')
    await user.type(campo, 'an')
    await act(async () => { vi.advanceTimersByTime(300) })
    fireEvent.keyDown(campo, { key: 'Enter', isComposing: true })
    expect(m.push).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('la opción activa se desplaza a la vista', async () => {
    const desplazar = vi.fn()
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = desplazar
    try {
      m.buscar.mockResolvedValue({ ok: true, resultados: UNO_POR_GRUPO })
      const user = montar()
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
      await user.type(screen.getByRole('combobox'), 'an')
      await act(async () => { vi.advanceTimersByTime(300) })
      await user.keyboard('{ArrowDown}{ArrowDown}')
      expect(desplazar).toHaveBeenLastCalledWith({ block: 'nearest' })
      expect(desplazar.mock.contexts.at(-1)).toBe(screen.getAllByRole('option')[1])
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })

  it('la región de estado está siempre montada, aunque no haya mensaje', async () => {
    m.buscar.mockResolvedValue({ ok: true, resultados: UNO_POR_GRUPO })
    const user = montar()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const estado = screen.getByRole('status')
    await user.type(screen.getByRole('combobox'), 'an')
    await act(async () => { vi.advanceTimersByTime(300) })
    expect(screen.getAllByRole('option')).toHaveLength(3)
    expect(screen.getByRole('status')).toBe(estado)
    expect(estado).toHaveTextContent('')
  })

  it('la trampa de foco mantiene Tab dentro del cuadro', async () => {
    const user = montar()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const dialogo = screen.getByRole('dialog')
    await user.tab()
    expect(dialogo.contains(document.activeElement)).toBe(true)
    await user.tab()
    await user.tab()
    expect(dialogo.contains(document.activeElement)).toBe(true)
  })
})
