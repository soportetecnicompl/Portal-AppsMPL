import { LARGO_MAXIMO_NOTA } from '@/lib/google/tipos'

/**
 * Los cuerpos de los formularios de las acciones sobre una cuenta de Google.
 *
 * Son PRESENTACIONALES: reciben los valores y los callbacks, y no llaman al servidor ni guardan
 * estado propio. Quien decide qué se muestra, qué se manda y qué pasa al terminar es
 * `AccionesCuentaGoogle`; acá solo vive el marcado.
 */

export type ValoresContrasena = { modo: 'generar' | 'escribir'; contrasena: string; cambiar: boolean }

export type ValoresSuspension = { nota: string; liberar: boolean }

/**
 * La casilla de "liberar la licencia" al suspender, con su explicación.
 *
 * Es la parte que comparten la ficha del empleado (`FormularioSuspender`) y el panel de cuentas
 * huérfanas: las dos suspenden y las dos tienen que ofrecer liberar el puesto con el MISMO criterio
 * y las MISMAS palabras. No se ofrece sin `quitar_licencia`: el servidor rechazaría la suspensión.
 *
 * Quien la usa es responsable de mandar `liberarLicencia` junto con lo que esta casilla muestra.
 */
export function CasillaLiberarLicencia({
  puedeLiberar,
  liberar,
  onCambiar,
}: {
  /** Si el rol tiene `quitar_licencia`. Sin él la casilla no se ofrece: el servidor la rechazaría. */
  puedeLiberar: boolean
  liberar: boolean
  onCambiar: (liberar: boolean) => void
}) {
  if (!puedeLiberar) return null
  return (
    <>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={liberar} onChange={e => onCambiar(e.target.checked)} />
        Liberar la licencia para asignarla a otra persona
      </label>

      <p className="text-xs text-ink-60">
        Si la desmarcás, la licencia se sigue cobrando igual que la de una cuenta activa.
      </p>
    </>
  )
}

export function FormularioSuspender({
  valores,
  pendiente,
  puedeLiberar,
  onCambiar,
  onConfirmar,
  onCancelar,
}: {
  valores: ValoresSuspension
  pendiente: boolean
  /** Si el rol tiene `quitar_licencia`. Sin él la casilla no se ofrece: el servidor la rechazaría. */
  puedeLiberar: boolean
  onCambiar: (valores: ValoresSuspension) => void
  onConfirmar: () => void
  onCancelar: () => void
}) {
  return (
    <div className="rounded border border-red-200 bg-red-50 p-3 space-y-3 text-sm">
      <label className="block">
        <span className="text-ink-80">Motivo de la suspensión</span>
        <textarea value={valores.nota} rows={2} maxLength={LARGO_MAXIMO_NOTA}
          onChange={e => onCambiar({ ...valores, nota: e.target.value })}
          className="mt-1 w-full border border-red-200 rounded-sm px-2 py-1" />
      </label>

      {/* La casilla y su parámetro (`liberarLicencia`) van JUNTOS: una versión anterior mostraba la
          casilla marcada sin mandar nada, y le decía al operador que la licencia se había liberado
          cuando no pasaba nada. Viene marcada porque el caso normal es querer el puesto de vuelta
          (§5.3); la nota de abajo explica por qué existe y qué pasa si se la desmarca. */}
      <CasillaLiberarLicencia
        puedeLiberar={puedeLiberar}
        liberar={valores.liberar}
        onCambiar={liberar => onCambiar({ ...valores, liberar })}
      />

      <div className="flex gap-2">
        <button type="button" disabled={pendiente || !valores.nota.trim()} onClick={onConfirmar}
          className="bg-red-700 hover:bg-red-800 text-ink-0 font-semibold px-4 py-2 rounded-sm disabled:opacity-40">
          Confirmar suspensión
        </button>
        <button type="button" onClick={onCancelar}
          className="px-4 py-2 rounded-sm border border-red-200">
          Cancelar
        </button>
      </div>
    </div>
  )
}

export function FormularioContrasena({
  valores,
  pendiente,
  onCambiar,
  onConfirmar,
  onCancelar,
}: {
  valores: ValoresContrasena
  pendiente: boolean
  onCambiar: (valores: ValoresContrasena) => void
  onConfirmar: () => void
  onCancelar: () => void
}) {
  return (
    <div className="rounded border border-brand-10 p-3 space-y-3 text-sm">
      <label className="flex items-center gap-2">
        <input type="radio" name="modo-contrasena" checked={valores.modo === 'generar'}
          onChange={() => onCambiar({ ...valores, modo: 'generar' })} />
        Generar automáticamente
      </label>
      <label className="flex items-center gap-2">
        <input type="radio" name="modo-contrasena" checked={valores.modo === 'escribir'}
          onChange={() => onCambiar({ ...valores, modo: 'escribir' })} />
        Escribir una
      </label>

      {valores.modo === 'escribir' && (
        <label className="block">
          <span className="text-ink-60">Contraseña nueva</span>
          <input type="text" value={valores.contrasena}
            onChange={e => onCambiar({ ...valores, contrasena: e.target.value })}
            className="mt-1 w-full border border-brand-10 rounded-sm px-2 py-1" />
        </label>
      )}

      <label className="flex items-center gap-2">
        <input type="checkbox" checked={valores.cambiar}
          onChange={e => onCambiar({ ...valores, cambiar: e.target.checked })} />
        Pedir que la cambie al iniciar sesión
      </label>

      <div className="flex gap-2">
        <button type="button" disabled={pendiente} onClick={onConfirmar}
          className="bg-brand-hover hover:bg-brand text-ink-0 font-semibold px-4 py-2 rounded-sm disabled:opacity-40">
          Restablecer
        </button>
        <button type="button" onClick={onCancelar}
          className="px-4 py-2 rounded-sm border border-brand-10">
          Cancelar
        </button>
      </div>
    </div>
  )
}
