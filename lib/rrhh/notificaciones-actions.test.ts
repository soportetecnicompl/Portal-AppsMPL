import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'

const m = vi.hoisted(() => ({
  ErrorRrhh: class ErrorRrhh extends Error {
    constructor(public readonly motivo: string, mensaje: string) { super(mensaje) }
  },
  falloGuard: null as Error | null,
  requireRrhhPerms: vi.fn(),
  miColaboradorId: vi.fn(),
  listarNotificacionesDe: vi.fn(),
  marcarLeidaDe: vi.fn(),
  marcarTodasLeidasDe: vi.fn(),
  contarPendientesDe: vi.fn(),
}))
vi.mock('@/lib/rrhh/guard', () => ({
  ErrorRrhh: m.ErrorRrhh,
  requireRrhhPerms: m.requireRrhhPerms,
  miColaboradorId: m.miColaboradorId,
}))
vi.mock('./notificaciones-server', () => ({
  listarNotificacionesDe: m.listarNotificacionesDe,
  marcarLeidaDe: m.marcarLeidaDe,
  marcarTodasLeidasDe: m.marcarTodasLeidasDe,
}))
vi.mock('./pendientes-server', () => ({ contarPendientesDe: m.contarPendientesDe }))

const { contarMisPendientes, listarMisNotificaciones, marcarNotificacionLeida, marcarTodasLeidas } =
  await import('./notificaciones-actions')

const AMBITO = { tipo: 'una', empresaId: 'e1' }
const SESION = 'rrhh@mpl.hn'
const MI_ID = '66666666-6666-4666-8666-666666666666'
const ID = '33333333-3333-4333-8333-333333333333'
const CTX = {
  email: SESION, perms: { role: 'analista_rrhh' }, alcance: { tipo: 'todos' }, ambito: AMBITO,
  empresas: [], puedeVerConsolidado: false,
}

let consola: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  m.falloGuard = null
  for (const f of [m.requireRrhhPerms, m.miColaboradorId, m.listarNotificacionesDe, m.marcarLeidaDe, m.marcarTodasLeidasDe, m.contarPendientesDe]) {
    f.mockReset()
  }
  m.requireRrhhPerms.mockImplementation(async () => {
    if (m.falloGuard) throw m.falloGuard
    return CTX
  })
  m.miColaboradorId.mockResolvedValue(MI_ID)
  m.listarNotificacionesDe.mockResolvedValue([])
  m.marcarLeidaDe.mockResolvedValue(null)
  m.marcarTodasLeidasDe.mockResolvedValue(3)
  m.contarPendientesDe.mockResolvedValue(5)
  consola = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => consola.mockRestore())

describe('acciones de la campana', () => {
  it('sin sesión, el contador es null y la lista falla (sin motivo)', async () => {
    m.falloGuard = new m.ErrorRrhh('no_autenticado', 'No autenticado')
    expect(await contarMisPendientes()).toBeNull()
    expect(await listarMisNotificaciones()).toEqual({ ok: false })
    const SIN_SESION = { ok: false, error: 'No se pudo comprobar tu acceso. Inténtalo de nuevo.' }
    expect(await marcarNotificacionLeida(ID)).toEqual(SIN_SESION)
    expect(await marcarTodasLeidas()).toEqual(SIN_SESION)
    expect(m.contarPendientesDe).not.toHaveBeenCalled()
    expect(m.listarNotificacionesDe).not.toHaveBeenCalled()
    expect(m.marcarLeidaDe).not.toHaveBeenCalled()
    expect(m.marcarTodasLeidasDe).not.toHaveBeenCalled()
  })

  it('el contador sale del contexto de la sesión y del día de Honduras', async () => {
    expect(await contarMisPendientes()).toBe(5)
    expect(m.miColaboradorId).toHaveBeenCalledWith(SESION)
    expect(m.contarPendientesDe).toHaveBeenCalledWith(CTX, MI_ID, expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/))
  })

  it('si algo falla detrás del guard, el contador es null y no lanza', async () => {
    m.miColaboradorId.mockRejectedValue(new Error('base en pausa'))
    expect(await contarMisPendientes()).toBeNull()
    expect(consola).toHaveBeenCalled()
  })

  it('la lista va con el correo y el ámbito de la sesión, hasta 20', async () => {
    m.listarNotificacionesDe.mockResolvedValue([{ id: ID }])
    expect(await listarMisNotificaciones()).toEqual({ ok: true, avisos: [{ id: ID }] })
    expect(m.listarNotificacionesDe).toHaveBeenCalledWith(AMBITO, SESION, 20)
  })

  it('si la base falla, la lista dice que falló, sin el mensaje de la base', async () => {
    m.listarNotificacionesDe.mockRejectedValue(new Error('No se pudieron leer tus notificaciones: timeout'))
    expect(await listarMisNotificaciones()).toEqual({ ok: false })
    expect(consola).toHaveBeenCalled()
  })

  it('marcar leída rechaza un id que no es uuid', async () => {
    for (const malo of ['x', 42, null, undefined, { id: ID }, '33333333-3333-1333-8333-333333333333', `${ID} `]) {
      expect(await marcarNotificacionLeida(malo)).toEqual({ ok: false, error: 'La notificación no es válida' })
    }
    expect(m.marcarLeidaDe).not.toHaveBeenCalled()
  })

  it('marcar leída pasa el correo de la sesión, nunca uno del cliente', async () => {
    expect(await marcarNotificacionLeida(ID)).toEqual({ ok: true })
    expect(m.marcarLeidaDe).toHaveBeenCalledTimes(1)
    expect(m.marcarLeidaDe).toHaveBeenCalledWith(AMBITO, SESION, ID)
  })

  it('marcar todas usa el correo de la sesión', async () => {
    expect(await marcarTodasLeidas()).toEqual({ ok: true, marcadas: 3 })
    expect(m.marcarTodasLeidasDe).toHaveBeenCalledWith(AMBITO, SESION)
  })

  it('no devuelve el mensaje crudo de la base', async () => {
    m.marcarLeidaDe.mockResolvedValue('duplicate key value violates unique constraint "x"')
    const r = await marcarNotificacionLeida(ID)
    expect(r.ok).toBe(false)
    expect(JSON.stringify(r)).not.toMatch(/duplicate|constraint/)
    m.marcarTodasLeidasDe.mockRejectedValue(new Error('relation "rrhh_notificaciones" does not exist'))
    const t = await marcarTodasLeidas()
    expect(t.ok).toBe(false)
    expect(JSON.stringify(t)).not.toMatch(/relation|rrhh_notificaciones/)
  })

  it('el archivo solo exporta funciones async', () => {
    const fuente = readFileSync(new URL('./notificaciones-actions.ts', import.meta.url), 'utf8')
    expect(fuente.split(/\r?\n/)[0]).toBe(`'use server'`)
    const exportes = fuente.split(/\r?\n/).filter(l => /^\s*export\b/.test(l))
    expect(exportes).toHaveLength(4)
    for (const l of exportes) expect(l.startsWith('export async function ')).toBe(true)
  })
})
