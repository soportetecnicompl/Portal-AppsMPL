'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireITManagerPerms } from './guard'
import { notifyITManagerChange } from './realtime'
import type { Employee, Asset, License, ActivityType } from './types'

const PATH = '/portales/it-manager'
const revalidate = async () => {
  revalidatePath(PATH, 'layout')
  await notifyITManagerChange()
}

// ─── Activity Log ───────────────────────────────────────────
async function logActivity(
  type: ActivityType,
  description: string,
  employeeId?: string,
  assetId?: string,
  licenseId?: string,
) {
  const sb = getSupabase()
  await sb.from('activity_log').insert({
    type,
    description,
    employee_id: employeeId ?? null,
    asset_id:   assetId   ?? null,
    license_id: licenseId ?? null,
  })
}

// ─── Employees ──────────────────────────────────────────────
export async function createEmployee(data: Omit<Employee, 'id' | 'created_at' | 'updated_at'>) {
  const { perms } = await requireITManagerPerms()
  if (!perms.canCreate) return { error: 'No autorizado' }
  const sb = getSupabase()
  const { data: emp, error } = await sb.from('employees').insert(data).select().single()
  if (error) return { error: error.message }
  await logActivity('onboarding', `Nuevo usuario: ${data.first_name} ${data.last_name}`, emp.id)
  await revalidate()
  return { data: emp }
}

export async function updateEmployee(id: string, data: Partial<Employee>) {
  const { perms } = await requireITManagerPerms()
  if (!perms.canEdit) return { error: 'No autorizado' }
  const sb = getSupabase()
  const { error } = await sb.from('employees').update(data).eq('id', id)
  if (error) return { error: error.message }
  await revalidate()
  return { success: true }
}

export async function deleteEmployee(id: string) {
  const { perms } = await requireITManagerPerms()
  if (!perms.canDelete) return { error: 'No autorizado' }
  const sb = getSupabase()
  const { error } = await sb.from('employees').delete().eq('id', id)
  if (error) return { error: error.message }
  await revalidate()
  return { success: true }
}

// ─── Assets ─────────────────────────────────────────────────
export async function createAsset(data: Omit<Asset, 'id' | 'created_at' | 'updated_at' | 'employee'>) {
  const { perms } = await requireITManagerPerms()
  if (!perms.canCreate) return { error: 'No autorizado' }
  const sb = getSupabase()
  const { error } = await sb.from('assets').insert(data)
  if (error) return { error: error.message }
  await revalidate()
  return { success: true }
}

export async function updateAsset(id: string, data: Partial<Omit<Asset, 'employee'>>) {
  const { perms } = await requireITManagerPerms()
  if (!perms.canEdit) return { error: 'No autorizado' }
  const sb = getSupabase()
  const { error } = await sb.from('assets').update(data).eq('id', id)
  if (error) return { error: error.message }
  await revalidate()
  return { success: true }
}

export async function deleteAsset(id: string) {
  const { perms } = await requireITManagerPerms()
  if (!perms.canDelete) return { error: 'No autorizado' }
  const sb = getSupabase()
  const { error } = await sb.from('assets').delete().eq('id', id)
  if (error) return { error: error.message }
  await revalidate()
  return { success: true }
}

export async function assignAsset(assetId: string, employeeId: string | null) {
  const { perms } = await requireITManagerPerms()
  if (!perms.canEdit) return { error: 'No autorizado' }
  const sb = getSupabase()
  const { data: asset } = await sb.from('assets').select('brand,model,assigned_to_id').eq('id', assetId).single()

  const update = employeeId
    ? { status: 'assigned', assigned_to_id: employeeId, assigned_date: new Date().toISOString().slice(0, 10) }
    : { status: 'available', assigned_to_id: null, assigned_date: null }

  const { error } = await sb.from('assets').update(update).eq('id', assetId)
  if (error) return { error: error.message }

  const label = asset ? `${asset.brand} ${asset.model}` : 'Equipo'

  if (employeeId) {
    const { data: emp } = await sb.from('employees').select('first_name,last_name').eq('id', employeeId).single()
    if (emp) await logActivity('asset_assign', `${label} asignado a ${emp.first_name} ${emp.last_name}`, employeeId, assetId)
  } else if (asset?.assigned_to_id) {
    const { data: prev } = await sb.from('employees').select('first_name,last_name').eq('id', asset.assigned_to_id).single()
    const desc = prev ? `${label} devuelto por ${prev.first_name} ${prev.last_name}` : `${label} liberado al inventario`
    await logActivity('asset_return', desc, asset.assigned_to_id, assetId)
  }
  await revalidate()
  return { success: true }
}

// ─── Licenses ───────────────────────────────────────────────
export async function createLicense(data: Omit<License, 'id' | 'created_at' | 'updated_at' | 'assigned_count'>) {
  const { perms } = await requireITManagerPerms()
  if (!perms.canCreate) return { error: 'No autorizado' }
  const sb = getSupabase()
  const { error } = await sb.from('licenses').insert(data)
  if (error) return { error: error.message }
  await revalidate()
  return { success: true }
}

export async function updateLicense(id: string, data: Partial<License>) {
  const { perms } = await requireITManagerPerms()
  if (!perms.canEdit) return { error: 'No autorizado' }
  const sb = getSupabase()
  const { error } = await sb.from('licenses').update(data).eq('id', id)
  if (error) return { error: error.message }
  await revalidate()
  return { success: true }
}

