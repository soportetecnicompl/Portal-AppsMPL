// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { TramiteEnBandeja } from '@/lib/rrhh/tramites/tipos'
import { MENSAJE_PROPIO, MENSAJE_SUELDO } from '@/lib/rrhh/tramites/estados'
import { APROBABLES_EN_PANTALLA, BandejaTramitesView, TODAVIA_NO_EN_PANTALLA } from './bandeja-tramites-view'

const m = vi.hoisted(() => ({
  aprobarTramite: vi.fn(), rechazarTramite: vi.fn(), descargarDocumentoTramite: vi.fn(), refresh: vi.fn(),
}))
vi.mock('@/lib/rrhh/tramites/admin-actions', () => ({
  aprobarTramite: m.aprobarTramite, rechazarTramite: m.rechazarTramite,
}))
vi.mock('@/lib/rrhh/tramites/tramites-actions', () => ({
  descargarDocumentoTramite: m.descargarDocumentoTramite, comentarTramite: vi.fn(),
}))
vi.mock('@/lib/rrhh/comentarios-actions', () => ({ comentarSolicitud: vi.fn(), comentarIncapacidad: vi.fn(), borrarComentario: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))
vi.mock('@/lib/supabase/server', () => ({ getSupabase: () => ({}) }))

const t = (extra: Partial<TramiteEnBandeja>): TramiteEnBandeja => ({
  id: 't1', tipo: 'libre', estado: 'pendiente', asunto: 'Préstamo', descripcion: 'Quiero saber', destinatario: '',
  permiso: null, resolucion: '', resuelto_por_email: '', resuelto_el: null, numero: null, documento_id: null,
  created_at: '2026-10-10T15:00:00Z', employee_id: 'e1', solicitante: 'Ana Pérez', diasPendiente: 5,
  noAprobar: null, noRechazar: null, ...extra,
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

  it('una constancia no se aprueba en este PR: explica por qué y deja rechazar', () => {
    render(<BandejaTramitesView {...props} tramites={[t({ tipo: 'constancia_sin_sueldo', noAprobar: TODAVIA_NO_EN_PANTALLA })]} />)
    expect(screen.queryByRole('button', { name: /Aprobar/ })).toBeNull()
    expect(screen.getByText(TODAVIA_NO_EN_PANTALLA)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rechazar' })).toBeInTheDocument()
  })

  it('aunque el servidor no diera motivo, un tipo que la pantalla no sabe aprobar no ofrece Aprobar', () => {
    render(<BandejaTramitesView {...props} tramites={[t({ tipo: 'permiso_especial', noAprobar: null })]} />)
    expect(screen.queryByRole('button', { name: /Aprobar/ })).toBeNull()
    expect(screen.getByText(TODAVIA_NO_EN_PANTALLA)).toBeInTheDocument()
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
    soltar({ ok: true })
  })
})

describe('BandejaTramitesView: el adjunto', () => {
  it('se baja por la acción (URL firmada), nunca por una ruta del bucket', async () => {
    const abrir = vi.spyOn(window, 'open').mockReturnValue(null)
    render(<BandejaTramitesView {...props} adjuntos={{ t1: { id: 'd1', nombre: 'carta.pdf' } }} tramites={[t({})]} />)
    await userEvent.click(screen.getByRole('button', { name: /carta\.pdf/ }))
    expect(m.descargarDocumentoTramite).toHaveBeenCalledWith('t1', 'd1')
    expect(abrir).toHaveBeenCalledWith('https://firmada.test/x', '_blank', 'noopener')
  })
})

describe('las constantes de la pantalla siguen al servidor', () => {
  it('lo que la pantalla ofrece aprobar está en TIPOS_APROBABLES, y el aviso es el mismo', async () => {
    const s = await import('@/lib/rrhh/tramites/admin-server')
    for (const tipo of APROBABLES_EN_PANTALLA) expect(s.TIPOS_APROBABLES.has(tipo)).toBe(true)
    expect(TODAVIA_NO_EN_PANTALLA).toBe(s.TODAVIA_NO)
  })
})
