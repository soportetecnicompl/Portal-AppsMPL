// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { CuestionarioDe } from '@/lib/rrhh/evaluaciones/mis-evaluaciones-server'
import type { PreguntaDelCuestionario, RespuestaDada } from '@/lib/rrhh/evaluaciones/respuestas'
import { CuestionarioView } from './cuestionario-view'

const m = vi.hoisted(() => ({
  guardarRespuesta: vi.fn(), enviarEvaluacion: vi.fn(), guardarCambios: vi.fn(), push: vi.fn(),
  guardarNotasJefatura: vi.fn(),
}))
vi.mock('@/lib/rrhh/evaluaciones/mis-evaluaciones-actions', () => ({
  guardarRespuesta: m.guardarRespuesta, enviarEvaluacion: m.enviarEvaluacion, guardarCambios: m.guardarCambios,
}))
vi.mock('@/lib/rrhh/evaluaciones/recibida-actions', () => ({ guardarNotasJefatura: m.guardarNotasJefatura }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: m.push, refresh: vi.fn() }) }))

const NIVELES = ['Rara vez', 'A veces', 'Siempre']
const pregunta = (n: number, o: Partial<PreguntaDelCuestionario> = {}): PreguntaDelCuestionario => ({
  id: `q${n}`, seccion: n <= 3 ? 'Liderazgo' : 'Resultados', seccionOrden: n <= 3 ? 1 : 2, orden: n,
  texto: `Texto de la pregunta ${n}`, tipo: 'niveles', niveles: NIVELES, obligatoria: true, permiteSinInfo: false, ...o,
})
const PREGUNTAS: PreguntaDelCuestionario[] = [
  pregunta(1, { permiteSinInfo: true }),
  pregunta(2, { tipo: 'escala5', niveles: [] }),
  pregunta(3),
  pregunta(4),
  pregunta(5, { tipo: 'texto', niveles: [], obligatoria: false }),
]

const dada = (preguntaId: string, valor: number | null, o: Partial<RespuestaDada> = {}): RespuestaDada =>
  ({ preguntaId, valor, sinInfo: false, comentario: '', ...o })

const datos = (o: {
  tipo?: 'auto' | 'lider' | 'equipo'; estado?: 'pendiente' | 'en_curso' | 'enviada'; abierto?: boolean
  respuestas?: RespuestaDada[]; preguntas?: PreguntaDelCuestionario[]; nombre?: string
  auto?: RespuestaDada[] | null; notas?: { comentario: string; plan: string } | null
  firmada?: boolean; bloqueadaPorFirma?: boolean
} = {}): CuestionarioDe => {
  const preguntas = o.preguntas ?? PREGUNTAS
  const estado = o.estado ?? 'pendiente'
  return {
    asignacion: {
      id: 'asig-1', tipo: o.tipo ?? 'equipo', estado,
      enviadaEl: estado === 'enviada' ? '2026-12-05T15:00:00Z' : null,
      evaluado: { id: 'p-1', nombre: o.nombre ?? 'Berta Equipo', puesto: 'Analista' },
      total: 4, respondidas: 0,
    },
    ciclo: { id: 'c1', nombre: 'Ciclo 2026', cierre: '2026-12-31', abierto: o.abierto ?? true },
    preguntas,
    respuestas: o.respuestas ?? [],
    autoevaluacionDeLaPersona: o.auto ? { respuestas: o.auto } : null,
    notas: o.notas ?? null, firmada: o.firmada ?? false,
    bloqueadaPorFirma: o.bloqueadaPorFirma ?? o.firmada ?? false,
  }
}

const TODAS_BIEN: RespuestaDada[] = [dada('q1', 3), dada('q2', 4), dada('q3', 2), dada('q4', 1)]
const barra = () => within(screen.getByRole('region', { name: 'Acciones del cuestionario' }))
const tarjeta = (n: number) => screen.getByRole('article', { name: new RegExp(`^Pregunta ${n}:`) })
const opcion = (n: number, nombre: string | RegExp) => within(tarjeta(n)).getByRole('button', { name: nombre })

beforeEach(() => {
  vi.clearAllMocks()
  m.guardarRespuesta.mockResolvedValue({ ok: true, respondidas: 1, total: 4 })
  m.enviarEvaluacion.mockResolvedValue({ ok: true, pendientes: 2 })
  m.guardarCambios.mockResolvedValue({ ok: true })
  m.guardarNotasJefatura.mockResolvedValue({ ok: true })
  Element.prototype.scrollIntoView = vi.fn()
  window.scrollTo = vi.fn()
})

