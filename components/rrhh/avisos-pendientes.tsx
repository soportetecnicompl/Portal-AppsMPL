'use client'
import { useState } from 'react'
import Link from 'next/link'
import { marcarNotificacionLeida, marcarTodasLeidas } from '@/lib/rrhh/notificaciones-actions'
import { esRutaInterna } from '@/components/rrhh/notificaciones'
import { fechaEnHonduras } from '@/lib/fechas'

/**
 * Los avisos recientes de la persona, EN la página de Pendientes y solo bajo md.
 *
 * Por qué existe: la lista de avisos vive en la campana del computador (desde 768px). En el celular
 * la campana no está —el número va en la barra inferior—, así que nadie podía leer "Tu solicitud
 * fue rechazada": solo veía el contador. Esta sección es esa misma lista, hecha para el dedo.
 *
 * Los avisos llegan ya leídos por el servidor con el correo y el ámbito de la SESIÓN; acá solo se
 * marcan con las mismas acciones de la campana, que vuelven a validar el id y la sesión. `null` es
 * una lectura fallida: se dice con un texto neutro, nunca como "No tenés avisos.".
 */
export interface AvisoVisible {
  id: string
  titulo: string
  href: string
  creada: string
  leida: boolean
}

const NO_SE_PUDO_LISTAR = 'No se pudieron cargar los avisos.'
const NO_SE_PUDO_MARCAR = 'No se pudieron marcar las notificaciones. Inténtalo de nuevo en un momento.'
const FILA = 'flex min-h-11 flex-col justify-center gap-0.5 px-4 py-2.5 text-sm text-ink-100'

export function AvisosPendientes({ avisos }: { avisos: AvisoVisible[] | null }) {
  const [leidas, setLeidas] = useState<Set<string>>(new Set())
  const [todasLeidas, setTodasLeidas] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const estaLeida = (a: AvisoVisible) => a.leida || todasLeidas || leidas.has(a.id)
  const hayNoLeidos = avisos?.some(a => !estaLeida(a)) ?? false

  function abrir(a: AvisoVisible) {
    // Un fallo al marcar no impide ir al aviso: el enlace navega igual.
    marcarNotificacionLeida(a.id).catch(() => null)
    setLeidas(s => new Set(s).add(a.id))
  }

  async function marcarTodas() {
    setError(null)
    const r = await marcarTodasLeidas().catch(() => null)
    if (r?.ok) setTodasLeidas(true)
    else setError(r?.error ?? NO_SE_PUDO_MARCAR)
  }

  return (
    <section className="md:hidden bg-ink-0 border border-brand-10 rounded-md">
      <div className="flex items-center justify-between gap-2 px-4 border-b border-brand-10">
        <h2 className="py-2.5 text-sm font-medium text-ink-100">Avisos</h2>
        {/* Se queda montado (deshabilitado) al terminar: si se desmontara con el foco dentro, el foco se perdería. */}
        {avisos !== null && avisos.length > 0 && (
          <button
            type="button" onClick={marcarTodas} disabled={!hayNoLeidos}
            className="min-h-11 px-2 text-xs text-brand hover:underline disabled:text-ink-40 disabled:no-underline"
          >
            Marcar todas como leídas
          </button>
        )}
      </div>

      {/* Siempre montada: el lector de pantalla anuncia cuando cambia el texto, no al aparecer el nodo. */}
      <p role="status" className={error ? 'px-4 py-2.5 text-sm text-error-150' : 'sr-only'}>{error}</p>

      {avisos === null ? (
        <p className="px-4 py-6 text-sm text-ink-60">{NO_SE_PUDO_LISTAR}</p>
      ) : avisos.length === 0 ? (
        <p className="px-4 py-6 text-sm text-ink-60">No tenés avisos.</p>
      ) : (
        <ul className="divide-y divide-brand-10">
          {avisos.map(a => {
            const leida = estaLeida(a)
            const contenido = (
              <>
                <span className={`min-w-0 break-words ${leida ? '' : 'font-semibold'}`}>{a.titulo}</span>
                <span className="text-xs text-ink-40 tabular-nums">
                  {!leida && <span className="sr-only">Sin leer. </span>}
                  {fechaEnHonduras(new Date(a.creada))}
                </span>
              </>
            )
            return (
              <li key={a.id} className={leida ? '' : 'bg-brand-10/30'}>
                {esRutaInterna(a.href) ? (
                  <Link href={a.href} onClick={() => abrir(a)} className={`${FILA} hover:bg-brand-10/40 transition-colors`}>
                    {contenido}
                  </Link>
                ) : (
                  <div className={FILA}>{contenido}</div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
