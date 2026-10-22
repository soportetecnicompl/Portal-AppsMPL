// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { CasoParaReportante } from '@/lib/rrhh/casos/tipos'
import { SeguimientoPorCodigo } from './seguimiento-por-codigo'

const m = vi.hoisted(() => ({
  consultarPorCodigo: vi.fn(), responderPorCodigo: vi.fn(), responderMiCaso: vi.fn(), refresh: vi.fn(), push: vi.fn(),
}))
vi.mock('@/lib/rrhh/casos/casos-actions', () => ({
  consultarPorCodigo: m.consultarPorCodigo, responderPorCodigo: m.responderPorCodigo, responderMiCaso: m.responderMiCaso,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh, push: m.push, replace: m.push }) }))

const CODIGO = 'ABCDE-FGHJK-MNPQR-STVWX'
// Los mismos textos que da casos-actions.ts: la pantalla no los cambia ni agrega nada.
const SIN_CASO = 'Ese código no corresponde a ningún caso'
const DEMASIADOS = 'Probaste demasiados códigos hoy. Vuelve a intentarlo mañana.'

const caso = (p: Partial<CasoParaReportante> = {}): CasoParaReportante => ({
  tipo: 'conflicto',
  estado: 'en_atencion',
  creadoDia: '2026-10-15',
  mensajes: [{ n: 1, de: 'rrhh', texto: 'Recibimos tu caso', dia: '2026-10-16' }],
  puedeResponder: true,
  ...p,
})

const conRespuesta = caso({
  mensajes: [
    { n: 1, de: 'rrhh', texto: 'Recibimos tu caso', dia: '2026-10-16' },
    { n: 2, de: 'tu', texto: 'Hay algo más', dia: '2026-10-22' },
  ],
})

const campo = () => screen.getByLabelText(/código/i)
const ver = () => screen.getByRole('button', { name: /ver mi caso/i })

async function entrar(codigo = CODIGO) {
  await userEvent.type(campo(), codigo)
  await userEvent.click(ver())
  await screen.findByText('Conflicto entre personas')
}

let espias: { mock: { calls: unknown[] } }[] = []