describe('CuestionarioView', () => {
  it('elegir una opción llama a guardarRespuesta con los argumentos exactos y actualiza «n de N respondidas»', async () => {
    const u = userEvent.setup()
    render(<CuestionarioView datos={datos()} />)
    expect(screen.getByText('0 de 4 respondidas')).toBeInTheDocument()
    await u.click(opcion(1, 'Opción 2: A veces'))
    expect(m.guardarRespuesta).toHaveBeenCalledTimes(1)
    expect(m.guardarRespuesta).toHaveBeenCalledWith('asig-1', { preguntaId: 'q1', valor: 2 })
    expect(opcion(1, 'Opción 2: A veces')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('1 de 4 respondidas')).toBeInTheDocument()
    await u.click(opcion(2, 'Opción 5'))
    expect(m.guardarRespuesta).toHaveBeenLastCalledWith('asig-1', { preguntaId: 'q2', valor: 5 })
  })

  it('elegir «No cuento con la información…» llama con sinInfo: true y la ficha solo existe si la pregunta lo permite', async () => {
    const u = userEvent.setup()
    render(<CuestionarioView datos={datos()} />)
    const nombre = /No cuento con la información suficiente para responder esta pregunta/
    expect(within(tarjeta(2)).queryByRole('button', { name: nombre })).not.toBeInTheDocument()
    expect(within(tarjeta(5)).queryByRole('button', { name: nombre })).not.toBeInTheDocument()
    await u.click(opcion(1, nombre))
    expect(m.guardarRespuesta).toHaveBeenCalledWith('asig-1', { preguntaId: 'q1', sinInfo: true })
    expect(opcion(1, nombre)).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('1 de 4 respondidas')).toBeInTheDocument()
  })

  it('el comentario se guarda al salir del campo y muestra el contador y el límite de 2000', async () => {
    const u = userEvent.setup()
    render(<CuestionarioView datos={datos()} />)
    const campo = within(tarjeta(5)).getByRole('textbox')
    expect(within(tarjeta(5)).getByText('0 / 2000')).toBeInTheDocument()
    await u.type(campo, 'Buen trabajo')
    expect(within(tarjeta(5)).getByText('12 / 2000')).toBeInTheDocument()
    expect(m.guardarRespuesta).not.toHaveBeenCalled()
    await u.tab()
    expect(m.guardarRespuesta).toHaveBeenCalledTimes(1)
    expect(m.guardarRespuesta).toHaveBeenCalledWith('asig-1', { preguntaId: 'q5', comentario: 'Buen trabajo' })
    expect(campo).toHaveAttribute('maxlength', '2000')
  })

  it('la ayuda de una pregunta de texto depende de si es obligatoria', () => {
    const { unmount } = render(<CuestionarioView datos={datos()} />)
    expect(within(tarjeta(5)).getByText('Puedes dejarlo en blanco si no tienes nada que agregar.')).toBeInTheDocument()
    expect(within(tarjeta(5)).queryByText('Esta pregunta es obligatoria.')).not.toBeInTheDocument()
    unmount()
    render(<CuestionarioView datos={datos({ preguntas: [...PREGUNTAS.slice(0, 4), pregunta(5, { tipo: 'texto', niveles: [], obligatoria: true })] })} />)
    expect(within(tarjeta(5)).getByText('Esta pregunta es obligatoria.')).toBeInTheDocument()
    expect(within(tarjeta(5)).queryByText(/Puedes dejarlo en blanco/)).not.toBeInTheDocument()
  })

  it('un guardado fallido no deshace una opción más nueva de la misma pregunta', async () => {
    const u = userEvent.setup()
    let fallaA!: (v: { ok: false; error: string }) => void
    let okB!: (v: { ok: true; respondidas: number; total: number }) => void
    m.guardarRespuesta
      .mockImplementationOnce(() => new Promise(r => { fallaA = r }))
      .mockImplementationOnce(() => new Promise(r => { okB = r }))
    render(<CuestionarioView datos={datos()} />)
    await u.click(opcion(1, 'Opción 1: Rara vez'))
    await u.click(opcion(1, 'Opción 2: A veces'))
    await waitFor(() => expect(m.guardarRespuesta).toHaveBeenCalledTimes(2))
    // La A falla mientras la B todavía se está guardando.
    await act(async () => { fallaA({ ok: false, error: 'Sin conexión' }) })
    expect(await barra().findByRole('alert')).toHaveTextContent('Sin conexión')
    await act(async () => { okB({ ok: true, respondidas: 1, total: 4 }) })
    expect(opcion(1, 'Opción 2: A veces')).toHaveAttribute('aria-pressed', 'true')
    expect(opcion(1, 'Opción 1: Rara vez')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText('1 de 4 respondidas')).toBeInTheDocument()
  })

  it('«Enviar evaluación» con obligatorias faltantes no abre el diálogo y dice cuántas faltan; con todo respondido abre el diálogo y «Sí, enviar» llama a enviarEvaluacion una sola vez aunque se haga doble clic, y muestra la pantalla final', async () => {
    const u = userEvent.setup()
    let liberar: (v: unknown) => void = () => {}
    m.enviarEvaluacion.mockReturnValue(new Promise(r => { liberar = r }))
    render(<CuestionarioView datos={datos({ respuestas: [dada('q1', 3), dada('q2', 4)] })} />)
    await u.click(screen.getByRole('button', { name: 'Enviar evaluación' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText(/Te faltan 2 preguntas obligatorias/)).toBeInTheDocument()
    expect(m.enviarEvaluacion).not.toHaveBeenCalled()

    await u.click(opcion(3, 'Opción 2: A veces'))
    await u.click(opcion(4, 'Opción 1: Rara vez'))
    expect(screen.getByText('Todo listo, ya puedes enviar.')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Enviar evaluación' }))
    const dlg = screen.getByRole('dialog', { name: '¿Enviar tu evaluación?' })
    expect(within(dlg).getByRole('button', { name: 'Volver' })).toHaveFocus()
    const si = within(dlg).getByRole('button', { name: 'Sí, enviar' })
    act(() => { fireEvent.click(si); fireEvent.click(si) })
    await act(async () => { liberar({ ok: true, pendientes: 2 }) })
    expect(m.enviarEvaluacion).toHaveBeenCalledTimes(1)
    expect(m.enviarEvaluacion).toHaveBeenCalledWith('asig-1')
    expect(await screen.findByText('Listo, gracias por tu evaluación')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver mis evaluaciones' })).toHaveAttribute('href', '/portales/rrhh/mis-evaluaciones')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Ver lo que respondí' }))
    expect(screen.getByText('Solo lectura')).toBeInTheDocument()
    expect(screen.getByText(/Enviada el/)).toBeInTheDocument()
    expect(screen.queryByText('Esta evaluación no se envió.')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Editar mis respuestas' })).toBeInTheDocument()
  })

  it('el diálogo de la evaluación al líder dice que es anónima y el de las demás nombra a la persona evaluada', async () => {
    const u = userEvent.setup()
    const { unmount } = render(<CuestionarioView datos={datos({ tipo: 'lider', nombre: 'Luis Jefe', respuestas: TODAS_BIEN })} />)
    await u.click(screen.getByRole('button', { name: 'Enviar evaluación' }))
    expect(within(screen.getByRole('dialog')).getByText(/anónima/)).toBeInTheDocument()
    unmount()
    render(<CuestionarioView datos={datos({ tipo: 'equipo', nombre: 'Berta Equipo', respuestas: TODAS_BIEN })} />)
    await u.click(screen.getByRole('button', { name: 'Enviar evaluación' }))
    const dlg = screen.getByRole('dialog')
    expect(within(dlg).getByText(/Berta Equipo/)).toBeInTheDocument()
    expect(within(dlg).queryByText(/anónima/)).not.toBeInTheDocument()
  })

  it('los puntos numerados llevan a su pregunta y reflejan respondidas', async () => {
    const u = userEvent.setup()
    render(<CuestionarioView datos={datos({ respuestas: [dada('q2', 4)] })} />)
    expect(screen.getByRole('button', { name: 'Ir a la pregunta 2, respondida' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ir a la pregunta 1, sin responder' })).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Ir a la pregunta 3, sin responder' }))
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
    expect(tarjeta(3)).toHaveFocus()
    await u.click(opcion(1, 'Opción 1: Rara vez'))
    expect(screen.getByRole('button', { name: 'Ir a la pregunta 1, respondida' })).toBeInTheDocument()
  })

  it('el aviso de hito aparece al cruzar 50 % y no al volver a pasar por él', async () => {
    const u = userEvent.setup()
    render(<CuestionarioView datos={datos({ respuestas: [dada('q1', 3)] })} />)
    await u.click(opcion(2, 'Opción 4'))
    expect(await screen.findByText(/Llegaste al 50 %/)).toBeInTheDocument()
    // Cambiar una respuesta ya dada no cruza nada.
    await u.click(opcion(2, 'Opción 2'))
    await u.click(opcion(1, 'Opción 1: Rara vez'))
    expect(screen.getAllByText(/Llegaste al 50 %/)).toHaveLength(1)
    // Al cerrarlo y seguir, el siguiente es el de 75 %, no otra vez el de 50 %.
    await u.click(screen.getByRole('button', { name: 'Cerrar aviso' }))
    await u.click(opcion(3, 'Opción 2: A veces'))
    expect(screen.queryByText(/Llegaste al 50 %/)).not.toBeInTheDocument()
    expect(screen.getByText(/Llegaste al 75 %/)).toBeInTheDocument()
  })

  it('un error de acción se muestra en pantalla y no avanza', async () => {
    const u = userEvent.setup()
    m.guardarRespuesta.mockResolvedValue({ ok: false, error: 'El ciclo ya cerró' })
    render(<CuestionarioView datos={datos()} />)
    await u.click(opcion(1, 'Opción 3: Siempre'))
    expect(await barra().findByRole('alert')).toHaveTextContent('El ciclo ya cerró')
    expect(opcion(1, 'Opción 3: Siempre')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText('0 de 4 respondidas')).toBeInTheDocument()
  })

  it('un error al enviar se muestra, no muestra la pantalla final y permite reintentar', async () => {
    const u = userEvent.setup()
    m.enviarEvaluacion.mockResolvedValueOnce({ ok: false, error: 'No se pudo enviar' })
    render(<CuestionarioView datos={datos({ respuestas: TODAS_BIEN })} />)
    await u.click(screen.getByRole('button', { name: 'Enviar evaluación' }))
    await u.click(screen.getByRole('button', { name: 'Sí, enviar' }))
    expect(await barra().findByRole('alert')).toHaveTextContent('No se pudo enviar')
    expect(screen.queryByText('Listo, gracias por tu evaluación')).not.toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Enviar evaluación' }))
    await u.click(screen.getByRole('button', { name: 'Sí, enviar' }))
    expect(await screen.findByText('Listo, gracias por tu evaluación')).toBeInTheDocument()
    expect(m.enviarEvaluacion).toHaveBeenCalledTimes(2)
  })

  it('en solo lectura no hay fichas editables y «Editar mis respuestas» solo aparece con el ciclo abierto; con ciclo cerrado no aparece', () => {
    const { unmount } = render(<CuestionarioView datos={datos({ estado: 'enviada', respuestas: TODAS_BIEN })} />)
    expect(screen.getByText('Solo lectura')).toBeInTheDocument()
    expect(screen.getByText(/diciembre de 2026/)).toBeInTheDocument()
    expect(document.querySelectorAll('[aria-pressed]')).toHaveLength(0)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Editar mis respuestas' })).toBeInTheDocument()
    unmount()
    render(<CuestionarioView datos={datos({ estado: 'enviada', abierto: false, respuestas: TODAS_BIEN })} />)
    expect(screen.getByText('Solo lectura')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Editar mis respuestas' })).not.toBeInTheDocument()
    expect(document.querySelectorAll('[aria-pressed]')).toHaveLength(0)
  })

  it('en edición no se llama a guardarRespuesta; «Cancelar» descarta; «Guardar cambios» confirma y llama a guardarCambios con la lista completa exacta', async () => {
    const u = userEvent.setup()
    const previas = [...TODAS_BIEN, dada('q5', null, { comentario: 'Vale' })]
    render(<CuestionarioView datos={datos({ estado: 'enviada', respuestas: previas })} />)
    await u.click(screen.getByRole('button', { name: 'Editar mis respuestas' }))
    expect(screen.getByText('Los cambios solo se aplican cuando pulses Guardar cambios')).toBeInTheDocument()

    await u.click(opcion(1, 'Opción 1: Rara vez'))
    await u.click(opcion(1, /No cuento con la información suficiente/))
    expect(m.guardarRespuesta).not.toHaveBeenCalled()

    // Cancelar descarta: al volver a editar está lo original.
    await u.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(m.guardarCambios).not.toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: 'Editar mis respuestas' }))
    expect(opcion(1, 'Opción 3: Siempre')).toHaveAttribute('aria-pressed', 'true')

    await u.click(opcion(1, 'Opción 2: A veces'))
    await u.click(opcion(3, 'Opción 3: Siempre'))
    const campo = within(tarjeta(5)).getByRole('textbox')
    await u.clear(campo)
    await u.type(campo, 'Nuevo')
    await u.tab()
    expect(m.guardarRespuesta).not.toHaveBeenCalled()

    await u.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    const dlg = screen.getByRole('dialog', { name: '¿Guardar los cambios?' })
    expect(within(dlg).getByText('Vas a reemplazar tus respuestas anteriores.')).toBeInTheDocument()
    expect(m.guardarCambios).not.toHaveBeenCalled()
    await u.click(within(dlg).getByRole('button', { name: 'Sí, guardar' }))
    expect(m.guardarCambios).toHaveBeenCalledTimes(1)
    expect(m.guardarCambios).toHaveBeenCalledWith('asig-1', [
      { preguntaId: 'q1', valor: 2 },
      { preguntaId: 'q2', valor: 4 },
      { preguntaId: 'q3', valor: 3 },
      { preguntaId: 'q4', valor: 1 },
      { preguntaId: 'q5', comentario: 'Nuevo' },
    ])
    expect(await screen.findByText('Solo lectura')).toBeInTheDocument()
  })

  it('en edición un error de guardarCambios se muestra y se sigue editando', async () => {
    const u = userEvent.setup()
    m.guardarCambios.mockResolvedValue({ ok: false, error: 'No se pudieron guardar los cambios' })
    render(<CuestionarioView datos={datos({ estado: 'enviada', respuestas: TODAS_BIEN })} />)
    await u.click(screen.getByRole('button', { name: 'Editar mis respuestas' }))
    await u.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await u.click(screen.getByRole('button', { name: 'Sí, guardar' }))
    expect(await barra().findByRole('alert')).toHaveTextContent('No se pudieron guardar los cambios')
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument()
  })

  it('los textos usan el texto ya resuelto en el servidor (la vista solo muestra `texto`)', () => {
    render(<CuestionarioView datos={datos({
      tipo: 'lider', nombre: 'Luis Jefe',
      preguntas: [pregunta(1, { texto: 'Comunica con claridad' })],
    })} />)
    expect(screen.getByText('Comunica con claridad')).toBeInTheDocument()
    expect(screen.getByText('Elige lo que mejor describa a Luis Jefe')).toBeInTheDocument()
  })

  it('un comentario cuyo autoguardado falló se vuelve a guardar al enviar y, si falla otra vez, se bloquea el envío', async () => {
    const u = userEvent.setup()
    m.guardarRespuesta.mockResolvedValue({ ok: false, error: 'Sin conexión' })
    render(<CuestionarioView datos={datos({ respuestas: TODAS_BIEN })} />)
    await u.type(within(tarjeta(5)).getByRole('textbox'), 'Importante')
    await u.tab()
    expect(m.guardarRespuesta).toHaveBeenCalledTimes(1)
    await u.click(screen.getByRole('button', { name: 'Enviar evaluación' }))
    await u.click(screen.getByRole('button', { name: 'Sí, enviar' }))
    expect(m.guardarRespuesta).toHaveBeenCalledTimes(2)
    expect(m.guardarRespuesta).toHaveBeenLastCalledWith('asig-1', { preguntaId: 'q5', comentario: 'Importante' })
    expect(m.enviarEvaluacion).not.toHaveBeenCalled()
    expect(await barra().findByRole('alert')).toHaveTextContent('Sin conexión')
    // Con conexión otra vez el reintento pasa y se envía.
    m.guardarRespuesta.mockResolvedValue({ ok: true, respondidas: 4, total: 4 })
    await u.click(screen.getByRole('button', { name: 'Enviar evaluación' }))
    await u.click(screen.getByRole('button', { name: 'Sí, enviar' }))
    expect(m.enviarEvaluacion).toHaveBeenCalledTimes(1)
  })

  it('«Guardar y volver» no sale si un comentario no se pudo guardar', async () => {
    const u = userEvent.setup()
    m.guardarRespuesta.mockResolvedValue({ ok: false, error: 'Sin conexión' })
    render(<CuestionarioView datos={datos()} />)
    await u.type(within(tarjeta(5)).getByRole('textbox'), 'Hola')
    await u.click(screen.getByRole('button', { name: 'Guardar y volver' }))
    expect(m.push).not.toHaveBeenCalled()
    expect(await barra().findByRole('alert')).toHaveTextContent('Sin conexión')
  })

  it('el aviso de hito no se repite al volver a pasar por el mismo porcentaje', async () => {
    const u = userEvent.setup()
    const preguntas = [pregunta(1), pregunta(2), pregunta(3, { tipo: 'texto', niveles: [] }), pregunta(4, { tipo: 'texto', niveles: [] })]
    render(<CuestionarioView datos={datos({ preguntas })} />)
    await u.click(opcion(1, 'Opción 1: Rara vez'))
    await u.click(opcion(2, 'Opción 1: Rara vez'))
    await u.click(barra().getByRole('button', { name: 'Cerrar aviso' }))
    const campo = within(tarjeta(3)).getByRole('textbox')
    await u.type(campo, 'a')
    await u.tab()
    expect(await barra().findByText(/Llegaste al 75 %/)).toBeInTheDocument()
    await u.click(barra().getByRole('button', { name: 'Cerrar aviso' }))
    await u.clear(campo)
    await u.tab()
    await u.type(campo, 'b')
    await u.tab()
    await waitFor(() => expect(m.guardarRespuesta).toHaveBeenCalledTimes(5))
    expect(screen.queryByText(/Llegaste al 75 %/)).not.toBeInTheDocument()
  })

  it('«Guardar y volver» espera lo pendiente y regresa a la lista', async () => {
    const u = userEvent.setup()
    render(<CuestionarioView datos={datos()} />)
    await u.click(opcion(1, 'Opción 1: Rara vez'))
    await u.click(screen.getByRole('button', { name: 'Guardar y volver' }))
    await waitFor(() => expect(m.push).toHaveBeenCalledWith('/portales/rrhh/mis-evaluaciones'))
  })
})

