// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { CasoParaReportante } from '@/lib/rrhh/casos/tipos'
import { ConversacionCaso } from './conversacion-caso'

const m = vi.hoisted(() => ({ responderMiCaso: vi.fn(), responderPorCodigo: vi.fn(), refresh: vi.fn() }))
vi.mock('@/lib/rrhh/casos/casos-actions', () => ({
  responderMiCaso: m.responderMiCaso, responderPorCodigo: m.responderPorCodigo,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

const ID = '3f8b7c2e-1a4d-4c9e-8b2a-9f1e5d6c7a8b'
const CODIGO = 'ABCD-EFGH-JKLM'

const caso = (p: Partial<CasoParaReportante> = {}): CasoParaReportante => ({
  tipo: 'conflicto',
  estado: 'en_atencion',
  creadoDia: '2026-10-15',
  // Desordenados a propósito: la conversación va por `n`.
  mensajes: [
    { n: 3, de: 'tu', texto: 'Gracias, sigo aquí', dia: '2026-10-17' },
    { n: 1, de: 'rrhh', texto: 'Recibimos tu caso', dia: '2026-10-16' },
  ],
  puedeResponder: true,
  ...p,
})

const conNombre = { tipo: 'con_nombre' as const, casoId: ID }
const porCodigo = { tipo: 'codigo' as const, codigo: CODIGO }

beforeEach(() => {
  vi.clearAllMocks()
  m.responderMiCaso.mockResolvedValue({ ok: true })
  m.responderPorCodigo.mockResolvedValue({ ok: true })
})

describe('ConversacionCaso', () => {
  it('muestra tipo, estado y el día del reporte', () => {
    render(<ConversacionCaso caso={caso()} modo={conNombre} />)
    expect(screen.getByText('Conflicto entre personas')).toBeInTheDocument()
    expect(screen.getByText('En atención')).toBeInTheDocument()
    expect(screen.getByText(/15 de octubre de 2026/)).toBeInTheDocument()
  })

  it('los mensajes van en el orden de n, con su día', () => {
    render(<ConversacionCaso caso={caso()} modo={conNombre} />)
    const items = within(screen.getByRole('list', { name: /mensajes/i })).getAllByRole('listitem')
    expect(items.map(i => i.textContent)).toEqual([
      expect.stringContaining('Recibimos tu caso'),
      expect.stringContaining('Gracias, sigo aquí'),
    ])
    expect(within(items[0]).getByText(/16 de octubre de 2026/)).toBeInTheDocument()
    expect(within(items[1]).getByText(/17 de octubre de 2026/)).toBeInTheDocument()
  })

  it('los mensajes de RRHH dicen "Recursos Humanos", nunca un nombre', () => {
    render(<ConversacionCaso caso={caso()} modo={conNombre} />)
    const items = within(screen.getByRole('list', { name: /mensajes/i })).getAllByRole('listitem')
    expect(within(items[0]).getByText('Recursos Humanos')).toBeInTheDocument()
    expect(within(items[0]).queryByText('Tú')).toBeNull()
    expect(within(items[1]).getByText('Tú')).toBeInTheDocument()
    expect(within(items[1]).queryByText('Recursos Humanos')).toBeNull()
  })

  it('sin mensajes lo dice', () => {
    render(<ConversacionCaso caso={caso({ mensajes: [] })} modo={conNombre} />)
    expect(screen.queryByRole('list', { name: /mensajes/i })).toBeNull()
    expect(screen.getByText('Todavía no hay mensajes en este caso.')).toBeInTheDocument()
  })

  it('resuelto o archivado: sin caja para responder', () => {
    for (const estado of ['resuelto', 'archivado'] as const) {
      const { unmount } = render(<ConversacionCaso caso={caso({ estado, puedeResponder: false })} modo={conNombre} />)
      expect(screen.queryByRole('textbox')).toBeNull()
      expect(screen.queryByRole('button', { name: /enviar/i })).toBeNull()
      expect(screen.getByText(/ya no se puede responder/i)).toBeInTheDocument()
      unmount()
    }
  })

  it('abierto: la caja tiene etiqueta y el botón mide 44 px en el celular', () => {
    render(<ConversacionCaso caso={caso()} modo={conNombre} />)
    expect(screen.getByLabelText('Tu respuesta')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /enviar/i }).className).toMatch(/min-h-11 md:min-h-0/)
  })

  it('responder con nombre llama a responderMiCaso y con código a responderPorCodigo; limpia la caja', async () => {
    const { unmount } = render(<ConversacionCaso caso={caso()} modo={conNombre} />)
    await userEvent.type(screen.getByLabelText('Tu respuesta'), 'Hay algo más')
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }))
    expect(m.responderMiCaso).toHaveBeenCalledWith(ID, 'Hay algo más')
    expect(m.responderPorCodigo).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Tu respuesta')).toHaveValue('')
    expect(m.refresh).toHaveBeenCalled()
    unmount()

    vi.clearAllMocks()
    render(<ConversacionCaso caso={caso()} modo={porCodigo} />)
    await userEvent.type(screen.getByLabelText('Tu respuesta'), 'Desde el código')
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }))
    expect(m.responderPorCodigo).toHaveBeenCalledWith(CODIGO, 'Desde el código')
    expect(m.responderMiCaso).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Tu respuesta')).toHaveValue('')
    expect(screen.getByRole('status')).toHaveTextContent('Tu mensaje se envió')
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('un error se anuncia con role="alert" y el texto escrito se conserva', async () => {
    m.responderPorCodigo.mockResolvedValue({ ok: false, error: 'Ese código no corresponde a ningún caso' })
    render(<ConversacionCaso caso={caso()} modo={porCodigo} />)
    await userEvent.type(screen.getByLabelText('Tu respuesta'), 'Mi texto')
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }))
    expect(screen.getByRole('alert')).toHaveTextContent('Ese código no corresponde a ningún caso')
    expect(screen.getByLabelText('Tu respuesta')).toHaveValue('Mi texto')
    expect(screen.getByRole('status')).toHaveTextContent(/^$/)
  })

  it('el aviso role="status" está montado desde el inicio, vacío, aunque el caso esté cerrado', () => {
    const { unmount } = render(<ConversacionCaso caso={caso()} modo={porCodigo} />)
    expect(screen.getByRole('status')).toHaveTextContent(/^$/)
    unmount()
    render(<ConversacionCaso caso={caso({ estado: 'resuelto', puedeResponder: false })} modo={porCodigo} />)
    expect(screen.getByRole('status')).toHaveTextContent(/^$/)
  })

  it('el aviso vacío no suma el espacio de space-y (sin ocultarlo: sigue en el árbol accesible)', () => {
    render(<ConversacionCaso caso={caso()} modo={porCodigo} />)
    const estado = screen.getByRole('status')
    // En Tailwind 3 el margen de space-y gana a `empty:mt-0` por especificidad: hace falta el `!`.
    expect(estado.className.split(/\s+/)).toContain('empty:!mt-0')
    expect(estado).not.toHaveAttribute('hidden')
    expect(estado.className).not.toMatch(/(^|\s)(hidden|sr-only)(\s|$)/)
  })

  it('con código y alResponder: lo llama tras enviar, no refresca la página y el aviso es el corto', async () => {
    const alResponder = vi.fn().mockResolvedValue(true)
    render(<ConversacionCaso caso={caso()} modo={porCodigo} alResponder={alResponder} />)
    const estado = screen.getByRole('status')
    await userEvent.type(screen.getByLabelText('Tu respuesta'), 'Otra cosa')
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }))
    expect(alResponder).toHaveBeenCalledTimes(1)
    expect(m.refresh).not.toHaveBeenCalled()
    // El mismo nodo: solo cambió su texto.
    expect(screen.getByRole('status')).toBe(estado)
    expect(estado).toHaveTextContent(/^Tu mensaje se envió a Recursos Humanos\.$/)
  })

  it('con código, si la conversación no se pudo actualizar, el aviso dice cuándo se verá', async () => {
    const alResponder = vi.fn().mockResolvedValue(false)
    const { unmount } = render(<ConversacionCaso caso={caso()} modo={porCodigo} alResponder={alResponder} />)
    await userEvent.type(screen.getByLabelText('Tu respuesta'), 'Otra cosa')
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }))
    expect(screen.getByRole('status')).toHaveTextContent('Lo verás la próxima vez que entres con tu código.')
    unmount()

    // Sin alResponder pasa lo mismo.
    render(<ConversacionCaso caso={caso()} modo={porCodigo} />)
    await userEvent.type(screen.getByLabelText('Tu respuesta'), 'Otra cosa')
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }))
    expect(screen.getByRole('status')).toHaveTextContent('Lo verás la próxima vez que entres con tu código.')
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('si alResponder lanza, el mensaje igual se dio por enviado (sin error) y se dice cuándo se verá', async () => {
    const alResponder = vi.fn().mockRejectedValue(new Error('red'))
    render(<ConversacionCaso caso={caso()} modo={porCodigo} alResponder={alResponder} />)
    await userEvent.type(screen.getByLabelText('Tu respuesta'), 'Otra cosa')
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }))
    expect(screen.getByRole('status')).toHaveTextContent('Lo verás la próxima vez que entres con tu código.')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByLabelText('Tu respuesta')).toHaveValue('')
  })

  it('con un error de la acción no se llama a alResponder', async () => {
    m.responderPorCodigo.mockResolvedValue({ ok: false, error: 'Este caso ya está cerrado: no se puede responder' })
    const alResponder = vi.fn().mockResolvedValue(true)
    render(<ConversacionCaso caso={caso()} modo={porCodigo} alResponder={alResponder} />)
    await userEvent.type(screen.getByLabelText('Tu respuesta'), 'Mi texto')
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }))
    expect(alResponder).not.toHaveBeenCalled()
  })

  it('con nombre no se usa alResponder: se refresca la página', async () => {
    const alResponder = vi.fn().mockResolvedValue(true)
    render(<ConversacionCaso caso={caso()} modo={conNombre} alResponder={alResponder} />)
    await userEvent.type(screen.getByLabelText('Tu respuesta'), 'Mi texto')
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }))
    expect(alResponder).not.toHaveBeenCalled()
    expect(m.refresh).toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent(/^Tu mensaje se envió a Recursos Humanos\.$/)
  })

  it('si la acción no responde, el error es el genérico de responder y el texto se conserva', async () => {
    m.responderMiCaso.mockRejectedValue(new Error('red'))
    render(<ConversacionCaso caso={caso()} modo={conNombre} />)
    await userEvent.type(screen.getByLabelText('Tu respuesta'), 'Mi texto')
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }))
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo enviar tu mensaje, inténtalo de nuevo')
    expect(screen.getByLabelText('Tu respuesta')).toHaveValue('Mi texto')
  })

  it('con la caja vacía no se envía nada', async () => {
    render(<ConversacionCaso caso={caso()} modo={conNombre} />)
    expect(screen.getByRole('button', { name: /enviar/i })).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Tu respuesta'), '   ')
    expect(screen.getByRole('button', { name: /enviar/i })).toBeDisabled()
    expect(m.responderMiCaso).not.toHaveBeenCalled()
  })
})
