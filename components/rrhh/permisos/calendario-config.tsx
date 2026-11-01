'use client'
import { useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SCOPES } from '@/lib/google/llave'
import { guardarCalendarioCompartido, reintentarEventosDeEmpresa } from '@/lib/rrhh/permisos-guiado/calendario-config-actions'
import type { CalendarioDeEmpresa, CalendariosCatalogos } from '@/lib/rrhh/permisos-guiado/calendario-config-server'

const NO_SE_PUDO_LEER =
  'No se pudo leer la configuración del calendario de ausencias. El resto de Catálogos sí está al día: recarga en un momento.'

const plural = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios)

/**
 * El calendario compartido "Ausencias MPL" de cada empresa del ámbito (solo super admin: la página
 * no lo monta para nadie más, y las acciones lo vuelven a exigir). Muestra si Google Calendar está
 * autorizado, qué tiene que hacer el administrador de Google si no lo está, el id del calendario y
 * un "Reintentar" para los eventos que quedaron en error.
 */
export function CalendarioConfig({ datos }: { datos: CalendariosCatalogos }) {
  if (!datos.ok) {
    return (
      <p role="alert" className="flex items-start gap-2 bg-warning-10 border border-warning-150/25 rounded-md px-4 py-3 text-sm text-ink-60">
        <TriangleAlert className="w-4 h-4 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
        {NO_SE_PUDO_LEER}
      </p>
    )
  }

  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md">
      <h2 className="px-4 py-3 border-b border-brand-10 text-xs font-semibold uppercase tracking-wide text-brand-60">
        Calendario compartido de ausencias
      </h2>
      <div className="p-4 space-y-4">
        <p className="text-sm text-ink-60">
          Las ausencias aprobadas se anotan en el calendario «Ausencias MPL» de Google de cada empresa. Solo un
          super administrador ve esta sección, y editar esta configuración no da acceso a ningún dato de solicitudes.
        </p>
        {datos.empresas.length === 0
          ? <p className="text-sm text-ink-60">No hay empresas activas en tu ámbito.</p>
          : datos.empresas.map(e => <EmpresaCalendario key={e.id} empresa={e} />)}
      </div>
    </section>
  )
}

