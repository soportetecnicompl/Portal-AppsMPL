// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act, fireEvent, within } from '@testing-library/react'

const m = vi.hoisted(() => ({
  crearUrlSubida: vi.fn(),
  registrarDocumento: vi.fn(),
  eliminarDocumento: vi.fn(),
  obtenerUrlDescarga: vi.fn(),
}))
vi.mock('@/lib/rrhh/documentos-actions', () => m)
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

import { DocumentosDrop } from './documentos-drop'
import type { Documento } from '@/lib/rrhh/documentos-server'

const EMP = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'

function pintar(p: { puedeEditar?: boolean; consolidado?: boolean; documentos?: Documento[] } = {}) {
  return render(
    <DocumentosDrop
      employeeId={EMP}
      documentos={p.documentos ?? []}
      hoy="2026-08-21"
      puedeEditar={p.puedeEditar ?? true}
      puedeEliminar={false}
      consolidado={p.consolidado ?? false}
    />,
  )
}

const pdf = (nombre = 'cedula.pdf', contenido = 'x') => new File([contenido], nombre, { type: 'application/pdf' })

function soltar(zona: Element, archivos: File[]) {
  fireEvent.drop(zona, { dataTransfer: { files: archivos } })
}
const zonaDe = () => screen.getByRole('button', { name: /arrastra/i })

function elegir(container: HTMLElement, archivos: File[]) {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement
  return act(async () => { fireEvent.change(input, { target: { files: archivos } }) })
}

function documentoEjemplo(extra: Partial<Documento> = {}): Documento {
  return {
    id: 'doc1', nombre_original: 'contrato.pdf', tipo: 'contrato', tipo_mime: 'application/pdf',
    fecha_vencimiento: null, fecha_emision: null, ...extra,
  } as Documento
}

beforeEach(() => {
  Object.values(m).forEach(f => f.mockReset())
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('DocumentosDrop: por qué no se puede subir', () => {
  it('en vista consolidada muestra el motivo y deshabilita la zona', () => {
    pintar({ consolidado: true })
    expect(screen.getByRole('note').textContent).toContain('empresa')
    expect(zonaDe().getAttribute('aria-disabled')).toBe('true')
  })

  it('en vista consolidada soltar archivos no encola nada', () => {
    pintar({ consolidado: true })
    soltar(zonaDe(), [pdf()])
    expect(screen.queryByRole('button', { name: /^subir$/i })).toBeNull()
  })

  it('sin permiso muestra el motivo y no hay zona', () => {
    pintar({ puedeEditar: false })
    expect(screen.getByRole('note').textContent).toContain('permiso')
    expect(screen.queryByRole('button', { name: /arrastra/i })).toBeNull()
  })

  it('con permiso y una empresa no hay motivo', () => {
    pintar()
    expect(screen.queryByRole('note')).toBeNull()
    expect(zonaDe().getAttribute('aria-disabled')).not.toBe('true')
  })
})

describe('DocumentosDrop: cola de confirmación', () => {
  it('soltar archivos crea una fila por archivo con tipo y vencimiento, sin subir nada', () => {
    pintar()
    soltar(zonaDe(), [pdf('a.pdf'), pdf('b.pdf')])
    const filas = screen.getAllByRole('listitem')
    expect(filas).toHaveLength(2)
    expect(within(filas[0]).getByText('a.pdf')).toBeTruthy()
    expect(within(filas[0]).getByRole('combobox')).toBeTruthy()
    expect(within(filas[0]).getByLabelText(/vence/i)).toBeTruthy()
    expect(m.crearUrlSubida).not.toHaveBeenCalled()
  })

  it('elegir con el selector de archivos también encola, y nada se sube hasta pulsar Subir', async () => {
    const { container } = pintar()
    await elegir(container, [pdf()])
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(m.crearUrlSubida).not.toHaveBeenCalled()
  })

  it('el selector de tipo NO ofrece descargo_firmado (solo lo crea la firma electrónica)', () => {
    pintar()
    soltar(zonaDe(), [pdf('a.pdf')])
    const valores = [...screen.getByRole('combobox').querySelectorAll('option')].map(o => (o as HTMLOptionElement).value)
    expect(valores).toContain('otro')
    expect(valores).not.toContain('descargo_firmado')
  })

  it('Enter sobre la zona abre el selector de archivos', () => {
    const { container } = pintar()
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    const clic = vi.spyOn(input, 'click')
    fireEvent.keyDown(zonaDe(), { key: 'Enter' })
    expect(clic).toHaveBeenCalledTimes(1)
  })

  it('un archivo no permitido muestra su motivo y no entra a la fila', () => {
    pintar()
    soltar(zonaDe(), [new File(['x'], 'virus.exe', { type: 'application/x-msdownload' })])
    expect(screen.getByRole('alert').textContent).toContain('virus.exe')
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  })

  it('soltar el mismo archivo dos veces no duplica la fila', () => {
    pintar()
    soltar(zonaDe(), [pdf()])
    soltar(zonaDe(), [pdf()])
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
  })

  it('Subir sube la fila con el tipo y el vencimiento elegidos', async () => {
    m.crearUrlSubida.mockResolvedValue({ ok: true, url: 'https://bucket/x', path: 'p' })
    m.registrarDocumento.mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }))
    pintar()
    soltar(zonaDe(), [pdf()])
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'rtn' } })
    fireEvent.change(screen.getByLabelText(/vence/i), { target: { value: '2027-01-31' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^subir$/i })) })
    expect(m.registrarDocumento).toHaveBeenCalledWith(EMP, expect.objectContaining({
      tipo: 'rtn', fechaVencimiento: '2027-01-31', nombreOriginal: 'cedula.pdf',
    }))
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  })

  it('Subir todos aparece con 2 o más filas y sube en secuencia', async () => {
    const orden: string[] = []
    m.crearUrlSubida.mockImplementation(async (_e: string, nombre: string) => {
      orden.push(`crear ${nombre}`)
      return { ok: true, url: 'https://bucket/x', path: `p-${nombre}` }
    })
    m.registrarDocumento.mockImplementation(async (_e: string, d: { nombreOriginal: string }) => {
      orden.push(`registrar ${d.nombreOriginal}`)
      return { ok: true }
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }))
    pintar()
    soltar(zonaDe(), [pdf('a.pdf')])
    expect(screen.queryByRole('button', { name: /subir todos/i })).toBeNull()
    soltar(zonaDe(), [pdf('b.pdf')])
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /subir todos/i })) })
    expect(orden).toEqual(['crear a.pdf', 'registrar a.pdf', 'crear b.pdf', 'registrar b.pdf'])
  })

  it('un fallo deja la fila con su error y Reintentar, sin afectar a las demás', async () => {
    m.crearUrlSubida.mockImplementation(async (_e: string, nombre: string) =>
      nombre === 'a.pdf'
        ? { ok: false, error: 'Falló a.pdf' }
        : { ok: true, url: 'https://bucket/x', path: 'p' })
    m.registrarDocumento.mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }))
    pintar()
    soltar(zonaDe(), [pdf('a.pdf'), pdf('b.pdf')])
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /subir todos/i })) })

    const filas = screen.getAllByRole('listitem')
    expect(filas).toHaveLength(1)
    expect(within(filas[0]).getByText('a.pdf')).toBeTruthy()
    expect(within(filas[0]).getByText('Falló a.pdf')).toBeTruthy()
    expect(within(filas[0]).getByRole('button', { name: /reintentar/i })).toBeTruthy()
  })

  it('Quitar saca una fila de la cola sin subir nada', () => {
    pintar()
    soltar(zonaDe(), [pdf()])
    fireEvent.click(screen.getByRole('button', { name: /quitar cedula\.pdf/i }))
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
    expect(m.crearUrlSubida).not.toHaveBeenCalled()
  })
})

