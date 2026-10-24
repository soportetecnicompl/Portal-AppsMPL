import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ambitoUna } from '@/lib/empresas/ambito'
import { doble } from './pulse/doble-supabase'
import { ANA, EMP, T1 } from './tramites/fixtures'

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./pulse/doble-supabase')
  // El doble no conoce `upsert` (lo usa la materialización de días): se anota como una escritura
  // más. Tampoco `lte`/`gte` (el chequeo de traslape): se anotan como un filtro, que el doble ignora.
  const conUpsert = {
    ...supabaseFalso,
    from: (tabla: string) => {
      const b = supabaseFalso.from(tabla)
      return Object.assign(b, {
        upsert: (filas: unknown) => b.insert(filas),
        lte: () => b,
        gte: () => b,
      })
    },
  }
  return { getSupabase: () => conUpsert }
})

const AMBITO = ambitoUna(EMP)

const m = vi.hoisted(() => ({
  notificar: vi.fn(),
  getIncapacidad: vi.fn(),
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
      email: 'rrhh@mpl.hn', perms: construir('admin_rrhh'), alcance: todos(), ambito: una('emp-mpl'),
    }),
    miColaboradorId: async () => '11111111-1111-4111-8111-111111111111',
  }
})
vi.mock('./incapacidades-server', () => ({
  getIncapacidad: (...a: unknown[]) => m.getIncapacidad(...a),
}))
vi.mock('./solicitudes', () => ({
  getFeriados: async () => ({ fechas: new Set<string>(), aniosConMoviles: new Set([2026]) }),
}))

const { reportarIncapacidad, confirmarIncapacidad, anularIncapacidad } =
  await import('./incapacidades-actions')

const caso = (extra: Record<string, unknown> = {}) => ({
  id: T1, employee_id: ANA, tipo: 'enfermedad', desde: '2026-11-02', hasta: '2026-11-04',
  estado: 'reportada', registrado_por_email: 'ana@mpl.hn', notas: 'NOTAS', diasRegistrados: 0,
  ...extra,
})

const reporte = {
  tipo: 'enfermedad' as const, desde: '2026-10-15', hasta: '2026-10-16', diasBoleta: 2,
  notas: 'NOTAS',
}

const esperarAvisos = () => Promise.allSettled(m.programados)

beforeEach(() => {
  doble.reiniciar()
  m.programados.length = 0
  m.notificar.mockReset().mockResolvedValue({ filas: 0, enviados: 0, fallidos: 0, deshabilitado: false, errores: [] })
  m.getIncapacidad.mockReset().mockResolvedValue(caso())
  doble.escrituras.set('rrhh_incapacidades', { data: [{ id: T1 }], error: null })
})

