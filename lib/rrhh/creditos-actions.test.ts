import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { alcanceEquipo, alcanceTodos } from './alcance'
import { doble } from './pulse/doble-supabase'

const m = vi.hoisted(() => ({
  role: 'admin_rrhh', email: 'rrhh@x.hn', yo: 'yo' as string | null, alcance: null as unknown, ambito: null as unknown,
  notificar: vi.fn(), saldo: vi.fn(), programados: [] as Promise<unknown>[],
}))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('./guard', () => ({
  requireRrhhPerms: async () => ({ email: m.email, perms: { role: m.role }, alcance: m.alcance, ambito: m.ambito }),
  miColaboradorId: async () => m.yo,
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', () => ({ after: (fn: () => unknown) => { m.programados.push(Promise.resolve().then(fn)) } }))
vi.mock('@/lib/fechas', () => ({ fechaEnHonduras: () => '2026-12-29' }))
vi.mock('./notificaciones-server', () => ({ notificar: m.notificar }))
vi.mock('./saldo-server', () => ({ getSaldo: m.saldo }))

const a = await import('./creditos-actions')
const TABLA = 'rrhh_creditos_vacaciones'
const DATOS = { employeeId: 'ana', fecha: '2026-12-20', dias: 2, horas: null, motivo: ' Inventario ' }
const fila = (extra = {}) => ({
  id: 'c1', employee_id: 'ana', empresa_id: 'emp', fecha: '2026-12-20', horas: null, dias: '2.0', dias_solicitados: '2.0',
  motivo: 'Inventario', estado: 'pendiente', solicitado_por_email: 'jefe@x.hn', ...extra,
})
const cargar = (extra = {}) => doble.lecturas.set(TABLA, { data: [fila(extra)], error: null })
const avisos = async () => { await Promise.all(m.programados); return m.notificar.mock.calls.map(c => [c[0].aviso.tipo, c[0].solicitanteEmail]) }

beforeEach(() => {
  doble.reiniciar()
  Object.assign(m, { role: 'admin_rrhh', email: 'rrhh@x.hn', yo: 'yo', alcance: alcanceTodos(), ambito: ambitoUna('emp') })
  m.programados.length = 0
  m.notificar.mockReset().mockResolvedValue({})
  m.saldo.mockReset().mockResolvedValue({ saldo: { excedido: 0 } })
  doble.lecturas.set('employees', {
    data: [{ id: 'ana', empresa_id: 'emp', status: 'active', start_date: '2026-01-01', email: 'ana@x.hn' }], error: null,
  })
})

describe('registrarCredito', () => {
  it('RRHH lo agrega aprobado y le avisa a la persona', async () => {
    expect(await a.registrarCredito(DATOS)).toEqual({ ok: true, estado: 'aprobada' })
    expect(doble.de(TABLA, 'insert')[0]!.payload).toMatchObject({
      employee_id: 'ana', empresa_id: 'emp', dias: 2, dias_solicitados: 2, motivo: 'Inventario',
      estado: 'aprobada', solicitado_por_email: 'rrhh@x.hn', resuelto_por_email: 'rrhh@x.hn',
    })
    expect(await avisos()).toContainEqual(['credito_propio', 'ana@x.hn'])
  })

  it('la jefatura lo pide: pendiente, sin firma, y el aviso es para RRHH', async () => {
    Object.assign(m, { role: 'jefatura', email: 'jefe@x.hn', yo: 'jefe', alcance: alcanceEquipo(['jefe', 'ana']) })
    expect(await a.registrarCredito(DATOS)).toEqual({ ok: true, estado: 'pendiente' })
    expect(doble.de(TABLA, 'insert')[0]!.payload).not.toHaveProperty('resuelto_por_email')
    expect(await avisos()).toEqual([['credito_nuevo', undefined]])
  })

  it('un administrador para sí mismo también queda pendiente', async () => {
    m.yo = 'ana'
    expect(await a.registrarCredito(DATOS)).toEqual({ ok: true, estado: 'pendiente' })
  })

  it.each([
    ['analista_rrhh', () => {}], ['colaborador', () => {}], ['auditor', () => {}],
    ['jefatura', () => { m.alcance = alcanceEquipo(['jefe']) }],
    ['admin_rrhh', () => { m.ambito = ambitoVarias(['emp', 'otra']) }],
    ['admin_rrhh', () => { doble.lecturas.set('employees', { data: [], error: null }) }],
    ['admin_rrhh', () => { doble.lecturas.set('employees', { data: [{ empresa_id: 'emp', status: 'inactive', start_date: null }], error: null }) }],
  ])('%s sin permiso, alcance, empresa o persona válida: no escribe', async (role, preparar) => {
    m.role = role
    preparar()
    expect((await a.registrarCredito(DATOS)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
    expect(m.programados).toEqual([])
  })
})

describe('aprobar y rechazar', () => {
  it('aprueba con los días ajustados, solo si seguía pendiente, y avisa a los dos', async () => {
    cargar()
    expect(await a.aprobarCredito('c1', 1.5)).toEqual({ ok: true })
    const u = doble.de(TABLA, 'update')[0]!
    expect(u.payload).toMatchObject({ estado: 'aprobada', dias: 1.5, resuelto_por_email: 'rrhh@x.hn' })
    expect(u.filtros.join(' ')).toContain('pendiente')
    expect(await avisos()).toEqual([['credito_resuelto', 'jefe@x.hn'], ['credito_propio', 'ana@x.hn']])
  })

  it('si lo pidió la propia persona, un solo aviso', async () => {
    cargar({ solicitado_por_email: 'ana@x.hn' })
    await a.aprobarCredito('c1', 2)
    expect(await avisos()).toEqual([['credito_propio', 'ana@x.hn']])
  })

  it('rechazar exige motivo', async () => {
    cargar()
    expect((await a.rechazarCredito('c1', ' ')).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
    expect(await a.rechazarCredito('c1', 'Ya se pagó')).toEqual({ ok: true })
    expect(doble.de(TABLA, 'update')[0]!.payload).toMatchObject({ estado: 'rechazada', resolucion: 'Ya se pagó' })
  })

  it('ni lo propio, ni lo ya resuelto, ni sin el rol', async () => {
    cargar()
    m.yo = 'ana'
    expect(await a.aprobarCredito('c1', 2)).toMatchObject({ ok: false, error: expect.stringContaining('propios') })
    m.yo = 'yo'
    m.role = 'analista_rrhh'
    expect((await a.aprobarCredito('c1', 2)).ok).toBe(false)
    m.role = 'admin_rrhh'
    cargar({ estado: 'rechazada' })
    expect((await a.aprobarCredito('c1', 2)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('anularCredito', () => {
  it('anula con motivo si los días no se han usado', async () => {
    cargar({ estado: 'aprobada' })
    expect(await a.anularCredito('c1', 'Duplicado')).toEqual({ ok: true })
    expect(m.saldo).toHaveBeenCalledWith(m.ambito, m.alcance, 'ana', '2026-12-29', { sinCredito: 'c1' })
    expect(doble.de(TABLA, 'update')[0]!.payload).toMatchObject({ estado: 'anulada', motivo_anulacion: 'Duplicado' })
  })

  it('no anula si dejaría a la persona con días tomados de más, ni si no se puede saber', async () => {
    cargar({ estado: 'aprobada' })
    m.saldo.mockImplementation(async (...x: unknown[]) => ({ saldo: { excedido: x.length === 5 ? 1 : 0 } }))
    expect(await a.anularCredito('c1', 'Duplicado')).toMatchObject({ ok: false, error: expect.stringContaining('ya usó') })
    m.saldo.mockRejectedValue(new Error('caída'))
    expect((await a.anularCredito('c1', 'Duplicado')).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })
})