beforeEach(() => {
  vi.clearAllMocks()
  m.consultarPorCodigo.mockResolvedValue({ ok: true, caso: caso() })
  m.responderPorCodigo.mockResolvedValue({ ok: true })
  espias = [
    vi.spyOn(Storage.prototype, 'setItem'),
    vi.spyOn(window.history, 'pushState'),
    vi.spyOn(window.history, 'replaceState'),
    vi.spyOn(console, 'log'), vi.spyOn(console, 'info'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error'),
  ]
})

afterEach(() => {
  // El código no salió de la memoria de la pantalla: ni storage, ni historial, ni URL, ni cookie, ni consola.
  for (const e of espias) expect(e.mock.calls).toEqual([])
  expect(window.location.search).toBe('')
  expect(document.cookie).toBe('')
  vi.restoreAllMocks()
})

describe('SeguimientoPorCodigo', () => {
  it('el campo no se autocompleta ni corrige', () => {
    render(<SeguimientoPorCodigo />)
    const i = campo()
    expect(i).toHaveAttribute('autocomplete', 'off')
    expect(i).toHaveAttribute('spellcheck', 'false')
    expect(i).toHaveAttribute('autocapitalize', 'characters')
    expect(i).toHaveAttribute('autocorrect', 'off')
    expect(i).toHaveAttribute('inputmode', 'text')
  })

  it('el formulario no es GET y el campo no tiene name: sin JavaScript tampoco viaja en la URL', () => {
    const { container } = render(<SeguimientoPorCodigo />)
    expect(container.querySelector('form')).toHaveAttribute('method', 'post')
    expect(campo()).not.toHaveAttribute('name')
  })

  it('campo y botón miden 44 px en el celular', () => {
    render(<SeguimientoPorCodigo />)
    expect(campo().className).toMatch(/min-h-11 md:min-h-0/)
    expect(ver().className).toMatch(/min-h-11 md:min-h-0/)
  })

  it('con el campo vacío no se consulta', async () => {
    render(<SeguimientoPorCodigo />)
    expect(ver()).toBeDisabled()
    await userEvent.type(campo(), '   ')
    expect(ver()).toBeDisabled()
    // Ni enviando el formulario por otro camino (Enter, lector de pantalla).
    fireEvent.submit(campo().closest('form')!)
    expect(m.consultarPorCodigo).not.toHaveBeenCalled()
  })

  it('al corregir el código se quita el error anterior', async () => {
    m.consultarPorCodigo.mockResolvedValue({ ok: false, error: SIN_CASO })
    render(<SeguimientoPorCodigo />)
    await userEvent.type(campo(), CODIGO)
    await userEvent.click(ver())
    await screen.findByRole('alert')
    await userEvent.type(campo(), 'X')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('con un código válido muestra el caso y responde con ese código', async () => {
    render(<SeguimientoPorCodigo />)
    await entrar()
    expect(m.consultarPorCodigo).toHaveBeenCalledWith(CODIGO)
    expect(screen.getByText('Recibimos tu caso')).toBeInTheDocument()
    // El campo del código se va: el código queda solo en el estado.
    expect(screen.queryByLabelText(/código/i)).toBeNull()
    expect(document.body.textContent).not.toContain(CODIGO)

    m.consultarPorCodigo.mockResolvedValue({ ok: true, caso: conRespuesta })
    await userEvent.type(screen.getByLabelText('Tu respuesta'), 'Hay algo más')
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }))
    expect(m.responderPorCodigo).toHaveBeenCalledWith(CODIGO, 'Hay algo más')
    expect(m.responderMiCaso).not.toHaveBeenCalled()
  })

  it('tras responder vuelve a consultar con el mismo código y muestra el mensaje nuevo, sin refrescar la página', async () => {
    render(<SeguimientoPorCodigo />)
    await entrar()
    m.consultarPorCodigo.mockResolvedValue({ ok: true, caso: conRespuesta })
    await userEvent.type(screen.getByLabelText('Tu respuesta'), 'Hay algo más')
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }))
    await waitFor(() => expect(m.consultarPorCodigo).toHaveBeenCalledTimes(2))
    expect(m.consultarPorCodigo).toHaveBeenLastCalledWith(CODIGO)
    const items = within(screen.getByRole('list', { name: /mensajes/i })).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[1]).toHaveTextContent('Hay algo más')
    expect(screen.getByRole('status')).toHaveTextContent(/^Tu mensaje se envió a Recursos Humanos\.$/)
    expect(m.refresh).not.toHaveBeenCalled()
    expect(m.push).not.toHaveBeenCalled()
  })

  it('si la nueva consulta falla, se queda la conversación anterior y se dice cuándo se verá', async () => {
    render(<SeguimientoPorCodigo />)
    await entrar()
    m.consultarPorCodigo.mockResolvedValue({ ok: false, error: 'No se pudo comprobar el código, inténtalo más tarde' })
    await userEvent.type(screen.getByLabelText('Tu respuesta'), 'Hay algo más')
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }))
    expect(await screen.findByText(/Lo verás la próxima vez que entres con tu código\./)).toBeInTheDocument()
    expect(screen.getByText('Recibimos tu caso')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()

    m.consultarPorCodigo.mockRejectedValue(new Error('red'))
    await userEvent.type(screen.getByLabelText('Tu respuesta'), 'Otra')
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }))
    await waitFor(() => expect(m.consultarPorCodigo).toHaveBeenCalledTimes(3))
    expect(screen.getByRole('status')).toHaveTextContent(/Lo verás la próxima vez que entres con tu código\./)
    expect(screen.getByText('Recibimos tu caso')).toBeInTheDocument()
  })

  it('el error de la acción se anuncia tal cual (código equivocado, demasiados intentos)', async () => {
    for (const error of [SIN_CASO, DEMASIADOS]) {
      m.consultarPorCodigo.mockResolvedValue({ ok: false, error })
      const { unmount } = render(<SeguimientoPorCodigo />)
      await userEvent.type(campo(), CODIGO)
      await userEvent.click(ver())
      expect(await screen.findByRole('alert')).toHaveTextContent(new RegExp(`^${error.replace(/\./g, '\\.')}$`))
      expect(screen.queryByText('Conflicto entre personas')).toBeNull()
      // Se puede corregir sin volver a escribirlo todo.
      expect(campo()).toHaveValue(CODIGO)
      unmount()
    }
  })

  it('un doble envío mientras se consulta no consulta dos veces', async () => {
    let resolver: (v: unknown) => void = () => {}
    m.consultarPorCodigo.mockReturnValue(new Promise(r => { resolver = r }))
    const { container } = render(<SeguimientoPorCodigo />)
    await userEvent.type(campo(), CODIGO)
    const form = container.querySelector('form')!
    fireEvent.submit(form)
    fireEvent.submit(form)
    expect(m.consultarPorCodigo).toHaveBeenCalledTimes(1)
    resolver({ ok: true, caso: caso() })
    await screen.findByText('Conflicto entre personas')
  })

  it('si la acción no responde, el error es el genérico de la comprobación', async () => {
    m.consultarPorCodigo.mockRejectedValue(new Error('red'))
    render(<SeguimientoPorCodigo />)
    await userEvent.type(campo(), CODIGO)
    await userEvent.click(ver())
    expect(await screen.findByRole('alert')).toHaveTextContent(/^No se pudo comprobar el código, inténtalo más tarde$/)
  })

  it('Salir vuelve al campo vacío', async () => {
    render(<SeguimientoPorCodigo />)
    await entrar()
    await userEvent.click(screen.getByRole('button', { name: /salir/i }))
    expect(screen.queryByText('Conflicto entre personas')).toBeNull()
    expect(campo()).toHaveValue('')
    await waitFor(() => expect(campo()).toHaveFocus())
    expect(screen.queryByRole('alert')).toBeNull()

    // Volver a entrar pide el código otra vez: no quedó guardado en ningún lado.
    m.consultarPorCodigo.mockClear()
    await userEvent.click(ver())
    expect(m.consultarPorCodigo).not.toHaveBeenCalled()
  })

  it('Salir mientras se actualiza la conversación no la vuelve a mostrar', async () => {
    render(<SeguimientoPorCodigo />)
    await entrar()
    let resolver: (v: unknown) => void = () => {}
    m.consultarPorCodigo.mockReturnValue(new Promise(r => { resolver = r }))
    await userEvent.type(screen.getByLabelText('Tu respuesta'), 'Hay algo más')
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }))
    await waitFor(() => expect(m.consultarPorCodigo).toHaveBeenCalledTimes(2))
    await userEvent.click(screen.getByRole('button', { name: /salir/i }))
    resolver({ ok: true, caso: conRespuesta })
    await new Promise(r => setTimeout(r, 0))
    expect(screen.queryByText('Conflicto entre personas')).toBeNull()
    expect(campo()).toHaveValue('')
  })
})
