// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { paraAtender, RUTA_CASOS, type VistaAtencion, type VistaParaAtender } from '@/lib/rrhh/casos/tipos'
import { AtencionCaso, DeclararParaAtender } from './atencion-caso'

const m = vi.hoisted(() => ({
  declararEnCaso: vi.fn(),
  escribirEnCaso: vi.fn(),
  resolverCaso: vi.fn(),
  archivarCaso: vi.fn(),
  crearUrlDocumentoCaso: vi.fn(),
  registrarDocumentoCaso: vi.fn(),
  descargarDocumentoCaso: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
}))
vi.mock('@/lib/rrhh/casos/atencion-actions', () => ({
  declararEnCaso: m.declararEnCaso,
  escribirEnCaso: m.escribirEnCaso,
  resolverCaso: m.resolverCaso,
  archivarCaso: m.archivarCaso,
  crearUrlDocumentoCaso: m.crearUrlDocumentoCaso,
  registrarDocumentoCaso: m.registrarDocumentoCaso,
  descargarDocumentoCaso: m.descargarDocumentoCaso,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh, replace: m.replace }) }))
// El "hoy" llega de la página (el servidor): el componente no lo calcula.
vi.mock('@/lib/fechas', () => ({ fechaEnHonduras: () => { throw new Error('el componente no calcula hoy') } }))
const HOY = '2026-10-22'

const ID = '3f8b7c2e-1a4d-4c9e-8b2a-9f1e5d6c7a8b'
const ANA = '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d'
const DOC = '5f607182-93a4-4e1f-9a2b-3c4d5e6f7081'
const PATH = 'casos/7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d'

const vista = (p: Partial<VistaParaAtender> = {}): VistaParaAtender => ({
  id: ID, tipo: 'acoso', conNombre: true, estado: 'en_atencion', creadoDia: '2026-10-15',
  fechaHechos: '2026-10-14', descripcion: 'Lo que pasó en la bodega', involucrados: ['Pedro Pérez'],
  documentos: [{ id: DOC, nombre: 'acta.pdf' }],
  reportadoPor: 'Rosa Reyes',
  // Desordenados a propósito: la cronología va por `n`.
  mensajes: [
    { n: 3, tipo: 'a_quien_reporta', texto: 'Te escribimos pronto', dia: '2026-10-17', autor: 'Ana Andrade' },
    { n: 1, tipo: 'de_quien_reporta', texto: 'Pasó otra vez', dia: '2026-10-16', autor: null },
    { n: 2, tipo: 'nota_interna', texto: 'Hablar con la jefatura', dia: '2026-10-16', autor: 'Ana Andrade' },
  ],
  designados: ['Ana Andrade'],
  resolucion: null, resueltoDia: null,
  ...p,
})

const cronologia = () => within(screen.getByRole('list', { name: /cronología/i })).getAllByRole('listitem')
const compositor = () => screen.getByRole('form', { name: /escribir en el caso/i })