describe('DocumentosDrop: avisos', () => {
  it('un error del servidor sigue visible pasados 6 s hasta pulsar Cerrar', async () => {
    vi.useFakeTimers()
    m.crearUrlSubida.mockResolvedValue({ ok: false, error: 'No tienes permiso sobre este colaborador' })
    pintar()
    soltar(zonaDe(), [pdf()])
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^subir$/i })) })

    expect(within(screen.getByRole('alert')).getByText('No tienes permiso sobre este colaborador')).toBeTruthy()
    await act(async () => { vi.advanceTimersByTime(6000) })
    expect(within(screen.getByRole('alert')).getByText('No tienes permiso sobre este colaborador')).toBeTruthy()

    fireEvent.click(screen.getAllByRole('button', { name: /^cerrar$/i })[0])
    // El aviso se cierra; el error de la fila (con Reintentar) permanece.
    expect(screen.queryByRole('alert')).toBeNull()
  })

  async function subirUno() {
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^subir$/i })) })
  }

  it('un éxito solo se borra solo a los 5 s', async () => {
    vi.useFakeTimers()
    m.crearUrlSubida.mockResolvedValue({ ok: true, url: 'https://bucket/x', path: 'p' })
    m.registrarDocumento.mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }))
    pintar()
    soltar(zonaDe(), [pdf()])
    await subirUno()
    expect(screen.getByText('cedula.pdf agregado')).toBeTruthy()
    await act(async () => { vi.advanceTimersByTime(5000) })
    expect(screen.queryByText('cedula.pdf agregado')).toBeNull()
  })

  it('el temporizador de un éxito anterior no borra un error posterior', async () => {
    vi.useFakeTimers()
    m.crearUrlSubida
      .mockResolvedValueOnce({ ok: true, url: 'https://bucket/x', path: 'p' })
      .mockResolvedValueOnce({ ok: false, error: 'Falló la segunda subida' })
    m.registrarDocumento.mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }))
    pintar()
    soltar(zonaDe(), [pdf('a.pdf')])
    await subirUno()
    expect(screen.getByText('a.pdf agregado')).toBeTruthy()

    await act(async () => { vi.advanceTimersByTime(2000) })
    soltar(zonaDe(), [pdf('b.pdf')])
    await subirUno()
    expect(within(screen.getByRole('alert')).getByText('Falló la segunda subida')).toBeTruthy()

    // 6 s desde el éxito: el temporizador viejo ya habría disparado.
    await act(async () => { vi.advanceTimersByTime(4000) })
    expect(within(screen.getByRole('alert')).getByText('Falló la segunda subida')).toBeTruthy()
  })
})