function EmpresaCalendario({ empresa }: { empresa: CalendarioDeEmpresa }) {
  const router = useRouter()
  const idCampo = useId()
  const idAyuda = useId()
  const { config } = empresa
  const [valor, setValor] = useState(config.calendarId ?? '')
  const [confirmando, setConfirmando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function guardar() {
    setError(null)
    setMensaje(null)
    startTransition(async () => {
      const r = await guardarCalendarioCompartido(empresa.id, valor.trim())
      setConfirmando(false)
      if (!r.ok) { setError(r.error); return }
      setMensaje('Calendario guardado.')
      router.refresh()
    })
  }

  function reintentar() {
    setError(null)
    setMensaje(null)
    startTransition(async () => {
      const r = await reintentarEventosDeEmpresa(empresa.id)
      if (!r.ok) { setError(r.error); return }
      setMensaje(r.reintentados === 0
        ? 'No había eventos por reintentar.'
        : `Se ${plural(r.reintentados, 'reintentará', 'reintentarán')} ${r.reintentados} ${plural(r.reintentados, 'evento', 'eventos')} en la próxima corrida diaria.`)
      router.refresh()
    })
  }

  const botonReintentar = (
    <Button tamano="tactil" variante="secundario" onClick={reintentar} disabled={isPending}
      aria-label={`Reintentar los eventos de ${empresa.nombre}`}>
      Reintentar
    </Button>
  )

  return (
    <div className="border border-brand-10 rounded-md p-3 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-ink-100">{empresa.nombre}</h3>
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-info-10 text-info-150">
          {config.calendarId === null ? 'Sin configurar' : config.activo ? 'Activo' : 'Inactivo'}
        </span>
      </div>

      {config.estado === 'sin_permiso' && (
        // `status` y no `alert`: ya está al cargar la página y puede haber uno por empresa; varias
        // alertas juntas se anunciarían todas a la vez. `alert` queda para el error de una acción.
        <div role="status" className="bg-warning-10 border border-warning-150/25 rounded-md px-3 py-3 text-sm text-ink-100 space-y-2">
          <p className="flex items-center gap-2 font-semibold">
            <TriangleAlert className="w-4 h-4 text-warning-150 shrink-0" strokeWidth={2} aria-hidden />
            Google Calendar no está autorizado
          </p>
          <p className="text-ink-60">Pídele al administrador de Google de {empresa.nombre} que:</p>
          <ol className="list-decimal pl-5 space-y-2 text-ink-60">
            <li>
              En la consola de administración de Google Workspace, entre a Seguridad → Acceso y control de datos →
              Controles de API → Delegación de todo el dominio.
            </li>
            <li>
              Edita la entrada del ID de cliente de la cuenta de servicio (no agregues otra) y deja en «Ámbitos OAuth»
              esta lista completa:
              <code className="block mt-1 p-2 bg-ink-0 border border-brand-10 rounded-sm text-xs break-all">
                {SCOPES.join(',')}
              </code>
              <span className="block mt-1">
                Si pegas solo calendar.events, reemplazas los otros tres y dejas de gestionar usuarios y licencias
                desde IT Manager.
              </span>
            </li>
            <li>
              Crea el calendario «Ausencias MPL», compártelo con la cuenta configurada como administradora de la
              integración (admin_subject de la empresa) con el permiso «Hacer cambios en los eventos» y pega aquí su
              ID. Si se comparte con otra cuenta, Google rechaza los eventos.
            </li>
            <li>Cuando esté autorizado, aprieta Reintentar.</li>
          </ol>
          {botonReintentar}
        </div>
      )}

      {config.estado === 'con_errores' && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink-60">
          <span>
            {config.errores} {plural(config.errores, 'evento no se pudo escribir', 'eventos no se pudieron escribir')} en
            Google Calendar.
          </span>
          {botonReintentar}
        </div>
      )}

      <div className="space-y-1">
        <label htmlFor={idCampo} className="block text-xs font-semibold text-ink-100">
          ID del calendario «Ausencias MPL»<span className="sr-only"> de {empresa.nombre}</span>
        </label>
        <input
          id={idCampo}
          type="text"
          inputMode="email"
          autoComplete="off"
          spellCheck={false}
          value={valor}
          onChange={e => { setValor(e.target.value); setConfirmando(false) }}
          aria-describedby={idAyuda}
          className="w-full min-h-11 md:min-h-0 px-3 py-2 text-sm border border-brand-20 rounded-sm bg-ink-0 text-ink-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        />
        <p id={idAyuda} className="text-xs text-ink-60">
          En Google Calendar: configuración del calendario → Integrar el calendario → ID del calendario. Termina en
          @group.calendar.google.com.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {confirmando ? (
          <>
            <span className="text-xs text-ink-60 basis-full md:basis-auto">
              ¿Guardar este calendario para {empresa.nombre}? Los eventos nuevos se escribirán ahí.
            </span>
            <Button tamano="tactil" onClick={guardar} disabled={isPending} cargando={isPending}>Sí, guardar</Button>
            <Button tamano="tactil" variante="secundario" onClick={() => setConfirmando(false)} disabled={isPending}>
              No
            </Button>
          </>
        ) : (
          <Button tamano="tactil" onClick={() => { setError(null); setMensaje(null); setConfirmando(true) }} disabled={isPending}>
            Guardar
          </Button>
        )}
      </div>

      {error && <p role="alert" className="text-sm text-error-150">{error}</p>}
      {mensaje && <p role="status" className="text-sm text-success-150">{mensaje}</p>}
    </div>
  )
}
