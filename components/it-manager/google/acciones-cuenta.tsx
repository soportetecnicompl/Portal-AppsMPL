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
  /** El formulario del alta. `null` mientras no se pidió la sugerencia. */
  const [formAlta, setFormAlta] = useState<{ correo: string; ou: string } | null>(null)
  /** La diferencia entre el correo creado y el de la ficha. Ver §7.1. */
  const [aviso, setAviso] = useState<string | null>(null)
  /** El formulario del reseteo. `null` mientras está cerrado. */
  const [formContrasena, setFormContrasena] = useState<
    { modo: 'generar' | 'escribir'; contrasena: string; cambiar: boolean } | null
  >(null)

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

  const correr = (
    fn: () => Promise<{ error?: string; data?: unknown; success?: true }>,
    titulo?: string,
    alExito?: () => void,
  ) => {
    setError(null)
    setSecreto(null)
    setAviso(null)
    startTransition(async () => {
      const res = await fn()
      if (res.error) { setError(res.error); return }
      alExito?.()

      const data = res.data as
        { contrasena?: string; codigos?: string[]; correo?: string; correoFicha?: string; generada?: boolean } | undefined

      // §4.4: una contraseña que escribió el operador NO se le muestra de vuelta con el aviso de
      // "guardala, no se vuelve a ver": ya la sabe, y el aviso pierde fuerza para cuando importa.
      const esSecreto = data?.generada !== false
      const valores = data?.contrasena && esSecreto ? [data.contrasena] : data?.codigos

      // §7.1: si la cuenta se creó con un correo distinto al de la ficha, el portal PIERDE el
      // vínculo con la cuenta que acaba de crear. No se arregla solo: se dice.
      if (data?.correoFicha && data.correo) {
        setAviso(
          `La cuenta se creó como ${data.correo}, pero la ficha del empleado dice ${data.correoFicha}. ` +
          'Mientras no coincidan, el portal no va a encontrar esta cuenta: la ficha va a seguir diciendo ' +
          'que no tiene cuenta y la cuenta va a aparecer en «Cuentas sin empleado». Corregí el correo en ' +
          'la ficha del empleado, o el de la cuenta en admin.google.com, para enlazarlos.',
        )
      }

      if (data?.contrasena && !esSecreto) setAviso(`Contraseña restablecida para ${data.correo}.`)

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

  /**
   * Pide la sugerencia y ABRE el formulario, en vez de crear la cuenta de una.
   *
   * §7.1: el correo se PROPONE, no se impone. Sin este paso, un homónimo (`juan.perez` ya
   * tomado) devolvía "Ya existe una cuenta con ese correo" y no había forma de crear
   * `juan.perez2` desde el portal.
   */
  const abrirAlta = () => {
    setError(null)
    setAviso(null)
    startTransition(async () => {
      const sugerido = await correoSugerido(employeeId)
      if (sugerido.error) { setError(sugerido.error); return }
      setFormAlta({ correo: sugerido.data!.correo, ou: sugerido.data!.ou })
    })
  }

  const avisoAlta = aviso && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">{aviso}</p>

  if (!estado.existe) {
    if (!puede('alta')) return null
    return (
      <div className="space-y-2">
        {!formAlta ? (
          <button
            type="button"
            disabled={pendiente}
            onClick={abrirAlta}
            className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 py-2 rounded-sm disabled:opacity-40"
          >
            Crear cuenta de Google
          </button>
        ) : (
          <div className="space-y-2">
            <label className="block text-xs font-medium text-ink-60" htmlFor="google-correo-alta">
              Correo de la cuenta
            </label>
            <input
              id="google-correo-alta"
              type="text"
              value={formAlta.correo}
              onChange={e => setFormAlta({ ...formAlta, correo: e.target.value })}
              className="w-full border border-brand-10 rounded-sm px-2 py-1.5 text-sm"
            />
            <p className="text-xs text-ink-60">
              Se propone a partir del nombre. Podés editarlo: si ya hay un homónimo, usá otra
              variante (por ejemplo, agregándole un número). Tiene que estar en el dominio de la
              empresa.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={pendiente || !formAlta.correo.trim()}
                onClick={() => correr(
                  () => altaGoogle({ employeeId, correo: formAlta.correo, ou: formAlta.ou }),
                  'Contraseña temporal',
                  () => setFormAlta(null),
                )}
                className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 py-2 rounded-sm disabled:opacity-40"
              >
                Crear cuenta
              </button>
              <button
                type="button"
                disabled={pendiente}
                onClick={() => { setFormAlta(null); setError(null) }}
                className="border border-brand-10 text-sm px-3 py-1.5 rounded-sm disabled:opacity-40"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
        {error && <p className="text-sm text-red-700">{error}</p>}
        {avisoAlta}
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
            onClick={() => { setError(null); setAviso(null); setFormContrasena({ modo: 'generar', contrasena: '', cambiar: true }) }}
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

      {formContrasena && (
        <div className="rounded border border-brand-10 p-3 space-y-3 text-sm">
          <label className="flex items-center gap-2">
            <input type="radio" name="modo-contrasena" checked={formContrasena.modo === 'generar'}
              onChange={() => setFormContrasena({ ...formContrasena, modo: 'generar' })} />
            Generar automáticamente
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="modo-contrasena" checked={formContrasena.modo === 'escribir'}
              onChange={() => setFormContrasena({ ...formContrasena, modo: 'escribir' })} />
            Escribir una
          </label>

          {formContrasena.modo === 'escribir' && (
            <label className="block">
              <span className="text-ink-60">Contraseña nueva</span>
              <input type="text" value={formContrasena.contrasena}
                onChange={e => setFormContrasena({ ...formContrasena, contrasena: e.target.value })}
                className="mt-1 w-full border border-brand-10 rounded-sm px-2 py-1" />
            </label>
          )}

          <label className="flex items-center gap-2">
            <input type="checkbox" checked={formContrasena.cambiar}
              onChange={e => setFormContrasena({ ...formContrasena, cambiar: e.target.checked })} />
            Pedir que la cambie al iniciar sesión
          </label>

          <div className="flex gap-2">
            <button type="button" disabled={pendiente}
              onClick={() => correr(
                () => resetearGoogle({
                  employeeId,
                  ...(formContrasena.modo === 'escribir' ? { contrasena: formContrasena.contrasena } : {}),
                  cambiarAlIngresar: formContrasena.cambiar,
                }),
                'Contraseña temporal',
                () => setFormContrasena(null),
              )}
              className="bg-brand-hover hover:bg-brand text-ink-0 font-semibold px-4 py-2 rounded-sm disabled:opacity-40">
              Restablecer
            </button>
            <button type="button" onClick={() => setFormContrasena(null)}
              className="px-4 py-2 rounded-sm border border-brand-10">
              Cancelar
            </button>
          </div>
        </div>
      )}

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
      {avisoAlta}
      {secreto && (
        <SecretoUnaVez titulo={secreto.titulo} valores={secreto.valores} alDescartar={descartarSecreto} />
      )}
    </div>
  )
}
