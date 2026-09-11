'use client'
import { useState, useMemo, useCallback } from 'react'
import type { License, Employee } from '@/lib/it-manager/types'
import { licAnnualCost } from '@/lib/it-manager/types'
import { nombresDeEmpresa } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'
import { moneda } from '@/lib/formato'

export interface Assignment {
  license_id: string
  employee_id: string
  assigned_date: string
  employee?: Pick<Employee, 'id' | 'first_name' | 'last_name' | 'email' | 'sede' | 'dept'>
}

interface Props {
  licenses: License[]
  assignments: Assignment[]
  empresas: Empresa[]
}

type GroupBy = 'company' | 'sede' | 'dept' | 'license'

function StatCard({ label, value, sub, color = 'blue' }: { label: string; value: string; sub?: string; color?: string }) {
  const colors: Record<string, string> = {
    blue: 'from-brand to-brand-hover',
    purple: 'from-info-100 to-info-150',
    green: 'from-success-100 to-success-150',
    amber: 'from-warning-100 to-warning-150',
  }
  return (
    <div className={`bg-gradient-to-br ${colors[color]} rounded-md p-4 text-ink-0 shadow-2`}>
      <p className="text-xs font-semibold uppercase tracking-wide opacity-80">{label}</p>
      <p className="text-2xl font-bold mt-1">{value}</p>
      {sub && <p className="text-xs opacity-75 mt-0.5">{sub}</p>}
    </div>
  )
}

