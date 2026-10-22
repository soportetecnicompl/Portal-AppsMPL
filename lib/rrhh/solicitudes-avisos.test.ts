import { describe, it, expect, vi, beforeEach } from 'vitest'
import { alcanceTodos } from './alcance'
import { buildPerms } from './permissions'
import { ambitoUna } from '@/lib/empresas/ambito'
import { doble } from './pulse/doble-supabase'
import { ANA, EMP, T1 } from './tramites/fixtures'

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./pulse/doble-supabase')
  // El doble no conoce `upsert` (lo usa la materialización de ausencias al aprobar): se anota como
  // una escritura más, que es lo único que estos tests necesitan de él.
  const conUpsert = {
    ...supabaseFalso,
    from: (tabla: string) => {
      const b = supabaseFalso.from(tabla)
      return Object.assign(b, { upsert: (filas: unknown) => b.insert(filas) })
    },
  }
  return { getSupabase: () => conUpsert }
})

const AMBITO = ambitoUna(EMP)

const m = vi.hoisted(() => ({
  notificar: vi.fn(),
  getSolicitud: vi.fn(),
  programados: [] as Promise<unknown>[],
}))

vi.mock('next/server', () => ({
  after: (fn: () => unknown) => { m.programados.push(Promise.resolve().then(fn)) },
}))
vi.mock('./notificaciones-server', () => ({ notificar: m.notificar }))
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('@/lib/fechas', () => ({ fechaEnHonduras: () => '2026-10-17' }))
vi.mock('./guard', async () => {
  const { buildPerms: construir } = await import('./permissions')
  const { alcanceTodos: todos } = await import('./alcance')
  const { ambitoUna: una } = await import('@/lib/empresas/ambito')
  return {
    requireRrhhPerms: async () => ({
      email: 'jefa@mpl.hn', perms: construir('jefatura'), alcance: todos(), ambito: una('emp-mpl'),
    }),
    // La jefa no es la persona de la solicitud (crearSolicitud no deja capturar lo propio).
    miColaboradorId: async () => null,
  }
})
vi.mock('./solicitudes', () => ({
  getFeriados: async () => ({ fechas: new Set<string>(), aniosConMoviles: new Set([2026]) }),
  getSolicitud: (...a: unknown[]) => m.getSolicitud(...a),
}))
vi.mock('./saldo-server', () => ({ getDisponible: async () => 30 }))
vi.mock('./politicas', () => ({ getPoliticaAnticipacion: async () => null }))
vi.mock('./anticipacion', () => ({ validarAnticipacion: () => ({ ok: true, excepcion: '' }) }))

const { crearSolicitud, resolverSolicitud } = await import('./solicitudes-actions')

const solicitud = (extra: Record<string, unknown> = {}) => ({
  id: T1, employee_id: ANA, tipo: 'vacaciones', estado: 'pendiente', desde: '2026-11-02',
  hasta: '2026-11-06', dias_habiles: 5, motivo: 'CONFIDENCIAL', solicitante_email: 'ana@mpl.hn',
  aprobador_email: '', resolucion: '', resuelto_el: null, modificado_por_email: '',
  modificado_en: null, motivo_modificacion: '', excepcion_anticipacion: '',
  created_at: '2026-10-10T15:00:00Z', flujo: 1, ...extra,
})

const datos = {
  // Un permiso: sin canEdit, las vacaciones ya no se crean por esta vía (solicitudes-via-vieja.test.ts).
  employeeId: ANA, tipo: 'permiso_con_sueldo' as const, desde: '2026-11-02', hasta: '2026-11-06',
  motivo: 'CONFIDENCIAL',
}

const esperarAvisos = () => Promise.allSettled(m.programados)

beforeEach(() => {
  doble.reiniciar()
  m.programados.length = 0
  m.notificar.mockReset().mockResolvedValue({ filas: 0, enviados: 0, fallidos: 0, deshabilitado: false, errores: [] })
  m.getSolicitud.mockReset().mockResolvedValue(solicitud())
  doble.escrituras.set('rrhh_solicitudes', { data: [{ id: T1 }], error: null })
})

