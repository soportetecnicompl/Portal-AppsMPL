// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act, fireEvent, cleanup, within } from '@testing-library/react'

const m = vi.hoisted(() => ({
  reenviarSolicitudFirma: vi.fn(),
  anularSolicitudFirma: vi.fn(),
  urlDescargaFirmado: vi.fn(),
  crearUrlSubidaPlantilla: vi.fn(),
  registrarPlantillaFirma: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock('@/lib/firma/actions', () => ({
  reenviarSolicitudFirma: m.reenviarSolicitudFirma,
  anularSolicitudFirma: m.anularSolicitudFirma,
  urlDescargaFirmado: m.urlDescargaFirmado,
  crearUrlSubidaPlantilla: m.crearUrlSubidaPlantilla,
  registrarPlantillaFirma: m.registrarPlantillaFirma,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

import { BandejaFirmas } from './bandeja-firmas'
import type { FilaBandeja, PlantillaActiva } from '@/lib/firma/server'

const futuro = () => new Date(Date.now() + 3 * 86400_000).toISOString()
const pasado = () => new Date(Date.now() - 86400_000).toISOString()

const fila = (extra: Partial<FilaBandeja> = {}): FilaBandeja => ({
  id: 's1', employeeId: 'e1', empleado: 'Ana Pérez', documento: 'Reglamento interno', version: 2,
  estado: 'pendiente', caducaEl: futuro(), creadaEl: '2026-12-01T10:00:00Z', creadaPor: 'rrhh@mpl.hn',
  procesoTareaId: null, ...extra,
})

const PLANTILLAS: PlantillaActiva[] = [
  { id: 'p1', nombre: 'Reglamento interno', version: 2, creadaEl: '2026-11-20T10:00:00Z' },
]

function pintar(p: {
  filas?: FilaBandeja[]; plantillas?: PlantillaActiva[] | null; consolidado?: boolean; errorPlantillas?: string
} = {}) {
  return render(
    <BandejaFirmas
      filas={p.filas ?? [fila()]}
      plantillas={p.plantillas === undefined ? PLANTILLAS : p.plantillas}
      consolidado={p.consolidado ?? false}
      errorPlantillas={p.errorPlantillas}
    />,
  )
}

const boton = (nombre: RegExp) => screen.queryByRole('button', { name: nombre })

beforeEach(() => {
  Object.values(m).forEach(f => f.mockReset())
  vi.stubGlobal('confirm', vi.fn(() => true))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('BandejaFirmas — la lista', () => {
  it('muestra colaborador, documento con versión y quién lo pidió', () => {
    pintar()
    const lista = within(screen.getByRole('region', { name: /solicitudes de firma/i }))
    expect(lista.getByText('Ana Pérez')).toBeTruthy()
    expect(lista.getByText(/Reglamento interno/)).toBeTruthy()
    expect(lista.getByText(/v2/)).toBeTruthy()
    expect(lista.getByText(/rrhh@mpl\.hn/)).toBeTruthy()
  })

  it('una pendiente pasada de fecha se ve «Vencida», no «Pendiente»', () => {
    pintar({ filas: [fila({ estado: 'pendiente', caducaEl: pasado() })] })
    expect(screen.getByText('Vencida')).toBeTruthy()
    expect(screen.queryByText('Pendiente')).toBeNull()
  })

  it('una pendiente vigente se ve «Pendiente» con su fecha de vencimiento', () => {
    pintar()
    expect(screen.getByText('Pendiente')).toBeTruthy()
    expect(screen.getByText(/vence el/i)).toBeTruthy()
  })

  it('sin solicitudes dice que no hay', () => {
    pintar({ filas: [] })
    expect(screen.getByText(/no hay solicitudes de firma/i)).toBeTruthy()
  })

  it('una pendiente vigente ofrece Reenviar y Anular', () => {
    pintar()
    expect(boton(/reenviar/i)).toBeTruthy()
    expect(boton(/anular/i)).toBeTruthy()
  })

  it('una vencida ofrece Reenviar y NO Anular (ya no hay enlace vivo que anular)', () => {
    pintar({ filas: [fila({ estado: 'vencida' })] })
    expect(boton(/reenviar/i)).toBeTruthy()
    expect(boton(/anular/i)).toBeNull()
  })

  it('una firmada NO ofrece Reenviar ni Anular y sí Descargar firmado', () => {
    pintar({ filas: [fila({ estado: 'firmada' })] })
    expect(boton(/reenviar/i)).toBeNull()
    expect(boton(/anular/i)).toBeNull()
    expect(boton(/descargar firmado/i)).toBeTruthy()
  })

  it('una anulada no ofrece ninguna acción', () => {
    pintar({ filas: [fila({ estado: 'anulada' })] })
    const lista = within(screen.getByRole('region', { name: /solicitudes de firma/i }))
    expect(lista.queryAllByRole('button')).toEqual([])
  })

  it('las acciones son botones táctiles de al menos 44px en celular', () => {
    pintar()
    expect(boton(/reenviar/i)!.className).toContain('min-h-11')
    expect(boton(/anular/i)!.className).toContain('min-h-11')
  })
})

describe('BandejaFirmas — acciones', () => {
  it('Reenviar llama a la acción con el id y refresca; avisa a quién se mandó', async () => {
    m.reenviarSolicitudFirma.mockResolvedValue({ ok: true, id: 'nueva', enviadoA: 'ana@gmail.com' })
    pintar()
    await act(async () => { fireEvent.click(boton(/reenviar/i)!) })
    expect(m.reenviarSolicitudFirma).toHaveBeenCalledWith('s1')
    expect(m.refresh).toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toContain('ana@gmail.com')
  })

  it('un error de Reenviar sale en un alert y no refresca', async () => {
    m.reenviarSolicitudFirma.mockResolvedValue({ ok: false, error: 'Falta el correo personal' })
    pintar()
    await act(async () => { fireEvent.click(boton(/reenviar/i)!) })
    expect(screen.getByRole('alert').textContent).toContain('Falta el correo personal')
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('si la acción lanza, también sale un alert (las server actions pueden lanzar)', async () => {
    m.reenviarSolicitudFirma.mockRejectedValue(new Error('caída'))
    pintar()
    await act(async () => { fireEvent.click(boton(/reenviar/i)!) })
    expect(screen.getByRole('alert')).toBeTruthy()
  })

  it('Anular pide confirmación; si se cancela no llama a nada', async () => {
    vi.stubGlobal('confirm', vi.fn(() => false))
    pintar()
    await act(async () => { fireEvent.click(boton(/anular/i)!) })
    expect(m.anularSolicitudFirma).not.toHaveBeenCalled()
  })

  it('Anular confirmada llama a la acción y refresca', async () => {
    m.anularSolicitudFirma.mockResolvedValue({ ok: true })
    pintar()
    await act(async () => { fireEvent.click(boton(/anular/i)!) })
    expect(m.anularSolicitudFirma).toHaveBeenCalledWith('s1')
    expect(m.refresh).toHaveBeenCalled()
  })

  it('Descargar firmado pide la URL firmada de ESA solicitud y navega a ella (sin window.open tras el await)', async () => {
    const asignar = vi.fn()
    const abrir = vi.fn()
    vi.stubGlobal('open', abrir)
    vi.stubGlobal('location', { assign: asignar })
    m.urlDescargaFirmado.mockResolvedValue({ ok: true, url: 'https://bucket/firmado.pdf' })
    pintar({ filas: [fila({ estado: 'firmada' })] })
    await act(async () => { fireEvent.click(boton(/descargar firmado/i)!) })
    expect(m.urlDescargaFirmado).toHaveBeenCalledWith('s1')
    expect(asignar).toHaveBeenCalledWith('https://bucket/firmado.pdf')
    expect(abrir).not.toHaveBeenCalled()
  })

  it('un error al descargar sale en un alert', async () => {
    m.urlDescargaFirmado.mockResolvedValue({ ok: false, error: 'No se encontró el documento firmado' })
    pintar({ filas: [fila({ estado: 'firmada' })] })
    await act(async () => { fireEvent.click(boton(/descargar firmado/i)!) })
    expect(screen.getByRole('alert').textContent).toContain('No se encontró')
  })

  it('en el consolidado Reenviar y Anular se apagan y se explica por qué', () => {
    pintar({ consolidado: true })
    expect((boton(/reenviar/i) as HTMLButtonElement).disabled).toBe(true)
    expect((boton(/anular/i) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getAllByText(/elige una empresa/i).length).toBeGreaterThan(0)
  })
})

describe('BandejaFirmas — plantillas', () => {
  it('con alcance sobre toda la empresa lista las activas con versión y fecha', () => {
    pintar()
    const panel = screen.getByRole('region', { name: /plantillas/i })
    expect(within(panel).getByText('Reglamento interno')).toBeTruthy()
    expect(within(panel).getByText(/versión 2/i)).toBeTruthy()
    expect(within(panel).getByText(/20\/11\/2026/)).toBeTruthy()
    expect(within(panel).getByLabelText(/nombre/i)).toBeTruthy()
    expect(within(panel).getByLabelText(/archivo pdf/i)).toBeTruthy()
  })

  it('SIN alcance sobre toda la empresa el panel no ofrece subir y explica por qué', () => {
    const { container } = pintar({ plantillas: null })
    expect(container.querySelector('input[type="file"]')).toBeNull()
    expect(screen.queryByLabelText(/archivo pdf/i)).toBeNull()
    expect(boton(/subir plantilla/i)).toBeNull()
    expect(screen.getByText(/alcance sobre toda la empresa/i)).toBeTruthy()
  })

  it('un error al leer las plantillas se muestra', () => {
    pintar({ plantillas: [], errorPlantillas: 'No se pudieron leer las plantillas: boom' })
    expect(screen.getByRole('alert').textContent).toContain('boom')
  })

  const pdf = () => new File(['%PDF-1.4'], 'reglamento.pdf', { type: 'application/pdf' })
  async function subir(nombre = 'Reglamento interno', archivo: File = pdf()) {
    fireEvent.change(screen.getByLabelText(/nombre/i), { target: { value: nombre } })
    fireEvent.change(screen.getByLabelText(/archivo pdf/i), { target: { files: [archivo] } })
    await act(async () => { fireEvent.click(boton(/subir plantilla/i)!) })
  }

  it('sube en dos pasos: URL firmada, PUT directo al bucket y registro con la ruta', async () => {
    const fetchFalso = vi.fn(async () => ({ ok: true, status: 200 }))
    vi.stubGlobal('fetch', fetchFalso)
    m.crearUrlSubidaPlantilla.mockResolvedValue({ ok: true, path: 'plantillas/e/u.pdf', url: 'https://sub/firmada', token: 't' })
    m.registrarPlantillaFirma.mockResolvedValue({ ok: true, id: 'p9', version: 3 })
    pintar()
    await subir()
    expect(m.crearUrlSubidaPlantilla).toHaveBeenCalledWith('Reglamento interno')
    expect(fetchFalso).toHaveBeenCalledWith('https://sub/firmada', expect.objectContaining({ method: 'PUT' }))
    expect(m.registrarPlantillaFirma).toHaveBeenCalledWith('Reglamento interno', 'plantillas/e/u.pdf')
    expect(m.refresh).toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toMatch(/versión 3/i)
  })

  it('sin nombre o sin archivo no llama a nada y dice qué falta', async () => {
    pintar()
    await act(async () => { fireEvent.click(boton(/subir plantilla/i)!) })
    expect(m.crearUrlSubidaPlantilla).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toBeTruthy()
  })

  it('un archivo que no es PDF se rechaza antes de pedir la URL', async () => {
    pintar()
    await subir('X', new File(['hola'], 'nota.txt', { type: 'text/plain' }))
    expect(m.crearUrlSubidaPlantilla).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/pdf/i)
  })

  it('si el servidor rechaza el paso 1, sale el error y no se sube nada', async () => {
    const fetchFalso = vi.fn()
    vi.stubGlobal('fetch', fetchFalso)
    m.crearUrlSubidaPlantilla.mockResolvedValue({ ok: false, error: 'Falta el nombre de la plantilla' })
    pintar()
    await subir()
    expect(screen.getByRole('alert').textContent).toContain('Falta el nombre')
    expect(fetchFalso).not.toHaveBeenCalled()
  })

  it('si el PUT falla, alert y no se registra', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 413 })))
    m.crearUrlSubidaPlantilla.mockResolvedValue({ ok: true, path: 'p', url: 'u', token: 't' })
    pintar()
    await subir()
    expect(screen.getByRole('alert').textContent).toContain('413')
    expect(m.registrarPlantillaFirma).not.toHaveBeenCalled()
  })

  it('si el registro lo rechaza, el alert lleva el motivo del servidor', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200 })))
    m.crearUrlSubidaPlantilla.mockResolvedValue({ ok: true, path: 'p', url: 'u', token: 't' })
    m.registrarPlantillaFirma.mockResolvedValue({ ok: false, error: 'El archivo no es un PDF' })
    pintar()
    await subir()
    expect(screen.getByRole('alert').textContent).toContain('El archivo no es un PDF')
  })

  it('si una acción lanza o la red cae, alert en vez de romper', async () => {
    m.crearUrlSubidaPlantilla.mockRejectedValue(new Error('caída'))
    pintar()
    await subir()
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(boton(/subir plantilla/i)).toBeTruthy() // el formulario sigue usable
  })

  it('en el consolidado no se sube: se explica y el botón está apagado', () => {
    pintar({ consolidado: true })
    expect((boton(/subir plantilla/i) as HTMLButtonElement).disabled).toBe(true)
  })
})
