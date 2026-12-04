import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { diasHastaRenovacion } from './fechas'
import { licAnnualCost } from './types'
import type { Asset, DashboardStats, License } from './types'

/**
 * Las columnas de `employees` que IT Manager lee: exactamente las de la interfaz `Employee`.
 *
 * Lista EXPLÍCITA y no `*`: `employees` tiene columnas que IT no necesita ni debe ver, como
 * `correo_personal` (a donde RRHH manda las credenciales de quien ingresa). Con `*` cada columna
 * nueva viajaría al navegador del técnico sin que nadie lo decidiera. Agregar una columna que IT sí
 * use es agregarla acá y en `Employee`. `lib/rrhh/esquema.test.ts` verifica que esta lista no
 * incluya lo que las migraciones declaran fuera de IT.
 */
export const COLUMNAS_EMPLEADO_IT =
  'id,first_name,last_name,email,sede,dept,status,start_date,end_date,id_usuario,notes,' +
  'empresa_id,departamento_id,puesto_id,jefe_id,tipo_contrato,estado_laboral,created_at,updated_at'

/**
 * El padrón que este usuario puede ver.
 *
 * Lo que impide que un técnico de IT vea un salario es que el salario no está en `employees` (vive
 * en `rrhh_contratos`; premisa que verifica `lib/rrhh/esquema.test.ts`), y lo que impide que vea el
 * correo personal es la lista de columnas de arriba. Lo que cambia entre usuarios es de qué EMPRESA
 * son las filas.
 */
export async function getEmployees(ambito: Ambito) {
  const db = clienteConAmbito(ambito)
  const { data } = await db.tabla('employees', COLUMNAS_EMPLEADO_IT).order('first_name')
  return data ?? []
}

export async function getAssets(ambito: Ambito) {
  const db = clienteConAmbito(ambito)
  const { data } = await db
    .tabla('assets', '*, employee:employees(id,first_name,last_name,email)')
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

export async function getLicenses(ambito: Ambito) {
  const db = clienteConAmbito(ambito)
  // El conteo lo hace Postgres (vista license_assignment_counts): antes se
  // traía license_assignments completa solo para contar en JS.
  //
  // La vista también va por el cliente con ámbito. Es una VISTA y no una tabla, pero tiene
  // `empresa_id` desde la Task 3 y se filtra igual —por eso está en TABLAS_CON_EMPRESA y el
  // guardián la marca—. Sin filtro devolvía el conteo de las licencias de todo el grupo; que el
  // `countMap` después solo se consulte por las licencias del ámbito no lo arregla: el dato ya
  // salió de la base. El Reporte de Costos (Task 6) se apoya en esta misma función.
  const [{ data: licenses }, { data: counts }] = await Promise.all([
    db.tabla('licenses', '*').order('name'),
    db.tabla('license_assignment_counts', 'license_id, assigned_count'),
  ])

  const countMap = new Map<string, number>((counts ?? []).map(c => [c.license_id, c.assigned_count]))
  return (licenses ?? []).map(l => ({ ...l, assigned_count: countMap.get(l.id) ?? 0 }))
}

export async function getEmpLicenseAssignments(ambito: Ambito, employeeId: string) {
  const db = clienteConAmbito(ambito)
  const { data } = await db
    .tabla('license_assignments', '*, license:licenses(*)')
    .eq('employee_id', employeeId)
  return data ?? []
}

export async function getEmpAssets(ambito: Ambito, employeeId: string) {
  const db = clienteConAmbito(ambito)
  const { data } = await db
    .tabla('assets', '*')
    .eq('assigned_to_id', employeeId)
  return data ?? []
}

export async function getActivityLog(ambito: Ambito, limit = 300) {
  const db = clienteConAmbito(ambito)
  const { data } = await db
    .tabla('activity_log', '*, employee:employees(id,first_name,last_name)')
    .order('created_at', { ascending: false })
    .limit(limit)
  return data ?? []
}

export async function getEmployeeActivity(ambito: Ambito, employeeId: string, limit = 100) {
  const db = clienteConAmbito(ambito)
  const { data } = await db
    .tabla('activity_log', '*, employee:employees(id,first_name,last_name)')
    .eq('employee_id', employeeId)
    .order('created_at', { ascending: false })
    .limit(limit)
  return data ?? []
}

export async function getAssetActivity(ambito: Ambito, assetId: string, limit = 100) {
  const db = clienteConAmbito(ambito)
  const { data } = await db
    .tabla('activity_log', '*, employee:employees(id,first_name,last_name)')
    .eq('asset_id', assetId)
    .order('created_at', { ascending: false })
    .limit(limit)
  return data ?? []
}

export async function getLicenseActivity(ambito: Ambito, licenseId: string, limit = 100) {
  const db = clienteConAmbito(ambito)
  const { data } = await db
    .tabla('activity_log', '*, employee:employees(id,first_name,last_name)')
    .eq('license_id', licenseId)
    .order('created_at', { ascending: false })
    .limit(limit)
  return data ?? []
}

export async function getDashboardStats(ambito: Ambito): Promise<DashboardStats> {
  const db = clienteConAmbito(ambito)

  // `license_assignment_counts` también por el cliente (ver getLicenses, arriba en este archivo).
  const [empRes, astRes, licRes, countRes, actRes] = await Promise.all([
    db.tabla('employees', 'status'),
    db.tabla('assets', 'status'),
    db.tabla('licenses', '*'),
    db.tabla('license_assignment_counts', 'license_id, assigned_count'),
    db.tabla('activity_log', '*, employee:employees(id,first_name,last_name)')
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
