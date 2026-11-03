import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { doble, MAX_FILAS_DOBLE } from '../pulse/doble-supabase'

/**
 * Lo que le espera a RRHH en los permisos guiados (Task 6): la etapa de RRHH y el sueldo por
 * confirmar de una diligencia aprobada.
 *
 * El doble de Supabase ignora los filtros: lo que separa una fila ajena, ya confirmada o de otra
 * empresa de un resultado es el filtro en memoria, y los filtros pedidos quedan anotados.
 */

const ANA = '11111111-1111-4111-8111-111111111111'
const BETO = '22222222-2222-4222-8222-222222222222'
const AISA_1 = '33333333-3333-4333-8333-333333333333'
const S1 = 'a1111111-1111-4111-8111-111111111111'
const S2 = 'a2222222-2222-4222-8222-222222222222'
const S3 = 'a3333333-3333-4333-8333-333333333333'
const S4 = 'a4444444-4444-4444-8444-444444444444'
const S5 = 'a5555555-5555-4555-8555-555555555555'
const S6 = 'a6666666-6666-4666-8666-666666666666'
const S7 = 'a7777777-7777-4777-8777-777777777777'
const S8 = 'a8888888-8888-4888-8888-888888888888'
const EMP = 'emp-mpl'
const EMP_AISA = 'emp-aisa'

const m = vi.hoisted(() => ({
  email: 'rrhh@mpl.hn',
  role: 'admin_rrhh',
  canApprove: true,
}))

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/lib/rrhh/guard', async () => {
  const { buildPerms } = await import('@/lib/rrhh/permissions')
  const { ambitoUna } = await import('@/lib/empresas/ambito')
  const { alcanceTodos } = await import('@/lib/rrhh/alcance')
  return {
    requireRrhhPerms: async () => ({
      email: m.email,
      perms: { ...buildPerms(m.role as never), canApprove: m.canApprove },
      alcance: alcanceTodos(),
      ambito: ambitoUna('emp-mpl'),
      empresas: [],
      puedeVerConsolidado: false,
    }),
  }
})

const { getConfirmacionesPendientes, porConfirmar } = await import('./pendientes')
const { alcanceEquipo } = await import('@/lib/rrhh/alcance')

const solicitud = (id: string, extra: Record<string, unknown> = {}) => ({
  id, employee_id: ANA, tipo: 'vacaciones', estado: 'pendiente_rrhh', flujo: 2, desde: '2026-11-02',
  hasta: '2026-11-04', solicitante_email: 'ana@mpl.hn', jefe_aprobo_email: 'jefa@mpl.hn',
  sueldo_confirmado: null, created_at: '2026-10-20T15:00:00Z', ...extra,
})
const diligencia = (id: string, extra: Record<string, unknown> = {}) => solicitud(id, {
  tipo: 'diligencia_personal', estado: 'aprobada', desde: '2026-10-21', hasta: '2026-10-21', ...extra,
})
const emp = (id: string, nombre: string, empresa = EMP) =>
  ({ id, first_name: nombre, last_name: 'Pérez', empresa_id: empresa, status: 'active' })
const carga = (tabla: string, data: unknown[]) => doble.lecturas.set(tabla, { data, error: null })

let consola: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  doble.reiniciar()
  m.email = 'rrhh@mpl.hn'
  m.role = 'admin_rrhh'
  m.canApprove = true
  consola = vi.spyOn(console, 'error').mockImplementation(() => {})
  carga('employees', [emp(ANA, 'Ana'), emp(BETO, 'Beto'), emp(AISA_1, 'Aída', EMP_AISA)])
})
afterEach(() => consola.mockRestore())

