'use client'

import { useState, useEffect, useRef, useCallback, useId } from 'react'
import { CheckCircle, XCircle, X, AlertTriangle, Download } from 'lucide-react'
import { descargarCsv } from '@/lib/csv'
import { siguientePestana } from '@/lib/pestanas'

// Piezas compartidas del portal IT Manager. Antes `useToast` y la constante
// `INP` estaban copiadas en tres vistas (y `INP` una cuarta vez en el portal de
// Soporte), y cada modal reimplementaba su marco sin accesibilidad.

export const INP =
  'border border-brand-10 rounded-sm px-3 py-2 text-sm text-brand-100 outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full bg-ink-0'

// ─── Toasts ───────────────────────────────────────────────────
export interface ToastItem { id: number; msg: string; ok: boolean }

let siguienteId = 0

export function useToast() {
  const [toasts, setToasts] = useState<ToastItem[]>([])

  // Contador monótono en vez de Date.now(): dos toasts en el mismo
  // milisegundo compartían `key` de React.
  const show = useCallback((msg: string, ok = true) => {
    const id = siguienteId++
    setToasts(t => [...t, { id, msg, ok }])
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4000)
  }, [])

  return { toasts, show }
}

export function Toasts({ toasts }: { toasts: ToastItem[] }) {
  return (
    <div
      className="fixed bottom-5 right-5 z-[200] flex flex-col gap-2 pointer-events-none"
      role="status"
      aria-live="polite"
    >
      {toasts.map(t => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-center gap-2 px-4 py-2.5 rounded-md shadow-8 border text-sm font-medium bg-ink-0 ${
            t.ok ? 'border-success-150/20 text-success-150' : 'border-error-100/20 text-error-150'
          }`}
        >
          {t.ok
            ? <CheckCircle className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden />
            : <XCircle className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden />}
          {t.msg}
        </div>
      ))}
    </div>
  )
}

// ─── Modal accesible ──────────────────────────────────────────
const SELECTOR_ENFOCABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Marco de modal con lo que los modales del portal no tenían: `role="dialog"`,
 * `aria-modal`, cierre con Escape, trampa de foco con Tab y devolución del foco
 * al elemento que lo abrió.
 */
export function Modal({
  titulo, children, onClose, ancho = 'w-[580px]', pie, encabezado,
}: {
  titulo: React.ReactNode
  children: React.ReactNode
  onClose: () => void
  ancho?: string
  pie?: React.ReactNode
  /** Contenido extra bajo el título (pestañas, insignias…). */
  encabezado?: React.ReactNode
}) {
  const caja = useRef<HTMLDivElement>(null)

  // `useId` y no un contador propio: el contador avanza por separado en el servidor y en el
  // cliente, así que el `aria-labelledby` podía no coincidir entre el HTML servido y el
  // hidratado. `useId` da un id estable en las dos puntas — es para lo que existe.
  const tituloId = useId()

  // El efecto de abajo corre UNA sola vez, así que lee `onClose` por ref para no
  // quedarse con la versión del primer render.
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose }, [onClose])

  // Deps vacías A PROPÓSITO: montar y desmontar, nada más.
  //
  // Antes dependía de `[onClose]`, y como los llamadores pasan una función
  // declarada en el cuerpo del componente (`closeModal`, o una arrow inline), su
  // identidad cambia en CADA render. Resultado: cada tecla que se escribía en un
  // campo disparaba la limpieza (`previo?.focus()`, que saca el foco del modal) y
  // la re-ejecución (que lo mandaba al primer enfocable, el botón de cerrar). Los
  // formularios eran inusables: cada letra saltaba el foco a "Cerrar".
  useEffect(() => {
    const previo = document.activeElement as HTMLElement | null

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') { e.stopPropagation(); onCloseRef.current(); return }
      if (e.key !== 'Tab' || !caja.current) return

      const enfocables = Array.from(caja.current.querySelectorAll<HTMLElement>(SELECTOR_ENFOCABLE))
        .filter(el => el.offsetParent !== null)
      if (enfocables.length === 0) return

      const primero = enfocables[0]
      const ultimo  = enfocables[enfocables.length - 1]

      if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primero.focus() }
      else if (e.shiftKey && document.activeElement === primero) { e.preventDefault(); ultimo.focus() }
    }

    document.addEventListener('keydown', onKeyDown)

    // El foco inicial va al primer control REAL, no al botón de cerrar: la
    // cabecera va antes del contenido en el DOM, así que sin esto un formulario
    // se abría con el foco en la X.
    const enfocables = Array.from(caja.current?.querySelectorAll<HTMLElement>(SELECTOR_ENFOCABLE) ?? [])
    const objetivo = enfocables.find(el => el.dataset.cerrarModal === undefined) ?? enfocables[0]
    objetivo?.focus()

    return () => {
      document.removeEventListener('keydown', onKeyDown)
      previo?.focus()
    }
    // Sin `eslint-disable`: la regla ya no reclama estas deps vacías, porque `onClose` se lee por
    // la ref de arriba. Dejar el disable puesto taparía el día que sí tuviera algo que decir.
  }, [])

  return (
    <div
      className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4"
      onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        ref={caja}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        className={`bg-ink-0 rounded-md shadow-12 ${ancho} max-w-full max-h-[90vh] flex flex-col`}
      >
        <div className="px-6 py-4 border-b border-brand-10 flex-shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div id={tituloId} className="font-bold text-brand-100 text-base leading-snug min-w-0 flex-1">
              {titulo}
            </div>
            <button
              onClick={onClose}
              aria-label="Cerrar"
              data-cerrar-modal
              className="text-ink-40 hover:text-ink-60 flex-shrink-0"
            >
              <X className="w-5 h-5" strokeWidth={2} aria-hidden />
            </button>
          </div>
          {encabezado}
        </div>

        <div className="flex-1 overflow-y-auto">{children}</div>

        {pie && (
          <div className="px-6 py-4 border-t border-brand-10 bg-page flex items-center justify-end gap-2 flex-shrink-0 rounded-b-md">
            {pie}
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Confirmación ─────────────────────────────────────────────
export interface PeticionConfirmacion {
  titulo: string
  mensaje: string
  /** Qué más se pierde: se enumera para que el borrado en cascada no sorprenda. */
  consecuencias?: string[]
  confirmar?: string
  onConfirm: () => void
}

/**
 * Reemplaza a `window.confirm`, que no se puede estilar ni explicar. Devuelve
 * `pedir(peticion)` y el diálogo que hay que renderizar.
 */
export function useConfirm() {
  const [peticion, setPeticion] = useState<PeticionConfirmacion | null>(null)

  const pedir = useCallback((p: PeticionConfirmacion) => setPeticion(p), [])
  const cerrar = useCallback(() => setPeticion(null), [])

  const dialogo = peticion ? (
    <ConfirmDialog
      titulo={peticion.titulo}
      mensaje={peticion.mensaje}
      consecuencias={peticion.consecuencias}
      confirmar={peticion.confirmar}
      onConfirm={() => { peticion.onConfirm(); cerrar() }}
      onCancel={cerrar}
    />
  ) : null

  return { pedir, dialogo }
}

export function ConfirmDialog({
  titulo, mensaje, consecuencias, confirmar = 'Eliminar', onConfirm, onCancel,
}: {
  titulo: string
  mensaje: string
  consecuencias?: string[]
  confirmar?: string
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Modal
      titulo={titulo}
      onClose={onCancel}
      ancho="w-[460px]"
      pie={
        <>
          <button
            onClick={onCancel}
            className="border border-brand-10 text-ink-60 hover:text-ink-100 text-sm px-4 py-2 rounded-sm bg-ink-0"
          >
            Cancelar
          </button>
          <button
            onClick={onConfirm}
            className="bg-error-150 hover:bg-error-100 text-ink-0 text-sm font-semibold px-4 py-2 rounded-sm transition-colors"
          >
            {confirmar}
          </button>
        </>
      }
    >
      <div className="px-6 py-5 space-y-3">
        <p className="text-sm text-brand-100">{mensaje}</p>
        {consecuencias && consecuencias.length > 0 && (
          <div className="bg-warning-10 border border-warning-150/20 rounded-sm px-3 py-2.5">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-warning-150 mb-1.5">
              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={2} aria-hidden />
              Esta acción no se puede deshacer
            </p>
            <ul className="text-xs text-warning-200 space-y-0.5 list-disc list-inside">
              {consecuencias.map(c => <li key={c}>{c}</li>)}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  )
}

// ─── Pestañas accesibles ──────────────────────────────────────
/**
 * Implementa el patrón de pestañas de WAI-ARIA una sola vez, para los cuatro
 * paneles que lo usan (detalle de ticket, asignaciones de licencia, detalle de
 * equipo y expediente del usuario).
 *
 * Antes eran `<button>` sueltos: un lector de pantalla no anunciaba que fueran
 * pestañas ni cuál estaba activa, y no se podían recorrer con las flechas.
 *
 * Incluye "tabindex móvil" (solo la activa es tabulable, las flechas mueven
 * entre ellas) y activación automática: moverse con la flecha ya cambia de
 * pestaña, que es lo esperado cuando el panel no tarda en cargar.
 */
export function usePestanas<T extends string>(
  ids: readonly T[],
  activa: T,
  onCambio: (id: T) => void,
) {
  const base = useId()

  function onKeyDown(e: React.KeyboardEvent) {
    // La aritmética del recorrido vive en lib/pestanas.ts, con tests.
    const siguiente = siguientePestana(ids, activa, e.key)
    if (!siguiente) return

    e.preventDefault()
    onCambio(siguiente)
    document.getElementById(`${base}-tab-${siguiente}`)?.focus()
  }

  return {
    /** Va en el contenedor de las pestañas. */
    tablist: { role: 'tablist' as const },
    /** Va en cada `<button>` de pestaña. */
    tab: (id: T) => ({
      role: 'tab' as const,
      id: `${base}-tab-${id}`,
      'aria-selected': activa === id,
      'aria-controls': `${base}-panel`,
      tabIndex: activa === id ? 0 : -1,
      onClick: () => onCambio(id),
      onKeyDown,
    }),
    /**
     * Va en el contenedor del contenido. Es UN solo panel cuyo `aria-labelledby`
     * sigue a la pestaña activa: ARIA lo permite y evita reestructurar cuatro
     * marcados distintos para envolver cada pestaña por separado.
     */
    panel: {
      role: 'tabpanel' as const,
      id: `${base}-panel`,
      'aria-labelledby': `${base}-tab-${activa}`,
      tabIndex: 0,
    },
  }
}

// ─── Campos ───────────────────────────────────────────────────
export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs font-semibold uppercase tracking-wide text-ink-60">{label}</label>
      {children}
    </div>
  )
}

export function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-page rounded-sm p-3 border border-brand-10">
      <p className="text-[10px] font-bold uppercase tracking-widest text-ink-60 mb-1">{label}</p>
      <div className="text-sm text-brand-100">{children}</div>
    </div>
  )
}

// ─── Alta ─────────────────────────────────────────────────────
/**
 * El botón de alta de IT Manager, apagado en el consolidado.
 *
 * §7 del diseño: «en consolidado no se crea nada. Los botones de alta se desactivan con el texto
 * "elegí una empresa para crear"». La barrera REAL está en el servidor —`empresaParaEscribir`
 * lanza, y `clienteConAmbito` la llama antes de todo insert— pero esa barrera lanza, no devuelve
 * un error: los tres call sites de IT Manager hacen `await createX(...)` dentro de un
 * `startTransition` sin `try/catch`, así que sin este botón el primer clic de un super admin en
 * el consolidado no da ni toast ni mensaje, y el modal se queda abierto.
 *
 * Existe como componente compartido —y no copiado tres veces— porque son tres pantallas con
 * exactamente el mismo texto y el mismo criterio; el patrón equivalente de RRHH
 * (`alta-colaborador.tsx`, `catalogos-view.tsx`) es el molde.
 */
export function BotonCrear({
  etiqueta, consolidado, onClick,
}: {
  etiqueta: string
  /** Si el ámbito activo es el consolidado. Sale de `esConsolidado(ambito)` en el server. */
  consolidado: boolean
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      disabled={consolidado}
      title={consolidado ? 'Elegí una empresa para crear' : undefined}
      className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 py-2 rounded-sm transition-colors disabled:bg-coral-60 disabled:text-coral-30 disabled:hover:bg-coral-60"
    >
      {consolidado ? 'Elegí una empresa para crear' : etiqueta}
    </button>
  )
}

// ─── Exportar ─────────────────────────────────────────────────
export function BotonExportar({
  nombreArchivo, onGenerar, etiqueta = 'Exportar CSV', deshabilitado = false,
}: {
  nombreArchivo: string
  onGenerar: () => string
  etiqueta?: string
  deshabilitado?: boolean
}) {
  return (
    <button
      onClick={() => descargarCsv(nombreArchivo, onGenerar())}
      disabled={deshabilitado}
      className="inline-flex items-center gap-1.5 border border-brand-10 text-ink-60 hover:text-brand hover:border-brand-30 text-sm px-3 py-2 rounded-sm bg-ink-0 transition-colors disabled:opacity-40"
    >
      <Download className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden />
      {etiqueta}
    </button>
  )
}
