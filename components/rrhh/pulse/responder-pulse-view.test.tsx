// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { EncuestaParaResponder } from '@/lib/rrhh/pulse/tipos'
import { ResponderPulseView } from './responder-pulse-view'

const m = vi.hoisted(() => ({ responderPulse: vi.fn(), refresh: vi.fn() }))
vi.mock('@/lib/rrhh/pulse/pulse-actions', () => ({ responderPulse: m.responderPulse }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

const ENCUESTA: EncuestaParaResponder = {
  id: 'r1', nombre: 'Clima de octubre', cierra: '2026-10-31',
  preguntas: [
    { orden: 1, texto: 'Me siento parte de mi equipo', tipo: 'escala' },
    { orden: 2, texto: '¿Recomendarías MPL como lugar para trabajar?', tipo: 'enps' },
    { orden: 3, texto: '¿Qué cambiarías?', tipo: 'abierta' },
    { orden: 4, texto: 'Quiero que RRHH me contacte', tipo: 'contacto' },
  ],
}
const grupo = (nombre: string) => screen.getByRole('group', { name: nombre })
async function responderObligatorias() {
  await userEvent.click(within(grupo('Me siento parte de mi equipo')).getByRole('radio', { name: '4' }))
  await userEvent.click(within(grupo('¿Recomendarías MPL como lugar para trabajar?')).getByRole('radio', { name: '9' }))
}

beforeEach(() => {
  vi.clearAllMocks()
  m.responderPulse.mockResolvedValue({ ok: true })
})

describe('ResponderPulseView', () => {
  it('sin encuestas lo dice', () => {
    render(<ResponderPulseView encuestas={[]} />)
    expect(screen.getByText('No tienes encuestas Pulse pendientes')).toBeInTheDocument()
  })

  it('la escala tiene 5 opciones y el eNPS 11', () => {
    render(<ResponderPulseView encuestas={[ENCUESTA]} />)
    expect(within(grupo('Me siento parte de mi equipo')).getAllByRole('radio')).toHaveLength(5)
    expect(within(grupo('¿Recomendarías MPL como lugar para trabajar?')).getAllByRole('radio')).toHaveLength(11)
  })

  it('dice que es anónima antes de responder', () => {
    render(<ResponderPulseView encuestas={[ENCUESTA]} />)
    expect(screen.getByText(/sin tu nombre y sin la hora/)).toBeInTheDocument()
  })

  it('el botón espera a las preguntas obligatorias', async () => {
    render(<ResponderPulseView encuestas={[ENCUESTA]} />)
    const enviar = screen.getByRole('button', { name: 'Enviar respuestas' })
    expect(enviar).toBeDisabled()
    await responderObligatorias()
    expect(enviar).toBeEnabled()
  })

  it('manda solo pregunta y valor, sin nombre', async () => {
    render(<ResponderPulseView encuestas={[ENCUESTA]} />)
    await responderObligatorias()
    await userEvent.type(screen.getByRole('textbox', { name: '¿Qué cambiarías?' }), 'Más café')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar respuestas' }))
    expect(m.responderPulse).toHaveBeenCalledWith({
      rondaId: 'r1',
      respuestas: [{ orden: 1, valor: 4 }, { orden: 2, valor: 9 }, { orden: 3, texto: 'Más café' }],
      contacto: { pedir: false, mensaje: '' },
    })
  })

  it('pedir contacto avisa que va con nombre y manda el mensaje aparte', async () => {
    render(<ResponderPulseView encuestas={[ENCUESTA]} />)
    await responderObligatorias()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Quiero que RRHH me contacte' }))
    expect(screen.getByText(/va con tu nombre y solo lo ve RRHH/)).toBeInTheDocument()
    await userEvent.type(screen.getByRole('textbox', { name: 'Mensaje para RRHH' }), 'Llámenme')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar respuestas' }))
    const arg = m.responderPulse.mock.calls[0]![0] as { respuestas: unknown[]; contacto: unknown }
    expect(arg.contacto).toEqual({ pedir: true, mensaje: 'Llámenme' })
    expect(JSON.stringify(arg.respuestas)).not.toContain('Llámenme')
  })

  it('un error de la acción se muestra', async () => {
    m.responderPulse.mockResolvedValue({ ok: false, error: 'Ya respondiste esta encuesta' })
    render(<ResponderPulseView encuestas={[ENCUESTA]} />)
    await responderObligatorias()
    await userEvent.click(screen.getByRole('button', { name: 'Enviar respuestas' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya respondiste esta encuesta')
  })

  it('un error no borra lo que la persona ya contestó', async () => {
    m.responderPulse.mockResolvedValue({ ok: false, error: 'Falló' })
    render(<ResponderPulseView encuestas={[ENCUESTA]} />)
    await responderObligatorias()
    await userEvent.type(screen.getByRole('textbox', { name: '¿Qué cambiarías?' }), 'Más café')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar respuestas' }))
    await screen.findByRole('alert')
    expect(within(grupo('Me siento parte de mi equipo')).getByRole('radio', { name: '4' })).toBeChecked()
    expect(screen.getByRole('textbox', { name: '¿Qué cambiarías?' })).toHaveValue('Más café')
  })

  it('mientras envía, el botón no deja mandar dos veces', async () => {
    m.responderPulse.mockReturnValue(new Promise(() => {}))
    render(<ResponderPulseView encuestas={[ENCUESTA]} />)
    await responderObligatorias()
    const enviar = screen.getByRole('button', { name: 'Enviar respuestas' })
    await userEvent.click(enviar)
    expect(enviar).toBeDisabled()
    await userEvent.click(enviar)
    expect(m.responderPulse).toHaveBeenCalledTimes(1)
  })

  it('al terminar agradece y refresca (el pendiente de Inicio se va)', async () => {
    render(<ResponderPulseView encuestas={[ENCUESTA]} />)
    await responderObligatorias()
    await userEvent.click(screen.getByRole('button', { name: 'Enviar respuestas' }))
    expect(await screen.findByText(/Gracias, tu respuesta a «Clima de octubre» quedó registrada/)).toBeInTheDocument()
    expect(m.refresh).toHaveBeenCalled()
  })

  it('la confirmación sobrevive al refresh: la encuesta respondida ya no llega en `encuestas`', async () => {
    const { rerender } = render(<ResponderPulseView encuestas={[ENCUESTA]} />)
    await responderObligatorias()
    await userEvent.click(screen.getByRole('button', { name: 'Enviar respuestas' }))
    await screen.findByText(/Gracias, tu respuesta a «Clima de octubre»/)
    rerender(<ResponderPulseView encuestas={[]} />)
    expect(screen.getByText(/Gracias, tu respuesta a «Clima de octubre»/)).toBeInTheDocument()
    expect(screen.getByText(/solo se ven en grupos de 5/)).toBeInTheDocument()
    expect(screen.queryByText('No tienes encuestas Pulse pendientes')).not.toBeInTheDocument()
  })

  it('con dos encuestas, responder una deja su confirmación y la otra sigue disponible', async () => {
    const otra: EncuestaParaResponder = { ...ENCUESTA, id: 'r2', nombre: 'Otra ronda' }
    const { rerender } = render(<ResponderPulseView encuestas={[ENCUESTA, otra]} />)
    await userEvent.click(within(within(screen.getByRole('form', { name: 'Clima de octubre' }))
      .getByRole('group', { name: 'Me siento parte de mi equipo' })).getByRole('radio', { name: '4' }))
    await userEvent.click(within(within(screen.getByRole('form', { name: 'Clima de octubre' }))
      .getByRole('group', { name: '¿Recomendarías MPL como lugar para trabajar?' })).getByRole('radio', { name: '9' }))
    await userEvent.click(within(screen.getByRole('form', { name: 'Clima de octubre' })).getByRole('button', { name: 'Enviar respuestas' }))
    await screen.findByText(/Gracias, tu respuesta a «Clima de octubre»/)
    rerender(<ResponderPulseView encuestas={[otra]} />)
    expect(screen.getByText(/Gracias, tu respuesta a «Clima de octubre»/)).toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'Otra ronda' })).toBeInTheDocument()
  })

  it('el mensaje de contacto es obligatorio: sin él no se llama a la acción y se conservan las respuestas', async () => {
    render(<ResponderPulseView encuestas={[ENCUESTA]} />)
    await responderObligatorias()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Quiero que RRHH me contacte' }))
    const campo = screen.getByRole('textbox', { name: /Mensaje para RRHH/ })
    expect(campo).toBeRequired()
    expect(campo).not.toHaveAccessibleName(/opcional/)
    expect(screen.getByText(/obligatorio/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Enviar respuestas' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Escribe cómo quieres que te contacten')
    expect(m.responderPulse).not.toHaveBeenCalled()
    expect(within(grupo('Me siento parte de mi equipo')).getByRole('radio', { name: '4' })).toBeChecked()
  })

  it('desmarcar el contacto después de escribir no manda el mensaje', async () => {
    render(<ResponderPulseView encuestas={[ENCUESTA]} />)
    await responderObligatorias()
    const casilla = screen.getByRole('checkbox', { name: 'Quiero que RRHH me contacte' })
    await userEvent.click(casilla)
    await userEvent.type(screen.getByRole('textbox', { name: /Mensaje para RRHH/ }), 'Llámenme')
    await userEvent.click(casilla)
    await userEvent.click(screen.getByRole('button', { name: 'Enviar respuestas' }))
    expect(m.responderPulse.mock.calls[0]![0].contacto).toEqual({ pedir: false, mensaje: '' })
  })

  it('un segundo clic con la acción pendiente no la llama otra vez (promesa diferida)', async () => {
    let resolver!: (v: { ok: true }) => void
    m.responderPulse.mockReturnValue(new Promise(r => { resolver = r }))
    render(<ResponderPulseView encuestas={[ENCUESTA]} />)
    await responderObligatorias()
    const enviar = screen.getByRole('button', { name: 'Enviar respuestas' })
    await userEvent.click(enviar)
    await userEvent.click(enviar)
    await userEvent.click(enviar)
    expect(m.responderPulse).toHaveBeenCalledTimes(1)
    resolver({ ok: true })
    expect(await screen.findByText(/Gracias, tu respuesta a/)).toBeInTheDocument()
    expect(m.responderPulse).toHaveBeenCalledTimes(1)
  })
})
