import { getSupabase } from '@/lib/supabase/server'
import { diasHastaRenovacion } from './fechas'
import { licAnnualCost } from './types'
import type { DashboardStats, License } from './types'

export async function getEmployees() {
  const { data } = await getSupabase()
    .from('employees')
    .select('*')
    .order('first_name')
  return data ?? []
}

export async function getAssets() {
  const { data } = await getSupabase()
    .from('assets')
    .select('*, employee:employees(id,first_name,last_name,email)')
    .order('brand')
  return data ?? []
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

export async function getDashboardStats(): Promise<DashboardStats> {
  const sb = getSupabase()

  const [empRes, astRes, licRes, countRes, actRes] = await Promise.all([
    sb.from('employees').select('status'),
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