beforeEach(() => {
  vi.clearAllMocks()
  m.declararEnCaso.mockImplementation(async (_id: string, involucrado: boolean) => ({ ok: true, excusado: involucrado }))
  m.escribirEnCaso.mockResolvedValue({ ok: true })
  m.resolverCaso.mockResolvedValue({ ok: true })
  m.archivarCaso.mockResolvedValue({ ok: true })
  m.crearUrlDocumentoCaso.mockResolvedValue({ ok: true, path: PATH, url: 'https://subida.example/firmada' })
  m.registrarDocumentoCaso.mockResolvedValue({ ok: true })
  m.descargarDocumentoCaso.mockResolvedValue({ ok: true, url: 'https://firmada.example/x' })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('paraAtender', () => {
  it('a la pantalla solo llegan los nombres de los designados, sin su ficha', () => {
    const completa: VistaAtencion = { ...vista(), designados: [{ employeeId: ANA, nombre: 'Ana Andrade' }] }
    const p = paraAtender(completa)
    expect(p.designados).toEqual(['Ana Andrade'])
    expect(JSON.stringify(p)).not.toContain(ANA)
    // No se pierde ni se añade ningún campo: si VistaAtencion gana uno, el fixture lo trae (lo exige
    // el tipo) y esta comparación falla hasta que paraAtender decida explícitamente si sale o no.
    expect(Object.keys(p).sort()).toEqual(Object.keys(completa).sort())
    expect({ ...p, designados: undefined }).toEqual({ ...completa, designados: undefined })
  })

  it('copia campo por campo: lo que no está en la lista no sale', () => {
    const conExtra = { ...vista(), designados: [], correo: 'ana@mpl.hn' } as unknown as VistaAtencion
    expect(JSON.stringify(paraAtender(conExtra))).not.toContain('ana@mpl.hn')
  })
})

describe('AtencionCaso', () => {
  it('muestra el encabezado, quién reportó y el contenido completo', () => {
    render(<AtencionCaso hoy={HOY} vista={vista()} />)
    expect(screen.getByRole('heading', { name: 'Acoso' })).toBeInTheDocument()
    expect(screen.getByText('En atención')).toBeInTheDocument()
    expect(screen.getByText(/reportado el 15 de octubre de 2026/i)).toHaveTextContent('7 días desde el reporte')
    expect(screen.getByText('Rosa Reyes')).toBeInTheDocument()
    expect(screen.getByText('Lo que pasó en la bodega')).toBeInTheDocument()
    expect(screen.getByText('Pedro Pérez')).toBeInTheDocument()
    expect(screen.getByText(/designado a ana andrade/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'acta.pdf' })).toBeInTheDocument()
  })

  it('un caso anónimo dice "Anónimo" en quién reportó', () => {
    render(<AtencionCaso hoy={HOY} vista={vista({ conNombre: false, reportadoPor: null })} />)
    const quien = screen.getByRole('region', { name: /quién reportó/i })
    expect(quien).toHaveTextContent('Anónimo')
  })

  it('la cronología va por n', () => {
    render(<AtencionCaso hoy={HOY} vista={vista()} />)
    const textos = cronologia().map(li => li.textContent)
    expect(textos[0]).toContain('Pasó otra vez')
    expect(textos[1]).toContain('Hablar con la jefatura')
    expect(textos[2]).toContain('Te escribimos pronto')
  })

  it('una nota interna se distingue de un mensaje a quien reportó', async () => {
    render(<AtencionCaso hoy={HOY} vista={vista()} />)
    const [deQuien, nota, aQuien] = cronologia()
    expect(nota).toHaveTextContent('Nota interna · solo quienes atienden')
    expect(aQuien).not.toHaveTextContent('Nota interna')
    expect(aQuien).toHaveTextContent('Mensaje a quien reportó')
    expect(deQuien).not.toHaveTextContent('Nota interna')
    expect(deQuien).toHaveTextContent('De quien reportó')

    const u = userEvent.setup()
    await u.click(within(compositor()).getByRole('radio', { name: 'Mensaje a quien reportó' }))
    await u.type(within(compositor()).getByRole('textbox', { name: /mensaje/i }), 'Hola')
    await u.click(within(compositor()).getByRole('button', { name: /enviar/i }))
    expect(m.escribirEnCaso).toHaveBeenCalledWith(ID, 'a_quien_reporta', 'Hola')
    // Tras enviar, el compositor vuelve a Nota interna: el siguiente texto no le llega por descuido a quien reportó.
    await waitFor(() => expect(within(compositor()).getByRole('radio', { name: 'Nota interna' })).toBeChecked())
    expect(within(compositor()).getByRole('radio', { name: 'Mensaje a quien reportó' })).not.toBeChecked()
  })

  it('si el mensaje a quien reportó falla, el tipo elegido se queda', async () => {
    m.escribirEnCaso.mockResolvedValue({ ok: false, error: 'Este caso ya está cerrado' })
    render(<AtencionCaso hoy={HOY} vista={vista()} />)
    const u = userEvent.setup()
    await u.click(within(compositor()).getByRole('radio', { name: 'Mensaje a quien reportó' }))
    await u.type(within(compositor()).getByRole('textbox'), 'Hola')
    await u.click(within(compositor()).getByRole('button', { name: /enviar/i }))
    expect(await within(compositor()).findByRole('alert')).toHaveTextContent('Este caso ya está cerrado')
    expect(within(compositor()).getByRole('radio', { name: 'Mensaje a quien reportó' })).toBeChecked()
  })

  it('el compositor arranca en Nota interna', async () => {
    render(<AtencionCaso hoy={HOY} vista={vista()} />)
    const f = compositor()
    expect(within(f).getByRole('radio', { name: 'Nota interna' })).toBeChecked()
    expect(within(f).getByRole('radio', { name: 'Mensaje a quien reportó' })).not.toBeChecked()

    const u = userEvent.setup()
    await u.type(within(f).getByRole('textbox', { name: /nota/i }), 'Revisar cámaras')
    await u.click(within(f).getByRole('button', { name: /guardar nota/i }))
    expect(m.escribirEnCaso).toHaveBeenCalledWith(ID, 'nota_interna', 'Revisar cámaras')
    await waitFor(() => expect(within(f).getByRole('textbox')).toHaveValue(''))
    // La acción ya revalida y trae la página nueva (un `abrir`); refrescar dejaría otro.
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('el error de escribir se muestra tal cual y conserva el texto', async () => {
    m.escribirEnCaso.mockResolvedValue({ ok: false, error: 'Este caso ya está cerrado' })
    render(<AtencionCaso hoy={HOY} vista={vista()} />)
    const u = userEvent.setup()
    await u.type(within(compositor()).getByRole('textbox'), 'Algo')
    await u.click(within(compositor()).getByRole('button', { name: /guardar nota/i }))
    expect(await within(compositor()).findByRole('alert')).toHaveTextContent('Este caso ya está cerrado')
    expect(within(compositor()).getByRole('textbox')).toHaveValue('Algo')
  })

  it('Resolver exige la resolución y pasa el mensaje opcional', async () => {
    const u = userEvent.setup()
    const { unmount } = render(<AtencionCaso hoy={HOY} vista={vista()} />)
    await u.click(screen.getByRole('button', { name: 'Resolver' }))
    const form = screen.getByRole('form', { name: /resolver el caso/i })
    await u.click(within(form).getByRole('button', { name: /resolver caso/i }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Escribe cómo se resolvió el caso')
    expect(m.resolverCaso).not.toHaveBeenCalled()

    await u.type(within(form).getByRole('textbox', { name: /^resolución/i }), 'Se habló con las partes')
    await u.click(within(form).getByRole('button', { name: /resolver caso/i }))
    expect(m.resolverCaso).toHaveBeenLastCalledWith(ID, 'Se habló con las partes', null)
    unmount()

    render(<AtencionCaso hoy={HOY} vista={vista()} />)
    await u.click(screen.getByRole('button', { name: 'Resolver' }))
    const f2 = screen.getByRole('form', { name: /resolver el caso/i })
    await u.type(within(f2).getByRole('textbox', { name: /^resolución/i }), 'Acuerdo firmado')
    await u.type(within(f2).getByRole('textbox', { name: /mensaje a quien reportó/i }), 'Gracias por avisar')
    await u.click(within(f2).getByRole('button', { name: /resolver caso/i }))
    expect(m.resolverCaso).toHaveBeenLastCalledWith(ID, 'Acuerdo firmado', 'Gracias por avisar')
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('el error de resolver se muestra tal cual', async () => {
    m.resolverCaso.mockResolvedValue({ ok: false, error: 'Solo se puede resolver un caso en atención' })
    const u = userEvent.setup()
    render(<AtencionCaso hoy={HOY} vista={vista()} />)
    await u.click(screen.getByRole('button', { name: 'Resolver' }))
    const form = screen.getByRole('form', { name: /resolver el caso/i })
    await u.type(within(form).getByRole('textbox', { name: /^resolución/i }), 'Listo')
    await u.click(within(form).getByRole('button', { name: /resolver caso/i }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Solo se puede resolver un caso en atención')
  })

  it('Archivar solo aparece en resuelto; archivado no tiene acciones', async () => {
    const { unmount } = render(<AtencionCaso hoy={HOY} vista={vista()} />)
    expect(screen.queryByRole('button', { name: 'Archivar' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Resolver' })).toBeInTheDocument()
    unmount()

    const u = userEvent.setup()
    const r = render(<AtencionCaso hoy={HOY} vista={vista({ estado: 'resuelto', resolucion: 'Se habló', resueltoDia: '2026-10-20' })} />)
    expect(screen.queryByRole('button', { name: 'Resolver' })).toBeNull()
    expect(screen.queryByRole('form', { name: /escribir en el caso/i })).toBeNull()
    expect(screen.queryByLabelText(/subir un documento/i)).toBeNull()
    expect(screen.getByRole('region', { name: /resolución/i })).toHaveTextContent('Se habló')
    await u.click(screen.getByRole('button', { name: 'Archivar' }))
    expect(m.archivarCaso).toHaveBeenCalledWith(ID)
    r.unmount()

    render(<AtencionCaso hoy={HOY} vista={vista({ estado: 'archivado', resolucion: 'Se habló', resueltoDia: '2026-10-20' })} />)
    expect(screen.queryByRole('button', { name: 'Archivar' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Resolver' })).toBeNull()
    expect(screen.queryByRole('form')).toBeNull()
    expect(screen.queryByLabelText(/subir un documento/i)).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
    // Leer sigue: los documentos se descargan.
    expect(screen.getByRole('button', { name: 'acta.pdf' })).toBeEnabled()
  })

  it('el error de archivar se muestra tal cual', async () => {
    m.archivarCaso.mockResolvedValue({ ok: false, error: 'Solo se puede archivar un caso resuelto' })
    render(<AtencionCaso hoy={HOY} vista={vista({ estado: 'resuelto', resolucion: 'x', resueltoDia: '2026-10-20' })} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Archivar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Solo se puede archivar un caso resuelto')
  })

  it('subir un documento hace PUT y luego lo registra', async () => {
    const orden: string[] = []
    m.crearUrlDocumentoCaso.mockImplementation(async () => {
      orden.push('url')
      return { ok: true, path: PATH, url: 'https://subida.example/firmada' }
    })
    const fetchMock = vi.fn(async () => {
      orden.push('put')
      return { ok: true } as Response
    })
    vi.stubGlobal('fetch', fetchMock)
    m.registrarDocumentoCaso.mockImplementation(async () => {
      orden.push('registrar')
      return { ok: true }
    })
    render(<AtencionCaso hoy={HOY} vista={vista()} />)
    const archivo = new File(['%PDF-1.4'], 'informe.pdf', { type: 'application/pdf' })
    await userEvent.setup().upload(screen.getByLabelText(/subir un documento/i), archivo)

    await waitFor(() => expect(m.registrarDocumentoCaso).toHaveBeenCalled())
    expect(orden).toEqual(['url', 'put', 'registrar'])
    expect(m.crearUrlDocumentoCaso).toHaveBeenCalledWith(ID, 'informe.pdf', 'application/pdf', archivo.size)
    expect(fetchMock).toHaveBeenCalledWith('https://subida.example/firmada', {
      method: 'PUT', body: archivo, headers: { 'content-type': 'application/pdf' },
    })
    expect(m.registrarDocumentoCaso).toHaveBeenCalledWith(ID, {
      path: PATH, nombre: 'informe.pdf', tipoMime: 'application/pdf', bytes: archivo.size,
    })
    const documentos = screen.getByRole('region', { name: /documentos/i })
    await waitFor(() => expect(within(documentos).getByRole('status')).toHaveTextContent('Documento guardado'))
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('si el PUT falla no se registra y se avisa', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false }) as Response))
    render(<AtencionCaso hoy={HOY} vista={vista()} />)
    await userEvent.setup().upload(screen.getByLabelText(/subir un documento/i),
      new File(['x'], 'informe.pdf', { type: 'application/pdf' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo subir el archivo informe.pdf')
    expect(m.registrarDocumentoCaso).not.toHaveBeenCalled()
  })

  it('un archivo no permitido no pide URL', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    render(<AtencionCaso hoy={HOY} vista={vista()} />)
    const u = userEvent.setup({ applyAccept: false })
    await u.upload(screen.getByLabelText(/subir un documento/i), new File(['x'], 'nota.txt', { type: 'text/plain' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Solo PDF e imágenes')
    expect(m.crearUrlDocumentoCaso).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('el error de la URL de subida se muestra tal cual', async () => {
    m.crearUrlDocumentoCaso.mockResolvedValue({ ok: false, error: 'No se pudo preparar el archivo, inténtalo de nuevo' })
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    render(<AtencionCaso hoy={HOY} vista={vista()} />)
    await userEvent.setup().upload(screen.getByLabelText(/subir un documento/i),
      new File(['x'], 'informe.pdf', { type: 'application/pdf' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo preparar el archivo, inténtalo de nuevo')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('descargar pide la URL del documento y la abre', async () => {
    const abrir = vi.fn()
    vi.stubGlobal('open', abrir)
    render(<AtencionCaso hoy={HOY} vista={vista()} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'acta.pdf' }))
    expect(m.descargarDocumentoCaso).toHaveBeenCalledWith(ID, DOC)
    await waitFor(() => expect(abrir).toHaveBeenCalledWith('https://firmada.example/x', '_blank', 'noopener,noreferrer'))
  })
})

describe('DeclararParaAtender', () => {
  it('al declarar "no" refresca la página para mostrar el caso', async () => {
    render(<DeclararParaAtender casoId={ID} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'No estoy involucrado/a' }))
    expect(m.declararEnCaso).toHaveBeenCalledWith(ID, false)
    await waitFor(() => expect(m.refresh).toHaveBeenCalledTimes(1))
    expect(m.replace).not.toHaveBeenCalled()
  })

  it('al declarar "sí" vuelve a Casos: el caso ya no es suyo', async () => {
    render(<DeclararParaAtender casoId={ID} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sí, estoy involucrado/a' }))
    expect(m.declararEnCaso).toHaveBeenCalledWith(ID, true)
    await waitFor(() => expect(m.replace).toHaveBeenCalledWith(RUTA_CASOS))
    expect(m.refresh).not.toHaveBeenCalled()
  })
})
