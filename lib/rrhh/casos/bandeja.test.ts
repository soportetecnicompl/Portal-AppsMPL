import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ambitoVarias } from '@/lib/empresas/ambito'
import { doble } from '../tramites/doble-supabase'

/** La bandeja de RRHH: solo la fila mínima, por semana y luego por id (nunca por día). */

const m = vi.hoisted(() => ({ aristas: [] as { id: string; jefe_id: string | null }[] }))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../tramites/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/lib/rrhh/guard', () => ({ getAristasMando: async () => m.aristas }))
vi.mock('@/lib/portal-admin/queries', () => ({ getPortalUserByEmail: async () => null }))

const { getBandeja } = await import('./casos-server')
type ContextoCasos = import('./guard-casos').ContextoCasos

const E1 = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1'
const E2 = 'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2'
const ANA = '11111111-1111-4111-8111-111111111111'
const RITA = '55555555-5555-4555-8555-555555555555'
const DANI = '8d8d8d8d-8d8d-4d8d-8d8d-8d8d8d8d8d8d'
// Misma semana (lunes 19): el de id menor es el del día MÁS VIEJO, así el orden por día y por id difieren.
const C_MARTES = '12121212-1212-4212-8212-121212121212' // 2026-10-20
const C_JUEVES = 'abababab-abab-4bab-8bab-abababababab' // 2026-10-22
// Id en medio y día en un extremo: ni el orden por día ascendente ni el descendente lo dejan segundo.
const C_LUNES = '56565656-5656-4656-8656-565656565656' // 2026-10-19
const C_VIEJO = '0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a' // semana del 12
const C_DANI = 'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd' // designado DANI, semana del 19

const rita: ContextoCasos = { email: 'rita@mpl.hn', employeeId: RITA, ambito: ambitoVarias([E1, E2]), empresas: [E1, E2], adminRrhhExplicito: false }

const caso = (id: string, dia: string, reportado: string | null = null, estado = 'nuevo') => ({
  id, empresa_id: E1, tipo: 'acoso', estado, creado_dia: dia, reportado_por_employee_id: reportado,
  descripcion: 'Una descripción que no debe salir.', codigo_hash: reportado ? null : 'b'.repeat(64),
})
const lee = (tabla: string, data: unknown[]) => doble.lecturas.set(tabla, { data, error: null })

beforeEach(() => {
  doble.reiniciar()
  m.aristas = [{ id: ANA, jefe_id: null }, { id: RITA, jefe_id: null }, { id: DANI, jefe_id: null }]
  lee('rrhh_casos', [
    caso(C_VIEJO, '2026-10-14'), caso(C_JUEVES, '2026-10-22'), caso(C_LUNES, '2026-10-19'), caso(C_MARTES, '2026-10-20', ANA),
    caso(C_DANI, '2026-10-21', null, 'en_atencion'),
  ])
  lee('rrhh_caso_involucrados', [])
  lee('rrhh_caso_designados', [{ id: 'd1', caso_id: C_DANI, employee_id: DANI, quitado_dia: null }])
  lee('rrhh_caso_accesos', [
    { id: 'a1', caso_id: C_JUEVES, actor_email: 'rita@mpl.hn', accion: 'no_involucrado' },
    { id: 'a2', caso_id: C_MARTES, actor_email: 'dani@mpl.hn', accion: 'no_involucrado' },
    { id: 'a3', caso_id: C_VIEJO, actor_email: 'rita@mpl.hn', accion: 'abrir' },
  ])
  lee('employees', [
    { id: RITA, email: 'rita@mpl.hn', empresa_id: E1, first_name: 'Rita', last_name: 'Receptora', status: 'active' },
    { id: DANI, email: 'dani@mpl.hn', empresa_id: E1, first_name: 'Dani', last_name: 'Designado', status: 'active' },
    { id: ANA, email: 'ana@mpl.hn', empresa_id: E1, first_name: 'Ana', last_name: 'Reyes', status: 'active' },
  ])
  lee('portal_users', [
    { id: 'u-rita', email: 'rita@mpl.hn', active: true, is_super_admin: false },
    { id: 'u-dani', email: 'dani@mpl.hn', active: true, is_super_admin: false },
  ])
  lee('user_portal_access', [
    { id: 'p1', user_id: 'u-rita', portal_id: 'rrhh', role: 'analista_rrhh' },
    { id: 'p2', user_id: 'u-dani', portal_id: 'rrhh', role: 'analista_rrhh' },
  ])
  lee('rrhh_caso_receptores', [{ id: 'r1', empresa_id: E1, employee_id: RITA }])
})

