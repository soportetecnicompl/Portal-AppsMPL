import { getSupabase } from '@/lib/supabase/server'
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
  const { data: licenses } = await sb.from('licenses').select('*').order('name')
  const { data: counts } = await sb
    .from('license_assignments')
    .select('license_id')

  const countMap: Record<string, number> = {}
  counts?.forEach(r => { countMap[r.license_id] = (countMap[r.license_id] ?? 0) + 1 })

  return (licenses ?? []).map(l => ({ ...l, assigned_count: countMap[l.id] ?? 0 }))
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

  const [empRes, astRes, licRes, assignRes, actRes] = await Promise.all([
    sb.from('employees').select('status'),
    sb.from('assets').select('status'),
    sb.from('licenses').select('*'),
    sb.from('license_assignments').select('license_id'),
    sb.from('activity_log').select('*, employee:employees(id,first_name,last_name)').order('created_at', { ascending: false }).limit(10),
  ])

  const employees = empRes.data ?? []
  const assets = astRes.data ?? []
  const licenses = (licRes.data ?? []) as License[]
  const assignments = assignRes.data ?? []
  const activity = actRes.data ?? []

  const countMap: Record<string, number> = {}
  assignments.forEach(r => { countMap[r.license_id] = (countMap[r.license_id] ?? 0) + 1 })

  const now = new Date()
  const upcomingRenewals = licenses
    .filter(l => l.renewal_date)
    .map(l => {
      const d = new Date(l.renewal_date + '-01')
      const daysUntil = Math.ceil((d.getTime() - now.getTime()) / 86400000)
      return { ...l, assigned_count: countMap[l.id] ?? 0, daysUntil }
    })
    .filter(l => l.daysUntil >= 0 && l.daysUntil <= 90)
    .sort((a, b) => a.daysUntil - b.daysUntil)

  const annualLicenseCost = licenses.reduce(
    (s, l) => s + licAnnualCost(l) * l.total_units, 0
  )

  return {
    activeEmployees: employees.filter(e => e.status === 'active').length,
    inactiveEmployees: employees.filter(e => e.status === 'inactive').length,
    availableAssets: assets.filter(a => a.status === 'available').length,
    assignedAssets: assets.filter(a => a.status === 'assigned').length,
    totalLicenses: licenses.length,
    monthlyLicenses: licenses.filter(l => l.billing_cycle === 'monthly').length,
    annualLicenseCost,
    upcomingRenewals,
    recentActivity: activity,
  }
}
