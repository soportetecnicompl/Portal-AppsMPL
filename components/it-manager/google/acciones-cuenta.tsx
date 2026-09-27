'use client'
import { useState, useTransition } from 'react'
import { usePerms } from '../permission-context'
import { puedeGoogle } from '@/lib/google/permisos'
import {
  altaGoogle, correoSugerido, suspenderGoogle, reactivarGoogle, resetearGoogle, codigosGoogle,
} from '@/lib/it-manager/google-actions'
import type { EstadoCuentaGoogle } from './panel-cuenta'

/**
 * Un secreto que se muestra UNA vez.
 *
 * No se persiste en ningún lado: si se pierde, se genera de nuevo. Por eso el aviso es parte del
 * componente y no un detalle de la pantalla que lo usa.
 */
function SecretoUnaVez({
  titulo,
  valores,
  alDescartar,
}: {
  titulo: string
  valores: string[]
  alDescartar: () => void
}) {
  return (
    <div className="rounded border border-emerald-200 bg-emerald-50 p-3 text-sm">
      <p className="font-medium text-emerald-900">{titulo}</p>
      <ul className="mt-2 space-y-1 font-mono text-emerald-950">
        {valores.map(v => <li key={v}>{v}</li>)}
      </ul>
      <button
        type="button"
        onClick={() => void navigator.clipboard?.writeText(valores.join('\n'))}
        className="mt-2 text-emerald-900 underline"
      >
        Copiar
      </button>
      <button type="button" onClick={alDescartar} className="mt-2 ml-3 text-emerald-900 underline">
        Ya lo copié
      </button>
      <p className="mt-2 text-xs text-emerald-800">
        Guardalo ahora: no se vuelve a mostrar. Si se pierde, generá uno nuevo.
      </p>
    </div>
  )
}

export function AccionesCuentaGoogle({
  employeeId,
  estado,
  alRefrescar,
}: {
  employeeId: string
  estado: EstadoCuentaGoogle
  alRefrescar: () => void
}) {
  const { role } = usePerms()
  const [pendiente, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [secreto, setSecreto] = useState<{ titulo: string; valores: string[] } | null>(null)

  // Lo que se muestra u oculta acá es COSMÉTICO: quien decide es `requireAccionGoogle` en el
  // servidor. Esto solo evita ofrecer un botón que va a ser rechazado.
  const puede = (accion: Parameters<typeof puedeGoogle>[1]) => puedeGoogle(role, accion)

  // El candado de §11: una cuenta que es admin en Google no se toca desde el portal.
  if (estado.esAdmin) {
    return (
      <p className="text-sm text-amber-700">
        Esta cuenta es administrador en Google. Por seguridad, el portal no ejecuta acciones sobre
        ella: hacelo desde admin.google.com.
      </p>
    )
  }

  const correr = (fn: () => Promise<{ error?: string; data?: unknown; success?: true }>, titulo?: string) => {
    setError(null)
    setSecreto(null)
    startTransition(async () => {
      const res = await fn()
      if (res.error) { setError(res.error); return }

      const data = res.data as { contrasena?: string; codigos?: string[] } | undefined
      const valores = data?.contrasena ? [data.contrasena] : data?.codigos

      // Con secreto en pantalla NO se refresca: refrescar remonta este componente y se lo lleva
      // puesto. Lo destraba el botón "Ya lo copié" del propio `SecretoUnaVez`, que es además el
      // momento honesto para hacerlo — recién ahí la persona ya tiene el secreto.
      if (titulo && valores) { setSecreto({ titulo, valores }); return }

      alRefrescar()
    })
  }

  const descartarSecreto = () => {
    setSecreto(null)
    alRefrescar()
  }

  if (!estado.existe) {
    if (!puede('alta')) return null
    return (
      <div className="space-y-2">
        <button
          type="button"
          disabled={pendiente}
          onClick={() => correr(async () => {
            const sugerido = await correoSugerido(employeeId)
            if (sugerido.error) return { error: sugerido.error }
            return altaGoogle({ employeeId, correo: sugerido.data!.correo, ou: sugerido.data!.ou })
          }, 'Contraseña temporal')}
          className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 py-2 rounded-sm disabled:opacity-40"
        >
          Crear cuenta de Google
        </button>
        {error && <p className="text-sm text-red-700">{error}</p>}
        {secreto && (
          <SecretoUnaVez titulo={secreto.titulo} valores={secreto.valores} alDescartar={descartarSecreto} />
        )}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {puede('resetear') && (
          <button type="button" disabled={pendiente}
            onClick={() => correr(() => resetearGoogle({ employeeId }), 'Contraseña temporal')}
            className="border border-brand-10 text-sm px-3 py-1.5 rounded-sm disabled:opacity-40">
            Restablecer contraseña
          </button>
        )}

        {puede('codigos') && (
          <button type="button" disabled={pendiente || !estado.tiene2FA}
            onClick={() => correr(() => codigosGoogle({ employeeId }), 'Códigos de respaldo')}
            className="border border-brand-10 text-sm px-3 py-1.5 rounded-sm disabled:opacity-40">
            Generar códigos de respaldo
          </button>
        )}

        {puede('suspender') && !estado.suspendido && (
          <button type="button" disabled={pendiente}
            onClick={() => correr(() => suspenderGoogle({ employeeId, cerrarSesiones: true }))}
            className="border border-red-200 text-red-700 text-sm px-3 py-1.5 rounded-sm disabled:opacity-40">
            Suspender cuenta
          </button>
        )}

        {puede('reactivar') && estado.suspendido && (
          <button type="button" disabled={pendiente}
            onClick={() => correr(() => reactivarGoogle({ employeeId }))}
            className="border border-brand-10 text-sm px-3 py-1.5 rounded-sm disabled:opacity-40">
            Reactivar cuenta
          </button>
        )}
      </div>

      {/* Los dos avisos van ANTES de apretar, no después: los dos son irreversibles a su manera. */}
      {puede('codigos') && estado.tiene2FA && (
        <p className="text-xs text-ink-60">
          Generar códigos invalida los códigos anteriores de esa persona.
        </p>
      )}
      {puede('codigos') && !estado.tiene2FA && (
        <p className="text-xs text-ink-60">
          No se pueden generar códigos: esta persona todavía no activó la verificación en dos pasos.
        </p>
      )}

      {error && <p className="text-sm text-red-700">{error}</p>}
      {secreto && (
        <SecretoUnaVez titulo={secreto.titulo} valores={secreto.valores} alDescartar={descartarSecreto} />
      )}
    </div>
  )
}