describe('getConfirmacionesPendientes', () => {
  it('las confirmaciones pendientes no incluyen solicitudes ya confirmadas ni de otra empresa', async () => {
    carga('rrhh_solicitudes', [
      solicitud(S1, { desde: '2026-11-09' }),
      diligencia(S2, { employee_id: BETO }),
      diligencia(S3, { sueldo_confirmado: 'con_sueldo' }),
      solicitud(S4, { employee_id: AISA_1 }),
      solicitud(S5, { estado: 'pendiente' }),
      solicitud(S6, { tipo: 'home_office', estado: 'aprobada' }),
      solicitud(S7, { tipo: 'salida_trabajo', estado: 'registrada' }),
      solicitud(S8, { flujo: 1 }),
    ])
    const r = await getConfirmacionesPendientes()
    // Por día; sin motivo, destino ni sueldo: solo lo que la bandeja muestra.
    expect(r).toEqual([
      { id: S2, colaborador: 'Beto Pérez', tipo: 'diligencia_personal', dia: '2026-10-21' },
      { id: S1, colaborador: 'Ana Pérez', tipo: 'vacaciones', dia: '2026-11-09' },
    ])
  })

  it('pide solo columnas sin texto libre, con el flujo y el estado en la consulta', async () => {
    await getConfirmacionesPendientes()
    const lecturas = doble.de('rrhh_solicitudes', 'select')
    expect(lecturas).toHaveLength(2)
    for (const l of lecturas) {
      expect(l.columnas).not.toMatch(/motivo|destino|resolucion|nota/)
      expect(l.filtros).toContain('eq:flujo=2')
    }
    // Y la empresa: sin ella, un admin de AISA vería las solicitudes por confirmar de MPL.
    for (const l of lecturas) expect(l.filtros).toContain('eq:empresa_id=emp-mpl')
    expect(lecturas.map(l => l.filtros.filter(f => !f.startsWith('eq:flujo') && !f.startsWith('eq:empresa_id')))).toEqual([
      ['eq:estado=pendiente_rrhh'],
      ['eq:tipo=diligencia_personal', 'eq:estado=aprobada', 'is:sueldo_confirmado=null'],
    ])
  })

  it('una fila que llega por las dos lecturas sale una vez', async () => {
    // El doble devuelve lo mismo a las dos consultas: el resultado no se duplica.
    carga('rrhh_solicitudes', [diligencia(S2)])
    expect((await getConfirmacionesPendientes()).map(c => c.id)).toEqual([S2])
  })

  it('no incluye lo que este admin no puede resolver: lo propio ni lo que aprobó como jefe', async () => {
    carga('rrhh_solicitudes', [
      solicitud(S1, { solicitante_email: ' RRHH@mpl.hn' }),
      solicitud(S2, { jefe_aprobo_email: 'rrhh@MPL.hn' }),
      diligencia(S3, { solicitante_email: 'rrhh@mpl.hn' }),
      diligencia(S4, { jefe_aprobo_email: 'Rrhh@mpl.hn' }),
      solicitud(S5),
    ])
    expect((await getConfirmacionesPendientes()).map(c => c.id)).toEqual([S5])
  })

  it('solo admin_rrhh con canApprove: los demás no leen nada', async () => {
    carga('rrhh_solicitudes', [solicitud(S1), diligencia(S2)])
    m.role = 'jefatura'
    expect(await getConfirmacionesPendientes()).toEqual([])
    m.role = 'analista_rrhh'
    expect(await getConfirmacionesPendientes()).toEqual([])
    m.role = 'admin_rrhh'
    m.canApprove = false
    expect(await getConfirmacionesPendientes()).toEqual([])
    expect(doble.de('rrhh_solicitudes')).toEqual([])
    expect(doble.de('employees')).toEqual([])
  })

  it('sin filas no se pide el padrón', async () => {
    expect(await getConfirmacionesPendientes()).toEqual([])
    expect(doble.de('employees')).toEqual([])
  })

  it('falla cerrado si la lectura llega al tope de filas', async () => {
    expect(MAX_FILAS_DOBLE).toBe(1000)
    // Exactamente el tope: PostgREST pudo haber cortado y no lo dice.
    const muchas = Array.from({ length: MAX_FILAS_DOBLE }, (_, i) =>
      solicitud(`b${String(i).padStart(7, '0')}-1111-4111-8111-111111111111`))
    carga('rrhh_solicitudes', muchas)
    await expect(getConfirmacionesPendientes()).rejects.toThrow('No se pudieron leer las confirmaciones pendientes.')
    // Una menos sí se lee entera.
    carga('rrhh_solicitudes', muchas.slice(1))
    await expect(getConfirmacionesPendientes()).resolves.toHaveLength(MAX_FILAS_DOBLE - 1)
  })

  it('el alcance se vuelve a comprobar en memoria (doble cerrojo)', () => {
    const r = porConfirmar({
      filas: [solicitud(S1), solicitud(S2, { employee_id: BETO })] as never,
      actor: { email: 'rrhh@mpl.hn', role: 'admin_rrhh', canApprove: true },
      alcance: alcanceEquipo([ANA]),
      nombres: new Map([[ANA, { nombre: 'Ana Pérez' }], [BETO, { nombre: 'Beto Pérez' }]]),
    })
    expect(r.map(c => c.fila.id)).toEqual([S1])
  })

  it('si una lectura falla, falla cerrado sin el mensaje de la base', async () => {
    doble.lecturas.set('rrhh_solicitudes', { data: null, error: { message: 'relation SECRETA does not exist' } })
    const e = await getConfirmacionesPendientes().then(() => null, (err: unknown) => err as Error)
    expect(e?.message).toBe('No se pudieron leer las confirmaciones pendientes.')

    doble.reiniciar()
    carga('rrhh_solicitudes', [solicitud(S1)])
    doble.lecturas.set('employees', { data: null, error: { message: 'padrón SECRETO caído' } })
    const p = await getConfirmacionesPendientes().then(() => null, (err: unknown) => err as Error)
    expect(p?.message).toBe('No se pudieron leer las confirmaciones pendientes.')
    expect(consola).not.toHaveBeenCalled()
  })
})