export function CostsView({ licenses, assignments, empresas }: Props) {
  const [groupBy, setGroupBy] = useState<GroupBy>('company')
  const nombresEmpresa = useMemo(() => nombresDeEmpresa(empresas), [empresas])

  // Build a license map
  const licMap = useMemo(() => {
    const m: Record<string, License> = {}
    licenses.forEach(l => { m[l.id] = l })
    return m
  }, [licenses])

  // Cost per assignment (annual per user).
  //
  // Memoizada porque los `useMemo` de abajo la usan: sin esto su identidad cambiaba en cada
  // render, así que las deps tenían que listar `licMap` en su lugar y la regla exhaustive-deps
  // reclamaba con razón. `licMap` ya está memoizado, así que esto no cambia ningún resultado.
  const costPerAssignment = useCallback((licId: string) => {
    const lic = licMap[licId]
    if (!lic) return 0
    return licAnnualCost(lic) // cost per seat annually
  }, [licMap])

  // Total stats
  const totalAnnual = useMemo(() =>
    licenses.reduce((s, l) => s + licAnnualCost(l) * l.total_units, 0),
    [licenses]
  )

  const totalAssigned = useMemo(() =>
    assignments.reduce((s, a) => s + costPerAssignment(a.license_id), 0),
    [assignments, costPerAssignment]
  )

  const unassigned = totalAnnual - totalAssigned

  // Si `licenses` (ya acotada por el cliente con ámbito) trae más de una empresa, estamos en el
  // consolidado. Se deriva de los datos y no de `empresas` (esa lista es TODO lo que el usuario
  // puede elegir, no lo que está viendo ahora) — con una sola empresa esto da `false` siempre,
  // igual que el selector no aparece con una sola empresa (§7 del diseño).
  const consolidado = useMemo(() => new Set(licenses.map(l => l.empresa_id)).size > 1, [licenses])

  const nombreDeEmpresa = useCallback(
    (empresaId: string | null | undefined) => nombresEmpresa.get(empresaId ?? '') ?? 'Sin empresa',
    [nombresEmpresa],
  )

  // Group the data
  //
  // En consolidado, agrupar por sede/departamento/licencia con el nombre suelto como clave
  // mezclaría filas de empresas distintas bajo una sola barra —dos empresas con una sede
  // "Tegucigalpa" sumarían su gasto en un solo renglón sin decir de quién es—, que es el mismo
  // agregado-sin-filtrar del §4 grupo 6 aunque las dos empresas sean visibles para quien mira.
  // Por eso la clave lleva la empresa y el nombre la muestra, siguiendo el mismo criterio que
  // licenses-view/renewals-view/dashboard-view: en consolidado, cada renglón dice de qué empresa es.
  const groups = useMemo(() => {
    if (groupBy === 'license') {
      // Group by license
      const m: Record<string, { name: string; count: number; annualCost: number }> = {}
      assignments.forEach(a => {
        const lic = licMap[a.license_id]
        if (!lic) return
        const nombre = consolidado ? `${lic.name} · ${nombreDeEmpresa(lic.empresa_id)}` : lic.name
        if (!m[lic.id]) m[lic.id] = { name: nombre, count: 0, annualCost: 0 }
        m[lic.id].count++
        m[lic.id].annualCost += licAnnualCost(lic)
      })
      return Object.values(m).sort((a, b) => b.annualCost - a.annualCost)
    }

    if (groupBy === 'company') {
      const m: Record<string, { name: string; count: number; annualCost: number }> = {}
      licenses.forEach(l => {
        const key = nombreDeEmpresa(l.empresa_id)
        if (!m[key]) m[key] = { name: key, count: 0, annualCost: 0 }
      })
      assignments.forEach(a => {
        const lic = licMap[a.license_id]
        if (!lic) return
        const key = nombreDeEmpresa(lic.empresa_id)
        if (!m[key]) m[key] = { name: key, count: 0, annualCost: 0 }
        m[key].count++
        m[key].annualCost += licAnnualCost(lic)
      })
      return Object.values(m).sort((a, b) => b.annualCost - a.annualCost)
    }

    if (groupBy === 'sede') {
      const m: Record<string, { name: string; count: number; annualCost: number }> = {}
      assignments.forEach(a => {
        const lic = licMap[a.license_id]
        const sede = a.employee?.sede || 'Sin sede'
        const key = consolidado ? `${lic?.empresa_id ?? ''}::${sede}` : sede
        const nombre = consolidado ? `${sede} · ${nombreDeEmpresa(lic?.empresa_id)}` : sede
        if (!m[key]) m[key] = { name: nombre, count: 0, annualCost: 0 }
        m[key].count++
        m[key].annualCost += costPerAssignment(a.license_id)
      })
      return Object.values(m).sort((a, b) => b.annualCost - a.annualCost)
    }

    // dept
    const m: Record<string, { name: string; count: number; annualCost: number }> = {}
    assignments.forEach(a => {
      const lic = licMap[a.license_id]
      const dept = a.employee?.dept || 'Sin departamento'
      const key = consolidado ? `${lic?.empresa_id ?? ''}::${dept}` : dept
      const nombre = consolidado ? `${dept} · ${nombreDeEmpresa(lic?.empresa_id)}` : dept
      if (!m[key]) m[key] = { name: nombre, count: 0, annualCost: 0 }
      m[key].count++
      m[key].annualCost += costPerAssignment(a.license_id)
    })
    return Object.values(m).sort((a, b) => b.annualCost - a.annualCost)
  }, [groupBy, licenses, assignments, licMap, costPerAssignment, consolidado, nombreDeEmpresa])

  const maxGroupCost = groups[0]?.annualCost ?? 1

  // Per-license breakdown
  const licenseBreakdown = useMemo(() =>
    licenses.map(l => {
      const assigned = assignments.filter(a => a.license_id === l.id).length
      const usedCost = licAnnualCost(l) * assigned
      const totalCost = licAnnualCost(l) * l.total_units
      const unused = l.total_units - assigned
      return { ...l, assigned, usedCost, totalCost, unused }
    }).sort((a, b) => b.totalCost - a.totalCost),
    // Sin `licMap`: este memo no lo usa, calcula el costo desde cada licencia. Listarlo lo hacía
    // recalcular de más, no de menos, así que sacarlo no cambia ningún resultado.
    [licenses, assignments]
  )

  const TABS: { key: GroupBy; label: string }[] = [
    { key: 'company', label: 'Por Empresa' },
    { key: 'sede', label: 'Por Sede' },
    { key: 'dept', label: 'Por Departamento' },
    { key: 'license', label: 'Por Servicio' },
  ]

  return (
    <div className="space-y-6">
      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <StatCard label="Gasto Anual Total" value={`${moneda(totalAnnual, { decimales: 2 })}`} sub="todas las licencias" color="blue" />
        <StatCard label="Gasto Asignado" value={`${moneda(totalAssigned, { decimales: 2 })}`} sub={`${assignments.length} seats activos`} color="green" />
        <StatCard label="Sin Asignar" value={`${moneda(unassigned, { decimales: 2 })}`} sub="capacidad sin usar" color="amber" />
        <StatCard label="Mensual Estimado" value={`${moneda(totalAnnual / 12, { decimales: 2 })}`} sub="promedio mensual" color="purple" />
      </div>

      {/* License breakdown table */}
      <div className="bg-ink-0 rounded-md border border-brand-10 shadow-2 overflow-hidden">
        <div className="px-5 py-3 border-b border-brand-10 bg-page flex items-center justify-between">
          <h2 className="text-sm font-bold text-brand-100">Desglose por Licencia</h2>
          <span className="text-xs text-ink-60">{licenses.length} servicios</span>
        </div>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-brand-10">
              {['Servicio', 'Empresa', 'Ciclo', 'Costo/seat', 'Asignados', 'Sin usar', 'Gasto total', 'Gasto activo'].map(h => (
                <th key={h} className="px-4 py-2 text-left text-xs font-semibold uppercase tracking-wide text-ink-60">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {licenseBreakdown.map(l => (
              <tr key={l.id} className="border-t border-brand-10 hover:bg-brand-10/30">
                <td className="px-4 py-2.5 font-semibold text-brand-100">{l.name}</td>
                <td className="px-4 py-2.5">
                  <span className="inline-flex px-2 py-0.5 rounded text-xs font-semibold bg-brand-10 text-brand">{nombreDeEmpresa(l.empresa_id)}</span>
                </td>
                <td className="px-4 py-2.5">
                  <span className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold ${l.billing_cycle === 'monthly' ? 'bg-warning-10 text-warning-150' : 'bg-ink-10 text-ink-100'}`}>
                    {l.billing_cycle === 'monthly' ? 'Mensual' : 'Anual'}
                  </span>
                </td>
                <td className="px-4 py-2.5 font-mono text-xs font-semibold text-brand">{moneda(l.cost_per_unit, { decimales: 2 })}</td>
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <div className="w-16 h-1.5 bg-ink-10 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${l.assigned / l.total_units > 0.9 ? 'bg-error-100' : l.assigned / l.total_units > 0.7 ? 'bg-warning-100' : 'bg-brand'}`}
                        style={{ width: `${l.total_units > 0 ? (l.assigned / l.total_units) * 100 : 0}%` }}
                      />
                    </div>
                    <span className="text-xs text-ink-60">{l.assigned}/{l.total_units}</span>
                  </div>
                </td>
                <td className="px-4 py-2.5">
                  {l.unused > 0 ? (
                    <span className="text-xs text-warning-150 font-semibold">{l.unused} libre{l.unused > 1 ? 's' : ''}</span>
                  ) : (
                    <span className="text-xs text-success-150">—</span>
                  )}
                </td>
                <td className="px-4 py-2.5 font-mono text-xs font-semibold text-brand">{moneda(l.totalCost, { decimales: 2 })}</td>
                <td className="px-4 py-2.5 font-mono text-xs font-semibold text-success-150">{moneda(l.usedCost, { decimales: 2 })}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-brand-10 bg-page">
            <tr>
              <td className="px-4 py-2.5 font-bold text-brand-100 text-xs" colSpan={6}>TOTAL ANUAL</td>
              <td className="px-4 py-2.5 font-bold font-mono text-brand text-xs">{moneda(totalAnnual, { decimales: 2 })}</td>
              <td className="px-4 py-2.5 font-bold font-mono text-success-150 text-xs">{moneda(totalAssigned, { decimales: 2 })}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Grouping analysis */}
      <div className="bg-ink-0 rounded-md border border-brand-10 shadow-2 overflow-hidden">
        <div className="px-5 py-3 border-b border-brand-10 bg-page flex items-center gap-3 flex-wrap">
          <h2 className="text-sm font-bold text-brand-100">Análisis de Gasto</h2>
          <div className="flex gap-1 ml-auto">
            {TABS.map(t => (
              <button
                key={t.key}
                onClick={() => setGroupBy(t.key)}
                className={`px-3 py-1.5 rounded-sm text-xs font-semibold transition-colors ${groupBy === t.key ? 'bg-brand-hover text-ink-0' : 'bg-ink-10 text-ink-60 hover:bg-brand-10'}`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <div className="p-5 space-y-2.5">
          {groups.map((g, i) => (
            <div key={g.name} className="flex items-center gap-3">
              <div className="w-5 text-right text-xs text-ink-60 flex-shrink-0">{i + 1}</div>
              <div className="w-40 text-sm font-medium text-brand-100 truncate flex-shrink-0" title={g.name}>{g.name}</div>
              <div className="flex-1 h-5 bg-ink-10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-brand to-brand-60 rounded-full transition-all"
                  style={{ width: `${(g.annualCost / maxGroupCost) * 100}%` }}
                />
              </div>
              <div className="w-32 text-right text-xs font-semibold text-brand font-mono flex-shrink-0">
                {moneda(g.annualCost, { decimales: 2 })}
              </div>
              <div className="w-20 text-right text-xs text-ink-60 flex-shrink-0">
                {g.count} seat{g.count !== 1 ? 's' : ''}
              </div>
            </div>
          ))}
          {groups.length === 0 && (
            <p className="text-center text-ink-60 text-sm py-6">Sin datos para mostrar</p>
          )}
        </div>
      </div>
    </div>
  )
}