describe('los avisos de incapacidades', () => {
  it('reportar programa "incapacidad_nueva" y nada más', async () => {
    const r = await reportarIncapacidad(reporte)
    await esperarAvisos()

    expect(r).toEqual({ ok: true, id: T1 })
    expect(m.notificar).toHaveBeenCalledTimes(1)
    const arg = m.notificar.mock.calls[0][0]
    expect(arg).toEqual({
      aviso: { tipo: 'incapacidad_nueva' },
      referenciaId: T1,
      sujetoEmployeeId: ANA,
      actorEmail: 'rrhh@mpl.hn',
      ambito: AMBITO,
    })
    const texto = JSON.stringify(arg)
    expect(texto).not.toContain('enfermedad')
    expect(texto).not.toContain('2026-')
    expect(texto).not.toContain('NOTAS')
  })

  it('si el insert del reporte falla no hay aviso', async () => {
    doble.escrituras.set('rrhh_incapacidades', { data: null, error: { message: 'boom' } })
    const r = await reportarIncapacidad(reporte)
    await esperarAvisos()

    expect(r.ok).toBe(false)
    expect(m.notificar).not.toHaveBeenCalled()
  })

  it('confirmar una reportada avisa a quien la reportó', async () => {
    const r = await confirmarIncapacidad(T1)
    await esperarAvisos()

    expect(r.ok).toBe(true)
    expect(m.notificar).toHaveBeenCalledTimes(1)
    const arg = m.notificar.mock.calls[0][0]
    expect(arg).toEqual({
      aviso: { tipo: 'incapacidad_resuelta', resultado: 'confirmada' },
      referenciaId: T1,
      sujetoEmployeeId: ANA,
      actorEmail: 'rrhh@mpl.hn',
      ambito: AMBITO,
      solicitanteEmail: 'ana@mpl.hn',
    })
    expect(JSON.stringify(arg)).not.toContain('enfermedad')
    expect(JSON.stringify(arg)).not.toContain('2026-')
  })

  it('confirmar una ya registrada no avisa', async () => {
    m.getIncapacidad.mockResolvedValue(caso({ estado: 'registrada', diasRegistrados: 3 }))
    const r = await confirmarIncapacidad(T1)
    await esperarAvisos()

    expect(r).toEqual({ ok: true, dias: 3 })
    expect(m.notificar).not.toHaveBeenCalled()
  })

  it('si el update de la confirmación falla no hay aviso', async () => {
    doble.escrituras.set('rrhh_incapacidades', { data: null, error: { message: 'boom' } })
    const r = await confirmarIncapacidad(T1)
    await esperarAvisos()

    expect(r.ok).toBe(false)
    expect(m.notificar).not.toHaveBeenCalled()
  })

  it('confirmar con los días sin materializar (upsert fallido) no avisa', async () => {
    doble.escrituras.set('rrhh_ausencias', { data: null, error: { message: 'boom' } })
    const r = await confirmarIncapacidad(T1)
    await esperarAvisos()

    expect(r.ok).toBe(false)
    expect(m.notificar).not.toHaveBeenCalled()
  })

  it('anular una reportada avisa sin el motivo', async () => {
    const r = await anularIncapacidad(T1, 'MOTIVO SECRETO')
    await esperarAvisos()

    expect(r.ok).toBe(true)
    expect(m.notificar).toHaveBeenCalledTimes(1)
    const arg = m.notificar.mock.calls[0][0]
    expect(arg).toEqual({
      aviso: { tipo: 'incapacidad_resuelta', resultado: 'anulada' },
      referenciaId: T1,
      sujetoEmployeeId: ANA,
      actorEmail: 'rrhh@mpl.hn',
      ambito: AMBITO,
      solicitanteEmail: 'ana@mpl.hn',
    })
    expect(JSON.stringify(arg)).not.toContain('MOTIVO')
  })

  it('anular una registrada no avisa', async () => {
    m.getIncapacidad.mockResolvedValue(caso({ estado: 'registrada', diasRegistrados: 3 }))
    const r = await anularIncapacidad(T1, 'MOTIVO')
    await esperarAvisos()

    expect(r.ok).toBe(true)
    expect(m.notificar).not.toHaveBeenCalled()
  })

  it('anular una ya anulada no avisa', async () => {
    m.getIncapacidad.mockResolvedValue(caso({ estado: 'anulada' }))
    const r = await anularIncapacidad(T1, 'MOTIVO')
    await esperarAvisos()

    expect(r).toEqual({ ok: true, diasRevertidos: 0 })
    expect(m.notificar).not.toHaveBeenCalled()
  })

  it('si el update de la anulación falla no hay aviso', async () => {
    doble.escrituras.set('rrhh_incapacidades', { data: null, error: { message: 'boom' } })
    const r = await anularIncapacidad(T1, 'MOTIVO')
    await esperarAvisos()

    expect(r.ok).toBe(false)
    expect(m.notificar).not.toHaveBeenCalled()
  })

  it('si notificar falla, la acción igual sale bien', async () => {
    m.notificar.mockRejectedValue(new Error('Resend caído'))

    const reportada = await reportarIncapacidad(reporte)
    const confirmada = await confirmarIncapacidad(T1)
    const anulada = await anularIncapacidad(T1, 'MOTIVO')
    await esperarAvisos()

    expect(reportada).toEqual({ ok: true, id: T1 })
    expect(confirmada.ok).toBe(true)
    expect(anulada.ok).toBe(true)
    expect(m.notificar).toHaveBeenCalledTimes(3)
  })
})
