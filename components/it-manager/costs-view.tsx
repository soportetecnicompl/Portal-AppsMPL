'use client'
import { useState, useMemo } from 'react'
import type { License, Employee } from '@/lib/it-manager/types'
import { licAnnualCost } from '@/lib/it-manager/types'

interface Assignment {
  license_id: string
  employee_id: string
  assigned_date: string
  employee?: Pick<Employee, 'id' | 'first_name' | 'last_name' | 'email' | 'sede' | 'dept'>
}

interface Props {
  licenses: License[]
  assignments: Assignment[]
}

type GroupBy = 'company' | 'sede' | 'dept' | 'license'

function fmt(n: number) {
  return n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function StatCard({ label, value, sub, color = 'blue' }: { label: string; value: string; sub?: string; color?: string }) {
  const colors: Record<string, string> = {
    blue: 'from-blue-500 to-blue-600',
    purple: 'from-purple-500 to-purple-600',
    green: 'from-green-500 to-green-600',
    amber: 'from-amber-400 to-amber-500',
  }
  return (
    <div className={`bg-gradient-to-br ${colors[color]} rounded-xl p-4 text-white shadow-sm`}>
      <p className="text-xs font-semibold uppercase tracking-wide opacity-80">{label}</p>
      <p className="text-2xl font-bold mt-1">{value}</p>
      {sub && <p className="text-xs opacity-75 mt-0.5">{sub}</p>}
    </div>
  )
}

export function CostsView({ licenses, assignments }: Props) {
  const [groupBy, setGroupBy] = useState<GroupBy>('company')

  // Build a license map
  const licMap = useMemo(() => {
    const m: Record<string, License> = {}
    licenses.forEach(l => { m[l.id] = l })
    return m
  }, [licenses])

  // Cost per assignment (annual per user)
  function costPerAssignment(licId: string) {
    const lic = licMap[licId]
    if (!lic) return 0
    return licAnnualCost(lic) // cost per seat annually
  }

  // Total stats
  const totalAnnual = useMemo(() =>
    licenses.reduce((s, l) => s + licAnnualCost(l) * l.total_units, 0),
    [licenses]
  )

  const totalAssigned = useMemo(() =>
    assignments.reduce((s, a) => s + costPerAssignment(a.license_id), 0),
    [assignments, licMap]
  )

  const unassigned = totalAnnual - totalAssigned

  // Group the data
  const groups = useMemo(() => {
    if (groupBy === 'license') {
      // Group by license
      const m: Record<string, { name: string; count: number; annualCost: number }> = {}
      assignments.forEach(a => {
        const lic = licMap[a.license_id]
        if (!lic) return
        if (!m[lic.id]) m[lic.id] = { name: lic.name, count: 0, annualCost: 0 }
        m[lic.id].count++
        m[lic.id].annualCost += licAnnualCost(lic)
      })
      return Object.values(m).sort((a, b) => b.annualCost - a.annualCost)
    }

    if (groupBy === 'company') {
      const m: Record<string, { name: string; count: number; annualCost: number }> = {}
      licenses.forEach(l => {
        const key = l.company || 'Sin empresa'
        if (!m[key]) m[key] = { name: key, count: 0, annualCost: 0 }
      })
      assignments.forEach(a => {
        const lic = licMap[a.license_id]
        if (!lic) return
        const key = lic.company || 'Sin empresa'
        if (!m[key]) m[key] = { name: key, count: 0, annualCost: 0 }
        m[key].count++
        m[key].annualCost += licAnnualCost(lic)
      })
      return Object.values(m).sort((a, b) => b.annualCost - a.annualCost)
    }

    if (groupBy === 'sede') {
      const m: Record<string, { name: string; count: number; annualCost: number }> = {}
      assignments.forEach(a => {
        const key = a.employee?.sede || 'Sin sede'
        if (!m[key]) m[key] = { name: key, count: 0, annualCost: 0 }
        m[key].count++
        m[key].annualCost += costPerAssignment(a.license_id)
      })
      return Object.values(m).sort((a, b) => b.annualCost - a.annualCost)
    }

    // dept
    const m: Record<string, { name: string; count: number; annualCost: number }> = {}
    assignments.forEach(a => {
      const key = a.employee?.dept || 'Sin departamento'
      if (!m[key]) m[key] = { name: key, count: 0, annualCost: 0 }
      m[key].count++
      m[key].annualCost += costPerAssignment(a.license_id)
    })
    return Object.values(m).sort((a, b) => b.annualCost - a.annualCost)
  }, [groupBy, licenses, assignments, licMap])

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
    [licenses, assignments, licMap]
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
        <StatCard label="Gasto Anual Total" value={`$${fmt(totalAnnual)}`} sub="todas las licencias" color="blue" />
        <StatCard label="Gasto Asignado" value={`$${fmt(totalAssigned)}`} sub={`${assignments.length} seats activos`} color="green" />
        <StatCard label="Sin Asignar" value={`$${fmt(unassigned)}`} sub="capacidad sin usar" color="amber" />
        <StatCard label="Mensual Estimado" value={`$${fmt(totalAnnual / 12)}`} sub="promedio mensual" color="purple" />
      </div>

      {/* License breakdown table */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3 border-b border-gray-100 bg-gray-50 flex items-center justify-between">
          <h2 className="text-sm font-bold text-[#1a2035]">Desglose por Licencia</h2>
          <span className="text-xs text-[#6b7a99]">{licenses.length} servicios</span>
        </div>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-gray-100">
              {['Servicio', 'Empresa', 'Ciclo', 'Costo/seat', 'Asignados', 'Sin usar', 'Gasto total', 'Gasto activo'].map(h => (
                <th key={h} className="px-4 py-2 text-left text-xs font-semibold uppercase tracking-wide text-[#6b7a99]">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {licenseBreakdown.map(l => (
              <tr key={l.id} className="border-t border-gray-100 hover:bg-blue-50/30">
                <td className="px-4 py-2.5 font-semibold text-[#1a2035]">{l.name}</td>
                <td className="px-4 py-2.5">
                  <span className="inline-flex px-2 py-0.5 rounded text-xs font-semibold bg-blue-50 text-blue-700">{l.company}</span>
                </td>
                <td className="px-4 py-2.5">
                  <span className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold ${l.billing_cycle === 'monthly' ? 'bg-amber-50 text-amber-700' : 'bg-gray-100 text-gray-700'}`}>
                    {l.billing_cycle === 'monthly' ? 'Mensual' : 'Anual'}
                  </span>
                </td>
                <td className="px-4 py-2.5 font-mono text-xs font-semibold text-blue-600">${l.cost_per_unit}</td>
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <div className="w-16 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${l.assigned / l.total_units > 0.9 ? 'bg-red-500' : l.assigned / l.total_units > 0.7 ? 'bg-amber-400' : 'bg-blue-500'}`}
                        style={{ width: `${l.total_units > 0 ? (l.assigned / l.total_units) * 100 : 0}%` }}
                      />
                    </div>
                    <span className="text-xs text-[#6b7a99]">{l.assigned}/{l.total_units}</span>
                  </div>
                </td>
                <td className="px-4 py-2.5">
                  {l.unused > 0 ? (
                    <span className="text-xs text-amber-600 font-semibold">{l.unused} libre{l.unused > 1 ? 's' : ''}</span>
                  ) : (
                    <span className="text-xs text-green-600">—</span>
                  )}
                </td>
                <td className="px-4 py-2.5 font-mono text-xs font-semibold text-blue-600">${fmt(l.totalCost)}</td>
                <td className="px-4 py-2.5 font-mono text-xs font-semibold text-green-600">${fmt(l.usedCost)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-gray-200 bg-gray-50">
            <tr>
              <td className="px-4 py-2.5 font-bold text-[#1a2035] text-xs" colSpan={6}>TOTAL ANUAL</td>
              <td className="px-4 py-2.5 font-bold font-mono text-blue-600 text-xs">${fmt(totalAnnual)}</td>
              <td className="px-4 py-2.5 font-bold font-mono text-green-600 text-xs">${fmt(totalAssigned)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Grouping analysis */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3 border-b border-gray-100 bg-gray-50 flex items-center gap-3 flex-wrap">
          <h2 className="text-sm font-bold text-[#1a2035]">Análisis de Gasto</h2>
          <div className="flex gap-1 ml-auto">
            {TABS.map(t => (
              <button
                key={t.key}
                onClick={() => setGroupBy(t.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${groupBy === t.key ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <div className="p-5 space-y-2.5">
          {groups.map((g, i) => (
            <div key={g.name} className="flex items-center gap-3">
              <div className="w-5 text-right text-xs text-[#6b7a99] flex-shrink-0">{i + 1}</div>
              <div className="w-40 text-sm font-medium text-[#1a2035] truncate flex-shrink-0">{g.name}</div>
              <div className="flex-1 h-5 bg-gray-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-blue-500 to-blue-400 rounded-full transition-all"
                  style={{ width: `${(g.annualCost / maxGroupCost) * 100}%` }}
                />
              </div>
              <div className="w-32 text-right text-xs font-semibold text-blue-600 font-mono flex-shrink-0">
                ${fmt(g.annualCost)}
              </div>
              <div className="w-20 text-right text-xs text-[#6b7a99] flex-shrink-0">
                {g.count} seat{g.count !== 1 ? 's' : ''}
              </div>
            </div>
          ))}
          {groups.length === 0 && (
            <p className="text-center text-[#6b7a99] text-sm py-6">Sin datos para mostrar</p>
          )}
        </div>
      </div>
    </div>
  )
}
