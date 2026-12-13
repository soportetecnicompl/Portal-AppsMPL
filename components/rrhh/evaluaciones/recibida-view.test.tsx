// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { RecibidaDe } from '@/lib/rrhh/evaluaciones/recibida-server'
import type { FilaComparada } from '@/lib/rrhh/evaluaciones/firma'
import { EXPLICACION_NO_FIRMABLE } from '@/lib/rrhh/evaluaciones/firma'
import { RecibidaView } from './recibida-view'

const m = vi.hoisted(() => ({ firmarEvaluacionRecibida: vi.fn() }))
vi.mock('@/lib/rrhh/evaluaciones/recibida-actions', () => ({ firmarEvaluacionRecibida: m.firmarEvaluacionRecibida }))

const NIVELES = ['Rara vez', 'A veces', 'Siempre']
const celda = (valor: number | null, o: { sinInfo?: boolean; comentario?: string } = {}) =>
  ({ valor, sinInfo: o.sinInfo ?? false, comentario: o.comentario ?? '' })

const FILAS: FilaComparada[] = [
  { preguntaId: 'q1', seccion: 'Liderazgo', texto: 'Pregunta uno', tipo: 'niveles', niveles: NIVELES, auto: celda(3), lider: celda(2) },
  { preguntaId: 'q2', seccion: 'Liderazgo', texto: 'Pregunta dos', tipo: 'niveles', niveles: NIVELES, auto: celda(null, { sinInfo: true }), lider: celda(null, { sinInfo: true }) },
  { preguntaId: 'q3', seccion: 'Resultados', texto: 'Pregunta tres', tipo: 'escala5', niveles: [], auto: celda(4), lider: celda(5) },
  { preguntaId: 'q4', seccion: 'Resultados', texto: 'Pregunta cuatro', tipo: 'texto', niveles: [], auto: celda(null, { comentario: 'Mi texto' }), lider: celda(null, { comentario: 'Texto del líder' }) },
]

const datos = (o: Partial<RecibidaDe> = {}): RecibidaDe => ({
  asignacionId: 'as1',
  ciclo: { id: 'c1', nombre: 'Ciclo 2026', cierre: '2026-12-31', estado: 'abierto' },
  lider: { nombre: 'Luis Jefe', puesto: 'Gerente' },
  filas: FILAS,
  promedios: [
    { seccion: 'Liderazgo', auto: 3, lider: 2 },
    { seccion: 'Resultados', auto: null, lider: 4.5 },
  ],
  comentarioJefatura: 'Buen trabajo en general',
  planAccion: 'Delegar más',
  enviadaEl: '2026-12-05T18:00:00Z',
  firmadaEl: null,
  comentarioColaborador: '',
  esLaMasReciente: true,
  autoevaluacionEnviada: true,
  puedeFirmar: true,
  ...o,
})

const tarjeta = (texto: string) => screen.getByRole('article', { name: texto })

beforeEach(() => {
  m.firmarEvaluacionRecibida.mockReset()
  m.firmarEvaluacionRecibida.mockResolvedValue({ ok: true, firmadaEl: '2026-12-11T18:00:00Z' })
})

