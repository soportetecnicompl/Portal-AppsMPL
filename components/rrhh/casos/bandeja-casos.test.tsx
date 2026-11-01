// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { FilaBandeja, VistaRecepcion } from '@/lib/rrhh/casos/tipos'
import { BandejaCasos } from './bandeja-casos'
import { CasosInicio } from './casos-inicio'

const m = vi.hoisted(() => ({
  declararEnCaso: vi.fn(),
  abrirParaRecibir: vi.fn(),
  opcionesDeDesignacion: vi.fn(),
  designarEnCaso: vi.fn(),
  quitarDesignadoDeCaso: vi.fn(),
  descargarDocumentoCaso: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock('@/lib/rrhh/casos/atencion-actions', () => ({
  declararEnCaso: m.declararEnCaso,
  abrirParaRecibir: m.abrirParaRecibir,
  opcionesDeDesignacion: m.opcionesDeDesignacion,
  designarEnCaso: m.designarEnCaso,
  quitarDesignadoDeCaso: m.quitarDesignadoDeCaso,
  descargarDocumentoCaso: m.descargarDocumentoCaso,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

const ID1 = '3f8b7c2e-1a4d-4c9e-8b2a-9f1e5d6c7a8b'
const ID2 = '9c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f'
const ANA = '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d'
const LUIS = '2c3d4e5f-6071-4b8c-9d0e-1f2a3b4c5d6e'
const MARTA = '4e5f6071-8293-4d0e-8f1a-2b3c4d5e6f70'
const DOC = '5f607182-93a4-4e1f-9a2b-3c4d5e6f7081'

const fila = (p: Partial<FilaBandeja> = {}): FilaBandeja => ({
  id: ID1, tipo: 'acoso', semana: '2026-10-19', conNombre: false, estado: 'nuevo',
  relacion: 'receptor', designados: [], declarado: false, ...p,
})

const vista: VistaRecepcion = {
  id: ID1, tipo: 'acoso', semana: '2026-10-19', conNombre: false, fechaHechos: '2026-10-14',
  descripcion: 'Lo que pasó en la bodega', involucrados: ['Pedro Pérez', 'Alguien de afuera'],
  documentos: [{ id: DOC, nombre: 'foto.jpg' }],
}

const tarjeta = (n = 0) => within(screen.getByRole('list', { name: /casos que atiendes/i })).getAllByRole('listitem')[n]

beforeEach(() => {
  vi.clearAllMocks()
  m.declararEnCaso.mockImplementation(async (_id: string, involucrado: boolean) => ({ ok: true, excusado: involucrado }))
  m.abrirParaRecibir.mockResolvedValue({ ok: true, vista })
  m.opcionesDeDesignacion.mockResolvedValue({
    ok: true, candidatos: [{ employeeId: LUIS, nombre: 'Luis López' }, { employeeId: MARTA, nombre: 'Marta Mejía' }],
  })
  m.designarEnCaso.mockResolvedValue({ ok: true })
  m.quitarDesignadoDeCaso.mockResolvedValue({ ok: true })
  m.descargarDocumentoCaso.mockResolvedValue({ ok: true, url: 'https://firmada.example/x' })
})

describe('BandejaCasos', () => {
  it('la tarjeta no muestra descripción ni día exacto: solo la semana', () => {
    render(<BandejaCasos filas={[fila(), fila({ id: ID2, tipo: 'queja', conNombre: true, estado: 'en_atencion',
      relacion: 'gestor', designados: [{ employeeId: ANA, nombre: 'Ana Andrade' }] })]} />)
    const t1 = tarjeta(0)
    expect(within(t1).getByText('Acoso')).toBeInTheDocument()
    expect(t1).toHaveTextContent('Semana del 19 de octubre de 2026')
    expect(t1).toHaveTextContent('Anónimo')
    expect(t1).toHaveTextContent('Recibido')
    expect(t1).toHaveTextContent('Sin designar')
    expect(t1.textContent).not.toMatch(/2026-10-19|\b19\/10/)
    const t2 = tarjeta(1)
    expect(t2).toHaveTextContent('Con nombre')
    expect(t2).toHaveTextContent('En atención')
    expect(t2).toHaveTextContent('Designado a Ana Andrade')
    // Nada se abre al pintar: la apertura es un clic (deja rastro).
    expect(m.abrirParaRecibir).not.toHaveBeenCalled()
    expect(m.declararEnCaso).not.toHaveBeenCalled()
    expect(screen.queryByText(vista.descripcion)).toBeNull()
  })

  it('Abrir pide la declaración antes; "Sí, estoy involucrado/a" llama declararEnCaso(id, true) y la tarjeta desaparece', async () => {
    const u = userEvent.setup()
    render(<BandejaCasos filas={[fila(), fila({ id: ID2, relacion: 'designado', declarado: true })]} />)
    await u.click(within(tarjeta(0)).getByRole('button', { name: 'Abrir' }))
    expect(m.abrirParaRecibir).not.toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: 'Sí, estoy involucrado/a' }))
    expect(m.declararEnCaso).toHaveBeenCalledWith(ID1, true)
    await waitFor(() => expect(within(screen.getByRole('list', { name: /casos que atiendes/i })).getAllByRole('listitem')).toHaveLength(1))
    expect(m.abrirParaRecibir).not.toHaveBeenCalled()
    expect(m.refresh).toHaveBeenCalled()
  })

  it('"No estoy involucrado/a" declara y abre la recepción una sola vez, sin decir quién reportó', async () => {
    const u = userEvent.setup()
    render(<BandejaCasos filas={[fila()]} />)
    await u.click(screen.getByRole('button', { name: 'Abrir' }))
    await u.click(screen.getByRole('button', { name: 'No estoy involucrado/a' }))
    expect(m.declararEnCaso).toHaveBeenCalledWith(ID1, false)
    expect(await screen.findByText('Lo que pasó en la bodega')).toBeInTheDocument()
    expect(m.abrirParaRecibir).toHaveBeenCalledTimes(1)
    expect(m.abrirParaRecibir).toHaveBeenCalledWith(ID1)
    expect(screen.getByText('Pedro Pérez')).toBeInTheDocument()
    expect(screen.getByText('Alguien de afuera')).toBeInTheDocument()
    expect(screen.getByText(/14 de octubre de 2026/)).toBeInTheDocument()
    expect(screen.queryByText(/reportado por|quién reportó/i)).toBeNull()
  })

  it('ya declarado, Abrir abre directo; un documento se descarga con su URL firmada', async () => {
    const abrir = vi.spyOn(window, 'open').mockReturnValue(null)
    const u = userEvent.setup()
    render(<BandejaCasos filas={[fila({ declarado: true })]} />)
    await u.click(screen.getByRole('button', { name: 'Abrir' }))
    expect(screen.queryByRole('button', { name: 'No estoy involucrado/a' })).toBeNull()
    const doc = await screen.findByRole('button', { name: /foto\.jpg/ })
    for (const b of [doc, screen.getByRole('button', { name: 'Cerrar' })]) expect(b.className).toMatch(/min-h-11 md:min-h-0/)
    await u.click(doc)
    expect(m.descargarDocumentoCaso).toHaveBeenCalledWith(ID1, DOC)
    await waitFor(() => expect(abrir).toHaveBeenCalledWith('https://firmada.example/x', '_blank', 'noopener,noreferrer'))
    abrir.mockRestore()
  })

  it('el error de una acción se muestra tal cual en role="alert"', async () => {
    m.abrirParaRecibir.mockResolvedValue({ ok: false, error: 'Ese caso no existe' })
    const u = userEvent.setup()
    render(<BandejaCasos filas={[fila({ declarado: true })]} />)
    await u.click(screen.getByRole('button', { name: 'Abrir' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ese caso no existe')
  })

  it('el respaldo y el gestor no tienen Abrir', () => {
    render(<BandejaCasos filas={[
      fila({ relacion: 'respaldo' }),
      fila({ id: ID2, relacion: 'gestor', designados: [{ employeeId: ANA, nombre: 'Ana Andrade' }] }),
    ]} />)
    for (const n of [0, 1]) {
      expect(within(tarjeta(n)).queryByRole('button', { name: 'Abrir' })).toBeNull()
      expect(within(tarjeta(n)).getByRole('button', { name: 'Designar' })).toBeInTheDocument()
    }
    expect(within(tarjeta(1)).getByRole('button', { name: 'Quitar' })).toBeInTheDocument()
  })

  it('el receptor tiene Abrir y Designar; el designado, Atender hacia su página', () => {
    render(<BandejaCasos filas={[fila(), fila({ id: ID2, relacion: 'designado' })]} />)
    expect(within(tarjeta(0)).getByRole('button', { name: 'Abrir' })).toBeInTheDocument()
    expect(within(tarjeta(0)).getByRole('button', { name: 'Designar' })).toBeInTheDocument()
    // Sin designados no hay a quién quitar.
    expect(within(tarjeta(0)).queryByRole('button', { name: 'Quitar' })).toBeNull()
    expect(within(tarjeta(1)).queryByRole('button', { name: /abrir|designar|quitar/i })).toBeNull()
    expect(within(tarjeta(1)).getByRole('link', { name: 'Atender' }).getAttribute('href'))
      .toBe(`/portales/rrhh/casos/atender/${ID2}`)
  })

  it('Designar ofrece solo los candidatos que devuelve el servidor', async () => {
    const u = userEvent.setup()
    render(<BandejaCasos filas={[fila()]} />)
    const boton = screen.getByRole('button', { name: 'Designar' })
    await u.click(boton)
    const dialogo = screen.getByRole('dialog', { name: /designar/i })
    expect(m.opcionesDeDesignacion).toHaveBeenCalledWith(ID1)
    const opciones = await within(dialogo).findAllByRole('radio')
    expect(opciones.map(o => o.closest('label')?.textContent)).toEqual(['Luis López', 'Marta Mejía'])
    await u.click(within(dialogo).getByLabelText('Marta Mejía'))
    await u.click(within(dialogo).getByRole('button', { name: 'Designar' }))
    expect(m.designarEnCaso).toHaveBeenCalledWith(ID1, MARTA)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(m.refresh).toHaveBeenCalled()
    expect(boton).toHaveFocus()
  })

  it('el diálogo enfoca adentro, se cierra con Escape y devuelve el foco; un error queda en role="alert"', async () => {
    m.designarEnCaso.mockResolvedValue({ ok: false, error: 'Esa persona no puede atender este caso' })
    const u = userEvent.setup()
    render(<BandejaCasos filas={[fila()]} />)
    const boton = screen.getByRole('button', { name: 'Designar' })
    await u.click(boton)
    const dialogo = screen.getByRole('dialog')
    expect(dialogo).toHaveAttribute('aria-modal', 'true')
    expect(dialogo.contains(document.activeElement)).toBe(true)
    await u.click(await within(dialogo).findByLabelText('Luis López'))
    await u.click(within(dialogo).getByRole('button', { name: 'Designar' }))
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('Esa persona no puede atender este caso')
    await u.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(boton).toHaveFocus()
  })

  it('Quitar lista los designados y quita al elegido', async () => {
    const u = userEvent.setup()
    render(<BandejaCasos filas={[fila({ relacion: 'gestor', designados: [{ employeeId: ANA, nombre: 'Ana Andrade' }] })]} />)
    await u.click(screen.getByRole('button', { name: 'Quitar' }))
    const dialogo = screen.getByRole('dialog', { name: /quitar/i })
    expect(m.opcionesDeDesignacion).not.toHaveBeenCalled()
    await u.click(within(dialogo).getByRole('button', { name: 'Quitar a Ana Andrade' }))
    expect(m.quitarDesignadoDeCaso).toHaveBeenCalledWith(ID1, ANA)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(m.refresh).toHaveBeenCalled()
  })

  it('Cancelar en la declaración vuelve a la tarjeta sin declarar nada', async () => {
    const u = userEvent.setup()
    render(<BandejaCasos filas={[fila()]} />)
    await u.click(screen.getByRole('button', { name: 'Abrir' }))
    await u.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('button', { name: 'No estoy involucrado/a' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Abrir' })).toBeInTheDocument()
    expect(m.declararEnCaso).not.toHaveBeenCalled()
    expect(m.abrirParaRecibir).not.toHaveBeenCalled()
  })

  it('al quitar al último designado el foco vuelve a Designar (Quitar desaparece)', async () => {
    const u = userEvent.setup()
    const filaGestor = fila({ relacion: 'gestor', designados: [{ employeeId: ANA, nombre: 'Ana Andrade' }] })
    const { rerender } = render(<BandejaCasos filas={[filaGestor]} />)
    await u.click(screen.getByRole('button', { name: 'Quitar' }))
    await u.click(screen.getByRole('button', { name: 'Quitar a Ana Andrade' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: 'Designar' })).toHaveFocus()
    // Lo que trae el refresh: ya sin designados ni Quitar; el foco sigue en Designar.
    rerender(<BandejaCasos filas={[{ ...filaGestor, relacion: 'receptor', designados: [] }]} />)
    expect(screen.queryByRole('button', { name: 'Quitar' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Designar' })).toHaveFocus()
  })

  it('al quitar a uno de varios, el foco vuelve a Quitar', async () => {
    const u = userEvent.setup()
    render(<BandejaCasos filas={[fila({ relacion: 'gestor', designados: [
      { employeeId: ANA, nombre: 'Ana Andrade' }, { employeeId: LUIS, nombre: 'Luis López' },
    ] })]} />)
    const quitar = screen.getByRole('button', { name: 'Quitar' })
    await u.click(quitar)
    await u.click(screen.getByRole('button', { name: 'Quitar a Luis López' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(quitar).toHaveFocus()
  })

  it('el Tab queda encerrado en el diálogo de designar', async () => {
    const u = userEvent.setup()
    render(<BandejaCasos filas={[fila()]} />)
    await u.click(screen.getByRole('button', { name: 'Designar' }))
    const dialogo = screen.getByRole('dialog')
    const primero = await within(dialogo).findByLabelText('Luis López')
    // "Designar" está deshabilitado hasta elegir: el último enfocable es Cancelar.
    const ultimo = within(dialogo).getByRole('button', { name: 'Cancelar' })
    ultimo.focus()
    await u.tab()
    expect(primero).toHaveFocus()
    await u.tab({ shift: true })
    expect(ultimo).toHaveFocus()
  })

  it('los botones miden 44 px en el celular', async () => {
    const u = userEvent.setup()
    render(<BandejaCasos filas={[
      fila(),
      fila({ id: ID2, relacion: 'gestor', designados: [{ employeeId: ANA, nombre: 'Ana Andrade' }] }),
      fila({ id: MARTA, relacion: 'designado' }),
    ]} />)
    for (const b of screen.getAllByRole('button')) expect(b.className, b.textContent ?? '').toMatch(/min-h-11 md:min-h-0/)
    expect(screen.getByRole('link', { name: 'Atender' }).className).toMatch(/min-h-11 md:min-h-0/)
    await u.click(within(tarjeta(0)).getByRole('button', { name: 'Abrir' }))
    for (const b of screen.getAllByRole('button')) expect(b.className, b.textContent ?? '').toMatch(/min-h-11 md:min-h-0/)
    await u.click(within(tarjeta(1)).getByRole('button', { name: 'Quitar' }))
    for (const b of within(screen.getByRole('dialog')).getAllByRole('button'))
      expect(b.className, b.textContent ?? '').toMatch(/min-h-11 md:min-h-0/)
  })
})

describe('CasosInicio con bandeja', () => {
  it('con bandeja muestra "Casos que atiendes" arriba de "Mis casos"', () => {
    render(<CasosInicio misCasos={[]} bandeja={[fila()]} />)
    const atiendes = screen.getByRole('heading', { name: 'Casos que atiendes' })
    const mis = screen.getByRole('heading', { name: 'Mis casos' })
    expect(atiendes.compareDocumentPosition(mis) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('sin bandeja no aparece la sección', () => {
    render(<CasosInicio misCasos={[]} bandeja={[]} />)
    expect(screen.queryByRole('heading', { name: 'Casos que atiendes' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('si la bandeja falló, avisa en "Casos que atiendes" sin tapar Reportar, Seguir ni Mis casos', () => {
    render(<CasosInicio misCasos={[]} bandeja={[]} bandejaFallo />)
    expect(screen.getByRole('heading', { name: 'Casos que atiendes' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo cargar tu bandeja. Inténtalo más tarde.')
    expect(screen.getByRole('link', { name: /reportar un caso/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /seguir con un código/i })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Mis casos' })).toBeInTheDocument()
  })
})