describe('CuestionarioView: evaluación hacia abajo (equipo)', () => {
  const NOTAS = { comentario: '', plan: '' }
  const campoComentario = () => screen.getByRole('textbox', { name: 'Tu comentario para Berta Equipo' })
  const campoPlan = () => screen.getByRole('textbox', { name: 'Plan de acción' })

  it('en una evaluación de equipo la respuesta de la persona aparece bajo cada pregunta cuando viene en los datos y no aparece cuando es null', () => {
    const auto = [
      dada('q1', 2), dada('q2', 4), dada('q3', null, { sinInfo: true }), dada('q5', null, { comentario: 'Aprendí mucho' }),
    ]
    const { unmount } = render(<CuestionarioView datos={datos({ notas: NOTAS, auto })} />)
    expect(within(tarjeta(1)).getByText('Berta Equipo respondió: 2. A veces')).toBeInTheDocument()
    expect(within(tarjeta(2)).getByText('Berta Equipo respondió: 4')).toBeInTheDocument()
    expect(within(tarjeta(3)).getByText('Berta Equipo respondió: No cuento con información suficiente')).toBeInTheDocument()
    expect(within(tarjeta(4)).queryByText(/respondió/)).not.toBeInTheDocument()
    expect(within(tarjeta(5)).getByText('Berta Equipo respondió: Aprendí mucho')).toBeInTheDocument()
    unmount()
    render(<CuestionarioView datos={datos({ notas: NOTAS, auto: null })} />)
    expect(screen.queryByText(/respondió:/)).not.toBeInTheDocument()
  })

  it('los campos comentario y plan solo existen en evaluaciones de equipo, muestran su contador n / 2000 y guardan al salir del campo con guardarNotasJefatura(asignacionId, { comentario, plan }) exactos', async () => {
    const u = userEvent.setup()
    render(<CuestionarioView datos={datos({ notas: NOTAS })} />)
    expect(screen.getAllByText('0 / 2000')).toHaveLength(3) // la pregunta de texto y los dos campos
    await u.type(campoComentario(), 'Gran año')
    expect(screen.getByText('8 / 2000')).toBeInTheDocument()
    expect(campoComentario()).toHaveAttribute('maxlength', '2000')
    expect(m.guardarNotasJefatura).not.toHaveBeenCalled()
    await u.tab()
    expect(m.guardarNotasJefatura).toHaveBeenCalledTimes(1)
    expect(m.guardarNotasJefatura).toHaveBeenLastCalledWith('asig-1', { comentario: 'Gran año', plan: '' })
    await u.type(campoPlan(), 'Curso de liderazgo')
    await u.tab()
    expect(m.guardarNotasJefatura).toHaveBeenLastCalledWith('asig-1', { comentario: 'Gran año', plan: 'Curso de liderazgo' })
    expect(m.guardarNotasJefatura).toHaveBeenCalledTimes(2)
    // Salir sin cambios no vuelve a guardar.
    campoPlan().focus(); await u.tab()
    expect(m.guardarNotasJefatura).toHaveBeenCalledTimes(2)
    expect(m.guardarRespuesta).not.toHaveBeenCalled()
  })

  it('un fallo al guardar las notas muestra el error en la región de acciones y no pierde el texto', async () => {
    const u = userEvent.setup()
    m.guardarNotasJefatura.mockResolvedValue({ ok: false, error: 'No se pudo guardar el comentario' })
    render(<CuestionarioView datos={datos({ notas: NOTAS })} />)
    await u.type(campoComentario(), 'Texto largo')
    await u.tab()
    expect(await barra().findByRole('alert')).toHaveTextContent('No se pudo guardar el comentario')
    expect(campoComentario()).toHaveValue('Texto largo')
  })

  it('«Enviar evaluación» exige solo las obligatorias del banco; antes de enviar se reintentan las notas no guardadas y, si falla, se bloquea', async () => {
    const u = userEvent.setup()
    m.guardarNotasJefatura.mockResolvedValue({ ok: false, error: 'Sin conexión' })
    render(<CuestionarioView datos={datos({ notas: NOTAS, respuestas: TODAS_BIEN })} />)
    // Con las notas vacías se puede enviar: no son obligatorias.
    expect(screen.getByText('Todo listo, ya puedes enviar.')).toBeInTheDocument()
    await u.type(campoPlan(), 'Plan')
    await u.tab()
    expect(m.guardarNotasJefatura).toHaveBeenCalledTimes(1)
    await u.click(screen.getByRole('button', { name: 'Enviar evaluación' }))
    await u.click(screen.getByRole('button', { name: 'Sí, enviar' }))
    expect(m.guardarNotasJefatura).toHaveBeenCalledTimes(2)
    expect(m.enviarEvaluacion).not.toHaveBeenCalled()
    expect(await barra().findByRole('alert')).toHaveTextContent('Sin conexión')
    // Con conexión otra vez el reintento pasa y se envía.
    m.guardarNotasJefatura.mockResolvedValue({ ok: true })
    await u.click(screen.getByRole('button', { name: 'Enviar evaluación' }))
    await u.click(screen.getByRole('button', { name: 'Sí, enviar' }))
    expect(m.guardarNotasJefatura).toHaveBeenCalledTimes(3)
    expect(m.enviarEvaluacion).toHaveBeenCalledTimes(1)
  })

  it('«Guardar y volver» no sale si las notas no se pudieron guardar', async () => {
    const u = userEvent.setup()
    m.guardarNotasJefatura.mockResolvedValue({ ok: false, error: 'Sin conexión' })
    render(<CuestionarioView datos={datos({ notas: NOTAS })} />)
    await u.type(campoComentario(), 'Hola')
    await u.click(screen.getByRole('button', { name: 'Guardar y volver' }))
    expect(m.push).not.toHaveBeenCalled()
    expect(await barra().findByRole('alert')).toHaveTextContent('Sin conexión')
  })

  it('en edición «Guardar cambios» llama a guardarCambios con { respuestas, notas } y sin llamar a guardarRespuesta ni a guardarNotasJefatura', async () => {
    const u = userEvent.setup()
    render(<CuestionarioView datos={datos({
      estado: 'enviada', respuestas: TODAS_BIEN, notas: { comentario: 'Antes', plan: 'Plan viejo' },
    })} />)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.getByText('Antes')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Editar mis respuestas' }))
    await u.clear(campoComentario())
    await u.type(campoComentario(), 'Después')
    await u.tab()
    expect(m.guardarNotasJefatura).not.toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await u.click(screen.getByRole('button', { name: 'Sí, guardar' }))
    expect(m.guardarCambios).toHaveBeenCalledTimes(1)
    expect(m.guardarCambios).toHaveBeenCalledWith('asig-1', {
      respuestas: [
        { preguntaId: 'q1', valor: 3 }, { preguntaId: 'q2', valor: 4 }, { preguntaId: 'q3', valor: 2 }, { preguntaId: 'q4', valor: 1 },
      ],
      notas: { comentario: 'Después', plan: 'Plan viejo' },
    })
    expect(m.guardarRespuesta).not.toHaveBeenCalled()
    expect(m.guardarNotasJefatura).not.toHaveBeenCalled()
    expect(await screen.findByText('Después')).toBeInTheDocument()
  })

  it('cancelar la edición descarta los cambios de las notas', async () => {
    const u = userEvent.setup()
    render(<CuestionarioView datos={datos({ estado: 'enviada', respuestas: TODAS_BIEN, notas: { comentario: 'Antes', plan: '' } })} />)
    await u.click(screen.getByRole('button', { name: 'Editar mis respuestas' }))
    await u.type(campoComentario(), ' y más')
    await u.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.getByText('Antes')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Editar mis respuestas' }))
    expect(campoComentario()).toHaveValue('Antes')
  })

  it('con firmada verdadero: sin fichas editables, sin «Editar mis respuestas», con el aviso exacto', () => {
    render(<CuestionarioView datos={datos({
      estado: 'enviada', respuestas: TODAS_BIEN, firmada: true, auto: [dada('q1', 2)],
      notas: { comentario: 'Bien', plan: 'Plan' },
    })} />)
    expect(screen.getByText('La persona ya firmó esta evaluación: no se puede cambiar')).toBeInTheDocument()
    expect(document.querySelectorAll('[aria-pressed]')).toHaveLength(0)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Editar mis respuestas' })).not.toBeInTheDocument()
    expect(screen.getByText('Bien')).toBeInTheDocument()
  })

  it('nada de las notas ni de la autoevaluación aparece en auto ni en lider', () => {
    for (const tipo of ['auto', 'lider'] as const) {
      const { unmount } = render(<CuestionarioView datos={datos({ tipo, respuestas: TODAS_BIEN })} />)
      expect(screen.queryByText(/respondió:/)).not.toBeInTheDocument()
      expect(screen.queryByRole('textbox', { name: 'Plan de acción' })).not.toBeInTheDocument()
      expect(screen.queryByText(/Tu comentario para/)).not.toBeInTheDocument()
      expect(screen.queryByText(/ya firmó|Ya firmaste/)).not.toBeInTheDocument()
      unmount()
    }
  })
})