describe('RecibidaView', () => {
  it('encabezado con el líder y el ciclo', () => {
    render(<RecibidaView datos={datos()} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Luis Jefe')
    expect(screen.getByText('Ciclo 2026')).toBeInTheDocument()
  })

  it('las dos columnas aparecen por pregunta con la etiqueta correcta de cada lado y con «No cuento con información suficiente» cuando sinInfo', () => {
    render(<RecibidaView datos={datos()} />)
    const q1 = tarjeta('Pregunta uno')
    expect(within(within(q1).getByRole('group', { name: 'Tu autoevaluación' })).getByText('3. Siempre')).toBeInTheDocument()
    expect(within(within(q1).getByRole('group', { name: 'Tu líder' })).getByText('2. A veces')).toBeInTheDocument()

    const q2 = tarjeta('Pregunta dos')
    expect(within(within(q2).getByRole('group', { name: 'Tu autoevaluación' })).getByText('No cuento con información suficiente')).toBeInTheDocument()
    expect(within(within(q2).getByRole('group', { name: 'Tu líder' })).getByText('No cuento con información suficiente')).toBeInTheDocument()

    const q3 = tarjeta('Pregunta tres')
    expect(within(within(q3).getByRole('group', { name: 'Tu autoevaluación' })).getByText('4 de 5')).toBeInTheDocument()
    expect(within(within(q3).getByRole('group', { name: 'Tu líder' })).getByText('5 de 5')).toBeInTheDocument()

    const q4 = tarjeta('Pregunta cuatro')
    expect(within(q4).getByText('Mi texto')).toBeInTheDocument()
    expect(within(q4).getByText('Texto del líder')).toBeInTheDocument()
  })

  it('un lado que no aplica o no respondió lo dice', () => {
    const filas: FilaComparada[] = [{ ...FILAS[0]!, auto: null, lider: celda(null) }]
    render(<RecibidaView datos={datos({ filas, promedios: [] })} />)
    const q = tarjeta('Pregunta uno')
    expect(within(within(q).getByRole('group', { name: 'Tu autoevaluación' })).getByText('No aplica')).toBeInTheDocument()
    expect(within(within(q).getByRole('group', { name: 'Tu líder' })).getByText('Sin respuesta')).toBeInTheDocument()
  })

  it('los promedios por sección se muestran por lado y «Sin datos» cuando es null', () => {
    render(<RecibidaView datos={datos()} />)
    const tabla = screen.getByRole('table', { name: 'Promedios por sección' })
    expect(within(tabla).getByRole('columnheader', { name: 'Tu autoevaluación' })).toBeInTheDocument()
    expect(within(tabla).getByRole('columnheader', { name: 'Tu líder' })).toBeInTheDocument()
    const lib = within(tabla).getByRole('row', { name: /Liderazgo/ })
    expect(within(lib).getAllByRole('cell').map(c => c.textContent)).toEqual(['3', '2'])
    const res = within(tabla).getByRole('row', { name: /Resultados/ })
    expect(within(res).getAllByRole('cell').map(c => c.textContent)).toEqual(['Sin datos', '4.5'])
  })

  it('el comentario y el plan del líder se muestran, y vacíos dicen «Sin comentarios»', () => {
    const { unmount } = render(<RecibidaView datos={datos()} />)
    expect(screen.getByText('Buen trabajo en general')).toBeInTheDocument()
    expect(screen.getByText('Delegar más')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Comentario de tu líder' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Plan de acción' })).toBeInTheDocument()
    expect(screen.queryByText('Sin comentarios')).not.toBeInTheDocument()
    unmount()
    render(<RecibidaView datos={datos({ comentarioJefatura: '', planAccion: '  ' })} />)
    expect(screen.getAllByText('Sin comentarios')).toHaveLength(2)
  })

  it('con puedeFirmar el botón abre el diálogo, «Sí, firmar» llama a firmarEvaluacionRecibida una sola vez con { comentario } exacto y la vista pasa a «Firmada» con fecha', async () => {
    const user = userEvent.setup()
    render(<RecibidaView datos={datos()} />)
    await user.type(screen.getByLabelText('Tu comentario (opcional)'), 'Gracias por el feedback')
    expect(screen.getByText('23 / 2000')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Firmar mi evaluación' }))
    const dialogo = screen.getByRole('dialog', { name: '¿Firmar tu evaluación?' })
    expect(within(dialogo).getByText('Al firmar, tu autoevaluación y la de tu líder quedan fijas.')).toBeInTheDocument()
    expect(m.firmarEvaluacionRecibida).not.toHaveBeenCalled()
    await user.click(within(dialogo).getByRole('button', { name: 'Sí, firmar' }))
    await waitFor(() => expect(screen.getByText('Firmada')).toBeInTheDocument())
    expect(m.firmarEvaluacionRecibida).toHaveBeenCalledTimes(1)
    expect(m.firmarEvaluacionRecibida).toHaveBeenCalledWith('as1', { comentario: 'Gracias por el feedback' })
    expect(screen.getByText(/11 de diciembre de 2026/)).toBeInTheDocument()
    expect(screen.getByText('Gracias por el feedback')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Firmar mi evaluación' })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('un doble clic síncrono en «Sí, firmar» llama a la acción una sola vez', async () => {
    const user = userEvent.setup()
    render(<RecibidaView datos={datos()} />)
    await user.click(screen.getByRole('button', { name: 'Firmar mi evaluación' }))
    const confirmar = screen.getByRole('button', { name: 'Sí, firmar' })
    fireEvent.click(confirmar)
    fireEvent.click(confirmar)
    await waitFor(() => expect(screen.getByText('Firmada')).toBeInTheDocument())
    expect(m.firmarEvaluacionRecibida).toHaveBeenCalledTimes(1)
    expect(m.firmarEvaluacionRecibida).toHaveBeenCalledWith('as1', { comentario: '' })
  })

  it('el diálogo da foco inicial a «Volver», se cierra con Escape y con Volver sin firmar', async () => {
    const user = userEvent.setup()
    render(<RecibidaView datos={datos()} />)
    await user.click(screen.getByRole('button', { name: 'Firmar mi evaluación' }))
    expect(screen.getByRole('button', { name: 'Volver' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Firmar mi evaluación' }))
    await user.click(screen.getByRole('button', { name: 'Volver' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(m.firmarEvaluacionRecibida).not.toHaveBeenCalled()
  })

  it('sin puedeFirmar no hay botón de firmar y se explica el motivo', () => {
    render(<RecibidaView datos={datos({ puedeFirmar: false, autoevaluacionEnviada: false })} />)
    expect(screen.queryByRole('button', { name: 'Firmar mi evaluación' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Tu comentario (opcional)')).not.toBeInTheDocument()
    expect(screen.getByText(EXPLICACION_NO_FIRMABLE.falta_autoevaluacion)).toBeInTheDocument()
    for (const l of screen.getAllByRole('link', { name: 'Mis evaluaciones' })) expect(l).toHaveAttribute('href', '/portales/rrhh/mis-evaluaciones')
  })

  it('si ya hay una más reciente, lo explica', () => {
    render(<RecibidaView datos={datos({ puedeFirmar: false, esLaMasReciente: false })} />)
    expect(screen.getByText(EXPLICACION_NO_FIRMABLE.no_es_la_ultima)).toBeInTheDocument()
  })

  it('ya firmada, muestra insignia, fecha y comentario, sin botón', () => {
    render(<RecibidaView datos={datos({ puedeFirmar: false, firmadaEl: '2026-12-08T18:00:00Z', comentarioColaborador: 'De acuerdo' })} />)
    expect(screen.getByText('Firmada')).toBeInTheDocument()
    expect(screen.getByText(/8 de diciembre de 2026/)).toBeInTheDocument()
    expect(screen.getByText('De acuerdo')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Firmar mi evaluación' })).not.toBeInTheDocument()
    expect(screen.queryByText(EXPLICACION_NO_FIRMABLE.ya_firmada)).not.toBeInTheDocument()
  })

  it('un error de la acción se muestra en una región role="alert" y la vista no pasa a firmada', async () => {
    m.firmarEvaluacionRecibida.mockResolvedValue({ ok: false, error: 'Esta evaluación ya se firmó' })
    const user = userEvent.setup()
    render(<RecibidaView datos={datos()} />)
    await user.type(screen.getByLabelText('Tu comentario (opcional)'), 'Hola')
    await user.click(screen.getByRole('button', { name: 'Firmar mi evaluación' }))
    await user.click(screen.getByRole('button', { name: 'Sí, firmar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Esta evaluación ya se firmó')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByText('Firmada')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Firmar mi evaluación' })).toBeInTheDocument()
    expect(screen.getByLabelText('Tu comentario (opcional)')).toHaveValue('Hola')
  })

  it('si la acción lanza, muestra un error y se puede reintentar', async () => {
    m.firmarEvaluacionRecibida.mockRejectedValueOnce(new Error('red'))
    const user = userEvent.setup()
    render(<RecibidaView datos={datos()} />)
    await user.click(screen.getByRole('button', { name: 'Firmar mi evaluación' }))
    await user.click(screen.getByRole('button', { name: 'Sí, firmar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/No se pudo firmar/)
    await user.click(screen.getByRole('button', { name: 'Firmar mi evaluación' }))
    await user.click(screen.getByRole('button', { name: 'Sí, firmar' }))
    await waitFor(() => expect(screen.getByText('Firmada')).toBeInTheDocument())
    expect(m.firmarEvaluacionRecibida).toHaveBeenCalledTimes(2)
  })

  it('el comentario no pasa del máximo', () => {
    render(<RecibidaView datos={datos()} />)
    expect(screen.getByLabelText('Tu comentario (opcional)')).toHaveAttribute('maxlength', '2000')
  })

  it('la vista solo hace import type de módulos de servidor y no toca datos del líder', () => {
    const src = readFileSync('components/rrhh/evaluaciones/recibida-view.tsx', 'utf8')
    expect(src).not.toMatch(/import (?!type)[^\n]*recibida-server/)
    expect(src).not.toMatch(/import (?!type)[^\n]*mis-evaluaciones-server/)
    expect(src).not.toMatch(/import ['"]server-only['"]/)
  })
})
