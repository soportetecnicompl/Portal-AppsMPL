// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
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
const pdf = () => new File(['%PDF'], 'carta.pdf', { type: 'application/pdf' })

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

async function llenarLibre(asunto = 'Préstamo', descripcion = 'Quiero saber') {
  await userEvent.click(screen.getByRole('radio', { name: /Solicitud a RRHH/ }))
  if (asunto) await userEvent.type(screen.getByLabelText('Asunto'), asunto)
  if (descripcion) await userEvent.type(screen.getByLabelText('Descripción'), descripcion)
}

const tarjeta = (asunto: string) => screen.getByRole('listitem', { name: new RegExp(`^${asunto}`) })

describe('MisTramitesView: la lista', () => {
  it('sin trámites lo dice', () => {
    render(<MisTramitesView {...props} tramites={[]} />)
    expect(screen.getByText('Todavía no has pedido ningún trámite')).toBeInTheDocument()
  })

  it('cada trámite dice su tipo, su estado en texto y el día en letras (hora de Honduras)', () => {
    render(<MisTramitesView {...props} tramites={[{ ...base, created_at: '2026-10-11T03:00:00Z' }]} />)
    const item = tarjeta('Préstamo')
    // 03:00 UTC del 11 es todavía el 10 en Honduras.
    expect(within(item).getByText(/10 de octubre de 2026/)).toBeInTheDocument()
    expect(within(item).getByText(/Solicitud a RRHH/)).toBeInTheDocument()
    expect(within(item).getByText('Pendiente')).toBeInTheDocument()
  })

  it('dos trámites con el mismo asunto tienen nombres accesibles distintos', () => {
    render(<MisTramitesView {...props} tramites={[base, { ...base, id: 't2', created_at: '2026-09-01T15:00:00Z' }]} />)
    const nombres = screen.getAllByRole('listitem').map(li => li.getAttribute('aria-label'))
    expect(nombres).toHaveLength(2)
    expect(new Set(nombres).size).toBe(2)
    expect(nombres[0]).toContain('10 de octubre de 2026')
  })

  it('un rechazo muestra el motivo de RRHH', () => {
    render(<MisTramitesView {...props} tramites={[{ ...base, estado: 'rechazada', resolucion: 'Falta la boleta' }]} />)
    expect(screen.getByText('Rechazado')).toBeInTheDocument()
    expect(screen.getByText(/Falta la boleta/)).toBeInTheDocument()
  })

  it('solo un pendiente se cancela, y pide confirmación', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<MisTramitesView {...props} tramites={[base, { ...base, id: 't2', asunto: 'Otra', estado: 'aprobada' }]} />)
    expect(within(tarjeta('Otra')).queryByRole('button', { name: 'Cancelar trámite' })).toBeNull()
    await userEvent.click(within(tarjeta('Préstamo')).getByRole('button', { name: 'Cancelar trámite' }))
    expect(confirmar).toHaveBeenCalled()
    expect(m.cancelarTramite).toHaveBeenCalledWith('t1')
    expect(m.refresh).toHaveBeenCalled()
  })

  it('Cancelar y Descargar son táctiles', () => {
    render(<MisTramitesView {...props} tramites={[{ ...base, documento_id: 'd1' }]} />)
    expect(screen.getByRole('button', { name: 'Cancelar trámite' })).toHaveClass('min-h-11')
    expect(screen.getByRole('button', { name: 'Descargar constancia' })).toHaveClass('min-h-11')
  })

  it('Enviar a RRHH ocupa el ancho en el celular', async () => {
    render(<MisTramitesView {...props} tramites={[]} />)
    await abrirFormulario()
    const enviar = screen.getByRole('button', { name: 'Enviar a RRHH' })
    expect(enviar).toHaveClass('min-h-11')
    expect(enviar).toHaveClass('w-full')
  })

  it('si la persona no confirma, no se cancela nada', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<MisTramitesView {...props} tramites={[base]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar trámite' }))
    expect(m.cancelarTramite).not.toHaveBeenCalled()
  })

  it('el error del servidor se muestra tal cual, en la tarjeta que lo causó y en UNA sola región viva', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    m.cancelarTramite.mockResolvedValue({ ok: false, error: 'El trámite cambió mientras tanto: recarga la página' })
    render(<MisTramitesView {...props} tramites={[base, { ...base, id: 't2', asunto: 'Otra' }]} />)
    await userEvent.click(within(tarjeta('Préstamo')).getByRole('button', { name: 'Cancelar trámite' }))
    const alerta = await within(tarjeta('Préstamo')).findByRole('alert')
    expect(alerta).toHaveTextContent('El trámite cambió mientras tanto: recarga la página')
    expect(alerta.closest('[aria-live]')).toBeNull()
    expect(within(tarjeta('Otra')).queryByRole('alert')).toBeNull()
    expect(m.refresh).not.toHaveBeenCalled()
  })

  // La acción queda colgada hasta que el test la suelta: una transición async que nunca termina
  // retiene las transiciones de los tests siguientes (React las entrelaza).
  it('un doble clic en Cancelar llama a la acción una sola vez', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true)
    let soltar: (v: unknown) => void = () => {}
    m.cancelarTramite.mockReturnValue(new Promise(r => { soltar = r }))
    render(<MisTramitesView {...props} tramites={[base]} />)
    const boton = screen.getByRole('button', { name: 'Cancelar trámite' })
    // Los dos clics en el mismo act: llegan antes de que React vuelva a pintar el botón deshabilitado.
    act(() => { boton.click(); boton.click() })
    expect(m.cancelarTramite).toHaveBeenCalledTimes(1)
    expect(confirmar).toHaveBeenCalledTimes(1)
    await act(async () => { soltar({ ok: true }) })
    await vi.waitFor(() => expect(m.refresh).toHaveBeenCalledTimes(1))
  })

  it('un doble clic en Descargar pide una sola URL', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null)
    let soltar: (v: unknown) => void = () => {}
    m.descargarDocumentoTramite.mockReturnValue(new Promise(r => { soltar = r }))
    render(<MisTramitesView {...props} tramites={[{ ...base, estado: 'aprobada', documento_id: 'd1' }]} />)
    const boton = screen.getByRole('button', { name: 'Descargar constancia' })
    act(() => { boton.click(); boton.click() })
    expect(m.descargarDocumentoTramite).toHaveBeenCalledTimes(1)
    await act(async () => { soltar({ ok: true, url: 'https://firmada.test/x' }) })
    await screen.findByRole('link', { name: /¿No se abrió\?/ })
  })

  it('una constancia emitida se abre en otra pestaña, y queda un enlace por si el navegador la bloqueó', async () => {
    const abrir = vi.spyOn(window, 'open').mockReturnValue(null)
    render(<MisTramitesView {...props} tramites={[{ ...base, tipo: 'constancia_sin_sueldo', asunto: 'Constancia de trabajo', estado: 'aprobada', documento_id: 'd1', numero: '2026-0007' }]} />)
    expect(screen.getByText(/No\. 2026-0007/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Descargar constancia' }))
    expect(m.descargarDocumentoTramite).toHaveBeenCalledWith('t1', 'd1')
    expect(abrir).toHaveBeenCalledWith('https://firmada.test/x', '_blank', 'noopener,noreferrer')
    const enlace = await screen.findByRole('link', { name: /¿No se abrió\?/ })
    expect(enlace).toHaveAttribute('href', 'https://firmada.test/x')
    expect(enlace).toHaveAttribute('rel', 'noopener noreferrer')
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
    expect(await within(tarjeta('Préstamo')).findByRole('alert')).toHaveTextContent(/No se pudo/)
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
    const estado = await screen.findByRole('status')
    expect(estado).toHaveTextContent('Listo')
    expect(estado.closest('[aria-live]:not([role])')).toBeNull()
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
    await llenarLibre()
    await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
    expect(m.crearTramite).toHaveBeenCalledWith({ tipo: 'libre', asunto: 'Préstamo', descripcion: 'Quiero saber' }, null)
    expect(m.crearUrlAdjuntoTramite).not.toHaveBeenCalled()
  })

  it('la solicitud libre sube UN archivo con la URL firmada y después crea el trámite', async () => {
    const subir = vi.fn().mockResolvedValue({ ok: true, status: 200 })
    vi.stubGlobal('fetch', subir)
    render(<MisTramitesView {...props} tramites={[]} />)
    await abrirFormulario()
    await llenarLibre()
    const archivo = pdf()
    await userEvent.upload(screen.getByLabelText(/Adjunto/), archivo)
    expect(screen.getByText('carta.pdf')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
    expect(m.crearUrlAdjuntoTramite).toHaveBeenCalledWith('carta.pdf', 'application/pdf', 4)
    expect(subir).toHaveBeenCalledWith('https://subida.test/put', expect.objectContaining({ method: 'PUT', body: archivo }))
    expect(m.crearTramite).toHaveBeenCalledWith(
      { tipo: 'libre', asunto: 'Préstamo', descripcion: 'Quiero saber' },
      { storagePath: 'e1/abc-carta.pdf', nombreOriginal: 'carta.pdf', tipoMime: 'application/pdf', bytes: 4 },
    )
  })

  it('cambiar de tipo descarta el archivo elegido: no se sube ni viaja en el pedido', async () => {
    const subir = vi.fn().mockResolvedValue({ ok: true, status: 200 })
    vi.stubGlobal('fetch', subir)
    render(<MisTramitesView {...props} tramites={[]} />)
    await abrirFormulario()
    await llenarLibre()
    await userEvent.upload(screen.getByLabelText(/Adjunto/), pdf())
    await userEvent.click(screen.getByRole('radio', { name: /Constancia de trabajo\b(?! con)/ }))
    await userEvent.click(screen.getByRole('radio', { name: /Solicitud a RRHH/ }))
    expect(screen.queryByText('carta.pdf')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
    expect(m.crearUrlAdjuntoTramite).not.toHaveBeenCalled()
    expect(subir).not.toHaveBeenCalled()
    expect(m.crearTramite).toHaveBeenCalledWith({ tipo: 'libre', asunto: 'Préstamo', descripcion: 'Quiero saber' }, null)
  })

  it('Quitar archivo lo saca del pedido', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }))
    render(<MisTramitesView {...props} tramites={[]} />)
    await abrirFormulario()
    await llenarLibre()
    await userEvent.upload(screen.getByLabelText(/Adjunto/), pdf())
    await userEvent.click(screen.getByRole('button', { name: 'Quitar archivo' }))
    expect(screen.queryByText('carta.pdf')).toBeNull()
    expect((screen.getByLabelText(/Adjunto/) as HTMLInputElement).value).toBe('')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
    expect(m.crearUrlAdjuntoTramite).not.toHaveBeenCalled()
    expect(m.crearTramite).toHaveBeenCalledWith({ tipo: 'libre', asunto: 'Préstamo', descripcion: 'Quiero saber' }, null)
  })

  it('un formulario con errores no pide la URL de subida: no deja archivos huérfanos', async () => {
    const subir = vi.fn()
    vi.stubGlobal('fetch', subir)
    render(<MisTramitesView {...props} tramites={[]} />)
    await abrirFormulario()
    await llenarLibre('Préstamo', '')
    await userEvent.upload(screen.getByLabelText(/Adjunto/), pdf())
    await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Cuéntale a RRHH qué necesitas')
    expect(m.crearUrlAdjuntoTramite).not.toHaveBeenCalled()
    expect(subir).not.toHaveBeenCalled()
    expect(m.crearTramite).not.toHaveBeenCalled()
  })

  it('si el servidor rechaza el trámite, el reintento reutiliza el archivo ya subido', async () => {
    const subir = vi.fn().mockResolvedValue({ ok: true, status: 200 })
    vi.stubGlobal('fetch', subir)
    m.crearTramite
      .mockResolvedValueOnce({ ok: false, error: 'Tu empresa no está en la vista actual: elígela en la franja de arriba para crear el trámite' })
      .mockResolvedValueOnce({ ok: true, id: 'nuevo' })
    render(<MisTramitesView {...props} tramites={[]} />)
    await abrirFormulario()
    await llenarLibre()
    await userEvent.upload(screen.getByLabelText(/Adjunto/), pdf())
    await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Tu empresa no está en la vista actual')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
    await screen.findByRole('status')
    expect(m.crearUrlAdjuntoTramite).toHaveBeenCalledTimes(1)
    expect(subir).toHaveBeenCalledTimes(1)
    expect(m.crearTramite).toHaveBeenCalledTimes(2)
    const adjunto = { storagePath: 'e1/abc-carta.pdf', nombreOriginal: 'carta.pdf', tipoMime: 'application/pdf', bytes: 4 }
    expect(m.crearTramite).toHaveBeenNthCalledWith(1, expect.anything(), adjunto)
    expect(m.crearTramite).toHaveBeenNthCalledWith(2, expect.anything(), adjunto)
  })

  it('si el adjunto no quedó registrado, lo dice con el aviso del servidor', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }))
    m.crearTramite.mockResolvedValue({ ok: true, id: 'nuevo', aviso: 'El trámite quedó, pero el adjunto no: súbelo en un comentario' })
    render(<MisTramitesView {...props} tramites={[]} />)
    await abrirFormulario()
    await llenarLibre()
    await userEvent.upload(screen.getByLabelText(/Adjunto/), pdf())
    await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
    expect(await screen.findByRole('status')).toHaveTextContent('El trámite quedó, pero el adjunto no: súbelo en un comentario')
  })

  it('un error del servidor se muestra tal cual y no borra lo escrito', async () => {
    m.crearTramite.mockResolvedValue({ ok: false, error: 'Algún dato del trámite no es válido' })
    render(<MisTramitesView {...props} tramites={[]} />)
    await abrirFormulario()
    await llenarLibre()
    await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
    const alerta = await screen.findByRole('alert')
    expect(alerta).toHaveTextContent('Algún dato del trámite no es válido')
    expect(alerta.closest('[aria-live]')).toBeNull()
    expect(screen.getByLabelText('Asunto')).toHaveValue('Préstamo')
    expect(screen.getByLabelText('Descripción')).toHaveValue('Quiero saber')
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

  describe('el permiso especial', () => {
    const permisos = [
      { clave: 'duelo', etiqueta: 'Duelo', dias: 3, unidad: 'dias_habiles' as const },
      { clave: 'matrimonio', etiqueta: 'Matrimonio', dias: 5, unidad: 'dias_calendario' as const },
    ]
    async function abrirPermiso() {
      render(<MisTramitesView {...props} tramites={[]} permisos={permisos} />)
      await abrirFormulario()
      await userEvent.click(screen.getByRole('radio', { name: /Permiso especial/ }))
    }

    it('cada opción dice su etiqueta, sus días y su unidad', async () => {
      await abrirPermiso()
      expect(screen.getByRole('option', { name: 'Duelo (3 días hábiles)' })).toBeInTheDocument()
      expect(screen.getByRole('option', { name: 'Matrimonio (5 días calendario)' })).toBeInTheDocument()
    })

    it('el inicio va de 30 días atrás a 180 adelante del hoy de Honduras', async () => {
      await abrirPermiso()
      const desde = screen.getByLabelText('¿Desde qué día?')
      expect(desde).toHaveAttribute('min', '2026-09-16')
      expect(desde).toHaveAttribute('max', '2027-04-14')
    })

    it('dice qué se va a pedir y manda solo el tipo y el inicio: el rango lo calcula el servidor', async () => {
      await abrirPermiso()
      expect(screen.queryByText(/Vas a pedir/)).toBeNull()
      fireEvent.change(screen.getByLabelText('¿Desde qué día?'), { target: { value: '2026-10-20' } })
      expect(screen.getByText(/Vas a pedir 3 días hábiles desde el 20 de octubre de 2026/)).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
      expect(m.crearTramite).toHaveBeenCalledWith({ tipo: 'permiso_especial', permiso: 'duelo', desde: '2026-10-20', descripcion: '' }, null)
    })

    it('un inicio de hasta 30 días atrás se puede pedir (un duelo se avisa después)', async () => {
      await abrirPermiso()
      fireEvent.change(screen.getByLabelText('¿Desde qué día?'), { target: { value: '2026-09-16' } })
      await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
      expect(m.crearTramite).toHaveBeenCalledWith(expect.objectContaining({ desde: '2026-09-16' }), null)
    })

    it('un inicio fuera de la ventana no se manda y dice lo mismo que el servidor', async () => {
      await abrirPermiso()
      fireEvent.change(screen.getByLabelText('¿Desde qué día?'), { target: { value: '2026-09-15' } })
      await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('El permiso no puede empezar más de 30 días antes de hoy')
      expect(m.crearTramite).not.toHaveBeenCalled()
      expect(screen.getByLabelText('¿Desde qué día?')).toHaveValue('2026-09-15')
    })

    it('un error del servidor se muestra tal cual y no borra lo elegido', async () => {
      m.crearTramite.mockResolvedValue({ ok: false, error: 'Faltan los feriados móviles de 2026: RRHH tiene que cargarlos' })
      await abrirPermiso()
      await userEvent.selectOptions(screen.getByLabelText('Tipo de permiso'), 'matrimonio')
      fireEvent.change(screen.getByLabelText('¿Desde qué día?'), { target: { value: '2026-11-02' } })
      await userEvent.click(screen.getByRole('button', { name: 'Enviar a RRHH' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('Faltan los feriados móviles de 2026')
      expect(screen.getByLabelText('Tipo de permiso')).toHaveValue('matrimonio')
      expect(screen.getByLabelText('¿Desde qué día?')).toHaveValue('2026-11-02')
    })
  })

  it('Volver cierra el formulario sin mandar nada', async () => {
    render(<MisTramitesView {...props} tramites={[]} />)
    await abrirFormulario()
    await userEvent.click(screen.getByRole('button', { name: 'Volver' }))
    expect(screen.queryByRole('form', { name: 'Nuevo trámite' })).toBeNull()
    expect(m.crearTramite).not.toHaveBeenCalled()
  })
})
