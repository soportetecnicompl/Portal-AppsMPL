'use client'
import { useTransition, useState } from 'react'
import type { Cruce } from '@/lib/google/cruce'
import { suspenderGoogle } from '@/lib/it-manager/google-actions'
import { puedeGoogle } from '@/lib/google/permisos'
import { usePerms } from '../permission-context'
import { CasillaLiberarLicencia } from './formularios'

/**
 * Ahí el motivo siempre es el mismo y no se le pide al operador: todas las filas están en la lista
 * porque el empleado ya no está activo en el portal y su cuenta sigue viva.
 */
const NOTA_HUERFANA =
  'Suspendida desde el panel de cuentas huérfanas: el empleado ya no está activo en el portal'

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
  /** La cuenta que se está por suspender, o `null`. Una a la vez: abrir otra mueve la confirmación. */
  const [confirmando, setConfirmando] = useState<{ correo: string; liberar: boolean } | null>(null)
  const { role } = usePerms()

  // Cosmético: quien decide es `requireAccionGoogle` en el servidor. Esto solo evita ofrecer un
  // control que el servidor rechazaría. La página se abre con `ver` (que el `tecnico` tiene) pero
  // suspender exige `suspender` (sólo el `admin`): sin él la lista se ve y el botón no se pinta.
  const puedeSuspender = puedeGoogle(role, 'suspender')
  const puedeLiberar = puedeGoogle(role, 'quitar_licencia')

  if (bloque.error) {
    return (
      <section>
        <h2 className="font-medium">{bloque.empresa} <span className="text-ink-60">({bloque.dominio})</span></h2>
        <p className="mt-2 text-sm text-warning-150">No se pudo consultar Google: {bloque.error}</p>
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
          <li key={x.correo} className="py-1.5">
            <div className="flex items-center justify-between">
              <span>{x.correo} <span className="text-ink-60">— {x.nombre}</span></span>
              {puedeSuspender && (
                <button
                  type="button"
                  disabled={pendiente}
                  onClick={() => {
                    setError(null)
                    // Marcada solo si el rol puede liberar: sin ese permiso la casilla ni se ofrece.
                    setConfirmando({ correo: x.correo, liberar: puedeLiberar })
                  }}
                  className="border border-error-100/20 text-error-150 text-xs px-2 py-1 rounded-sm disabled:opacity-40"
                >
                  Suspender
                </button>
              )}
            </div>

            {/* Este panel NO reusa `FormularioSuspender`, a propósito: ese formulario existe para
                pedir y exigir un MOTIVO (textarea, botón deshabilitado sin texto), y acá el motivo
                es fijo. Hacerlo servir para los dos casos pedía una bandera que lo apague, o sea
                deformar el componente de la ficha para un caso que no es el suyo. Lo que SÍ es común
                (la casilla de liberar, su permiso y su explicación) vive en `CasillaLiberarLicencia`
                y se comparte, para que las dos pantallas ofrezcan lo mismo con las mismas palabras. */}
            {confirmando?.correo === x.correo && (
              <div className="mt-2 rounded border border-error-100/20 bg-error-10 p-3 space-y-3 text-sm">
                <p>
                  ¿Suspender la cuenta de <strong>{x.correo}</strong>? También se cierran sus
                  sesiones abiertas.
                </p>

                {/* La casilla y su parámetro (`liberarLicencia`) van JUNTOS: lo que se muestra es lo
                    que viaja. Estas cuentas son justo las licencias que se siguen cobrando sin que
                    nadie las use, por eso viene marcada. */}
                <CasillaLiberarLicencia
                  puedeLiberar={puedeLiberar}
                  liberar={confirmando.liberar}
                  onCambiar={liberar => setConfirmando({ ...confirmando, liberar })}
                />

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={pendiente}
                    onClick={() => startTransition(async () => {
                      setError(null)
                      const res = await suspenderGoogle({
                        employeeId: x.empleadoId,
                        nota: NOTA_HUERFANA,
                        cerrarSesiones: true,
                        // Se manda SIEMPRE, también en false. Sin el permiso la casilla no existe y
                        // viaja false: el servidor exige `quitar_licencia` apenas ve `true`.
                        liberarLicencia: puedeLiberar && confirmando.liberar,
                      })
                      if (res.error) { setError(res.error); return }
                      setConfirmando(null)
                    })}
                    className="bg-error-100 hover:bg-error-150 text-ink-0 font-semibold px-4 py-2 rounded-sm disabled:opacity-40"
                  >
                    Confirmar suspensión
                  </button>
                  <button
                    type="button"
                    disabled={pendiente}
                    onClick={() => setConfirmando(null)}
                    className="px-4 py-2 rounded-sm border border-error-100/20 disabled:opacity-40"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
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

      {error && <p className="text-sm text-error-150">{error}</p>}
    </section>
  )
}

function Lista({ titulo, vacia, children }: { titulo: string; vacia: string; children: React.ReactNode[] }) {
  return (
    <div>
      <h3 className="text-sm font-medium text-ink-100">{titulo}</h3>
      {children.length === 0
        ? <p className="mt-1 text-sm text-ink-60">{vacia}</p>
        : <ul className="mt-1 divide-y divide-brand-10 text-sm">{children}</ul>}
    </div>
  )
}
