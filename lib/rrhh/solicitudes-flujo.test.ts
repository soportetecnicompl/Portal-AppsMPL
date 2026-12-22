import { describe, it, expect, vi, beforeEach } from 'vitest'
import { doble } from './pulse/doble-supabase'
import { ANA, EMP, T1 } from './tramites/fixtures'

/**
 * La vía de siempre (`resolverSolicitud`, `editarSolicitud`) y el `flujo` de la solicitud.
 *
 * Una solicitud guiada (`flujo = 2`) se resuelve por etapas: si la vía de una etapa la aceptara,
 * una jefatura la aprobaría del todo saltándose a RRHH, o la persona le cambiaría las fechas a una
 * solicitud que ya aprobó su jefe. Las de `flujo = 1` (todo lo ya cargado) siguen igual que siempre.
 */

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})

const m = vi.hoisted(() => ({
  getSolicitud: vi.fn(),
  email: 'jefa@mpl.hn',
  /** Con valor, `getDisponible` lanza este mensaje: una lectura del saldo que falla. */
  saldoFalla: null as string | null,
}))

vi.mock('next/server', () => ({ after: () => undefined }))
vi.mock('./notificaciones-server', () => ({ notificar: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('@/lib/fechas', () => ({ fechaEnHonduras: () => '2026-10-17' }))
vi.mock('./guard', async () => {
  const { buildPerms } = await import('./permissions')
  const { alcanceTodos } = await import('./alcance')
  const { ambitoUna } = await import('@/lib/empresas/ambito')
  return {
    requireRrhhPerms: async () => ({
      email: m.email, perms: buildPerms('jefatura'), alcance: alcanceTodos(), ambito: ambitoUna('emp-mpl'),
    }),
    miColaboradorId: async () => null,
  }
})
vi.mock('./solicitudes', () => ({
  getFeriados: async () => ({ fechas: new Set<string>(), aniosConMoviles: new Set([2026]) }),
  getSolicitud: (...a: unknown[]) => m.getSolicitud(...a),
}))
vi.mock('./saldo-server', () => ({
  getDisponible: async () => {
    if (m.saldoFalla) throw new Error(m.saldoFalla)
    return 30
  },
}))
vi.mock('./politicas', () => ({ getPoliticaAnticipacion: async () => null }))
vi.mock('./anticipacion', () => ({ validarAnticipacion: () => ({ ok: true, excepcion: '' }) }))

const { resolverSolicitud, editarSolicitud } = await import('./solicitudes-actions')

const POR_ETAPAS = 'Esta solicitud se resuelve por etapas: usa los botones de su etapa.'

const solicitud = (extra: Record<string, unknown> = {}) => ({
  id: T1, employee_id: ANA, tipo: 'vacaciones', estado: 'pendiente', desde: '2026-11-02',
  hasta: '2026-11-06', dias_habiles: 5, motivo: '', solicitante_email: 'ana@mpl.hn',
  aprobador_email: '', resolucion: '', resuelto_el: null, modificado_por_email: '',
  modificado_en: null, motivo_modificacion: '', excepcion_anticipacion: '',
  created_at: '2026-10-10T15:00:00Z', empresa_id: EMP, ...extra,
})

const edicion = { tipo: 'vacaciones' as const, desde: '2026-11-09', hasta: '2026-11-10', motivo: '' }

beforeEach(() => {
  doble.reiniciar()
  m.email = 'jefa@mpl.hn'
  m.saldoFalla = null
  m.getSolicitud.mockReset().mockResolvedValue(solicitud())
})

describe('la vía de siempre no toca una solicitud guiada (flujo 2)', () => {
  it('getSolicitud lee el flujo: sin la columna, una flujo 2 pasaría por flujo 1', async () => {
    const real = await vi.importActual<typeof import('./solicitudes')>('./solicitudes')
    const { alcanceTodos } = await import('./alcance')
    const { ambitoUna } = await import('@/lib/empresas/ambito')
    doble.lecturas.set('rrhh_solicitudes', { data: [solicitud({ flujo: 2 })], error: null })
    expect((await real.getSolicitud(ambitoUna('emp-mpl'), alcanceTodos(), T1))?.flujo).toBe(2)
    expect(doble.de('rrhh_solicitudes', 'select')[0]!.columnas.split(',')).toContain('flujo')
  })

  it('resolverSolicitud rechaza una flujo 2 pendiente, para cualquier salida, sin escribir', async () => {
    m.getSolicitud.mockResolvedValue(solicitud({ flujo: 2 }))
    for (const siguiente of ['aprobada', 'rechazada', 'cancelada'] as const) {
      expect(await resolverSolicitud(T1, siguiente)).toEqual({ ok: false, error: POR_ETAPAS })
    }
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('resolverSolicitud rechaza una flujo 2 en pendiente_rrhh sin escribir', async () => {
    m.getSolicitud.mockResolvedValue(solicitud({ flujo: 2, estado: 'pendiente_rrhh' }))
    expect(await resolverSolicitud(T1, 'aprobada')).toEqual({ ok: false, error: POR_ETAPAS })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('editarSolicitud rechaza una flujo 2 pendiente, aunque sea propia, sin escribir', async () => {
    m.email = 'ana@mpl.hn'
    m.getSolicitud.mockResolvedValue(solicitud({ flujo: 2 }))
    expect(await editarSolicitud(T1, edicion)).toEqual({ ok: false, error: POR_ETAPAS })
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('si el saldo no se puede calcular, no se valida a ciegas', () => {
  const NO_CALCULADO = 'No se pudo calcular el saldo de vacaciones, así que no se puede validar la solicitud. Inténtalo de nuevo en un momento.'

  it('resolverSolicitud no aprueba: devuelve el error, no escribe y no filtra el mensaje de la base', async () => {
    m.saldoFalla = 'SECRETO-DE-LA-BASE'
    m.getSolicitud.mockResolvedValue(solicitud({ flujo: 1 }))
    const consola = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await resolverSolicitud(T1, 'aprobada')).toEqual({ ok: false, error: NO_CALCULADO })
    expect(doble.escriturasHechas()).toEqual([])
    consola.mockRestore()
  })

  it('resolverSolicitud rechazar o cancelar no necesita el saldo y sigue andando', async () => {
    m.saldoFalla = 'SECRETO-DE-LA-BASE'
    m.getSolicitud.mockResolvedValue(solicitud({ flujo: 1 }))
    expect(await resolverSolicitud(T1, 'rechazada')).toEqual({ ok: true })
  })

  it('editarSolicitud no guarda: devuelve el error y no escribe', async () => {
    m.saldoFalla = 'SECRETO-DE-LA-BASE'
    m.email = 'ana@mpl.hn'
    m.getSolicitud.mockResolvedValue(solicitud({ flujo: 1 }))
    const consola = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await editarSolicitud(T1, edicion)).toEqual({ ok: false, error: NO_CALCULADO })
    expect(doble.escriturasHechas()).toEqual([])
    consola.mockRestore()
  })
})

describe('una solicitud flujo 1 se sigue resolviendo en una etapa', () => {
  it('pendiente → aprobada de una vez, con sus ausencias', async () => {
    m.getSolicitud.mockResolvedValue(solicitud({ flujo: 1 }))
    expect(await resolverSolicitud(T1, 'aprobada')).toEqual({ ok: true })
    expect(doble.de('rrhh_ausencias', 'upsert')).toHaveLength(1)
    expect(doble.de('rrhh_solicitudes', 'update')[0]?.payload).toMatchObject({ estado: 'aprobada' })
  })

  it('sin la columna flujo o con otro valor, la vía de siempre no la toca (falla cerrado)', async () => {
    for (const extra of [{}, { flujo: null }, { flujo: 3 }, { flujo: '1' }]) {
      m.getSolicitud.mockResolvedValue(solicitud(extra))
      expect(await resolverSolicitud(T1, 'aprobada'), JSON.stringify(extra)).toEqual({ ok: false, error: POR_ETAPAS })
      m.email = 'ana@mpl.hn'
      expect(await editarSolicitud(T1, edicion), JSON.stringify(extra)).toEqual({ ok: false, error: POR_ETAPAS })
      m.email = 'jefa@mpl.hn'
    }
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('la persona edita su flujo 1 pendiente como siempre', async () => {
    m.email = 'ana@mpl.hn'
    m.getSolicitud.mockResolvedValue(solicitud({ flujo: 1 }))
    expect(await editarSolicitud(T1, edicion)).toEqual({ ok: true, dias: 2 })
    expect(doble.de('rrhh_solicitudes', 'update')[0]?.payload).toMatchObject({ desde: '2026-11-09' })
  })
})