export async function deleteLicense(id: string) {
  const { perms } = await requireITManagerPerms()
  if (!perms.canDelete) return { error: 'No autorizado' }
  const sb = getSupabase()
  const { error } = await sb.from('licenses').delete().eq('id', id)
  if (error) return { error: error.message }
  await revalidate()
  return { success: true }
}

// ─── License Assignments ────────────────────────────────────
export async function assignLicense(licenseId: string, employeeId: string) {
  const { perms } = await requireITManagerPerms()
  if (!perms.canEdit) return { error: 'No autorizado' }
  const sb = getSupabase()
  const { error } = await sb.from('license_assignments').insert({
    license_id: licenseId,
    employee_id: employeeId,
    assigned_date: new Date().toISOString().slice(0, 10),
  })
  if (error) return { error: error.message }

  const [{ data: emp }, { data: lic }] = await Promise.all([
    sb.from('employees').select('first_name,last_name').eq('id', employeeId).single(),
    sb.from('licenses').select('name').eq('id', licenseId).single(),
  ])
  if (emp && lic) await logActivity('license_assign', `Licencia ${lic.name} asignada a ${emp.first_name} ${emp.last_name}`, employeeId, undefined, licenseId)

  await revalidate()
  return { success: true }
}

export async function revokeLicense(licenseId: string, employeeId: string) {
  const { perms } = await requireITManagerPerms()
  if (!perms.canEdit) return { error: 'No autorizado' }
  const sb = getSupabase()

  const [{ data: emp }, { data: lic }] = await Promise.all([
    sb.from('employees').select('first_name,last_name').eq('id', employeeId).single(),
    sb.from('licenses').select('name').eq('id', licenseId).single(),
  ])

  const { error } = await sb
    .from('license_assignments')
    .delete()
    .eq('license_id', licenseId)
    .eq('employee_id', employeeId)
  if (error) return { error: error.message }

  if (emp && lic) await logActivity('license_revoke', `Licencia ${lic.name} revocada de ${emp.first_name} ${emp.last_name}`, employeeId, undefined, licenseId)

  await revalidate()
  return { success: true }
}

// ─── Onboarding ─────────────────────────────────────────────
export async function confirmOnboarding(employeeId: string, assetIds: string[], licenseIds: string[]) {
  const { perms } = await requireITManagerPerms()
  if (!perms.canEdit) return { error: 'No autorizado' }
  const sb = getSupabase()
  const { data: emp } = await sb.from('employees').select('first_name,last_name').eq('id', employeeId).single()
  if (!emp) return { error: 'Empleado no encontrado' }

  if (assetIds.length) {
    const { error } = await sb.from('assets').update({
      status: 'assigned',
      assigned_to_id: employeeId,
      assigned_date: new Date().toISOString().slice(0, 10),
    }).in('id', assetIds)
    if (error) return { error: error.message }

    for (const assetId of assetIds) {
      const { data: a } = await sb.from('assets').select('brand,model').eq('id', assetId).single()
      if (a) await logActivity('asset_assign', `${a.brand} ${a.model} asignado a ${emp.first_name} ${emp.last_name}`, employeeId, assetId)
    }
  }

  if (licenseIds.length) {
    const rows = licenseIds.map(lid => ({
      license_id: lid, employee_id: employeeId,
      assigned_date: new Date().toISOString().slice(0, 10),
    }))
    const { error } = await sb.from('license_assignments').insert(rows)
    if (error) return { error: error.message }

    for (const licenseId of licenseIds) {
      const { data: l } = await sb.from('licenses').select('name').eq('id', licenseId).single()
      if (l) await logActivity('license_assign', `Licencia ${l.name} asignada a ${emp.first_name} ${emp.last_name}`, employeeId, undefined, licenseId)
    }
  }

  await logActivity('onboarding', `Onboarding: ${emp.first_name} ${emp.last_name} — ${assetIds.length} equipo(s), ${licenseIds.length} licencia(s)`, employeeId)
  await revalidate()
  return { success: true }
}

// ─── Offboarding ────────────────────────────────────────────
export async function confirmOffboarding(employeeId: string, assetIds: string[], licenseIds: string[]) {
  const { perms } = await requireITManagerPerms()
  if (!perms.canEdit) return { error: 'No autorizado' }
  const sb = getSupabase()
  const { data: emp } = await sb.from('employees').select('first_name,last_name').eq('id', employeeId).single()
  if (!emp) return { error: 'Empleado no encontrado' }

  if (assetIds.length) {
    await sb.from('assets').update({ status: 'available', assigned_to_id: null, assigned_date: null }).in('id', assetIds)
    for (const assetId of assetIds) {
      const { data: a } = await sb.from('assets').select('brand,model').eq('id', assetId).single()
      if (a) await logActivity('asset_return', `${a.brand} ${a.model} devuelto por ${emp.first_name} ${emp.last_name}`, employeeId, assetId)
    }
  }

  if (licenseIds.length) {
    await sb.from('license_assignments').delete().eq('employee_id', employeeId).in('license_id', licenseIds)
    for (const licenseId of licenseIds) {
      const { data: l } = await sb.from('licenses').select('name').eq('id', licenseId).single()
      if (l) await logActivity('license_revoke', `Licencia ${l.name} revocada de ${emp.first_name} ${emp.last_name}`, employeeId, undefined, licenseId)
    }
  }

  await sb.from('employees').update({ status: 'inactive', end_date: new Date().toISOString().slice(0, 10) }).eq('id', employeeId)
  await logActivity('offboarding', `Offboarding: ${emp.first_name} ${emp.last_name} — ${assetIds.length} equipo(s) recuperado(s), ${licenseIds.length} licencia(s) revocada(s)`, employeeId)
  await revalidate()
  return { success: true }
}
