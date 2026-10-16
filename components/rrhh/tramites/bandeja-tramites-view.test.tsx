// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { TramiteEnBandeja } from '@/lib/rrhh/tramites/tipos'
import { MENSAJE_PROPIO, MENSAJE_SUELDO, TIPOS_APROBABLES, TODAVIA_NO } from '@/lib/rrhh/tramites/estados'
import { BandejaTramitesView } from './bandeja-tramites-view'

const m = vi.hoisted(() => ({
  aprobarTramite: vi.fn(), rechazarTramite: vi.fn(), descargarDocumentoTramite: vi.fn(), refresh: vi.fn(),
  vistaPreviaConstancia: vi.fn(),
}))
vi.mock('@/lib/rrhh/tramites/admin-actions', () => ({
  aprobarTramite: m.aprobarTramite, rechazarTramite: m.rechazarTramite, vistaPreviaConstancia: m.vistaPreviaConstancia,
}))
vi.mock('@/lib/rrhh/tramites/tramites-actions', () => ({
  descargarDocumentoTramite: m.descargarDocumentoTramite, comentarTramite: vi.fn(),
}))
vi.mock('@/lib/rrhh/comentarios-actions', () => ({ comentarSolicitud: vi.fn(), comentarIncapacidad: vi.fn(), borrarComentario: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

const t = (extra: Partial<TramiteEnBandeja>): TramiteEnBandeja => ({
  id: 't1', tipo: 'libre', estado: 'pendiente', asunto: 'Préstamo', descripcion: 'Quiero saber', destinatario: '',
  permiso: null, resolucion: '', resuelto_por_email: '', resuelto_el: null, numero: null, documento_id: null,
  created_at: '2026-10-10T15:00:00Z', employee_id: 'e1', solicitante: 'Ana Pérez', diasPendiente: 5,
  noAprobar: null, noRechazar: null, descargaConstancia: false, ...extra,
})
const props = { comentarios: {}, adjuntos: {}, miEmail: 'rrhh@mpl.hn', truncada: false }
const MOTIVO_VACIO = 'Escribe el motivo del rechazo: la persona lo va a leer'

beforeEach(() => {
  vi.clearAllMocks()
  m.aprobarTramite.mockResolvedValue({ ok: true })
  m.rechazarTramite.mockResolvedValue({ ok: true })
  m.descargarDocumentoTramite.mockResolvedValue({ ok: true, url: 'https://firmada.test/x' })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('BandejaTramitesView: la lista', () => {
  it('por defecto muestra los pendientes; el filtro trae los demás', async () => {
    render(<BandejaTramitesView {...props} tramites={[t({}), t({ id: 't2', asunto: 'Viejo', estado: 'aprobada', diasPendiente: null })]} />)
    expect(screen.queryByRole('listitem', { name: 'Viejo' })).toBeNull()
    expect(screen.getByText('Ana Pérez · hace 5 días')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Estado'), 'todos')
    expect(screen.getByRole('listitem', { name: 'Viejo' })).toBeInTheDocument()
  })

  it('el filtro de tipo deja solo ese tipo', async () => {
    render(<BandejaTramitesView {...props} tramites={[t({}), t({ id: 't2', asunto: 'Constancia', tipo: 'constancia_sin_sueldo' })]} />)
    await userEvent.selectOptions(screen.getByLabelText('Tipo'), 'constancia_sin_sueldo')
    expect(screen.queryByRole('listitem', { name: 'Préstamo' })).toBeNull()
    expect(screen.getByRole('listitem', { name: 'Constancia' })).toBeInTheDocument()
  })

  it('cada renglón dice el estado en texto, el día en letras (Honduras) y la antigüedad', () => {
    render(<BandejaTramitesView {...props} tramites={[
      t({ created_at: '2026-10-11T03:00:00Z' }),
      t({ id: 't2', asunto: 'De hoy', diasPendiente: 0 }),
      t({ id: 't3', asunto: 'De ayer', diasPendiente: 1 }),
    ]} />)
    const fila = screen.getByRole('listitem', { name: 'Préstamo' })
    // 03:00 UTC del 11 todavía es el 10 en Honduras.
    expect(within(fila).getByText(/10 de octubre de 2026/)).toBeInTheDocument()
    expect(within(fila).getByText('Pendiente')).toBeInTheDocument()
    expect(within(screen.getByRole('listitem', { name: 'De hoy' })).getByText('Ana Pérez · pedido hoy')).toBeInTheDocument()
    expect(within(screen.getByRole('listitem', { name: 'De ayer' })).getByText('Ana Pérez · hace 1 día')).toBeInTheDocument()
  })

  it('cada asunto es un encabezado', () => {
    render(<BandejaTramitesView {...props} tramites={[t({})]} />)
    expect(screen.getByRole('heading', { name: 'Préstamo' })).toBeInTheDocument()
  })

  it('respeta el orden del servidor: pendientes primero', async () => {
    render(<BandejaTramitesView {...props} tramites={[
      t({ id: 'p1', asunto: 'Pendiente A' }), t({ id: 'p2', asunto: 'Pendiente B' }),
      t({ id: 'r1', asunto: 'Resuelto', estado: 'rechazada', diasPendiente: null }),
    ]} />)
    await userEvent.selectOptions(screen.getByLabelText('Estado'), 'todos')
    expect(screen.getAllByRole('listitem').map(li => li.getAttribute('aria-label'))).toEqual(['Pendiente A', 'Pendiente B', 'Resuelto'])
  })

  it('un trámite repetido (las dos lecturas no son atómicas) se pinta una sola vez', () => {
    render(<BandejaTramitesView {...props} tramites={[t({}), t({})]} />)
    expect(screen.getAllByRole('listitem', { name: 'Préstamo' })).toHaveLength(1)
  })

  it('si la bandeja se cortó, lo dice', () => {
    render(<BandejaTramitesView {...props} truncada tramites={[t({})]} />)
    expect(screen.getByText(/Hay más trámites de los que se muestran/)).toBeInTheDocument()
  })

  it('sin trámites con ese filtro, lo dice', () => {
    render(<BandejaTramitesView {...props} tramites={[]} />)
    expect(screen.getByText('No hay trámites con ese filtro')).toBeInTheDocument()
  })

  it('el sueldo (aunque se colara en el objeto) nunca llega al DOM', async () => {
    const colado = { ...t({ tipo: 'constancia_con_sueldo', estado: 'aprobada', diasPendiente: null }),
      datos: { texto: 'gana HNL 25,000.00', plantilla_id: 'p-1' } } as unknown as TramiteEnBandeja
    const { container } = render(<BandejaTramitesView {...props} tramites={[colado]} />)
    await userEvent.selectOptions(screen.getByLabelText('Estado'), 'todos')
    expect(container.textContent).not.toMatch(/25,000|gana HNL|p-1/)
  })
})

describe('BandejaTramitesView: qué se puede hacer en cada renglón', () => {
  it('el trámite propio no ofrece aprobar ni rechazar y dice por qué', () => {
    render(<BandejaTramitesView {...props} tramites={[t({ noAprobar: MENSAJE_PROPIO, noRechazar: MENSAJE_PROPIO })]} />)
    const fila = screen.getByRole('listitem', { name: 'Préstamo' })
    expect(within(fila).queryAllByRole('button').filter(b => /Aprobar|Rechazar/.test(b.textContent ?? ''))).toHaveLength(0)
    expect(within(fila).getAllByText(MENSAJE_PROPIO)).toHaveLength(1)
  })

  it('un permiso especial pendiente se puede aprobar y rechazar', () => {
    expect(TIPOS_APROBABLES.has('permiso_especial')).toBe(true)
    render(<BandejaTramitesView {...props} tramites={[t({ tipo: 'permiso_especial', noAprobar: null })]} />)
    expect(screen.getByRole('button', { name: /Aprobar/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rechazar' })).toBeInTheDocument()
    expect(screen.queryByText(TODAVIA_NO)).toBeNull()
  })

  it('la constancia con sueldo sin compensación explica lo del sueldo y no ofrece aprobar', () => {
    render(<BandejaTramitesView {...props} tramites={[t({ tipo: 'constancia_con_sueldo', noAprobar: MENSAJE_SUELDO })]} />)
    expect(screen.queryByRole('button', { name: /Aprobar/ })).toBeNull()
    expect(screen.getByText(MENSAJE_SUELDO)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rechazar' })).toBeInTheDocument()
  })

  it('un trámite resuelto no ofrece acciones', async () => {
    render(<BandejaTramitesView {...props} tramites={[t({ estado: 'aprobada', diasPendiente: null, resolucion: 'Listo' })]} />)
    await userEvent.selectOptions(screen.getByLabelText('Estado'), 'todos')
    expect(screen.queryByRole('button', { name: /Aprobar|Rechazar/ })).toBeNull()
    expect(screen.getByText(/Listo/)).toBeInTheDocument()
  })
})

describe('BandejaTramitesView: rechazar y aprobar', () => {
  it('rechazar sin motivo NO llama a la acción y dice lo mismo que el servidor', async () => {
    render(<BandejaTramitesView {...props} tramites={[t({})]} />)
    const fila = screen.getByRole('listitem', { name: 'Préstamo' })
    await userEvent.click(within(fila).getByRole('button', { name: 'Rechazar' }))
    await userEvent.type(within(fila).getByLabelText(/Motivo del rechazo/), '   ')
    await userEvent.click(within(fila).getByRole('button', { name: 'Confirmar rechazo' }))
    expect(m.rechazarTramite).not.toHaveBeenCalled()
    expect(within(fila).getByRole('alert')).toHaveTextContent(MOTIVO_VACIO)
  })

  it('rechazar con motivo llama a la acción, refresca y deja un aviso de éxito', async () => {
    render(<BandejaTramitesView {...props} tramites={[t({})]} />)
    const fila = screen.getByRole('listitem', { name: 'Préstamo' })
    await userEvent.click(within(fila).getByRole('button', { name: 'Rechazar' }))
    await userEvent.type(within(fila).getByLabelText(/Motivo del rechazo/), 'Falta información')
    await userEvent.click(within(fila).getByRole('button', { name: 'Confirmar rechazo' }))
    expect(m.rechazarTramite).toHaveBeenCalledWith('t1', 'Falta información')
    expect(m.refresh).toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent('Rechazaste "Préstamo"')
  })

  it('el aviso de éxito sobrevive a que el renglón desaparezca tras el refresh', async () => {
    const { rerender } = render(<BandejaTramitesView {...props} tramites={[t({})]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar aprobación' }))
    rerender(<BandejaTramitesView {...props} tramites={[t({ estado: 'aprobada', diasPendiente: null })]} />)
    expect(screen.queryByRole('listitem', { name: 'Préstamo' })).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('Aprobaste "Préstamo"')
  })

  it('si el servidor aprueba con un aviso (fechas corridas por feriados), quien aprueba lo ve', async () => {
    m.aprobarTramite.mockResolvedValue({ ok: true, aviso: 'Las fechas se ajustaron por feriados: el permiso termina el 2026-10-21 y no el 2026-10-20.' })
    render(<BandejaTramitesView {...props} tramites={[t({ tipo: 'permiso_especial' })]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar aprobación' }))
    expect(screen.getByRole('status')).toHaveTextContent(
      'Aprobaste "Préstamo". Las fechas se ajustaron por feriados: el permiso termina el 2026-10-21 y no el 2026-10-20.',
    )
  })

  it('aprobar manda la respuesta opcional', async () => {
    render(<BandejaTramitesView {...props} tramites={[t({})]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar aprobación' }))
    expect(m.aprobarTramite).toHaveBeenCalledWith('t1', '')
  })

  it('un error del servidor queda a la vista y no se pierde lo escrito', async () => {
    m.rechazarTramite.mockResolvedValue({ ok: false, error: 'Este trámite cambió mientras tanto.' })
    render(<BandejaTramitesView {...props} tramites={[t({})]} />)
    const fila = screen.getByRole('listitem', { name: 'Préstamo' })
    await userEvent.click(within(fila).getByRole('button', { name: 'Rechazar' }))
    await userEvent.type(within(fila).getByLabelText(/Motivo del rechazo/), 'Falta información')
    await userEvent.click(within(fila).getByRole('button', { name: 'Confirmar rechazo' }))
    expect(within(fila).getByRole('alert')).toHaveTextContent('Este trámite cambió mientras tanto.')
    expect(within(fila).getByLabelText(/Motivo del rechazo/)).toHaveValue('Falta información')
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('si la acción revienta, lo dice en vez de quedarse callada', async () => {
    m.aprobarTramite.mockRejectedValue(new Error('red'))
    render(<BandejaTramitesView {...props} tramites={[t({})]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar aprobación' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/No se pudo completar/)
  })

  it('un doble clic manda la acción una sola vez', async () => {
    let soltar: (v: { ok: true }) => void = () => {}
    m.aprobarTramite.mockImplementation(() => new Promise(r => { soltar = r }))
    render(<BandejaTramitesView {...props} tramites={[t({})]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }))
    const confirmar = screen.getByRole('button', { name: 'Confirmar aprobación' })
    await userEvent.dblClick(confirmar)
    expect(m.aprobarTramite).toHaveBeenCalledTimes(1)
    await act(async () => { soltar({ ok: true }) })
    expect(m.refresh).toHaveBeenCalledTimes(1)
  })

  it('tras el éxito las acciones del renglón se ocultan ya, sin esperar al refresh', async () => {
    const pendiente = [t({})]
    const { rerender } = render(<BandejaTramitesView {...props} tramites={pendiente} />)
    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar aprobación' }))
    // Sin rerender: el renglón sigue ahí (todavía pendiente en las props), pero sin botones.
    const fila = screen.getByRole('listitem', { name: 'Préstamo' })
    expect(within(fila).queryByRole('button', { name: /^(Aprobar|Rechazar)$/ })).toBeNull()
    // Un rerender con las mismas props no los trae de vuelta.
    rerender(<BandejaTramitesView {...props} tramites={pendiente} />)
    expect(screen.queryByRole('button', { name: /^(Aprobar|Rechazar)$/ })).toBeNull()
    // Props nuevas que todavía lo traen pendiente: manda el servidor, vuelven los botones.
    rerender(<BandejaTramitesView {...props} tramites={[t({})]} />)
    expect(screen.getByRole('button', { name: 'Aprobar' })).toBeInTheDocument()
  })

  it('una sola región viva por mensaje: el error es role="alert" sin envoltorio assertive', async () => {
    m.aprobarTramite.mockResolvedValue({ ok: false, error: 'No.' })
    const { container } = render(<BandejaTramitesView {...props} tramites={[t({}), t({ id: 't2', asunto: 'Otro' })]} />)
    expect(container.querySelectorAll('[aria-live="assertive"]')).toHaveLength(0)
    await userEvent.click(within(screen.getByRole('listitem', { name: 'Préstamo' })).getByRole('button', { name: 'Aprobar' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar aprobación' }))
    const alerta = screen.getByRole('alert')
    expect(alerta.closest('[aria-live]')).toBeNull()
    expect(screen.getByRole('status').querySelector('[role="status"]')).toBeNull()
  })
})

describe('BandejaTramitesView', () => {
  const PREVIA = { ok: true, plantilla: 'v1', cuerpo: 'Ana gana «sueldo del expediente»', faltantes: [], desconocidos: [] }
  const VER = 'Ver el texto que se va a emitir'

  it('una constancia pendiente muestra el texto que se va a emitir y lo que falta', async () => {
    m.vistaPreviaConstancia.mockResolvedValue({ ok: true, plantilla: 'v1', cuerpo: 'Ana gana «sueldo del expediente»', faltantes: ['identidad'], desconocidos: [] })
    render(<BandejaTramitesView {...props} tramites={[t({ tipo: 'constancia_con_sueldo', asunto: 'Constancia' })]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Ver el texto que se va a emitir' }))
    expect(m.vistaPreviaConstancia).toHaveBeenCalledWith('t1')
    expect(await screen.findByText('Ana gana «sueldo del expediente»')).toBeInTheDocument()
    expect(screen.getByText('Faltan datos: identidad. No se va a poder emitir.')).toBeInTheDocument()
  })

  it.each([
    ['constancia', { tipo: 'constancia_con_sueldo', asunto: 'Constancia' }],
    ['solicitud libre', { tipo: 'libre' }],
    ['permiso especial', { tipo: 'permiso_especial' }],
  ] as const)('Aprobar y Rechazar miden 44px y no son vecinos (%s)', (_nombre, extra) => {
    render(<BandejaTramitesView {...props} tramites={[t(extra)]} />)
    const aprobar = screen.getByRole('button', { name: /^Aprobar/ })
    const rechazar = screen.getByRole('button', { name: 'Rechazar' })
    expect(aprobar).toHaveClass('min-h-11')
    expect(rechazar).toHaveClass('min-h-11')
    expect(aprobar.nextElementSibling).not.toBe(rechazar)
    expect(aprobar.parentElement).not.toBe(rechazar.parentElement)
    // En computador quedan juntos, como antes: la separación solo aplica bajo md.
    expect(aprobar.parentElement?.parentElement).toHaveClass('justify-between', 'md:justify-start')
  })

  it('con datos faltantes o marcadores desconocidos, Aprobar queda deshabilitado y dice por qué', async () => {
    m.vistaPreviaConstancia.mockResolvedValue({ ...PREVIA, faltantes: ['identidad'], desconocidos: ['{{apodo}}'] })
    render(<BandejaTramitesView {...props} tramites={[t({ tipo: 'constancia_sin_sueldo', asunto: 'Constancia' })]} />)
    await userEvent.click(screen.getByRole('button', { name: VER }))
    expect(await screen.findByText('La plantilla usa marcadores que no existen: {{apodo}}.')).toBeInTheDocument()
    // Deshabilitado por la vista previa, no por la transición: se espera a que `isPending` se suelte.
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Volver a cargar el texto' })).toBeEnabled())
    expect(screen.getByRole('button', { name: 'Aprobar' })).toBeDisabled()
    expect(screen.getByText(/No se puede aprobar hasta que se corrija lo que falta/)).toBeInTheDocument()
  })

  it('una vista previa completa deja aprobar', async () => {
    m.vistaPreviaConstancia.mockResolvedValue(PREVIA)
    render(<BandejaTramitesView {...props} tramites={[t({ tipo: 'constancia_sin_sueldo', asunto: 'Constancia' })]} />)
    await userEvent.click(screen.getByRole('button', { name: VER }))
    // Bajo carga la transición puede tardar en soltar `isPending`: se espera el estado final.
    await screen.findByText('Ana gana «sueldo del expediente»')
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Aprobar' })).toBeEnabled())
    expect(screen.queryByText(/Faltan datos/)).toBeNull()
  })

  it('el texto va como TEXTO en un <pre> que respeta los saltos: nunca como HTML', async () => {
    m.vistaPreviaConstancia.mockResolvedValue({ ...PREVIA, cuerpo: 'Línea 1\n<b>Línea 2</b>' })
    const { container } = render(<BandejaTramitesView {...props} tramites={[t({ tipo: 'constancia_sin_sueldo', asunto: 'Constancia' })]} />)
    await userEvent.click(screen.getByRole('button', { name: VER }))
    await vi.waitFor(() => expect(container.querySelector('pre')).not.toBeNull())
    const pre = container.querySelector('pre')!
    expect(pre).toHaveClass('whitespace-pre-wrap')
    expect(pre.textContent).toBe('Línea 1\n<b>Línea 2</b>')
    expect(pre.querySelector('b')).toBeNull()
  })

  it('la vista previa no se ofrece en una solicitud libre ni a quien no puede aprobar', () => {
    render(<BandejaTramitesView {...props} tramites={[
      t({}),
      t({ id: 't2', tipo: 'constancia_con_sueldo', asunto: 'Sin compensación', noAprobar: MENSAJE_SUELDO }),
    ]} />)
    expect(screen.queryByRole('button', { name: VER })).toBeNull()
  })

  it('si la vista previa falla, el error queda a la vista (role=alert) y no se llama dos veces con doble clic', async () => {
    let soltar: (v: unknown) => void = () => {}
    m.vistaPreviaConstancia.mockImplementation(() => new Promise(r => { soltar = r }))
    render(<BandejaTramitesView {...props} tramites={[t({ tipo: 'constancia_sin_sueldo', asunto: 'Constancia' })]} />)
    await userEvent.dblClick(screen.getByRole('button', { name: VER }))
    expect(m.vistaPreviaConstancia).toHaveBeenCalledTimes(1)
    await act(async () => { soltar({ ok: false, error: 'No hay una plantilla activa para la constancia de trabajo' }) })
    expect(screen.getByRole('alert')).toHaveTextContent('No hay una plantilla activa')
  })

  it('si la vista previa revienta, lo dice', async () => {
    m.vistaPreviaConstancia.mockRejectedValue(new Error('red'))
    render(<BandejaTramitesView {...props} tramites={[t({ tipo: 'constancia_sin_sueldo', asunto: 'Constancia' })]} />)
    await userEvent.click(screen.getByRole('button', { name: VER }))
    expect(screen.getByRole('alert')).toHaveTextContent(/No se pudo completar/)
  })

  it('aprobar una constancia con sueldo pide confirmar que se emite con el sueldo de la persona, sin monto', async () => {
    render(<BandejaTramitesView {...props} tramites={[t({ tipo: 'constancia_con_sueldo', asunto: 'Constancia' })]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }))
    expect(screen.getByText('Se emitirá una constancia que incluye el sueldo de Ana Pérez.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar aprobación' }))
    expect(m.aprobarTramite).toHaveBeenCalledWith('t1', '')
  })

  it('la constancia sin sueldo no habla del sueldo al aprobar', async () => {
    render(<BandejaTramitesView {...props} tramites={[t({ tipo: 'constancia_sin_sueldo', asunto: 'Constancia' })]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }))
    expect(screen.queryByText(/incluye el sueldo/)).toBeNull()
  })

  it('en un renglón de constancia con sueldo el DOM no tiene ningún monto: solo la máscara del servidor', async () => {
    m.vistaPreviaConstancia.mockResolvedValue({
      ...PREVIA, cuerpo: 'Ana Pérez, identidad 0801-1990-12345, devenga «sueldo del expediente» mensuales. No. «se asigna al emitir»',
    })
    const { container } = render(<BandejaTramitesView {...props} tramites={[t({ tipo: 'constancia_con_sueldo', asunto: 'Constancia' })]} />)
    await userEvent.click(screen.getByRole('button', { name: VER }))
    await screen.findByText(/devenga/)
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Aprobar' })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }))
    await screen.findByText(/incluye el sueldo de Ana Pérez/)
    const texto = container.textContent ?? ''
    expect(texto).toContain('«sueldo del expediente»')
    expect(texto).toContain('«se asigna al emitir»')
    expect(texto).not.toMatch(/(HNL|Lps\.?|L\.|\$)\s?\d|\d{1,3}(,\d{3})+(\.\d{2})?|\d+\.\d{2}\b/)
  })

  it('un error de la emisión (dato faltante, documento largo, persona inactiva) queda a la vista con lo escrito', async () => {
    m.aprobarTramite.mockResolvedValue({ ok: false, error: 'No se puede emitir la constancia: falta la identidad.' })
    render(<BandejaTramitesView {...props} tramites={[t({ tipo: 'constancia_sin_sueldo', asunto: 'Constancia' })]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }))
    await userEvent.type(screen.getByLabelText(/Respuesta para la persona/), 'Aquí está')
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar aprobación' }))
    expect(screen.getByRole('alert')).toHaveTextContent('No se puede emitir la constancia: falta la identidad.')
    expect(screen.getByLabelText(/Respuesta para la persona/)).toHaveValue('Aquí está')
    expect(m.refresh).not.toHaveBeenCalled()
  })
})

describe('BandejaTramitesView: la constancia emitida', () => {
  const emitida = (extra: Partial<TramiteEnBandeja>) => t({
    tipo: 'constancia_sin_sueldo', asunto: 'Constancia', estado: 'aprobada', diasPendiente: null,
    documento_id: 'd9', numero: 'CT-2026-0001', descargaConstancia: true, ...extra,
  })
  async function verTodos() { await userEvent.selectOptions(screen.getByLabelText('Estado'), 'todos') }

  it('una constancia aprobada con documento se descarga por la acción, con enlace de respaldo', async () => {
    const abrir = vi.spyOn(window, 'open').mockReturnValue(null)
    render(<BandejaTramitesView {...props} tramites={[emitida({})]} />)
    await verTodos()
    await userEvent.click(screen.getByRole('button', { name: 'Descargar constancia' }))
    expect(m.descargarDocumentoTramite).toHaveBeenCalledWith('t1', 'd9')
    expect(abrir).toHaveBeenCalledWith('https://firmada.test/x', '_blank', 'noopener,noreferrer')
    expect(await screen.findByRole('link', { name: /¿No se abrió\?/ })).toHaveAttribute('href', 'https://firmada.test/x')
  })

  it('con sueldo: se ofrece si el servidor lo permite y no si no (quien mira no tiene compensación)', async () => {
    render(<BandejaTramitesView {...props} tramites={[
      emitida({ tipo: 'constancia_con_sueldo', asunto: 'Con compensación' }),
      emitida({ id: 't2', tipo: 'constancia_con_sueldo', asunto: 'Sin compensación', descargaConstancia: false }),
    ]} />)
    await verTodos()
    expect(within(screen.getByRole('listitem', { name: 'Con compensación' })).getByRole('button', { name: 'Descargar constancia' })).toBeInTheDocument()
    expect(within(screen.getByRole('listitem', { name: 'Sin compensación' })).queryByRole('button', { name: 'Descargar constancia' })).toBeNull()
  })

  it('una constancia pendiente no ofrece descargar nada, aunque viniera la marca', () => {
    render(<BandejaTramitesView {...props} tramites={[t({ tipo: 'constancia_sin_sueldo', documento_id: 'd9', descargaConstancia: true })]} />)
    expect(screen.queryByRole('button', { name: 'Descargar constancia' })).toBeNull()
  })

  it('si la descarga falla, lo dice en el renglón', async () => {
    m.descargarDocumentoTramite.mockResolvedValue({ ok: false, error: 'Ese trámite no existe' })
    render(<BandejaTramitesView {...props} tramites={[emitida({})]} />)
    await verTodos()
    await userEvent.click(screen.getByRole('button', { name: 'Descargar constancia' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Ese trámite no existe')
  })
})

describe('BandejaTramitesView: el adjunto', () => {
  it('se baja por la acción (URL firmada), nunca por una ruta del bucket', async () => {
    const abrir = vi.spyOn(window, 'open').mockReturnValue(null)
    render(<BandejaTramitesView {...props} adjuntos={{ t1: { id: 'd1', nombre: 'carta.pdf' } }} tramites={[t({})]} />)
    await userEvent.click(screen.getByRole('button', { name: /carta\.pdf/ }))
    expect(m.descargarDocumentoTramite).toHaveBeenCalledWith('t1', 'd1')
    expect(abrir).toHaveBeenCalledWith('https://firmada.test/x', '_blank', 'noopener,noreferrer')
  })

  it('si el navegador bloqueó la pestaña, queda un enlace (solo después de una descarga que salió bien)', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null)
    render(<BandejaTramitesView {...props} adjuntos={{ t1: { id: 'd1', nombre: 'carta.pdf' } }} tramites={[t({})]} />)
    expect(screen.queryByRole('link', { name: /¿No se abrió\?/ })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /carta\.pdf/ }))
    const enlace = await screen.findByRole('link', { name: /¿No se abrió\?/ })
    expect(enlace).toHaveAttribute('href', 'https://firmada.test/x')
    expect(enlace).toHaveAttribute('target', '_blank')
    expect(enlace).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('una descarga fallida no deja enlace, y dice por qué', async () => {
    m.descargarDocumentoTramite.mockResolvedValue({ ok: false, error: 'No existe.' })
    render(<BandejaTramitesView {...props} adjuntos={{ t1: { id: 'd1', nombre: 'carta.pdf' } }} tramites={[t({})]} />)
    await userEvent.click(screen.getByRole('button', { name: /carta\.pdf/ }))
    expect(screen.getByRole('alert')).toHaveTextContent('No existe.')
    expect(screen.queryByRole('link', { name: /¿No se abrió\?/ })).toBeNull()
  })
})