describe('los avisos de solicitudes', () => {
  it('el módulo de prueba usa los permisos de jefatura', () => {
    expect(buildPerms('jefatura').canApprove).toBe(true)
    expect(alcanceTodos().tipo).toBe('todos')
  })

  it('crear una solicitud programa el aviso de nueva, sin el motivo', async () => {
    const r = await crearSolicitud(datos)
    await esperarAvisos()

    expect(r).toEqual({ ok: true, id: T1 })
    expect(m.notificar).toHaveBeenCalledTimes(1)
    const arg = m.notificar.mock.calls[0][0]
    expect(arg).toEqual({
      aviso: { tipo: 'solicitud_nueva', tipoAusencia: 'permiso_con_sueldo', desde: '2026-11-02', hasta: '2026-11-06' },
      referenciaId: T1,
      sujetoEmployeeId: ANA,
      actorEmail: 'jefa@mpl.hn',
      ambito: AMBITO,
    })
    expect(JSON.stringify(arg)).not.toContain('CONFIDENCIAL')
  })

  it('aprobar avisa al solicitante con el resultado', async () => {
    const r = await resolverSolicitud(T1, 'aprobada')
    await esperarAvisos()

    expect(r).toEqual({ ok: true })
    expect(m.notificar).toHaveBeenCalledTimes(1)
    expect(m.notificar.mock.calls[0][0]).toEqual({
      aviso: {
        tipo: 'solicitud_resuelta', tipoAusencia: 'vacaciones', desde: '2026-11-02',
        hasta: '2026-11-06', resultado: 'aprobada',
      },
      referenciaId: T1,
      sujetoEmployeeId: ANA,
      actorEmail: 'jefa@mpl.hn',
      ambito: AMBITO,
      solicitanteEmail: 'ana@mpl.hn',
    })
  })

  it('rechazar también, sin la nota de rechazo', async () => {
    const r = await resolverSolicitud(T1, 'rechazada', 'NOTA')
    await esperarAvisos()

    expect(r).toEqual({ ok: true })
    expect(m.notificar).toHaveBeenCalledTimes(1)
    const arg = m.notificar.mock.calls[0][0]
    expect(arg.aviso.resultado).toBe('rechazada')
    expect(JSON.stringify(arg)).not.toContain('NOTA')
    expect(JSON.stringify(arg)).not.toContain('CONFIDENCIAL')
  })

  it('cancelar no avisa', async () => {
    const r = await resolverSolicitud(T1, 'cancelada')
    await esperarAvisos()

    expect(r).toEqual({ ok: true })
    expect(m.notificar).not.toHaveBeenCalled()
  })

  it('si el insert falla no hay aviso', async () => {
    doble.escrituras.set('rrhh_solicitudes', { data: null, error: { message: 'boom' } })
    const r = await crearSolicitud(datos)
    await esperarAvisos()

    expect(r.ok).toBe(false)
    expect(m.notificar).not.toHaveBeenCalled()
  })

  it('si el update de la resolución falla no hay aviso', async () => {
    doble.escrituras.set('rrhh_solicitudes', { data: null, error: { message: 'boom' } })
    const r = await resolverSolicitud(T1, 'rechazada')
    await esperarAvisos()

    expect(r.ok).toBe(false)
    expect(m.notificar).not.toHaveBeenCalled()
  })

  it('si notificar falla, la acción igual sale bien', async () => {
    m.notificar.mockRejectedValue(new Error('Resend caído'))

    const creada = await crearSolicitud(datos)
    const resuelta = await resolverSolicitud(T1, 'aprobada')
    await esperarAvisos()

    expect(creada).toEqual({ ok: true, id: T1 })
    expect(resuelta).toEqual({ ok: true })
    expect(m.notificar).toHaveBeenCalledTimes(2)
  })
})
