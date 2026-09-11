import { getSupabase } from '@/lib/supabase/server'
import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { diasHastaRenovacion } from './fechas'
import { licAnnualCost } from './types'
import type { Asset, DashboardStats, License } from './types'

/**
 * El padrón que este usuario puede ver.
 *
 * Sigue haciendo `select('*')`, y eso está bien acá por una razón que no es obvia: lo que impide
 * que un técnico de IT vea un salario NO es esta lista de columnas, es que el salario no está en
 * `employees` (vive en `rrhh_contratos`). Esa premisa la verifica `lib/rrhh/esquema.test.ts`.
 * Lo que sí cambia es de qué EMPRESA son las filas.
 */
export async function getEmployees(ambito: Ambito) {
  const db = clienteConAmbito(ambito)
  const { data } = await db.tabla('employees', '*').order('first_name')
  return data ?? []
}

export async function getAssets() {
  const { data } = await getSupabase()
    .from('assets')
    .select('*, employee:employees(id,first_name,last_name,email)')
    .order('brand')

  const equipos = (data ?? []) as Asset[]

  // `parent` y `children` se derivan acá y no con un embed de PostgREST: en una
  // FK autorreferenciada las dos direcciones comparten el nombre del constraint
  // (`assets_parent_id_fkey`) y PostgREST no distingue de forma fiable el padre
  // de los hijos. Como esta consulta ya trae TODOS los equipos, armarlo en
  // memoria no cuesta una consulta más y es inequívoco.
  const porId = new Map(equipos.map(e => [e.id, e]))
  const hijosPorPadre = new Map<string, Asset[]>()
  for (const e of equipos) {
    if (!e.parent_id) continue
    const lista = hijosPorPadre.get(e.parent_id)
    if (lista) lista.push(e)
    else hijosPorPadre.set(e.parent_id, [e])
  }

  return equipos.map(e => {
    const padre = e.parent_id ? porId.get(e.parent_id) : undefined
    return {
      ...e,
      parent: padre
        ? { id: padre.id, brand: padre.brand, model: padre.model, serie: padre.serie }
        : null,
      children: (hijosPorPadre.get(e.id) ?? []).map(h => ({
        id: h.id, brand: h.brand, model: h.model, serie: h.serie,
        type: h.type, status: h.status, assigned_to_id: h.assigned_to_id,
      })),
    }
  })
}

export async function getLicenses() {
  const sb = getSupabase()
  // El conteo lo hace Postgres (vista license_assignment_counts): antes se
  // traía license_assignments completa solo para contar en JS.
  const [{ data: licenses }, { data: counts }] = await Promise.all([
    sb.from('licenses').select('*').order('name'),
    sb.from('license_assignment_counts').select('license_id, assigned_count'),
  ])

  const countMap = new Map<string, number>((counts ?? []).map(c => [c.license_id, c.assigned_count]))
  return (licenses ?? []).map(l => ({ ...l, assigned_count: countMap.get(l.id) ?? 0 }))
}

export async function getEmpLicenseAssignments(employeeId: string) {
  const { data } = await getSupabase()
    .from('license_assignments')
    .select('*, license:licenses(*)')
    .eq('employee_id', employeeId)
  return data ?? []
}

export async function getEmpAssets(employeeId: string) {
  const { data } = await getSupabase()
    .from('assets')
    .select('*')
    .eq('assigned_to_id', employeeId)
  return data ?? []
}

export async function getActivityLog(limit = 300) {
  const { data } = await getSupabase()
    .from('activity_log')
    .select('*, employee:employees(id,first_name,last_name)')
    .order('created_at', { ascending: false })
    .limit(limit)
  return data ?? []
}

export async function getEmployeeActivity(employeeId: string, limit = 100) {
  const { data } = await getSupabase()
    .from('activity_log')
    .select('*, employee:employees(id,first_name,last_name)')
    .eq('employee_id', employeeId)
    .order('created_at', { ascending: false })
    .limit(limit)
  return data ?? []
}

export async function getAssetActivity(assetId: string, limit = 100) {
  const { data } = await getSupabase()
    .from('activity_log')
    .select('*, employee:employees(id,first_name,last_name)')
    .eq('asset_id', assetId)
    .order('created_at', { ascending: false })
    .limit(limit)
  return data ?? []
}

export async function getLicenseActivity(licenseId: string, limit = 100) {
  const { data } = await getSupabase()
    .from('activity_log')
    .select('*, employee:employees(id,first_name,last_name)')
    .eq('license_id', licenseId)
    .order('created_at', { ascending: false })
    .limit(limit)
  return data ?? []
}

export async function getDashboardStats(ambito: Ambito): Promise<DashboardStats> {
  const sb = getSupabase()

  // assets, licenses y activity_log todavía no tienen empresa_id: los migra el Incremento 2 del
  // multiempresa. Filtrarlos acá haría fallar la consulta por una columna que no existe.
  const db = clienteConAmbito(ambito)
  const qEmp = db.tabla('employees', 'status')

  const [empRes, astRes, licRes, countRes, actRes] = await Promise.all([
    qEmp,
    sb.from('assets').select('status'),
    sb.from('licenses').select('*'),
    sb.from('license_assignment_counts').select('license_id, assigned_count'),
    sb.from('activity_log')
      .select('*, employee:employees(id,first_name,last_name)')
      .order('created_at', { ascending: false })
      .limit(10),
  ])

  const employees = empRes.data ?? []
  const assets    = astRes.data ?? []
  const licenses  = (licRes.data ?? []) as License[]
  const activity  = actRes.data ?? []

  const countMap = new Map<string, number>((countRes.data ?? []).map(c => [c.license_id, c.assigned_count]))

  // La renovación es el último día del mes indicado (ver lib/it-manager/fechas).
  // Con el cálculo anterior, una licencia que renovaba este mes desaparecía de
  // aquí el día 2 y la página de Renovaciones la daba por vencida.
  const upcomingRenewals = licenses
    .map(l => ({ ...l, assigned_count: countMap.get(l.id) ?? 0, daysUntil: diasHastaRenovacion(l.renewal_date) }))
    .filter((l): l is typeof l & { daysUntil: number } => l.daysUntil !== null)
    .filter(l => l.daysUntil >= 0 && l.daysUntil <= 90)
    .sort((a, b) => a.daysUntil - b.daysUntil)

  const annualLicenseCost = licenses.reduce((s, l) => s + licAnnualCost(l) * l.total_units, 0)

  return {
    activeEmployees:   employees.filter(e => e.status === 'active').length,
    inactiveEmployees: employees.filter(e => e.status === 'inactive').length,
    availableAssets:   assets.filter(a => a.status === 'available').length,
    assignedAssets:    assets.filter(a => a.status === 'assigned').length,
    totalLicenses:     licenses.length,
    monthlyLicenses:   licenses.filter(l => l.billing_cycle === 'monthly').length,
    annualLicenseCost,
    upcomingRenewals,
    recentActivity: activity,
  }
}