describe('DocumentosDrop: Subir todos con la cola cambiando', () => {
  function diferido() {
    let resolver!: (v: unknown) => void
    const promesa = new Promise(r => { resolver = r })
    return { promesa, resolver }
  }

  it('una fila subida a mano durante el lote no se sube dos veces', async () => {
    const espera = diferido()
    const creadas: string[] = []
    m.crearUrlSubida.mockImplementation(async (_e: string, nombre: string) => {
      creadas.push(nombre)
      if (nombre === 'a.pdf') await espera.promesa
      return { ok: true, url: 'https://bucket/x', path: `p-${nombre}` }
    })
    m.registrarDocumento.mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }))
    pintar()
    soltar(zonaDe(), [pdf('a.pdf'), pdf('b.pdf')])
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /subir todos/i })) })
    // El lote está detenido en a.pdf. El usuario sube b.pdf por su cuenta.
    const filaB = screen.getAllByRole('listitem').find(f => within(f).queryByText('b.pdf'))!
    await act(async () => { fireEvent.click(within(filaB).getByRole('button', { name: /^subir$/i })) })
    await act(async () => { espera.resolver(undefined) })

    expect(creadas.filter(n => n === 'b.pdf')).toHaveLength(1)
    expect(creadas.filter(n => n === 'a.pdf')).toHaveLength(1)
    expect(m.registrarDocumento).toHaveBeenCalledTimes(2)
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  })

  it('el tipo y el vencimiento editados durante el lote son los que se mandan', async () => {
    const espera = diferido()
    m.crearUrlSubida.mockImplementation(async (_e: string, nombre: string) => {
      if (nombre === 'a.pdf') await espera.promesa
      return { ok: true, url: 'https://bucket/x', path: `p-${nombre}` }
    })
    m.registrarDocumento.mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }))
    pintar()
    soltar(zonaDe(), [pdf('a.pdf'), pdf('b.pdf')])
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /subir todos/i })) })
    const filaB = screen.getAllByRole('listitem').find(f => within(f).queryByText('b.pdf'))!
    fireEvent.change(within(filaB).getByRole('combobox'), { target: { value: 'rtn' } })
    fireEvent.change(within(filaB).getByLabelText(/vence/i), { target: { value: '2027-02-01' } })
    await act(async () => { espera.resolver(undefined) })

    expect(m.registrarDocumento).toHaveBeenCalledWith(EMP, expect.objectContaining({
      nombreOriginal: 'b.pdf', tipo: 'rtn', fechaVencimiento: '2027-02-01',
    }))
  })
})

describe('DocumentosDrop: lista del expediente', () => {
  it('muestra el rótulo del tipo y el vencimiento solo si existe', () => {
    pintar({ documentos: [
      documentoEjemplo({ id: 'a', nombre_original: 'con.pdf', tipo: 'rtn', fecha_vencimiento: '2026-09-01' }),
      documentoEjemplo({ id: 'b', nombre_original: 'sin.pdf', tipo: 'contrato', fecha_vencimiento: null }),
    ] })
    const [conVence, sinVence] = screen.getAllByRole('listitem')
    expect(within(conVence).getByText(/RTN/)).toBeTruthy()
    expect(within(conVence).getByText(/vence|días|vencido/i)).toBeTruthy()
    expect(within(sinVence).getByText(/Contrato laboral/)).toBeTruthy()
    expect(within(sinVence).queryByText(/vence|vencido/i)).toBeNull()
  })

  it('el ojo abre el visor y Esc lo cierra devolviendo el foco al ojo', async () => {
    m.obtenerUrlDescarga.mockResolvedValue({ ok: true, url: 'https://bucket/foto.png' })
    pintar({ documentos: [documentoEjemplo({ nombre_original: 'foto.png', tipo_mime: 'image/png' })] })
    const ojo = screen.getByRole('button', { name: /ver foto\.png/i })
    ojo.focus()
    await act(async () => { fireEvent.click(ojo) })
    expect(screen.getByRole('dialog', { name: 'foto.png' })).toBeTruthy()

    await act(async () => { fireEvent.keyDown(document, { key: 'Escape' }) })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(ojo)
  })
})