describe('getBandeja', () => {
  it('la bandeja no trae descripción, día exacto ni quién reportó', async () => {
    const bandeja = await getBandeja(rita)
    const f = bandeja[0]!
    expect(Object.keys(f).sort()).toEqual(['conNombre', 'declarado', 'designados', 'estado', 'id', 'relacion', 'semana', 'tipo'])
    const texto = JSON.stringify(bandeja)
    for (const no of ['descripción', '2026-10-20', '2026-10-22', '2026-10-21', ANA, 'Ana']) expect(texto).not.toContain(no)
  })

  it('ordena por semana y luego por id, no por día', async () => {
    expect((await getBandeja(rita)).map(f => f.id)).toEqual([C_MARTES, C_LUNES, C_JUEVES, C_DANI, C_VIEJO])
  })

  it('cada fila dice la semana, la relación, los designados con nombre y si ya declaraste', async () => {
    const porId = new Map((await getBandeja(rita)).map(f => [f.id, f]))
    expect(porId.get(C_MARTES)).toEqual({
      id: C_MARTES, tipo: 'acoso', semana: '2026-10-19', conNombre: true, estado: 'nuevo',
      relacion: 'receptor', designados: [], declarado: false,
    })
    expect(porId.get(C_JUEVES)).toMatchObject({ conNombre: false, declarado: true })
    expect(porId.get(C_VIEJO)).toMatchObject({ semana: '2026-10-12', declarado: false })
    expect(porId.get(C_DANI)).toMatchObject({
      relacion: 'gestor', estado: 'en_atencion', designados: [{ employeeId: DANI, nombre: 'Dani Designado' }],
    })
  })

  it('un designado que ya no está en el padrón sale con el texto fijo', async () => {
    doble.lecturas.set('employees', { data: [
      { id: RITA, email: 'rita@mpl.hn', empresa_id: E1, first_name: 'Rita', last_name: 'Receptora', status: 'active' },
      { id: DANI, email: 'dani@mpl.hn', empresa_id: E2, first_name: 'Dani', last_name: 'Designado', status: 'active' },
    ], error: null })
    // DANI en otra empresa ya no cuenta: el caso vuelve a "por designar" y RITA es receptora.
    const f = (await getBandeja(rita)).find(x => x.id === C_DANI)
    expect(f).toMatchObject({ relacion: 'receptor', designados: [] })
  })

  it('las declaraciones se leen de una vez, de los casos de la bandeja y con tu correo', async () => {
    await getBandeja(rita)
    const lecturas = doble.de('rrhh_caso_accesos', 'select').filter(a => a.filtros.includes('eq:accion=no_involucrado'))
    expect(lecturas).toHaveLength(1)
    expect(lecturas[0]!.filtros).toContain('eq:actor_email=rita@mpl.hn')
    const pedidos = lecturas[0]!.filtros.find(f => f.startsWith('in:caso_id='))!.slice('in:caso_id=['.length, -1).split('|')
    expect(pedidos.sort()).toEqual([C_MARTES, C_LUNES, C_JUEVES, C_DANI, C_VIEJO].sort())
  })

  it('sin casos que te toquen no se leen nombres ni declaraciones', async () => {
    const nadie: ContextoCasos = { ...rita, email: 'otra@mpl.hn', employeeId: 'f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0' }
    expect(await getBandeja(nadie)).toEqual([])
    expect(doble.de('rrhh_caso_accesos', 'select').some(a => a.filtros.includes('eq:accion=no_involucrado'))).toBe(false)
  })

  it('si una lectura falla, lanza sin el texto de la base', async () => {
    doble.lecturas.set('rrhh_caso_accesos', { data: null, error: { message: 'Failing row contains (rita@mpl.hn)' } })
    await expect(getBandeja(rita)).rejects.toThrow(/^No se pudieron leer/)
    await expect(getBandeja(rita)).rejects.not.toThrow(/rita/)
  })
})