describe('CuestionarioView: autoevaluación bloqueada por la firma de su equipo', () => {
  it('la autoevaluación enviada queda en solo lectura, sin «Editar mis respuestas» y con el aviso propio', () => {
    render(<CuestionarioView datos={datos({ tipo: 'auto', estado: 'enviada', respuestas: TODAS_BIEN, bloqueadaPorFirma: true })} />)
    expect(screen.getByText('Ya firmaste tu evaluación: tu autoevaluación no se puede cambiar')).toBeInTheDocument()
    expect(screen.queryByText(/La persona ya firmó/)).not.toBeInTheDocument()
    expect(document.querySelectorAll('[aria-pressed]')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Editar mis respuestas' })).not.toBeInTheDocument()
  })

  it('una autoevaluación sin enviar tampoco se puede responder cuando está bloqueada', () => {
    render(<CuestionarioView datos={datos({ tipo: 'auto', estado: 'en_curso', bloqueadaPorFirma: true })} />)
    expect(screen.getByText('Ya firmaste tu evaluación: tu autoevaluación no se puede cambiar')).toBeInTheDocument()
    expect(document.querySelectorAll('[aria-pressed]')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Enviar evaluación' })).not.toBeInTheDocument()
  })

  it('sin bloqueo la autoevaluación enviada sigue pudiendo editarse', () => {
    render(<CuestionarioView datos={datos({ tipo: 'auto', estado: 'enviada', respuestas: TODAS_BIEN })} />)
    expect(screen.queryByText(/Ya firmaste/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Editar mis respuestas' })).toBeInTheDocument()
  })
})
