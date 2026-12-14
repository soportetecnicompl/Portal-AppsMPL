'use client'
import { useState, useTransition } from 'react'
import { usePerms } from '../permission-context'
import { puedeGoogle } from '@/lib/google/permisos'
import {
  altaGoogle, correoSugerido, suspenderGoogle, reactivarGoogle, resetearGoogle, codigosGoogle,
  cerrarSesionesGoogle, asignarLicenciaGoogle, quitarLicenciaGoogle,
} from '@/lib/it-manager/google-actions'
import type { EstadoCuentaGoogle } from './panel-cuenta'
import {
  FormularioContrasena, FormularioSuspender, type ValoresContrasena, type ValoresSuspension,
} from './formularios'
import { Button } from '@/components/ui/button'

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
    <div className="rounded border border-success-150/25 bg-success-10 p-3 text-sm">
      <p className="font-medium text-success-200">{titulo}</p>
      <ul className="mt-2 space-y-1 font-mono text-success-200">
        {valores.map(v => <li key={v}>{v}</li>)}
      </ul>
      <button
        type="button"
        onClick={() => void navigator.clipboard?.writeText(valores.join('\n'))}
        className="mt-2 text-success-200 underline"
      >
        Copiar
      </button>
      <button type="button" onClick={alDescartar} className="mt-2 ml-3 text-success-200 underline">
        Ya lo copié
      </button>
      <p className="mt-2 text-xs text-success-200">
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
  const [formContrasena, setFormContrasena] = useState<ValoresContrasena | null>(null)
  /** El formulario de la suspensión. `null` mientras está cerrado. */
  const [formSuspender, setFormSuspender] = useState<ValoresSuspension | null>(null)
  /** La confirmación de cerrar sesiones. No lleva valores: alcanza con que esté abierta o no. */
  const [confirmarCierre, setConfirmarCierre] = useState(false)
  /** El SKU elegido en el selector de asignar. Arranca en el primero de la lista. */
  const [skuElegido, setSkuElegido] = useState('')

  // Lo que se muestra u oculta acá es COSMÉTICO: quien decide es `requireAccionGoogle` en el
  // servidor. Esto solo evita ofrecer un botón que va a ser rechazado.
  const puede = (accion: Parameters<typeof puedeGoogle>[1]) => puedeGoogle(role, accion)

  // Lo elegido solo vale si sigue en la lista: el estado se refresca sin remontar este componente,
  // y una lista nueva no puede dejar el selector mostrando una opción y mandando otra.
  const disponibles = estado.skusDisponibles ?? []
  const skuAAsignar = disponibles.some(s => s.skuId === skuElegido)
    ? skuElegido
    : (disponibles[0]?.skuId ?? '')

  // El candado de §11: una cuenta que es admin en Google no se toca desde el portal.
  if (estado.esAdmin) {
    return (
      <p className="text-sm text-warning-150">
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
        {
          contrasena?: string; codigos?: string[]; correo?: string; correoFicha?: string; generada?: boolean
          enviadoA?: string; avisoCorreo?: string
        } | undefined

      // §4.4: una contraseña que escribió el operador NO se le muestra de vuelta con el aviso de
      // "guardala, no se vuelve a ver": ya la sabe, y el aviso pierde fuerza para cuando importa.
      const esSecreto = data?.generada !== false
      const valores = data?.contrasena && esSecreto ? [data.contrasena] : data?.codigos

      // §7.1: si la cuenta se creó con un correo distinto al de la ficha, el portal PIERDE el
      // vínculo con la cuenta que acaba de crear. No se arregla solo: se dice.
      const avisos: string[] = []
      if (data?.correoFicha && data.correo) {
        avisos.push(
          `La cuenta se creó como ${data.correo}, pero la ficha del empleado dice ${data.correoFicha}. ` +
          'Mientras no coincidan, el portal no va a encontrar esta cuenta: la ficha va a seguir diciendo ' +
          'que no tiene cuenta y la cuenta va a aparecer en «Cuentas sin empleado». Corregí el correo en ' +
          'la ficha del empleado, o el de la cuenta en admin.google.com, para enlazarlos.',
        )
      }

      // El alta manda los accesos al correo personal. Si salieron, el servidor NO devuelve la
      // contraseña (abajo no hay secreto que mostrar); si no, vuelve en pantalla con el motivo.
      if (data?.enviadoA) avisos.push(`Los accesos se enviaron a ${data.enviadoA}.`)
      if (data?.avisoCorreo) {
        avisos.push(`${data.avisoCorreo} Copiá la contraseña de abajo y pasásela a la persona.`)
      }
      if (avisos.length > 0) setAviso(avisos.join(' '))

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

  const avisoAlta = aviso && <p className="text-sm text-warning-200 bg-warning-10 border border-warning-150/25 rounded p-2">{aviso}</p>

  if (!estado.existe) {
    if (!puede('alta')) return null
    return (
      <div className="space-y-2">
        {!formAlta ? (
          <Button
            disabled={pendiente}
            onClick={abrirAlta}
          >
            Crear cuenta de Google
          </Button>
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
              <Button
                disabled={pendiente || !formAlta.correo.trim()}
                onClick={() => correr(
                  () => altaGoogle({ employeeId, correo: formAlta.correo, ou: formAlta.ou }),
                  'Contraseña temporal',
                  () => setFormAlta(null),
                )}
              >
                Crear cuenta
              </Button>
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
        {error && <p className="text-sm text-error-150">{error}</p>}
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
            onClick={() => {
              setError(null); setAviso(null); setFormSuspender(null); setConfirmarCierre(false)
              setFormContrasena({ modo: 'generar', contrasena: '', cambiar: true })
            }}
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

        {puede('cerrar_sesiones') && (
          <button type="button" disabled={pendiente}
            onClick={() => {
              setError(null); setAviso(null); setFormContrasena(null); setFormSuspender(null)
              setConfirmarCierre(true)
            }}
            className="border border-brand-10 text-sm px-3 py-1.5 rounded-sm disabled:opacity-40">
            Cerrar sesiones en todos los dispositivos
          </button>
        )}

        {puede('suspender') && !estado.suspendido && (
          <button type="button" disabled={pendiente}
            onClick={() => {
              setError(null); setAviso(null); setFormContrasena(null); setConfirmarCierre(false)
              // Marcada solo si el rol puede liberar: sin ese permiso la casilla ni se ofrece.
              setFormSuspender({ nota: '', liberar: puede('quitar_licencia') })
            }}
            className="border border-error-100/20 text-error-150 text-sm px-3 py-1.5 rounded-sm disabled:opacity-40">
            Suspender cuenta
          </button>
        )}

        {puede('reactivar') && estado.suspendido && (
          <button type="button" disabled={pendiente}
            onClick={() => correr(
              () => reactivarGoogle({ employeeId }),
              undefined,
              () => setAviso('La cuenta quedó activa otra vez, pero la licencia no vuelve sola: si se liberó al suspenderla, hay que asignársela de nuevo.'),
            )}
            className="border border-brand-10 text-sm px-3 py-1.5 rounded-sm disabled:opacity-40">
            Reactivar cuenta
          </button>
        )}
      </div>

      {/* Quitar y asignar son mutuamente excluyentes y salen del mismo dato (`estado.skuId`): si
          llegara mal, la pantalla ofrecería asignar a quien ya tiene licencia. Por eso una
          asignación sin id (`licencia` presente, `skuId` null) no muestra NINGUNO de los dos. Tampoco
          los muestra `licenciaNoLeida`: si no se pudo leer la licencia, no sabemos qué tiene, y
          cualquiera de los dos botones estaría mintiendo. */}
      {puede('quitar_licencia') && estado.skuId && !estado.licenciaNoLeida && (
        <div>
          <button type="button" disabled={pendiente}
            onClick={() => correr(
              () => quitarLicenciaGoogle({ employeeId, skuId: estado.skuId! }),
              undefined,
              // `correr` sin acuse solo refresca, y un refresco que no cambia nada a la vista se lee
              // como "no pasó nada". Ojo: el `titulo` de `correr` NO sirve de acuse, es el título
              // de un secreto y sin valores que mostrar no dibuja nada.
              () => setAviso(`Licencia quitada: ${estado.licencia || estado.skuId}.`),
            )}
            className="border border-error-100/20 text-error-150 text-sm px-3 py-1.5 rounded-sm disabled:opacity-40">
            Quitar licencia
          </button>
        </div>
      )}

      {/* El aviso habla de las DOS acciones (asignar y quitar), así que lo ve quien pueda cualquiera
          de las dos: que hoy los dos permisos caigan en el mismo rol es una coincidencia de la tabla,
          no una garantía (por eso la casilla de liberar ya se decide por su propio permiso). */}
      {(puede('asignar_licencia') || puede('quitar_licencia')) && estado.licenciaNoLeida && (
        <p className="text-xs text-ink-60">
          No se pudo consultar la licencia de esta persona, así que por ahora no se puede asignar ni
          quitar. Reintentá en un momento.
        </p>
      )}

      {puede('asignar_licencia') && !estado.licenciaNoLeida && !estado.skuId && estado.licencia != null && (
        <p className="text-xs text-ink-60">
          Tiene una licencia que el portal no puede identificar, así que no se puede quitar ni
          reemplazar desde acá: hacelo desde admin.google.com.
        </p>
      )}

      {puede('asignar_licencia') && !estado.licenciaNoLeida && !estado.skuId && estado.licencia == null && disponibles.length > 0 && (
        <div className="flex items-end gap-2">
          <label className="text-sm">
            <span className="block text-ink-60">Licencia a asignar</span>
            <select value={skuAAsignar} onChange={e => setSkuElegido(e.target.value)}
              className="mt-1 border border-brand-10 rounded-sm px-2 py-1">
              {disponibles.map(s => (
                <option key={s.skuId} value={s.skuId}>{s.skuName || s.skuId}</option>
              ))}
            </select>
          </label>
          {/* El botón NUNCA se deshabilita por el total declarado en el portal: ese número lo cargó
              una persona y puede estar viejo. El portal informa, Google decide (§7.2). */}
          <Button tamano="sm" disabled={pendiente}
            onClick={() => correr(
              () => asignarLicenciaGoogle({ employeeId, skuId: skuAAsignar }),
              undefined,
              () => {
                const elegida = disponibles.find(d => d.skuId === skuAAsignar)
                setAviso(`Licencia asignada: ${elegida?.skuName || skuAAsignar}.`)
              },
            )}>
            Asignar licencia
          </Button>
        </div>
      )}

      {formContrasena && (
        <FormularioContrasena
          valores={formContrasena}
          pendiente={pendiente}
          onCambiar={setFormContrasena}
          onConfirmar={() => correr(
            () => resetearGoogle({
              employeeId,
              ...(formContrasena.modo === 'escribir' ? { contrasena: formContrasena.contrasena } : {}),
              cambiarAlIngresar: formContrasena.cambiar,
            }),
            'Contraseña temporal',
            () => setFormContrasena(null),
          )}
          onCancelar={() => setFormContrasena(null)}
        />
      )}

      {formSuspender && (
        <FormularioSuspender
          valores={formSuspender}
          pendiente={pendiente}
          puedeLiberar={puede('quitar_licencia')}
          onCambiar={setFormSuspender}
          onConfirmar={() => correr(
            () => suspenderGoogle({
              employeeId,
              nota: formSuspender.nota,
              cerrarSesiones: true,
              // Se manda SIEMPRE, también en false: lo que la casilla muestra es lo que viaja. Sin el
              // permiso la casilla no existe y viaja false: el servidor exige `quitar_licencia`
              // apenas ve `true`, y rechazaría la suspensión entera antes de tocar nada.
              liberarLicencia: puede('quitar_licencia') && formSuspender.liberar,
            }),
            undefined,
            () => setFormSuspender(null),
          )}
          onCancelar={() => setFormSuspender(null)}
        />
      )}

      {confirmarCierre && puede('cerrar_sesiones') && (
        <div className="rounded border border-error-100/20 bg-error-10 p-3 space-y-3 text-sm">
          <p className="font-medium">
            Se va a cerrar la sesión de esta persona en todos sus dispositivos.
          </p>

          {/* El aviso del retardo vive ACÁ y no suelto en la ficha: es lo que el operador tiene que
              leer antes de confirmar, y lo que lo frena de concluir que falló si a los dos minutos
              la sesión sigue viva. */}
          <p className="text-xs text-ink-100">
            También restablece las cookies de inicio — en Google es la misma operación. Google tarda
            hasta 10 minutos en propagarlo, y hasta una hora en las sesiones de Gmail: que la sesión
            siga viva un rato después no significa que haya fallado.
          </p>

          <div className="flex gap-2">
            <button type="button" disabled={pendiente}
              onClick={() => correr(
                () => cerrarSesionesGoogle({ employeeId }),
                undefined,
                () => {
                  setConfirmarCierre(false)
                  // La confirmación desaparece al confirmar y, sin esto, no queda NADA en pantalla:
                  // Google tarda hasta 10 minutos y el operador no tendría ninguna señal de que
                  // salió bien. Mismo acuse que «Licencia quitada», y repite el plazo.
                  setAviso(
                    'Sesiones cerradas. Google tarda hasta 10 minutos en propagarlo, y hasta una hora ' +
                    'en las sesiones de Gmail: que la sesión siga viva un rato no significa que haya fallado.',
                  )
                },
              )}
              className="bg-error-100 hover:bg-error-150 text-ink-0 font-semibold px-4 py-2 rounded-sm disabled:opacity-40">
              Confirmar cierre de sesiones
            </button>
            <button type="button" disabled={pendiente} onClick={() => setConfirmarCierre(false)}
              className="px-4 py-2 rounded-sm border border-error-100/20 disabled:opacity-40">
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Estos avisos van ANTES de apretar, no después: generar códigos es irreversible a su manera. */}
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

      {error && <p className="text-sm text-error-150">{error}</p>}
      {avisoAlta}
      {secreto && (
        <SecretoUnaVez titulo={secreto.titulo} valores={secreto.valores} alDescartar={descartarSecreto} />
      )}
    </div>
  )
}
