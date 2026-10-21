// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const m = vi.hoisted(() => ({
  requireRrhhPerms: vi.fn(),
  miColaboradorId: vi.fn(),
  getPorResolver: vi.fn(),
  getMisPendientes: vi.fn(),
  getLoMio: vi.fn(),
  listarNotificacionesDe: vi.fn(),
}))
vi.mock('@/lib/rrhh/guard', () => ({ requireRrhhPerms: m.requireRrhhPerms, miColaboradorId: m.miColaboradorId }))
vi.mock('@/lib/rrhh/pendientes-server', () => ({
  getPorResolver: m.getPorResolver,
  getMisPendientes: m.getMisPendientes,
  getLoMio: m.getLoMio,
}))
vi.mock('@/lib/rrhh/notificaciones-server', () => ({ listarNotificacionesDe: m.listarNotificacionesDe }))
vi.mock('@/lib/rrhh/notificaciones-actions', () => ({
  marcarNotificacionLeida: vi.fn(), marcarTodasLeidas: vi.fn(),
}))
vi.mock('@/components/migaja', () => ({ Migaja: () => null }))

import PendientesPage from '@/app/portales/rrhh/pendientes/page'

const MI_ID = '3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b'
type Rol = 'colaborador' | 'auditor' | 'jefatura' | 'analista_rrhh'
const PERMS: Record<Rol, { role: Rol; canApprove: boolean; canEdit: boolean }> = {
  colaborador: { role: 'colaborador', canApprove: false, canEdit: false },
  auditor: { role: 'auditor', canApprove: false, canEdit: false },
  jefatura: { role: 'jefatura', canApprove: true, canEdit: false },
  analista_rrhh: { role: 'analista_rrhh', canApprove: false, canEdit: true },
}
const ctxDe = (rol: Rol) => ({
  email: 'yo@mpl.hn', perms: PERMS[rol], alcance: { tipo: 'todos' }, ambito: { tipo: 'todas' },
})

const POR_RESOLVER = [{
  clave: 'solicitud:s9', clase: 'solicitud', etiqueta: 'Solicitud por resolver', persona: 'Carla',
  detalle: 'Vacaciones · 2026-10-20 al 2026-10-22', href: '/portales/rrhh/vacaciones', creada: '2026-10-10T15:00:00Z',
}]

let consola: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset()
  m.requireRrhhPerms.mockResolvedValue(ctxDe('jefatura'))
  m.miColaboradorId.mockResolvedValue(MI_ID)
  m.getPorResolver.mockResolvedValue({ items: POR_RESOLVER, errores: [] })
  m.getMisPendientes.mockResolvedValue([])
  m.getLoMio.mockResolvedValue([])
  m.listarNotificacionesDe.mockResolvedValue([])
  consola = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => consola.mockRestore())

