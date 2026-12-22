// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react'

const m = vi.hoisted(() => ({
  reenviarSolicitudFirma: vi.fn(),
  crearSolicitudFirma: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock('@/lib/firma/actions', () => ({
  reenviarSolicitudFirma: m.reenviarSolicitudFirma,
  crearSolicitudFirma: m.crearSolicitudFirma,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

import { TareaFirma } from './tarea-firma'
import type { UltimaSolicitud } from '@/lib/firma/server'

const EMP = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const futuro = () => new Date(Date.now() + 3 * 86400_000).toISOString()
const pasado = () => new Date(Date.now() - 86400_000).toISOString()

const solicitud = (extra: Partial<UltimaSolicitud> = {}): UltimaSolicitud => ({
  id: 's1', estado: 'pendiente', caducaEl: futuro(), creadaEl: '2026-12-01T10:00:00Z', firmadoEl: null, ...extra,
})

function pintar(p: {
  estado?: 'pendiente' | 'completada'
  solicitud?: UltimaSolicitud
  puedeEditar?: boolean
  consolidado?: boolean
  plantilla?: string | null
  nombre?: string | null
  tipo?: string | null
  codigo?: string | null
} = {}) {
  return render(
    <TareaFirma
      tarea={{ id: 't1', titulo: 'Firmar el reglamento', estado: p.estado ?? 'pendiente', plantilla_firma_id: p.plantilla === undefined ? 'pl-1' : p.plantilla, plantilla_firma_nombre: p.nombre, plantilla_firma_tipo: p.tipo, plantilla_firma_codigo: p.codigo }}
      employeeId={EMP}
      solicitud={p.solicitud}
      puedeEditar={p.puedeEditar ?? true}
      consolidado={p.consolidado ?? false}
    />,
  )
}

const reemitir = () => screen.queryByRole('button', { name: /reemitir/i })

beforeEach(() => Object.values(m).forEach(f => f.mockReset()))
afterEach(cleanup)

describe('TareaFirma', () => {
  it('una tarea de texto con código no se reporta sin documento y deja reemitir', () => {
    pintar({ plantilla: null, tipo: 'texto', codigo: 'libre_acta' })
    expect(screen.queryByText(/no tiene un documento asignado/i)).toBeNull()
    expect((reemitir() as HTMLButtonElement).disabled).toBe(false)
  })

  it('una tarea de texto sin código sí se reporta sin documento', () => {
    pintar({ plantilla: null, tipo: 'texto', codigo: null })
    expect(screen.getByText(/no tiene un documento asignado/i)).toBeTruthy()
    expect((reemitir() as HTMLButtonElement).disabled).toBe(true)
  })
  it('pendiente: dice que está pendiente y cuándo vence, sin afirmar que el correo salió', () => {
    pintar({ solicitud: solicitud() })
    expect(screen.getByText(/solicitud pendiente de firma, vence el/i)).toBeTruthy()
    expect(screen.queryByText(/se envió/i)).toBeNull()
    expect(reemitir()).toBeNull()
  })

  it('pendiente: ofrece Reenviar enlace (reenvía ESA solicitud) por si el correo no salió', async () => {
    m.reenviarSolicitudFirma.mockResolvedValue({ ok: true, id: 'nueva', enviadoA: 'ana@gmail.com' })
    pintar({ solicitud: solicitud() })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /reenviar el enlace/i })) })
    expect(m.reenviarSolicitudFirma).toHaveBeenCalledWith('s1')
    expect(m.crearSolicitudFirma).not.toHaveBeenCalled()
    expect(m.refresh).toHaveBeenCalled()
  })

  it('pendiente: sin permiso o en consolidado no hay Reenviar enlace y se explica', () => {
    pintar({ solicitud: solicitud(), puedeEditar: false })
    expect(screen.queryByRole('button', { name: /reenviar el enlace/i })).toBeNull()
    expect(screen.getByRole('note').textContent).toMatch(/permiso/i)
    cleanup()
    pintar({ solicitud: solicitud(), consolidado: true })
    expect((screen.getByRole('button', { name: /reenviar el enlace/i }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('una pendiente ya pasada de fecha se ve vencida y deja reemitir', () => {
    pintar({ solicitud: solicitud({ estado: 'pendiente', caducaEl: pasado() }) })
    expect(screen.getByText(/venció el/i)).toBeTruthy()
    expect(reemitir()).toBeTruthy()
  })

  it('firmada (tarea completada): muestra la fecha de la firma y no ofrece reemitir', () => {
    pintar({ estado: 'completada', solicitud: solicitud({ estado: 'firmada', firmadoEl: '2026-12-03T15:00:00Z' }) })
    expect(screen.getByText(/firmado el 03\/12\/2026/i)).toBeTruthy()
    expect(reemitir()).toBeNull()
  })

  it('vencida: lo dice y ofrece Reemitir', () => {
    pintar({ solicitud: solicitud({ estado: 'vencida' }) })
    expect(screen.getByText(/venció el/i)).toBeTruthy()
    expect(reemitir()).toBeTruthy()
  })

  it('anulada: lo dice y ofrece Reemitir', () => {
    pintar({ solicitud: solicitud({ estado: 'anulada' }) })
    expect(screen.getByText(/se anuló/i)).toBeTruthy()
    expect(reemitir()).toBeTruthy()
  })

  it('sin solicitud: dice que no se pidió y ofrece Reemitir', () => {
    pintar()
    expect(screen.getByText(/todavía no se pidió/i)).toBeTruthy()
    expect(reemitir()).toBeTruthy()
  })

  it('vencida: Reemitir reenvía ESA solicitud (mismo documento y versión)', async () => {
    m.reenviarSolicitudFirma.mockResolvedValue({ ok: true, id: 'nueva', enviadoA: 'ana@gmail.com' })
    pintar({ solicitud: solicitud({ estado: 'vencida' }) })
    await act(async () => { fireEvent.click(reemitir()!) })
    expect(m.reenviarSolicitudFirma).toHaveBeenCalledWith('s1')
    expect(m.crearSolicitudFirma).not.toHaveBeenCalled()
    expect(m.refresh).toHaveBeenCalled()
  })

  it('anulada o sin solicitud: Reemitir crea una nueva ligada a la tarea', async () => {
    m.crearSolicitudFirma.mockResolvedValue({ ok: true, id: 'nueva', enviadoA: 'ana@gmail.com' })
    pintar({ solicitud: solicitud({ estado: 'anulada' }) })
    await act(async () => { fireEvent.click(reemitir()!) })
    expect(m.crearSolicitudFirma).toHaveBeenCalledWith(EMP, 'pl-1', 't1')
    expect(m.reenviarSolicitudFirma).not.toHaveBeenCalled()
    cleanup()
    m.crearSolicitudFirma.mockClear()
    pintar()
    await act(async () => { fireEvent.click(reemitir()!) })
    expect(m.crearSolicitudFirma).toHaveBeenCalledWith(EMP, 'pl-1', 't1')
  })

  it('un error del servidor sale en un alert; si la acción lanza, también', async () => {
    m.crearSolicitudFirma.mockResolvedValueOnce({ ok: false, error: 'Falta el correo personal' })
    pintar()
    await act(async () => { fireEvent.click(reemitir()!) })
    expect(screen.getByRole('alert').textContent).toContain('Falta el correo personal')
    expect(m.refresh).not.toHaveBeenCalled()
    m.crearSolicitudFirma.mockRejectedValueOnce(new Error('caída'))
    await act(async () => { fireEvent.click(reemitir()!) })
    expect(screen.getByRole('alert').textContent).not.toContain('Falta el correo personal')
  })

  it('sin permiso: no hay botón y se explica por qué', () => {
    pintar({ puedeEditar: false, solicitud: solicitud({ estado: 'vencida' }) })
    expect(reemitir()).toBeNull()
    expect(screen.getByRole('note').textContent).toMatch(/permiso/i)
  })

  it('consolidado: el botón está apagado y se explica', () => {
    pintar({ consolidado: true, solicitud: solicitud({ estado: 'vencida' }) })
    expect((reemitir() as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole('note').textContent).toMatch(/una sola empresa/i)
  })

  it('sin documento asignado a la tarea y sin solicitud a la que reenviar: no se puede reemitir y se dice', () => {
    pintar({ plantilla: null })
    expect((reemitir() as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole('note').textContent).toMatch(/documento/i)
  })

  it('con nombre de documento y sin id: Reemitir está habilitado y crea la solicitud sin id', async () => {
    m.crearSolicitudFirma.mockResolvedValue({ ok: true, id: 'nueva', enviadoA: 'ana@gmail.com' })
    pintar({ plantilla: null, nombre: 'Reglamento' })
    expect((reemitir() as HTMLButtonElement).disabled).toBe(false)
    expect(screen.queryByRole('note')).toBeNull()
    await act(async () => { fireEvent.click(reemitir()!) })
    expect(m.crearSolicitudFirma).toHaveBeenCalledWith(EMP, '', 't1')
  })

  it('el botón es táctil (44px) en celular', () => {
    pintar()
    expect(reemitir()!.className).toContain('min-h-11')
  })
})
