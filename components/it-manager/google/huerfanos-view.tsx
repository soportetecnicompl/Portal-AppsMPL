'use client'
import { useTransition, useState } from 'react'
import type { Cruce } from '@/lib/google/cruce'
import { suspenderGoogle } from '@/lib/it-manager/google-actions'

export interface BloqueEmpresa {
  empresaId: string
  empresa: string
  dominio: string
  cruce?: Cruce
  error?: string
}

export function HuerfanosView({ bloques, sinTenants }: { bloques: BloqueEmpresa[]; sinTenants: boolean }) {
  if (sinTenants) {
    return (
      <div className="p-6">
        <h1 className="text-lg font-semibold">Google Workspace</h1>
        <p className="mt-2 text-sm text-ink-60">
          Ninguna de tus empresas tiene Google Workspace conectado todavía. Cargá su tenant en
          <code className="mx-1">google_tenants</code> para habilitar este panel.
        </p>
      </div>
    )
  }

  return (
    <div className="p-6 space-y-8">
      <h1 className="text-lg font-semibold">Google Workspace</h1>
      {bloques.map(b => <BloqueDeEmpresa key={b.empresaId} bloque={b} />)}
    </div>
  )
}

function BloqueDeEmpresa({ bloque }: { bloque: BloqueEmpresa }) {
  const [pendiente, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  if (bloque.error) {
    return (
      <section>
        <h2 className="font-medium">{bloque.empresa} <span className="text-ink-60">({bloque.dominio})</span></h2>
        <p className="mt-2 text-sm text-amber-700">No se pudo consultar Google: {bloque.error}</p>
      </section>
    )
  }

  const c = bloque.cruce!

  return (
    <section className="space-y-4">
      <h2 className="font-medium">{bloque.empresa} <span className="text-ink-60">({bloque.dominio})</span></h2>

      {/* Primero la lista que justifica el panel: accesos vivos de gente que ya se fue. */}
      <Lista titulo={`Cuentas activas de personas que ya salieron (${c.activasDeSalidos.length})`} vacia="Ninguna. Todo en orden.">
        {c.activasDeSalidos.map(x => (
          <li key={x.correo} className="flex items-center justify-between py-1.5">
            <span>{x.correo} <span className="text-ink-60">— {x.nombre}</span></span>
            <button
              type="button"
              disabled={pendiente}
              onClick={() => startTransition(async () => {
                // Sin formulario por fila: el panel existe para actuar rápido sobre una lista, y su
                // premisa ES el motivo — todas las filas están acá porque el empleado ya no está
                // activo en el portal y su cuenta sigue viva.
                const res = await suspenderGoogle({
                  employeeId: x.empleadoId,
                  nota: 'Suspendida desde el panel de cuentas huérfanas: el empleado ya no está activo en el portal',
                  cerrarSesiones: true,
                })
                if (res.error) setError(res.error)
              })}
              className="border border-red-200 text-red-700 text-xs px-2 py-1 rounded-sm disabled:opacity-40"
            >
              Suspender
            </button>
          </li>
        ))}
      </Lista>

      <Lista titulo={`Cuentas sin empleado (${c.sinEmpleado.length})`} vacia="Ninguna.">
        {c.sinEmpleado.map(x => (
          <li key={x.correo} className="py-1.5">{x.correo}</li>
        ))}
      </Lista>

      <Lista titulo={`Empleados activos sin cuenta (${c.sinCuenta.length})`} vacia="Ninguno.">
        {c.sinCuenta.map(e => (
          <li key={e.id} className="py-1.5">
            {e.first_name} {e.last_name} <span className="text-ink-60">— {e.email}</span>
          </li>
        ))}
      </Lista>

      {error && <p className="text-sm text-red-700">{error}</p>}
    </section>
  )
}

function Lista({ titulo, vacia, children }: { titulo: string; vacia: string; children: React.ReactNode[] }) {
  return (
    <div>
      <h3 className="text-sm font-medium text-ink-80">{titulo}</h3>
      {children.length === 0
        ? <p className="mt-1 text-sm text-ink-60">{vacia}</p>
        : <ul className="mt-1 divide-y divide-brand-10 text-sm">{children}</ul>}
    </div>
  )
}