describe('página Pendientes', () => {
  it('un colaborador que no resuelve nada no ve "Por resolver" ni se le lee', async () => {
    m.requireRrhhPerms.mockResolvedValue(ctxDe('colaborador'))
    render(await PendientesPage())
    expect(screen.queryByRole('heading', { name: 'Por resolver' })).toBeNull()
    expect(screen.queryByText('No tenés nada por resolver.')).toBeNull()
    expect(m.getPorResolver).not.toHaveBeenCalled()
  })

  it('el auditor tampoco ve "Por resolver"', async () => {
    m.requireRrhhPerms.mockResolvedValue(ctxDe('auditor'))
    render(await PendientesPage())
    expect(screen.queryByRole('heading', { name: 'Por resolver' })).toBeNull()
    expect(m.getPorResolver).not.toHaveBeenCalled()
  })

  it('quien resuelve algo ve la sección (jefatura y analista)', async () => {
    render(await PendientesPage())
    expect(screen.getByRole('heading', { name: 'Por resolver' })).toBeTruthy()
    expect(screen.getByRole('link', { name: /Solicitud por resolver · Carla/ })).toBeTruthy()

    m.requireRrhhPerms.mockResolvedValue(ctxDe('analista_rrhh'))
    m.getPorResolver.mockResolvedValue({ items: [], errores: [] })
    render(await PendientesPage())
    expect(screen.getByText('No tenés nada por resolver.')).toBeTruthy()
  })

  it('si lo propio falla, "Por resolver" sigue y sale el aviso genérico sin el mensaje de la base', async () => {
    m.getLoMio.mockRejectedValue(new Error('relation "rrhh_tramites" does not exist'))
    const { container } = render(await PendientesPage())
    expect(screen.getByRole('link', { name: /Solicitud por resolver · Carla/ })).toBeTruthy()
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(container.textContent).not.toMatch(/relation|rrhh_tramites/)
    expect(consola).toHaveBeenCalledTimes(1)
    expect(consola.mock.calls[0]!.join(' ')).toContain('relation "rrhh_tramites" does not exist')
    expect(consola.mock.calls[0]!.some((a: unknown) => a instanceof Error)).toBe(false)
  })

  it('sin vínculo: la tarjeta explica y no se repite el vacío de lo propio', async () => {
    m.requireRrhhPerms.mockResolvedValue(ctxDe('analista_rrhh'))
    m.miColaboradorId.mockResolvedValue(null)
    render(await PendientesPage())
    expect(screen.getByText('Tu usuario no está vinculado a un colaborador del padrón.')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Esperando respuesta' })).toBeNull()
    expect(screen.queryByText('No tenés solicitudes propias esperando respuesta.')).toBeNull()
    expect(m.getMisPendientes).not.toHaveBeenCalled()
    expect(m.getLoMio).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: 'Por resolver' })).toBeTruthy()
  })

  it('con errores en lo por resolver, solo la alerta: no dice "No tenés nada por resolver."', async () => {
    m.getPorResolver.mockResolvedValue({ items: [], errores: ['no se pudieron leer las solicitudes por resolver: timeout'] })
    const { container } = render(await PendientesPage())
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.queryByText('No tenés nada por resolver.')).toBeNull()
    expect(container.textContent).not.toContain('timeout')
  })

  describe('avisos (solo en el celular)', () => {
    const AVISO = {
      id: '3f2b8c1e-4a5d-4e6f-8a7b-9c0d1e2f3a4b', tipo: 'solicitud_rechazada', titulo: 'Tu solicitud fue rechazada',
      href: '/portales/rrhh/mis-vacaciones', creada: '2026-10-16T15:00:00Z', leida: false,
    }

    it('lee los avisos con el correo y el ámbito de la sesión, no de un parámetro', async () => {
      m.listarNotificacionesDe.mockResolvedValue([AVISO])
      const { container } = render(await PendientesPage())
      expect(m.listarNotificacionesDe).toHaveBeenCalledWith({ tipo: 'todas' }, 'yo@mpl.hn', 20)
      const seccion = Array.from(container.querySelectorAll('section'))
        .find(x => x.querySelector('h2')?.textContent === 'Avisos')!
      expect(seccion.className.split(/\s+/)).toContain('md:hidden')
      expect(screen.getByRole('link', { name: /Tu solicitud fue rechazada/ }).getAttribute('href'))
        .toBe('/portales/rrhh/mis-vacaciones')
    })

    it('sin avisos dice "No tenés avisos."', async () => {
      render(await PendientesPage())
      expect(screen.getByText('No tenés avisos.')).toBeTruthy()
    })

    it('si la lectura falla: texto neutro, sin el mensaje de la base y sin decir que no hay avisos', async () => {
      m.listarNotificacionesDe.mockRejectedValue(new Error('relation "rrhh_notificaciones" does not exist'))
      const { container } = render(await PendientesPage())
      expect(screen.getByText('No se pudieron cargar los avisos.')).toBeTruthy()
      expect(screen.queryByText('No tenés avisos.')).toBeNull()
      expect(container.textContent).not.toMatch(/relation|rrhh_notificaciones/)
    })

    it('también salen para quien no está vinculado al padrón (los avisos son por correo)', async () => {
      m.miColaboradorId.mockResolvedValue(null)
      m.listarNotificacionesDe.mockResolvedValue([AVISO])
      render(await PendientesPage())
      expect(screen.getByRole('link', { name: /Tu solicitud fue rechazada/ })).toBeTruthy()
    })
  })
})
