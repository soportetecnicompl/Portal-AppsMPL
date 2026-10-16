// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { TramiteVisible } from '@/lib/rrhh/tramites/tipos'
import { MisTramitesView } from './mis-tramites-view'

const m = vi.hoisted(() => ({
  cancelarTramite: vi.fn(), descargarDocumentoTramite: vi.fn(), crearTramite: vi.fn(),
  crearUrlAdjuntoTramite: vi.fn(), comentarTramite: vi.fn(), refresh: vi.fn(),
}))
vi.mock('@/lib/rrhh/tramites/tramites-actions', () => ({
  cancelarTramite: m.cancelarTramite, descargarDocumentoTramite: m.descargarDocumentoTramite,
  crearTramite: m.crearTramite, crearUrlAdjuntoTramite: m.crearUrlAdjuntoTramite, comentarTramite: m.comentarTramite,
}))
vi.mock('@/lib/rrhh/comentarios-actions', () => ({
  comentarSolicitud: vi.fn(), comentarIncapacidad: vi.fn(), borrarComentario: vi.fn(),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

const base: TramiteVisible = {
  id: 't1', tipo: 'libre', estado: 'pendiente', asunto: 'Préstamo', descripcion: 'Quiero saber', destinatario: '',
  permiso: null, resolucion: '', resuelto_por_email: '', resuelto_el: null, numero: null, documento_id: null,
  created_at: '2026-10-10T15:00:00Z',
}
const props = { comentarios: {}, adjuntos: {}, miEmail: 'ana@mpl.hn', permisos: [], hoy: '2026-10-16' }

beforeEach(() => {
  vi.clearAllMocks()
  m.cancelarTramite.mockResolvedValue({ ok: true })
  m.crearTramite.mockResolvedValue({ ok: true, id: 'nuevo' })
  m.descargarDocumentoTramite.mockResolvedValue({ ok: true, url: 'https://firmada.test/x' })
  m.crearUrlAdjuntoTramite.mockResolvedValue({ ok: true, path: 'e1/abc-carta.pdf', url: 'https://subida.test/put' })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function abrirFormulario() {
  await userEvent.click(screen.getByRole('button', { name: 'Nuevo trámite' }))
}

describe('MisTramitesView: la lista', () => {
  it('sin trámites lo dice', () => {
    render(<MisTramitesView {...props} tramites={[]} />)
    expect(screen.getByText('Todavía no has pedido ningún trámite')).toBeInTheDocument()
  })

  it('cada trámite dice su tipo, su estado en texto y el día en letras (hora de Honduras)', () => {
    render(<MisTramitesView {...props} tramites={[{ ...base, created_at: '2026-10-11T03:00:00Z' }]} />)
    const item = screen.getByRole('listitem', { name: 'Préstamo' })
    // 03:00 UTC del 11 es todavía el 10 en Honduras.
    expect(within(item).getByText(/10 de octubre de 2026/)).toBeInTheDocument()
    expect(within(item).getByText(/Solicitud a RRHH/)).toBeInTheDocument()
    expect(within(item).getByText('Pendiente')).toBeInTheDocument()
  })

  it('un rechazo muestra el motivo de RRHH', () => {
    render(<MisTramitesView {...props} tramites={[{ ...base, estado: 'rechazada', resolucion: 'Falta la boleta' }]} />)
    expect(screen.getByText('Rechazado')).toBeInTheDocument()
    expect(screen.getByText(/Falta la boleta/)).toBeInTheDocument()
  })

  it('solo un pendiente se cancela, y pide confirmación', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<MisTramitesView {...props} tramites={[base, { ...base, id: 't2', asunto: 'Otra', estado: 'aprobada' }]} />)
    expect(within(screen.getByRole('listitem', { name: 'Otra' })).queryByRole('button', { name: 'Cancelar trámite' })).toBeNull()
    await userEvent.click(within(screen.getByRole('listitem', { name: 'Préstamo' })).getByRole('button', { name: 'Cancelar trámite' }))
    expect(confirmar).toHaveBeenCalled()
    expect(m.cancelarTramite).toHaveBeenCalledWith('t1')
    expect(m.refresh).toHaveBeenCalled()
  })

  it('si la persona no confirma, no se cancela nada', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<MisTramitesView {...props} tramites={[base]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar trámite' }))
    expect(m.cancelarTramite).not.toHaveBeenCalled()
  })

  it('el error del servidor se muestra tal cual, en una región que se anuncia', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    m.cancelarTramite.mockResolvedValue({ ok: false, error: 'El trámite cambió mientras tanto: recarga la página' })
    render(<MisTramitesView {...props} tramites={[base]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar trámite' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('El trámite cambió mientras tanto: recarga la página')
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('una constancia emitida se descarga con su documento', async () => {
    const abrir = vi.spyOn(window, 'open').mockReturnValue(null)
    render(<MisTramitesView {...props} tramites={[{ ...base, tipo: 'constancia_sin_sueldo', asunto: 'Constancia de trabajo', estado: 'aprobada', documento_id: 'd1', numero: '2026-0007' }]} />)
    expect(screen.getByText(/No\. 2026-0007/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Descargar constancia' }))
    expect(m.descargarDocumentoTramite).toHaveBeenCalledWith('t1', 'd1')
    expect(abrir).toHaveBeenCalledWith('https://firmada.test/x', '_blank', 'noopener')
  })

  it('el adjunto de una solicitud libre se descarga por su nombre', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null)
    render(<MisTramitesView {...props} tramites={[base]} adjuntos={{ t1: { id: 'a1', nombre: 'carta.pdf' } }} />)
    await userEvent.click(screen.getByRole('button', { name: /carta\.pdf/ }))
    expect(m.descargarDocumentoTramite).toHaveBeenCalledWith('t1', 'a1')
  })

  it('una acción que revienta en el servidor no deja la pantalla muda', async () => {
    m.descargarDocumentoTramite.mockRejectedValue(new Error('boom'))
    render(<MisTramitesView {...props} tramites={[{ ...base, documento_id: 'd1', estado: 'aprobada' }]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Descargar constancia' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/No se pudo/)
  })
})

describe('MisTramitesView: el formulario', () => {
  it('ofrece los tres tipos y, sin políticas, nunca el permiso especial', async () => {
    render(<MisTramitesView {...props} tramites={[]} />)
    await abrirFormulario()
    expect(screen.getByRole('radio', { name: /Constancia de trabajo\b(?! con)/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /Constancia de trabajo con sueldo/ })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Solicitud a RRHH/ })).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /Permiso especial/ })).toBeNull()
  })

  it('la constancia sin sueldo se manda con su destinatario', async () => {
    render(<MisTramitesView {...props} tramites={[]} />)
    await abrirFormulario()
    await userEvent.type(screen.getByLabelText(/¿Para quién es\?/), 'Banco Atlántida')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
    expect(m.crearTramite).toHaveBeenCalledWith({ tipo: 'constancia_sin_sueldo', destinatario: 'Banco Atlántida', descripcion: '' }, null)
    expect(m.refresh).toHaveBeenCalled()
    expect(await screen.findByRole('status')).toHaveTextContent('Listo')
  })

  it('la constancia con sueldo avisa que la carta lleva el sueldo', async () => {
    render(<MisTramitesView {...props} tramites={[]} />)
    await abrirFormulario()
    expect(screen.queryByText(/incluye tu sueldo/)).toBeNull()
    await userEvent.click(screen.getByRole('radio', { name: /Constancia de trabajo con sueldo/ }))
    expect(screen.getByText(/incluye tu sueldo/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
    expect(m.crearTramite).toHaveBeenCalledWith({ tipo: 'constancia_con_sueldo', destinatario: '', descripcion: '' }, null)
  })

  it('el formulario cambia de campos según el tipo y manda la solicitud libre sin persona', async () => {
    render(<MisTramitesView {...props} tramites={[]} />)
    await abrirFormulario()
    expect(screen.queryByLabelText('Asunto')).toBeNull()
    await userEvent.click(screen.getByRole('radio', { name: /Solicitud a RRHH/ }))
    await userEvent.type(screen.getByLabelText('Asunto'), 'Préstamo')
    await userEvent.type(screen.getByLabelText('Descripción'), 'Quiero saber')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
    expect(m.crearTramite).toHaveBeenCalledWith({ tipo: 'libre', asunto: 'Préstamo', descripcion: 'Quiero saber' }, null)
    expect(m.crearUrlAdjuntoTramite).not.toHaveBeenCalled()
  })

  it('la solicitud libre sube UN archivo con la URL firmada y después crea el trámite', async () => {
    const subir = vi.fn().mockResolvedValue({ ok: true, status: 200 })
    vi.stubGlobal('fetch', subir)
    render(<MisTramitesView {...props} tramites={[]} />)
    await abrirFormulario()
    await userEvent.click(screen.getByRole('radio', { name: /Solicitud a RRHH/ }))
    await userEvent.type(screen.getByLabelText('Asunto'), 'Préstamo')
    await userEvent.type(screen.getByLabelText('Descripción'), 'Quiero saber')
    const archivo = new File(['%PDF'], 'carta.pdf', { type: 'application/pdf' })
    await userEvent.upload(screen.getByLabelText(/Adjunto/), archivo)
    await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
    expect(m.crearUrlAdjuntoTramite).toHaveBeenCalledWith('carta.pdf', 'application/pdf', 4)
    expect(subir).toHaveBeenCalledWith('https://subida.test/put', expect.objectContaining({ method: 'PUT', body: archivo }))
    expect(m.crearTramite).toHaveBeenCalledWith(
      { tipo: 'libre', asunto: 'Préstamo', descripcion: 'Quiero saber' },
      { storagePath: 'e1/abc-carta.pdf', nombreOriginal: 'carta.pdf', tipoMime: 'application/pdf', bytes: 4 },
    )
  })

  it('si el adjunto no quedó registrado, lo dice con el aviso del servidor', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }))
    m.crearTramite.mockResolvedValue({ ok: true, id: 'nuevo', aviso: 'El trámite quedó, pero el adjunto no: súbelo en un comentario' })
    render(<MisTramitesView {...props} tramites={[]} />)
    await abrirFormulario()
    await userEvent.click(screen.getByRole('radio', { name: /Solicitud a RRHH/ }))
    await userEvent.type(screen.getByLabelText('Asunto'), 'Préstamo')
    await userEvent.type(screen.getByLabelText('Descripción'), 'Quiero saber')
    await userEvent.upload(screen.getByLabelText(/Adjunto/), new File(['%PDF'], 'carta.pdf', { type: 'application/pdf' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
    expect(await screen.findByRole('status')).toHaveTextContent('El trámite quedó, pero el adjunto no: súbelo en un comentario')
  })

  it('un error del servidor se muestra tal cual y no borra lo escrito', async () => {
    m.crearTramite.mockResolvedValue({ ok: false, error: 'Cuéntale a RRHH qué necesitas' })
    render(<MisTramitesView {...props} tramites={[]} />)
    await abrirFormulario()
    await userEvent.click(screen.getByRole('radio', { name: /Solicitud a RRHH/ }))
    await userEvent.type(screen.getByLabelText('Asunto'), 'Préstamo')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Cuéntale a RRHH qué necesitas')
    expect(screen.getByLabelText('Asunto')).toHaveValue('Préstamo')
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('no se manda dos veces: un segundo envío mientras el primero corre se ignora', async () => {
    let soltar: (v: unknown) => void = () => {}
    m.crearTramite.mockReturnValue(new Promise(r => { soltar = r }))
    render(<MisTramitesView {...props} tramites={[]} />)
    await abrirFormulario()
    const form = screen.getByRole('form', { name: 'Nuevo trámite' })
    fireEvent.submit(form)
    fireEvent.submit(form)
    await vi.waitFor(() => expect(m.crearTramite).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('button', { name: 'Enviar a RRHH' })).toBeDisabled()
    soltar({ ok: true, id: 'nuevo' })
    await screen.findByRole('status')
    expect(m.crearTramite).toHaveBeenCalledTimes(1)
  })

  it('con políticas cargadas ofrece el permiso especial y dice cuántos días da', async () => {
    render(<MisTramitesView {...props} tramites={[]} permisos={[{ clave: 'duelo', etiqueta: 'Duelo', dias: 3, unidad: 'dias_habiles' }]} />)
    await abrirFormulario()
    await userEvent.click(screen.getByRole('radio', { name: /Permiso especial/ }))
    expect(screen.getByText('Duelo: 3 días hábiles')).toBeInTheDocument()
  })

  it('Volver cierra el formulario sin mandar nada', async () => {
    render(<MisTramitesView {...props} tramites={[]} />)
    await abrirFormulario()
    await userEvent.click(screen.getByRole('button', { name: 'Volver' }))
    expect(screen.queryByRole('form', { name: 'Nuevo trámite' })).toBeNull()
    expect(m.crearTramite).not.toHaveBeenCalled()
  })
})
