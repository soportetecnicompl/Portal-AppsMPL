// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { UMBRAL_ANONIMO } from '@/lib/rrhh/casos/tipos'
import { ReportarCasoForm } from './reportar-caso-form'

const m = vi.hoisted(() => ({
  reportarCaso: vi.fn(), crearUrlAdjuntoCaso: vi.fn(), descartarSubidasCaso: vi.fn(), push: vi.fn(),
}))
vi.mock('@/lib/rrhh/casos/casos-actions', () => ({
  reportarCaso: m.reportarCaso, crearUrlAdjuntoCaso: m.crearUrlAdjuntoCaso, descartarSubidasCaso: m.descartarSubidasCaso,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: m.push }) }))
// Cada test recorre el formulario entero con user-event: bajo la suite completa, 5 s no siempre alcanzan.
vi.setConfig({ testTimeout: 30_000 })
const push = m.push

const ID = '3f8b7c2e-1a4d-4c9e-8b2a-9f1e5d6c7a8b'
const PERSONA = '6a1f0c3d-2b4e-4f5a-9c8d-7e6f5a4b3c2d'
const PATH_1 = 'casos/1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e'
const PATH_2 = 'casos/2c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f'
const URL_FIRMADA = 'https://almacen.ejemplo/subir/firmada-1'
const CODIGO = 'ABCD-EFGH-JKLM-NPQR'
const DESCRIPCION = 'Mi supervisor me grita frente al equipo cada semana.'
const personas = [{ id: PERSONA, nombre: 'Ana Pérez' }]

let fetchSpy: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200 })
  vi.stubGlobal('fetch', fetchSpy)
  m.crearUrlAdjuntoCaso.mockResolvedValue({ ok: true, path: PATH_1, url: URL_FIRMADA })
  m.reportarCaso.mockResolvedValue({ ok: true, modo: 'con_nombre', id: ID })
  m.descartarSubidasCaso.mockResolvedValue({ ok: true })
})
afterEach(() => vi.unstubAllGlobals())

function pantalla(p: { anonimoPermitido?: boolean } = {}) {
  const user = userEvent.setup()
  render(<ReportarCasoForm anonimoPermitido={p.anonimoPermitido ?? true} personas={personas} />)
  return user
}

async function llenar(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('radio', { name: /acoso/i }))
  await escribir(user, /¿qué pasó\?/i, DESCRIPCION)
}

/** Pega el texto en vez de teclearlo letra a letra: con la suite completa en paralelo, teclear no cabe en el tiempo. */
async function escribir(user: ReturnType<typeof userEvent.setup>, etiqueta: RegExp, texto: string) {
  await user.click(screen.getByLabelText(etiqueta))
  await user.paste(texto)
}

const pdf = () => new File(['%PDF-1.4 prueba'], 'acta.pdf', { type: 'application/pdf' })
/**
 * Envía y espera a que el envío termine: el trabajo va en una transición asíncrona, y bajo carga el
 * clic vuelve antes de que acabe. Terminó cuando el botón ya no está ocupado o el formulario ya no está.
 */
async function enviar(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /enviar/i }))
  await waitFor(() => {
    const boton = screen.queryByRole('button', { name: /enviar/i })
    expect(boton === null || !(boton as HTMLButtonElement).disabled).toBe(true)
  })
}

describe('ReportarCasoForm', () => {
  it('no se puede enviar sin elegir con nombre o anónimo', async () => {
    const user = pantalla()
    await llenar(user)
    expect(screen.getByRole('radio', { name: /con mi nombre/i })).not.toBeChecked()
    expect(screen.getByRole('radio', { name: /anónimo/i })).not.toBeChecked()
    await enviar(user)
    expect(screen.getByRole('alert')).toHaveTextContent(/anónima o con tu nombre/i)
    expect(m.reportarCaso).not.toHaveBeenCalled()
    expect(m.crearUrlAdjuntoCaso).not.toHaveBeenCalled()
  })

  it('sin tipo dice qué falta y no envía', async () => {
    const user = pantalla()
    await escribir(user, /¿qué pasó\?/i, DESCRIPCION)
    await user.click(screen.getByRole('radio', { name: /con mi nombre/i }))
    await enviar(user)
    expect(screen.getByRole('alert')).toHaveTextContent('Elige el tipo de caso')
    expect(m.reportarCaso).not.toHaveBeenCalled()
  })

  it('sin anonimoPermitido solo ofrece con nombre y explica por qué', () => {
    pantalla({ anonimoPermitido: false })
    expect(screen.getByRole('radio', { name: /con mi nombre/i })).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /anónimo/i })).toBeNull()
    expect(screen.getByText(/todavía no se puede reportar de forma anónima/i)).toBeInTheDocument()
    expect(screen.getByText(new RegExp(`mínimo de ${UMBRAL_ANONIMO} personas`, 'i'))).toBeInTheDocument()
  })

  it('al elegir anónimo explica que RRHH no sabrá quién es y que el código es la única forma', async () => {
    const user = pantalla()
    expect(screen.queryByText(/Recursos Humanos no sabrá quién eres/)).toBeNull()
    await user.click(screen.getByRole('radio', { name: /anónimo/i }))
    expect(screen.getByText(
      'Recursos Humanos no sabrá quién eres. Te daremos un código para seguir el caso: es la única forma de verlo.',
    )).toBeInTheDocument()
  })

  it('anónimo, aun sin adjuntos, dice que la hora y la IP quedan en los registros técnicos; con nombre no', async () => {
    const user = pantalla()
    const registros = /al enviar quedan la hora y la dirección de internet \(IP\) de tu conexión en los registros técnicos del servicio/i
    expect(screen.queryByText(registros)).toBeNull()
    await user.click(screen.getByRole('radio', { name: /anónimo/i }))
    expect(screen.getByText(registros)).toBeInTheDocument()
    expect(screen.getByText(registros).textContent).toMatch(/no se los muestra a Recursos Humanos/)
    expect(screen.getByText(registros).textContent).toMatch(/quien administra esos servicios podría verlos/)
    await user.click(screen.getByRole('radio', { name: /con mi nombre/i }))
    expect(screen.queryByText(registros)).toBeNull()
  })

  it('la advertencia de metadatos aparece al adjuntar en modo anónimo', async () => {
    const user = pantalla()
    await user.click(screen.getByRole('radio', { name: /anónimo/i }))
    const metadatos = /Un archivo puede llevar datos que te identifiquen \(nombre del autor, ubicación de una foto\)\. Revísalo antes de subirlo\./
    expect(screen.queryByText(metadatos)).toBeNull()
    await user.upload(screen.getByLabelText(/adjuntos/i), pdf())
    expect(screen.getByText(metadatos)).toBeInTheDocument()
    // El párrafo de adjuntos habla solo del archivo: la hora y la IP van en el aviso de anónimo.
    expect(screen.getByText(metadatos).textContent).not.toMatch(/IP|hora/)
    // Con nombre no hace falta.
    await user.click(screen.getByRole('radio', { name: /con mi nombre/i }))
    expect(screen.queryByText(metadatos)).toBeNull()
  })

  it('el adjunto se sube con PUT de los bytes y solo content-type', async () => {
    const user = pantalla()
    await llenar(user)
    await user.click(screen.getByRole('radio', { name: /con mi nombre/i }))
    const archivo = pdf()
    await user.upload(screen.getByLabelText(/adjuntos/i), archivo)
    await enviar(user)
    expect(m.crearUrlAdjuntoCaso).toHaveBeenCalledWith('acta.pdf', 'application/pdf', archivo.size)
    expect(fetchSpy).toHaveBeenCalledWith(URL_FIRMADA, { method: 'PUT', body: archivo, headers: { 'content-type': 'application/pdf' } })
    expect(m.reportarCaso).toHaveBeenCalledWith(expect.objectContaining({
      adjuntos: [{ path: PATH_1, nombre: 'acta.pdf', tipoMime: 'application/pdf', bytes: archivo.size }],
    }))
    // La subida va ANTES del reporte.
    expect(fetchSpy.mock.invocationCallOrder[0]).toBeLessThan(m.reportarCaso.mock.invocationCallOrder[0])
  })

  it('no admite más de 3 adjuntos y se puede quitar uno', async () => {
    const user = pantalla()
    const archivos = ['a.pdf', 'b.pdf', 'c.pdf', 'd.pdf'].map(n => new File(['x'], n, { type: 'application/pdf' }))
    await user.upload(screen.getByLabelText(/adjuntos/i), archivos)
    expect(screen.getByRole('alert')).toHaveTextContent('Puedes adjuntar hasta 3 archivos')
    const lista = screen.getByRole('list', { name: /archivos adjuntos/i })
    expect(within(lista).getAllByRole('listitem')).toHaveLength(3)
    await user.click(screen.getByRole('button', { name: 'Quitar a.pdf' }))
    expect(within(lista).getAllByRole('listitem')).toHaveLength(2)
  })

  it('un envío que falla y se reintenta vuelve a pedir la URL y a subir (no reutiliza paths)', async () => {
    m.crearUrlAdjuntoCaso
      .mockResolvedValueOnce({ ok: true, path: PATH_1, url: URL_FIRMADA })
      .mockResolvedValueOnce({ ok: true, path: PATH_2, url: `${URL_FIRMADA}-2` })
    m.reportarCaso.mockResolvedValueOnce({ ok: false, error: 'No se pudo registrar el caso, inténtalo de nuevo' })
    const user = pantalla()
    await llenar(user)
    await user.click(screen.getByRole('radio', { name: /con mi nombre/i }))
    await user.upload(screen.getByLabelText(/adjuntos/i), pdf())
    await enviar(user)
    await enviar(user)
    expect(m.crearUrlAdjuntoCaso).toHaveBeenCalledTimes(2)
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(m.reportarCaso.mock.calls[1][0].adjuntos[0].path).toBe(PATH_2)
  })

  it('si un adjunto no sube, lo avisa, no reporta y conserva lo escrito', async () => {
    fetchSpy.mockResolvedValueOnce({ ok: false, status: 500 })
    const user = pantalla()
    await llenar(user)
    await user.click(screen.getByRole('radio', { name: /anónimo/i }))
    await user.upload(screen.getByLabelText(/adjuntos/i), pdf())
    await enviar(user)
    expect(screen.getByRole('alert')).toHaveTextContent(/no se pudo subir el archivo acta\.pdf/i)
    expect(m.reportarCaso).not.toHaveBeenCalled()
    expect(screen.getByLabelText(/¿qué pasó\?/i)).toHaveValue(DESCRIPCION)
    expect(screen.getByText('acta.pdf')).toBeInTheDocument()
  })

  it('si la URL de subida falla, muestra el error de la acción tal cual', async () => {
    m.crearUrlAdjuntoCaso.mockResolvedValueOnce({ ok: false, error: 'Solo se permiten PDF e imágenes' })
    const user = pantalla()
    await llenar(user)
    await user.click(screen.getByRole('radio', { name: /con mi nombre/i }))
    await user.upload(screen.getByLabelText(/adjuntos/i), pdf())
    await enviar(user)
    expect(screen.getByRole('alert')).toHaveTextContent('Solo se permiten PDF e imágenes')
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(m.reportarCaso).not.toHaveBeenCalled()
    // Nada se subió: nada que descartar.
    expect(m.descartarSubidasCaso).not.toHaveBeenCalled()
  })

  it('si el segundo archivo no sube, descarta lo que subió en ese envío y no reporta', async () => {
    m.crearUrlAdjuntoCaso
      .mockResolvedValueOnce({ ok: true, path: PATH_1, url: URL_FIRMADA })
      .mockResolvedValueOnce({ ok: true, path: PATH_2, url: `${URL_FIRMADA}-2` })
    fetchSpy.mockResolvedValueOnce({ ok: true, status: 200 }).mockResolvedValueOnce({ ok: false, status: 500 })
    const user = pantalla()
    await llenar(user)
    await user.click(screen.getByRole('radio', { name: /anónimo/i }))
    await user.upload(screen.getByLabelText(/adjuntos/i), [pdf(), new File(['%PDF'], 'b.pdf', { type: 'application/pdf' })])
    await enviar(user)
    expect(m.descartarSubidasCaso).toHaveBeenCalledTimes(1)
    expect(m.descartarSubidasCaso).toHaveBeenCalledWith([PATH_1])
    expect(m.reportarCaso).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(/no se pudo subir el archivo b\.pdf/i)
    expect(screen.getByLabelText(/¿qué pasó\?/i)).toHaveValue(DESCRIPCION)
  })

  it('si la subida lanza a medias, descarta lo subido, no reporta y da el error genérico', async () => {
    m.crearUrlAdjuntoCaso
      .mockResolvedValueOnce({ ok: true, path: PATH_1, url: URL_FIRMADA })
      .mockRejectedValueOnce(new Error('red caída'))
    const user = pantalla()
    await llenar(user)
    await user.click(screen.getByRole('radio', { name: /con mi nombre/i }))
    await user.upload(screen.getByLabelText(/adjuntos/i), [pdf(), new File(['%PDF'], 'b.pdf', { type: 'application/pdf' })])
    await enviar(user)
    expect(m.descartarSubidasCaso).toHaveBeenCalledWith([PATH_1])
    expect(m.reportarCaso).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo registrar el caso, inténtalo de nuevo')
  })

  it('si descartar también falla, el aviso de la subida queda igual', async () => {
    m.descartarSubidasCaso.mockRejectedValueOnce(new Error('x'))
    m.crearUrlAdjuntoCaso
      .mockResolvedValueOnce({ ok: true, path: PATH_1, url: URL_FIRMADA })
      .mockResolvedValueOnce({ ok: true, path: PATH_2, url: `${URL_FIRMADA}-2` })
    fetchSpy.mockResolvedValueOnce({ ok: true, status: 200 }).mockResolvedValueOnce({ ok: false, status: 500 })
    const user = pantalla()
    await llenar(user)
    await user.click(screen.getByRole('radio', { name: /con mi nombre/i }))
    await user.upload(screen.getByLabelText(/adjuntos/i), [pdf(), new File(['%PDF'], 'b.pdf', { type: 'application/pdf' })])
    await enviar(user)
    expect(screen.getByRole('alert')).toHaveTextContent(/no se pudo subir el archivo b\.pdf/i)
    expect(m.reportarCaso).not.toHaveBeenCalled()
  })

  it('cuando ya se llamó a reportarCaso, el cliente no descarta (lo hace la acción)', async () => {
    m.reportarCaso.mockResolvedValueOnce({ ok: false, error: 'No se pudo registrar el caso, inténtalo de nuevo' })
    const user = pantalla()
    await llenar(user)
    await user.click(screen.getByRole('radio', { name: /con mi nombre/i }))
    await user.upload(screen.getByLabelText(/adjuntos/i), pdf())
    await enviar(user)
    expect(m.reportarCaso).toHaveBeenCalledTimes(1)
    expect(m.descartarSubidasCaso).not.toHaveBeenCalled()
    m.reportarCaso.mockRejectedValueOnce(new Error('red caída'))
    await enviar(user)
    expect(m.reportarCaso).toHaveBeenCalledTimes(2)
    expect(m.descartarSubidasCaso).not.toHaveBeenCalled()
  })

  it('dos envíos seguidos mientras el primero sigue en curso llaman una sola vez a reportarCaso', async () => {
    let terminar: (v: unknown) => void = () => {}
    m.reportarCaso.mockReturnValueOnce(new Promise(r => { terminar = r }))
    const user = pantalla()
    await llenar(user)
    await user.click(screen.getByRole('radio', { name: /con mi nombre/i }))
    const form = screen.getByRole('form', { name: /reportar un caso/i })
    fireEvent.submit(form)
    fireEvent.submit(form)
    await waitFor(() => expect(m.reportarCaso).toHaveBeenCalledTimes(1))
    terminar({ ok: true, modo: 'con_nombre', id: ID })
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1))
    expect(m.reportarCaso).toHaveBeenCalledTimes(1)
  })

  it('manda tipo, descripción, fecha, involucrados de la lista y escritos, y el modo', async () => {
    const user = pantalla()
    await llenar(user)
    await user.type(screen.getByLabelText(/¿cuándo pasó\?/i), '2026-10-01')
    await user.selectOptions(screen.getByLabelText(/persona de tu empresa/i), PERSONA)
    await user.click(screen.getByRole('button', { name: /agregar persona/i }))
    await escribir(user, /o escribe su nombre/i, 'El de seguridad')
    await user.click(screen.getByRole('button', { name: /agregar nombre/i }))
    expect(within(screen.getByRole('list', { name: /personas involucradas/i })).getAllByRole('listitem')).toHaveLength(2)
    await user.click(screen.getByRole('radio', { name: /anónimo/i }))
    m.reportarCaso.mockResolvedValueOnce({ ok: true, modo: 'anonimo', codigo: CODIGO })
    await enviar(user)
    expect(m.reportarCaso).toHaveBeenCalledWith({
      tipo: 'acoso',
      descripcion: DESCRIPCION,
      fechaHechos: '2026-10-01',
      involucrados: [{ employeeId: PERSONA }, { nombreLibre: 'El de seguridad' }],
      anonimo: true,
      adjuntos: [],
    })
  })

  it('sin fecha manda null', async () => {
    const user = pantalla()
    await llenar(user)
    await user.click(screen.getByRole('radio', { name: /con mi nombre/i }))
    await enviar(user)
    expect(m.reportarCaso).toHaveBeenCalledWith(expect.objectContaining({ fechaHechos: null, involucrados: [], anonimo: false }))
  })

  it('anónimo: muestra el código, no navega y no lo guarda en el navegador', async () => {
    m.reportarCaso.mockResolvedValueOnce({ ok: true, modo: 'anonimo', codigo: CODIGO })
    const user = pantalla()
    await llenar(user)
    await user.click(screen.getByRole('radio', { name: /anónimo/i }))
    await enviar(user)
    expect(screen.getByText(CODIGO)).toBeInTheDocument()
    expect(screen.getByText(/no se puede recuperar/i)).toBeInTheDocument()
    expect(push).not.toHaveBeenCalled()
    expect(JSON.stringify({ ...localStorage })).not.toContain(CODIGO)
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(CODIGO)
    expect(document.cookie).not.toContain(CODIGO)
    expect(window.location.href).not.toContain(CODIGO)
    // El formulario ya no está: lo escrito no queda a la vista detrás del código.
    expect(screen.queryByLabelText(/¿qué pasó\?/i)).toBeNull()
  })

  it('anónimo con un adjunto que no se guardó: muestra el código y el aviso', async () => {
    m.reportarCaso.mockResolvedValueOnce({
      ok: true, modo: 'anonimo', codigo: CODIGO, avisoAdjuntos: 'El caso quedó registrado, pero no se pudo guardar uno de los archivos',
    })
    const user = pantalla()
    await llenar(user)
    await user.click(screen.getByRole('radio', { name: /anónimo/i }))
    await enviar(user)
    expect(screen.getByText(CODIGO)).toBeInTheDocument()
    expect(screen.getByText('El caso quedó registrado, pero no se pudo guardar uno de los archivos')).toBeInTheDocument()
  })

  it('con nombre navega a su caso', async () => {
    const user = pantalla()
    await llenar(user)
    await user.click(screen.getByRole('radio', { name: /con mi nombre/i }))
    await enviar(user)
    expect(push).toHaveBeenCalledWith(`/portales/rrhh/casos/mis/${ID}`)
  })

  it('con nombre y un adjunto que no se guardó: no navega a ciegas, avisa y enlaza el caso', async () => {
    m.reportarCaso.mockResolvedValueOnce({
      ok: true, modo: 'con_nombre', id: ID, avisoAdjuntos: 'El caso quedó registrado, pero no se pudo guardar uno de los archivos',
    })
    const user = pantalla()
    await llenar(user)
    await user.click(screen.getByRole('radio', { name: /con mi nombre/i }))
    await enviar(user)
    expect(push).not.toHaveBeenCalled()
    expect(screen.getByText('El caso quedó registrado, pero no se pudo guardar uno de los archivos')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /ver mi caso/i })).toHaveAttribute('href', `/portales/rrhh/casos/mis/${ID}`)
  })

  it('un error de la acción se anuncia y conserva lo escrito', async () => {
    m.reportarCaso.mockResolvedValueOnce({ ok: false, error: 'Una de las personas involucradas no es válida' })
    const user = pantalla()
    await llenar(user)
    await user.click(screen.getByRole('radio', { name: /con mi nombre/i }))
    await enviar(user)
    expect(screen.getByRole('alert')).toHaveTextContent('Una de las personas involucradas no es válida')
    expect(screen.getByLabelText(/¿qué pasó\?/i)).toHaveValue(DESCRIPCION)
    expect(screen.getByRole('radio', { name: /acoso/i })).toBeChecked()
    expect(push).not.toHaveBeenCalled()
  })

  it('si la acción lanza, muestra un error genérico y conserva lo escrito', async () => {
    m.reportarCaso.mockRejectedValueOnce(new Error('red caída con datos'))
    const user = pantalla()
    await llenar(user)
    await user.click(screen.getByRole('radio', { name: /con mi nombre/i }))
    await enviar(user)
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo registrar el caso, inténtalo de nuevo')
    expect(screen.getByRole('alert')).not.toHaveTextContent('red caída')
    expect(screen.getByLabelText(/¿qué pasó\?/i)).toHaveValue(DESCRIPCION)
  })

  it('los botones miden 44 px en el celular', async () => {
    const user = pantalla()
    await user.upload(screen.getByLabelText(/adjuntos/i), pdf())
    for (const b of screen.getAllByRole('button')) {
      expect(b.className).toMatch(/(^|\s)min-h-11(\s|$)/)
      expect(b.className).toMatch(/(^|\s)md:min-h-0(\s|$)/)
    }
    // Las tarjetas de opción (tipo y modo) también son blancos táctiles.
    for (const r of screen.getAllByRole('radio')) expect(r.closest('label')!.className).toMatch(/(^|\s)min-h-11(\s|$)/)
  })
})
