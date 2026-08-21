# IT Manager — UI, accesibilidad y producto — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Quitar la duplicación de las vistas, hacer accesibles los modales y los borrados, y cerrar los tres huecos de producto: exportar a CSV, seguimiento de tickets propios, y feedback de carga y error.

**Architecture:** Todo lo que hoy está copiado en tres o cuatro vistas (`useToast`, `INP`, modales, confirmaciones, formato de moneda) baja a un módulo compartido: `components/it-manager/ui.tsx` para lo visual y `lib/formato.ts` + `lib/csv.ts` para lo puro. `tickets-view.tsx` (901 líneas, cuatro componentes) se parte en `components/it-manager/tickets/`. El layout del portal deja de reimplementar la resolución de permisos y llama al guard.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind con los tokens de `merlin-design-system.md`, lucide-react, vitest.

**Spec:** `docs/superpowers/specs/2026-08-21-it-manager-mejoras-design.md` (Parte B, secciones B5 y B7)

**Depende de:** `docs/superpowers/plans/2026-08-21-it-manager-nucleo.md` (este plan asume `lib/formato.ts`, `lib/it-manager/fechas.ts`, la nueva firma de `addComment`, `createTicketPublic` sin identidad del cliente, `tickets.created_by_email` y `getTicketsDeUsuario`).

## Global Constraints

- Todo el texto de interfaz, **en español**.
- Solo tokens del design system: `brand-*`, `ink-*`, `page`, `success-*`, `warning-*`, `error-*`, `info-*`, `shadow-2/8/12`, `rounded-sm/md`. Nunca `bg-blue-500` y similares en it-manager.
- Iconos de `lucide-react`, siempre con `strokeWidth={2}` y `aria-hidden`.
- CSP en enforcing: sin `<script>` inline, sin recursos de otros dominios. La descarga de CSV se hace con `URL.createObjectURL` de un `Blob` local, que la CSP no bloquea.
- Componentes de cliente solo donde hace falta (`'use client'`); las páginas siguen siendo Server Components.
- Tests con vitest solo para lo puro (`lib/**/*.test.ts`); los componentes se verifican con `npm run build` y prueba manual.

---

### Task 1: `lib/csv.ts` — exportación a CSV

**Files:**
- Create: `lib/csv.ts`
- Test: `lib/csv.test.ts`

**Interfaces:**
- Consumes: nada.
- Produces:
  - `type ColumnaCsv<T> = { encabezado: string; valor: (fila: T) => string | number | null | undefined }`
  - `generarCsv<T>(filas: T[], columnas: ColumnaCsv<T>[]): string`
  - `descargarCsv(nombreArchivo: string, contenido: string): void` — solo cliente.

- [ ] **Step 1: Write the failing test**

`lib/csv.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { generarCsv } from './csv'

interface Fila { nombre: string; monto: number; nota: string | null }

const columnas = [
  { encabezado: 'Nombre', valor: (f: Fila) => f.nombre },
  { encabezado: 'Monto',  valor: (f: Fila) => f.monto },
  { encabezado: 'Nota',   valor: (f: Fila) => f.nota },
]

describe('generarCsv', () => {
  it('escribe encabezados y filas', () => {
    const csv = generarCsv([{ nombre: 'Ana', monto: 10, nota: 'ok' }], columnas)
    expect(csv).toBe('Nombre,Monto,Nota\r\nAna,10,ok')
  })

  it('entrecomilla los valores con coma', () => {
    const csv = generarCsv([{ nombre: 'López, Ana', monto: 1, nota: null }], columnas)
    expect(csv).toContain('"López, Ana"')
  })

  it('duplica las comillas internas', () => {
    const csv = generarCsv([{ nombre: 'Ana "La Jefa"', monto: 1, nota: null }], columnas)
    expect(csv).toContain('"Ana ""La Jefa"""')
  })

  it('entrecomilla los valores con salto de línea', () => {
    const csv = generarCsv([{ nombre: 'linea1\nlinea2', monto: 1, nota: null }], columnas)
    expect(csv).toContain('"linea1\nlinea2"')
  })

  it('convierte null y undefined en cadena vacía', () => {
    const csv = generarCsv([{ nombre: 'Ana', monto: 0, nota: null }], columnas)
    expect(csv.split('\r\n')[1]).toBe('Ana,0,')
  })

  it('neutraliza las fórmulas para que Excel no las ejecute', () => {
    const csv = generarCsv([{ nombre: '=SUM(A1:A9)', monto: 1, nota: null }], columnas)
    expect(csv).toContain("'=SUM(A1:A9)")
  })

  it('con lista vacía deja solo los encabezados', () => {
    expect(generarCsv([], columnas)).toBe('Nombre,Monto,Nota')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/csv.test.ts`
Expected: FAIL — `Failed to resolve import "./csv"`

- [ ] **Step 3: Write minimal implementation**

`lib/csv.ts`:

```ts
export interface ColumnaCsv<T> {
  encabezado: string
  valor: (fila: T) => string | number | null | undefined
}

/**
 * Un valor que empieza por = + - @ lo interpreta Excel como fórmula. Se le
 * antepone una comilla simple para que se abra como texto.
 */
function neutralizarFormula(texto: string): string {
  return /^[=+\-@]/.test(texto) ? `'${texto}` : texto
}

function celda(valor: string | number | null | undefined): string {
  if (valor === null || valor === undefined) return ''
  const texto = neutralizarFormula(String(valor))
  return /[",\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto
}

export function generarCsv<T>(filas: T[], columnas: ColumnaCsv<T>[]): string {
  const lineas = [columnas.map(c => celda(c.encabezado)).join(',')]
  for (const fila of filas) {
    lineas.push(columnas.map(c => celda(c.valor(fila))).join(','))
  }
  return lineas.join('\r\n')
}

/**
 * Dispara la descarga en el navegador. El BOM al inicio hace que Excel en
 * Windows abra el archivo en UTF-8 y no rompa los acentos.
 */
export function descargarCsv(nombreArchivo: string, contenido: string): void {
  const blob = new Blob([`﻿${contenido}`], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombreArchivo.endsWith('.csv') ? nombreArchivo : `${nombreArchivo}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/csv.test.ts`
Expected: PASS (7 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/csv.ts lib/csv.test.ts
git commit -m "feat: helper de exportacion a CSV"
```

---

### Task 2: `components/it-manager/ui.tsx` — piezas compartidas

**Files:**
- Create: `components/it-manager/ui.tsx`

**Interfaces:**
- Consumes: `lib/csv.ts` (para `BotonExportar`), `lucide-react`.
- Produces:
  - `INP: string`
  - `useToast(): { toasts: ToastItem[]; show(msg: string, ok?: boolean): void }`
  - `<Toasts toasts={…} />`
  - `<Modal titulo ancho onClose pie>` — accesible
  - `<ConfirmDialog titulo mensaje consecuencias confirmar onConfirm onCancel pendiente />`
  - `useConfirm()` — hook para pedir confirmación sin `window.confirm`
  - `<Field label>`, `<InfoRow label>`
  - `<BotonExportar nombreArchivo onGenerar />`

- [ ] **Step 1: Escribir el módulo**

`components/it-manager/ui.tsx`:

```tsx
'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { CheckCircle, XCircle, X, AlertTriangle, Download } from 'lucide-react'
import { descargarCsv } from '@/lib/csv'

// Piezas compartidas del portal IT Manager. Antes `useToast` y la constante
// `INP` estaban copiadas en tres vistas (y `INP` una cuarta vez en el portal de
// Soporte), y cada modal reimplementaba su marco sin accesibilidad.

export const INP =
  'border border-brand-10 rounded-sm px-3 py-2 text-sm text-brand-100 outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full bg-ink-0'

// ─── Toasts ───────────────────────────────────────────────────
export interface ToastItem { id: number; msg: string; ok: boolean }

let siguienteToastId = 0

export function useToast() {
  const [toasts, setToasts] = useState<ToastItem[]>([])

  // Contador monótono en vez de Date.now(): dos toasts en el mismo
  // milisegundo compartían `key` de React.
  const show = useCallback((msg: string, ok = true) => {
    const id = siguienteToastId++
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
  titulo: string
  children: React.ReactNode
  onClose: () => void
  ancho?: string
  pie?: React.ReactNode
  /** Contenido extra bajo el título (pestañas, insignias…). */
  encabezado?: React.ReactNode
}) {
  const caja = useRef<HTMLDivElement>(null)
  const tituloId = useRef(`modal-titulo-${siguienteToastId++}`).current

  useEffect(() => {
    const previo = document.activeElement as HTMLElement | null

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return }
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
    // Enfocar el primer control del modal al abrir.
    const primero = caja.current?.querySelector<HTMLElement>(SELECTOR_ENFOCABLE)
    primero?.focus()

    return () => {
      document.removeEventListener('keydown', onKeyDown)
      previo?.focus()
    }
  }, [onClose])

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
            <h2 id={tituloId} className="font-bold text-brand-100 text-base leading-snug min-w-0">{titulo}</h2>
            <button
              onClick={onClose}
              aria-label="Cerrar"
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
```

- [ ] **Step 2: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: sin errores en `components/it-manager/ui.tsx`

- [ ] **Step 3: Commit**

```bash
git add components/it-manager/ui.tsx
git commit -m "feat(it-manager): modulo compartido de UI con modal accesible"
```

---

### Task 3: Partir `tickets-view.tsx`

**Files:**
- Create: `components/it-manager/tickets/sla.tsx` (mueve `SlaBadge` y `SLADashboard`)
- Create: `components/it-manager/tickets/meta.ts` (mueve `STATUS_META`, `PRIORITY_META`, `TYPE_META`, `STATUS_FLOW`, `VARIANT_CLASS`, `timeAgo`)
- Create: `components/it-manager/tickets/detalle-modal.tsx` (mueve `TicketDetailModal` + `DetailRow`)
- Create: `components/it-manager/tickets/crear-modal.tsx` (mueve `CreateTicketModal`)
- Modify: `components/it-manager/tickets-view.tsx` (queda solo la vista principal)
- Delete: nada — `tickets-view.tsx` sigue siendo el punto de entrada que importa `app/portales/it-manager/tickets/page.tsx`

**Interfaces:**
- `meta.ts` produce: `STATUS_META`, `PRIORITY_META`, `TYPE_META`, `STATUS_FLOW`, `VARIANT_CLASS`, `timeAgo(iso: string): string`.
- `sla.tsx` produce: `SlaBadge({ ticket })`, `SLADashboard({ tickets })`.
- `detalle-modal.tsx` produce: `TicketDetailModal({ ticket, canEdit, onClose, onUpdated })` — **ya no recibe `employees`/`assets`/`licenses`**: los pide a `/api/it-manager/catalogos` al abrir la pestaña de edición.
- `crear-modal.tsx` produce: `CreateTicketModal({ onClose, onCreated })` — igual, catálogos por API.

- [ ] **Step 1: Mover los metadatos**

Crear `components/it-manager/tickets/meta.ts` con las constantes de
`tickets-view.tsx` líneas 13-80 (`STATUS_META`, `PRIORITY_META`, `TYPE_META`,
`STATUS_FLOW`, `VARIANT_CLASS`, `timeAgo`), añadiendo `export` a cada una y el
import de tipos:

```ts
import type { TicketStatus, TicketPriority, TicketType } from '@/lib/it-manager/types'
```

- [ ] **Step 2: Mover el bloque de SLA**

Crear `components/it-manager/tickets/sla.tsx` con `'use client'` y los
componentes `SlaBadge` y `SLADashboard` de `tickets-view.tsx` líneas 83-172,
exportados. Imports:

```tsx
import { CheckCircle, XCircle, AlertTriangle, Clock, Timer, BarChart3, Zap } from 'lucide-react'
import { getSlaInfo, slaComplianceStats } from '@/lib/it-manager/sla'
import type { Ticket } from '@/lib/it-manager/types'
```

En `SLADashboard`, la tarjeta de "Prom. resolución" añade el aviso de los
resueltos sin fecha (campo `resueltosSinFecha` que introdujo el plan del
núcleo), debajo del valor:

```tsx
{stats.resueltosSinFecha > 0 && (
  <p className="text-[10px] text-warning-150 mt-0.5">
    {stats.resueltosSinFecha} resuelto(s) sin fecha registrada
  </p>
)}
```

- [ ] **Step 3: Hook de catálogos**

Crear `components/it-manager/tickets/use-catalogos.ts`:

```ts
'use client'
import { useState, useEffect } from 'react'
import type { Employee, Asset, License } from '@/lib/it-manager/types'

export interface Catalogos {
  employees: Pick<Employee, 'id' | 'first_name' | 'last_name' | 'email' | 'sede' | 'dept' | 'status'>[]
  assets:    Pick<Asset, 'id' | 'brand' | 'model' | 'serie' | 'type'>[]
  licenses:  Pick<License, 'id' | 'name' | 'plan'>[]
}

const VACIO: Catalogos = { employees: [], assets: [], licenses: [] }

/**
 * Catálogos para los `<select>` de los modales de tickets. La página los
 * precargaba completos en el servidor (empleados + equipos + licencias) solo
 * para esto; ahora se piden cuando de verdad se abre un modal.
 */
export function useCatalogos(activo: boolean): { catalogos: Catalogos; cargando: boolean } {
  const [catalogos, setCatalogos] = useState<Catalogos>(VACIO)
  const [cargando, setCargando] = useState(false)

  useEffect(() => {
    if (!activo) return
    const controlador = new AbortController()
    setCargando(true)
    fetch('/api/it-manager/catalogos', { signal: controlador.signal })
      .then(r => r.json())
      .then((d: Catalogos) => { setCatalogos(d); setCargando(false) })
      .catch(e => { if (e.name !== 'AbortError') setCargando(false) })
    return () => controlador.abort()
  }, [activo])

  return { catalogos, cargando }
}
```

- [ ] **Step 4: Mover el modal de detalle**

Crear `components/it-manager/tickets/detalle-modal.tsx` con
`TicketDetailModal` y `DetailRow` de `tickets-view.tsx` líneas 188-540, con
estos cambios:

1. El marco lo da `<Modal>` de `../ui`: se borra el `div` de overlay, el
   `div.bg-ink-0`, el botón de cerrar y el `div` del pie, y se pasan
   `titulo={ticket.title}`, `encabezado={…las insignias y las pestañas…}` y
   `pie={…los botones de flujo y Guardar/Cerrar…}`.
2. `useToast`/`Toasts` se importan de `../ui`; se borra la copia local.
3. Las props `employees`, `assets`, `licenses` desaparecen. En su lugar:
   ```tsx
   const { catalogos } = useCatalogos(tab === 'editar')
   const activeEmployees = catalogos.employees.filter(e => e.status === 'active')
   ```
   y los `<select>` usan `catalogos.assets` / `catalogos.licenses`.
   Se borran los alias muertos `const availableAssets = assets` y
   `const allLicenses = licenses`.
4. El `fetch` de comentarios usa `AbortController`:
   ```tsx
   useEffect(() => {
     const controlador = new AbortController()
     fetch(`/api/it-manager/ticket-comments?ticketId=${ticket.id}`, { signal: controlador.signal })
       .then(r => r.json())
       .then(setComments)
       .catch(e => { if (e.name !== 'AbortError') setComments([]) })
     return () => controlador.abort()
   }, [ticket.id])
   ```
5. **Se elimina el input de autor del comentario.** Se borran el estado
   `commentAuthor` y su `<input>`; el autor lo pone el servidor desde la
   sesión. `handleSendComment` queda:
   ```tsx
   function handleSendComment() {
     if (!commentText.trim()) return
     startTransition(async () => {
       const res = await addComment({ ticket_id: ticket.id, message: commentText.trim() })
       if (res.error) { show(res.error, false); return }
       setCommentText('')
       const updated = await fetch(`/api/it-manager/ticket-comments?ticketId=${ticket.id}`).then(r => r.json())
       setComments(updated)
       show('Comentario agregado')
     })
   }
   ```
   y el botón Enviar solo depende de `!commentText.trim() || isPending`.
6. `handleSaveEdit` pasa el objeto tal cual a `updateTicket(ticket.id, {…})`
   (la action ya valida con zod); se quitan los `as TicketType` / `as
   TicketPriority`.

- [ ] **Step 5: Mover el modal de creación**

Crear `components/it-manager/tickets/crear-modal.tsx` con
`CreateTicketModal` de `tickets-view.tsx` líneas 543-665, con:

1. Marco con `<Modal titulo="Nuevo Ticket" ancho="w-[580px]" …>`.
2. Catálogos con `useCatalogos(true)`.
3. **Se elimina el campo "Creado por"**: lo pone el servidor desde la sesión.
   Se borran del estado `created_by` y su `<input>`, y el `grid` que lo
   contenía pasa a una sola columna con "Asignar a".
4. `handleSubmit` deja de recortar a mano y llama `createTicket(form)`.

- [ ] **Step 6: Adelgazar `tickets-view.tsx`**

`components/it-manager/tickets-view.tsx` queda solo con la vista principal
(líneas 668-901), importando:

```tsx
import { STATUS_META, PRIORITY_META, TYPE_META, timeAgo } from './tickets/meta'
import { SlaBadge, SLADashboard } from './tickets/sla'
import { TicketDetailModal } from './tickets/detalle-modal'
import { CreateTicketModal } from './tickets/crear-modal'
import { useToast, Toasts, useConfirm } from './ui'
```

Cambios en la vista:

1. Las props `employees`, `assets` y `licenses` desaparecen: ya no se pasan a
   los modales. `Props` queda `{ tickets: Ticket[] }`.
2. `handleDelete` usa el diálogo en vez de `window.confirm`:
   ```tsx
   function handleDelete(t: Ticket) {
     pedir({
       titulo: `Eliminar ticket #${t.number}`,
       mensaje: `"${t.title}" se eliminará de forma permanente.`,
       consecuencias: ['Se eliminan también todos sus comentarios'],
       onConfirm: () => startTransition(async () => {
         const res = await deleteTicket(t.id)
         if (res.error) { show(res.error, false); return }
         show('Ticket eliminado')
         router.refresh()
       }),
     })
   }
   ```
   con `const { pedir, dialogo } = useConfirm()` y `{dialogo}` renderizado al
   final, junto a `<Toasts toasts={toasts} />`.
3. La búsqueda deja de recalcular `q.toLowerCase()` por elemento:
   ```tsx
   const qNorm = q.trim().toLowerCase()
   ```
   y dentro del filtro se usa `qNorm`.
4. Se añade el botón de exportar en la barra de herramientas, antes de "Nuevo
   Ticket":
   ```tsx
   <BotonExportar
     nombreArchivo="tickets-it"
     deshabilitado={filtered.length === 0}
     onGenerar={() => generarCsv(filtered, [
       { encabezado: 'Número',      valor: t => t.number },
       { encabezado: 'Título',      valor: t => t.title },
       { encabezado: 'Tipo',        valor: t => TYPE_META[t.type].label },
       { encabezado: 'Estado',      valor: t => STATUS_META[t.status].label },
       { encabezado: 'Prioridad',   valor: t => PRIORITY_META[t.priority].label },
       { encabezado: 'Empleado',    valor: t => (t.employee ? empName(t.employee) : '') },
       { encabezado: 'Sede',        valor: t => t.employee?.sede ?? '' },
       { encabezado: 'Asignado a',  valor: t => t.assigned_to },
       { encabezado: 'Reportó',     valor: t => t.created_by },
       { encabezado: 'Creado',      valor: t => new Date(t.created_at).toLocaleString('es-HN') },
       { encabezado: 'Resuelto',    valor: t => (t.resolved_at ? new Date(t.resolved_at).toLocaleString('es-HN') : '') },
       { encabezado: 'SLA',         valor: t => getSlaInfo(t).label },
     ])}
   />
   ```

- [ ] **Step 7: Simplificar la página de tickets**

`app/portales/it-manager/tickets/page.tsx` deja de cargar los catálogos:

```tsx
import { getTickets } from '@/lib/it-manager/ticket-queries'
import { TicketsView } from '@/components/it-manager/tickets-view'

export default async function TicketsPage() {
  const tickets = await getTickets()

  const open      = tickets.filter(t => t.status === 'abierto').length
  const progress  = tickets.filter(t => t.status === 'en_progreso').length
  const pending   = tickets.filter(t => t.status === 'pendiente').length
  const escalated = tickets.filter(t => t.status === 'escalado').length

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-brand-100">Tickets de Soporte</h1>
        <p className="text-sm text-ink-60 mt-0.5">
          {tickets.length} total ·{' '}
          {open > 0 && <span className="text-info-150 font-medium">{open} abiertos</span>}
          {open > 0 && (progress > 0 || pending > 0 || escalated > 0) && ' · '}
          {progress > 0 && <span className="text-warning-150 font-medium">{progress} en progreso</span>}
          {progress > 0 && (pending > 0 || escalated > 0) && ' · '}
          {pending > 0 && <span className="text-warning-150 font-medium">{pending} pendientes</span>}
          {pending > 0 && escalated > 0 && ' · '}
          {escalated > 0 && <span className="text-error-150 font-medium">{escalated} escalados</span>}
        </p>
      </div>
      <TicketsView tickets={tickets} />
    </div>
  )
}
```

- [ ] **Step 8: Verificar el build**

Run: `rm -rf .next && npm run build`
Expected: compila sin errores

- [ ] **Step 9: Commit**

```bash
git add components/it-manager/tickets components/it-manager/tickets-view.tsx app/portales/it-manager/tickets/page.tsx
git commit -m "refactor(it-manager): parte tickets-view y quita la identidad escrita a mano"
```

---

### Task 4: Las otras tres vistas usan el módulo compartido

**Files:**
- Modify: `components/it-manager/assets-view.tsx`
- Modify: `components/it-manager/employees-view.tsx`
- Modify: `components/it-manager/licenses-view.tsx`

**Interfaces:**
- Consumes: `INP`, `useToast`, `Toasts`, `Modal`, `useConfirm`, `Field`, `InfoRow`, `BotonExportar` de `./ui`; `moneda` de `@/lib/formato`; `generarCsv` de `@/lib/csv`; `diasHastaRenovacion`, `estadoRenovacion` de `@/lib/it-manager/fechas`.
- Produces: nada nuevo.

- [ ] **Step 1: `assets-view.tsx`**

1. Borrar la constante local `INP` (línea 13), el `interface ToastItem` y
   `function useToast` (líneas 39-48), y las funciones locales `Field` y
   `InfoRow`. Importar de `./ui`:
   ```tsx
   import { INP, useToast, Toasts, Modal, useConfirm, Field, InfoRow, BotonExportar } from './ui'
   import { moneda } from '@/lib/formato'
   import { generarCsv } from '@/lib/csv'
   ```
2. Sustituir el bloque de toasts del final del JSX por `<Toasts toasts={toasts} />`.
3. Envolver los modales de crear/editar/asignar en `<Modal>`.
4. `handleDelete` pasa a `pedir({...})`:
   ```tsx
   function handleDelete(a: Asset) {
     pedir({
       titulo: 'Eliminar equipo',
       mensaje: `${a.brand} ${a.model}${a.serie ? ` · ${a.serie}` : ''} se eliminará del inventario.`,
       consecuencias: [
         'Se pierde su historial de asignaciones',
         'Los tickets vinculados quedan sin equipo asociado',
       ],
       onConfirm: () => startTransition(async () => {
         const res = await deleteAsset(a.id)
         if (res.error) { show(res.error, false); return }
         show('Equipo eliminado')
         router.refresh()
       }),
     })
   }
   ```
   y renderizar `{dialogo}`.
5. Reemplazar los tres `$${…toLocaleString()}` (líneas 120, 306, 352) y el
   485 por `moneda(a.purchase_price)`.
6. Añadir el botón de exportar en la barra:
   ```tsx
   <BotonExportar
     nombreArchivo="inventario-equipos"
     deshabilitado={filtered.length === 0}
     onGenerar={() => generarCsv(filtered, [
       { encabezado: 'Tipo',        valor: a => a.type },
       { encabezado: 'Marca',       valor: a => a.brand },
       { encabezado: 'Modelo',      valor: a => a.model },
       { encabezado: 'Serie',       valor: a => a.serie },
       { encabezado: 'Etiqueta IT', valor: a => a.it_tag },
       { encabezado: 'AnyDesk',     valor: a => a.anydesk },
       { encabezado: 'Estado',      valor: a => STATUS_LABEL[a.status] ?? a.status },
       { encabezado: 'Asignado a',  valor: a => (a.employee ? empName(a.employee) : '') },
       { encabezado: 'Correo',      valor: a => a.employee?.email ?? '' },
       { encabezado: 'Compra',      valor: a => a.purchase_date ?? '' },
       { encabezado: 'Precio',      valor: a => a.purchase_price },
     ])}
   />
   ```

- [ ] **Step 2: `employees-view.tsx`**

Mismos seis puntos, con:

- `handleDelete` de empleado:
  ```tsx
  pedir({
    titulo: 'Eliminar usuario',
    mensaje: `${empName(e)} (${e.email}) se eliminará del portal.`,
    consecuencias: [
      'Sus equipos quedan liberados al inventario',
      'Se revocan todas sus licencias asignadas',
      'Sus tickets quedan sin usuario asociado',
      'Su historial de movimientos deja de estar vinculado a él',
    ],
    onConfirm: () => startTransition(async () => {
      const res = await deleteEmployee(e.id)
      if (res.error) { show(res.error, false); return }
      show('Usuario eliminado')
      router.refresh()
    }),
  })
  ```
- Línea 229: `${licAnnualCost(l).toFixed(0)}/año` → `{moneda(licAnnualCost(l))}/año`.
- Exportación:
  ```tsx
  <BotonExportar
    nombreArchivo="usuarios-it"
    deshabilitado={filtered.length === 0}
    onGenerar={() => generarCsv(filtered, [
      { encabezado: 'Nombre',    valor: e => e.first_name },
      { encabezado: 'Apellido',  valor: e => e.last_name },
      { encabezado: 'Correo',    valor: e => e.email },
      { encabezado: 'Sede',      valor: e => e.sede },
      { encabezado: 'Departamento', valor: e => e.dept },
      { encabezado: 'Estado',    valor: e => (e.status === 'active' ? 'Activo' : 'Inactivo') },
      { encabezado: 'Ingreso',   valor: e => e.start_date ?? '' },
      { encabezado: 'Salida',    valor: e => e.end_date ?? '' },
      { encabezado: 'Usuario',   valor: e => e.id_usuario },
      { encabezado: 'Equipos',   valor: e => assets.filter(a => a.assigned_to_id === e.id).length },
      { encabezado: 'Licencias', valor: e => allAssignments.filter(a => a.employee_id === e.id).length },
    ])}
  />
  ```

- [ ] **Step 3: `licenses-view.tsx`**

1. Borrar el `useToast`/`showToast` local y usar el de `./ui` (ojo: aquí la
   firma local es `showToast(msg, 'err')`; al migrar pasa a `show(msg, false)`
   en los cuatro sitios: líneas 259, 268, 278, 289).
2. `handleDelete` pasa de `confirm(...)` (línea 275) a `pedir({...})`:
   ```tsx
   pedir({
     titulo: 'Eliminar licencia',
     mensaje: `"${l.name}" se eliminará del catálogo.`,
     consecuencias: [
       `Se revocan sus ${l.assigned_count ?? 0} asignación(es) actuales`,
       'Los tickets vinculados quedan sin licencia asociada',
     ],
     onConfirm: () => startTransition(async () => { … }),
   })
   ```
3. Borrar la función local `daysUntilRenewal` (líneas 16-21) y usar
   `diasHastaRenovacion` de `@/lib/it-manager/fechas`. En `RenewalAlert` y en
   la línea 448, la clasificación pasa a `estadoRenovacion(dias)`.
4. Líneas 399 y 508: `$${…toFixed(0)}` → `{moneda(...)}`.
5. Exportación de licencias:
   ```tsx
   <BotonExportar
     nombreArchivo="licencias"
     deshabilitado={filtered.length === 0}
     onGenerar={() => generarCsv(filtered, [
       { encabezado: 'Licencia',   valor: l => l.name },
       { encabezado: 'Proveedor',  valor: l => l.provider },
       { encabezado: 'Plan',       valor: l => l.plan },
       { encabezado: 'Empresa',    valor: l => l.company },
       { encabezado: 'Ciclo',      valor: l => (l.billing_cycle === 'monthly' ? 'Mensual' : 'Anual') },
       { encabezado: 'Costo unitario', valor: l => l.cost_per_unit },
       { encabezado: 'Unidades',   valor: l => l.total_units },
       { encabezado: 'Asignadas',  valor: l => l.assigned_count ?? 0 },
       { encabezado: 'Costo anual total', valor: l => licAnnualCost(l) * l.total_units },
       { encabezado: 'Renovación', valor: l => l.renewal_date },
       { encabezado: 'Días para renovar', valor: l => diasHastaRenovacion(l.renewal_date) ?? '' },
       { encabezado: 'Forma de pago', valor: l => l.payment_method },
     ])}
   />
   ```

- [ ] **Step 4: Verificar el build**

Run: `rm -rf .next && npm run build`
Expected: compila sin errores

- [ ] **Step 5: Commit**

```bash
git add components/it-manager/assets-view.tsx components/it-manager/employees-view.tsx components/it-manager/licenses-view.tsx
git commit -m "refactor(it-manager): las vistas usan el modulo compartido y confirmacion propia"
```

---

### Task 5: Dashboard, costos y renovaciones — fechas, moneda y CSV

**Files:**
- Modify: `components/it-manager/dashboard-view.tsx`
- Modify: `components/it-manager/costs-view.tsx`
- Modify: `components/it-manager/renewals-view.tsx`
- Modify: `app/portales/it-manager/renewals/page.tsx`
- Modify: `app/portales/it-manager/costs/page.tsx`
- Modify: `components/it-manager/onboarding-wizard.tsx`
- Modify: `components/it-manager/offboarding-wizard.tsx`

**Interfaces:**
- Consumes: `diasHastaRenovacion`, `estadoRenovacion` de `@/lib/it-manager/fechas`; `moneda` de `@/lib/formato`; `generarCsv` de `@/lib/csv`; `BotonExportar` de `@/components/it-manager/ui`.
- Produces: `RenewalsView` deja de recibir `as any`: su prop pasa a `allLicenses: (License & { daysUntil: number })[]`. `CostsView` declara `assignments: Assignment[]` con el tipo que devuelve la consulta.

- [ ] **Step 1: `renewals/page.tsx` usa el helper y tipa la prop**

```tsx
import { getLicenses } from '@/lib/it-manager/queries'
import { RenewalsView } from '@/components/it-manager/renewals-view'
import { diasHastaRenovacion } from '@/lib/it-manager/fechas'

export default async function RenewalsPage() {
  const licenses = await getLicenses()

  const withDays = licenses
    .map(l => ({ ...l, daysUntil: diasHastaRenovacion(l.renewal_date) }))
    .filter((l): l is typeof l & { daysUntil: number } => l.daysUntil !== null)
    .sort((a, b) => a.daysUntil - b.daysUntil)

  const overdue  = withDays.filter(l => l.daysUntil < 0)
  const due30    = withDays.filter(l => l.daysUntil >= 0 && l.daysUntil <= 30)
  const due90    = withDays.filter(l => l.daysUntil > 30 && l.daysUntil <= 90)

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-brand-100">Renovaciones</h1>
        <p className="text-sm text-ink-60 mt-0.5">
          {overdue.length > 0 && <span className="text-error-100 font-semibold">{overdue.length} vencida{overdue.length > 1 ? 's' : ''} · </span>}
          {due30.length} en los próximos 30 días · {due90.length} en los próximos 90 días
        </p>
      </div>
      <RenewalsView allLicenses={withDays} />
    </div>
  )
}
```

Y en `components/it-manager/renewals-view.tsx`, la interfaz de props pasa a:

```tsx
import type { License } from '@/lib/it-manager/types'

interface Props {
  allLicenses: (License & { daysUntil: number; assigned_count?: number })[]
}
```

- [ ] **Step 2: `costs/page.tsx` sin `as any`**

En `components/it-manager/costs-view.tsx`, la `interface Assignment` ya
describe la forma que devuelve la consulta; basta exportarla:

```tsx
export interface Assignment {
  license_id: string
  employee_id: string
  assigned_date: string
  employee?: Pick<Employee, 'id' | 'first_name' | 'last_name' | 'email' | 'sede' | 'dept'> | null
}
```

y en `app/portales/it-manager/costs/page.tsx` cambiar la línea 21 por:

```tsx
<CostsView licenses={licenses} assignments={(assignments ?? []) as Assignment[]} />
```

con `import { CostsView, type Assignment } from '@/components/it-manager/costs-view'`.
Si `tsc` sigue quejándose por el tipo que infiere Supabase de la relación
anidada, dejar el cast a `Assignment[]` (que sí describe la forma real) en vez
de `any`.

- [ ] **Step 3: Moneda en un solo formato**

Reemplazar por `moneda(...)`:

- `components/it-manager/costs-view.tsx:21` — borrar la función local `fmt` y
  usar `moneda(n, { decimales: 2 })` donde se usaba `fmt(n)`.
- `components/it-manager/renewals-view.tsx:54` — `moneda(annualCost)`.
- `components/it-manager/renewals-view.tsx:151` — `moneda(totalDue90, { decimales: 2 })`.
- `components/it-manager/onboarding-wizard.tsx:325,376,387,392,396` — `moneda(...)`.
- `components/it-manager/offboarding-wizard.tsx:283,337,348,353` — `moneda(...)`.
- `components/it-manager/dashboard-view.tsx` — el monto de costo anual de
  licencias pasa por `moneda(...)`.

- [ ] **Step 4: El dashboard muestra el actor y clasifica renovaciones**

En `components/it-manager/dashboard-view.tsx`, la línea 131 muestra
`Vence: {l.renewal_date}`; añadir los días y el color según
`estadoRenovacion(l.daysUntil)`:

```tsx
<p className="text-[11px] text-ink-60 truncate">
  {l.company} · {l.provider} · Vence: {l.renewal_date}
  {' · '}
  <span className={
    estadoRenovacion(l.daysUntil) === 'urgente' ? 'text-error-150 font-semibold' :
    estadoRenovacion(l.daysUntil) === 'proxima' ? 'text-warning-150 font-medium' :
    'text-ink-60'
  }>
    {l.daysUntil === 0 ? 'hoy' : `en ${l.daysUntil} día${l.daysUntil === 1 ? '' : 's'}`}
  </span>
</p>
```

- [ ] **Step 5: CSV en los dos reportes**

`costs-view.tsx`, junto al selector de agrupación:

```tsx
<BotonExportar
  nombreArchivo="costos-licencias-por-usuario"
  deshabilitado={assignments.length === 0}
  onGenerar={() => generarCsv(assignments, [
    { encabezado: 'Usuario',      valor: a => (a.employee ? `${a.employee.first_name} ${a.employee.last_name}` : '') },
    { encabezado: 'Correo',       valor: a => a.employee?.email ?? '' },
    { encabezado: 'Sede',         valor: a => a.employee?.sede ?? '' },
    { encabezado: 'Departamento', valor: a => a.employee?.dept ?? '' },
    { encabezado: 'Licencia',     valor: a => licMap[a.license_id]?.name ?? '' },
    { encabezado: 'Empresa',      valor: a => licMap[a.license_id]?.company ?? '' },
    { encabezado: 'Costo anual',  valor: a => costPerAssignment(a.license_id) },
    { encabezado: 'Asignada el',  valor: a => a.assigned_date },
  ])}
/>
```

`renewals-view.tsx`, en la cabecera:

```tsx
<BotonExportar
  nombreArchivo="renovaciones"
  deshabilitado={allLicenses.length === 0}
  onGenerar={() => generarCsv(allLicenses, [
    { encabezado: 'Licencia',  valor: l => l.name },
    { encabezado: 'Empresa',   valor: l => l.company },
    { encabezado: 'Proveedor', valor: l => l.provider },
    { encabezado: 'Renovación', valor: l => l.renewal_date },
    { encabezado: 'Días',      valor: l => l.daysUntil },
    { encabezado: 'Estado',    valor: l => estadoRenovacion(l.daysUntil) },
    { encabezado: 'Unidades',  valor: l => l.total_units },
    { encabezado: 'Costo anual total', valor: l => licAnnualCost(l) * l.total_units },
    { encabezado: 'Forma de pago', valor: l => l.payment_method },
  ])}
/>
```

- [ ] **Step 6: Verificar el build**

Run: `rm -rf .next && npm run build`
Expected: compila sin errores y sin `as any` en las dos páginas

- [ ] **Step 7: Commit**

```bash
git add components/it-manager app/portales/it-manager/renewals/page.tsx app/portales/it-manager/costs/page.tsx
git commit -m "refactor(it-manager): fechas y moneda centralizadas, CSV en los reportes"
```

---

### Task 6: `activity-feed.tsx` — limpieza y actor visible

**Files:**
- Modify: `components/it-manager/activity-feed.tsx`

**Interfaces:**
- Consumes: `ActivityLog`, `ActivityType` de `@/lib/it-manager/types` (ya con `actor_email`).
- Produces: `ActivityFeed({ logs, compact })` y `AsyncActivityFeed({ url, compact })` — mismas firmas.

- [ ] **Step 1: Subir el import y borrar el wrapper**

1. Mover `import { useState, useEffect } from 'react'` (línea 102) al bloque de
   imports del inicio del archivo.
2. Borrar `AsyncActivityFeed` y renombrar `_Loader` a `AsyncActivityFeed`, con
   la misma firma `{ url, compact }`. (Era un wrapper que solo reenviaba las
   props.)

- [ ] **Step 2: Abortar el fetch al cambiar de `url`**

```tsx
export function AsyncActivityFeed({ url, compact }: AsyncFeedProps) {
  const [logs, setLogs] = useState<ActivityLog[] | null>(null)

  useEffect(() => {
    const controlador = new AbortController()
    setLogs(null)
    fetch(url, { signal: controlador.signal })
      .then(r => r.json())
      .then(setLogs)
      .catch(e => { if (e.name !== 'AbortError') setLogs([]) })
    return () => controlador.abort()
  }, [url])

  if (logs === null) {
    return <div className="text-center py-10 text-ink-60 text-sm">Cargando historial...</div>
  }
  return <ActivityFeed logs={logs} compact={compact} />
}
```

- [ ] **Step 3: Cubrir los tipos de actividad nuevos**

`META` pasa a `Partial<Record<ActivityType, …>>` y se le añaden las entradas
nuevas (el fallback de la línea 66 ya cubre lo que falte):

```tsx
export const META: Partial<Record<ActivityType, { icon: LucideIcon; bg: string; color: string; label: string }>> = {
  onboarding:      { icon: UserPlus,      bg: 'bg-success-10', color: 'text-success-150', label: 'Onboarding'    },
  offboarding:     { icon: UserMinus,     bg: 'bg-error-10',   color: 'text-error-150',   label: 'Offboarding'   },
  asset_assign:    { icon: Laptop,        bg: 'bg-info-10',    color: 'text-info-150',    label: 'Asignación'    },
  asset_return:    { icon: RotateCcw,     bg: 'bg-warning-10', color: 'text-warning-150', label: 'Devolución'    },
  license_assign:  { icon: KeyRound,      bg: 'bg-brand-10',   color: 'text-brand',       label: 'Lic. asignada' },
  license_revoke:  { icon: Trash2,        bg: 'bg-ink-10',     color: 'text-ink-60',      label: 'Lic. revocada' },
  employee_create: { icon: UserPlus,      bg: 'bg-success-10', color: 'text-success-150', label: 'Usuario nuevo' },
  employee_update: { icon: Pencil,        bg: 'bg-ink-10',     color: 'text-ink-60',      label: 'Usuario edit.' },
  employee_delete: { icon: UserMinus,     bg: 'bg-error-10',   color: 'text-error-150',   label: 'Usuario elim.' },
  asset_create:    { icon: Laptop,        bg: 'bg-success-10', color: 'text-success-150', label: 'Equipo nuevo'  },
  asset_update:    { icon: Pencil,        bg: 'bg-ink-10',     color: 'text-ink-60',      label: 'Equipo edit.'  },
  asset_delete:    { icon: Trash2,        bg: 'bg-error-10',   color: 'text-error-150',   label: 'Equipo elim.'  },
  license_create:  { icon: KeyRound,      bg: 'bg-success-10', color: 'text-success-150', label: 'Lic. nueva'    },
  license_update:  { icon: Pencil,        bg: 'bg-ink-10',     color: 'text-ink-60',      label: 'Lic. editada'  },
  license_delete:  { icon: Trash2,        bg: 'bg-error-10',   color: 'text-error-150',   label: 'Lic. eliminada'},
  ticket_create:   { icon: Ticket,        bg: 'bg-info-10',    color: 'text-info-150',    label: 'Ticket nuevo'  },
  ticket_update:   { icon: Pencil,        bg: 'bg-ink-10',     color: 'text-ink-60',      label: 'Ticket edit.'  },
  ticket_delete:   { icon: Trash2,        bg: 'bg-error-10',   color: 'text-error-150',   label: 'Ticket elim.'  },
  ticket_comment:  { icon: MessageCircle, bg: 'bg-brand-10',   color: 'text-brand',       label: 'Comentario'    },
}
```

Añadir `Pencil`, `Ticket` y `MessageCircle` al import de `lucide-react`.

- [ ] **Step 4: Mostrar quién hizo el movimiento**

En la fila del feed, bajo la descripción, la línea del empleado pasa a incluir
el actor:

```tsx
<p className="text-[10px] text-ink-60 mt-0.5">
  {log.employee && <>{log.employee.first_name} {log.employee.last_name}</>}
  {log.employee && log.actor_email && ' · '}
  {log.actor_email && <>por {log.actor_email}</>}
</p>
```

Y esa línea se renderiza cuando hay empleado **o** actor:
`{(log.employee || log.actor_email) && (…)}`.

- [ ] **Step 5: Verificar el build**

Run: `rm -rf .next && npm run build`
Expected: compila sin errores

- [ ] **Step 6: Commit**

```bash
git add components/it-manager/activity-feed.tsx
git commit -m "feat(it-manager): el historial muestra quien hizo cada movimiento"
```

---

### Task 7: Layout sin lógica duplicada, `loading` y `error`

**Files:**
- Modify: `app/portales/it-manager/layout.tsx`
- Modify: `lib/it-manager/guard.ts` (exportar también la etiqueta del rol)
- Create: `app/portales/it-manager/loading.tsx`
- Create: `app/portales/it-manager/error.tsx`

**Interfaces:**
- `requireITManagerPerms()` pasa a devolver `{ email, perms, esAdmin, rolDB }`, donde `rolDB` es el `PortalRoleDB | null` que ya consulta, para que el layout pueda pintar la etiqueta y el color sin repetir la consulta.

- [ ] **Step 1: El guard devuelve también el rol de BD**

En `lib/it-manager/guard.ts`, cambiar el tipo de retorno y el `return`:

```ts
import type { PortalRoleDB } from '@/lib/portal-admin/types'

export async function requireITManagerPerms(): Promise<{
  email: string
  perms: Perms
  esAdmin: boolean
  rolDB: PortalRoleDB | null
}> {
  …
  return { email, perms, esAdmin, rolDB: dbRole }
}
```

- [ ] **Step 2: El layout llama al guard**

`app/portales/it-manager/layout.tsx`:

```tsx
import { redirect } from 'next/navigation'
import { ITManagerSidebar } from '@/components/it-manager/sidebar'
import { RealtimeProvider } from '@/components/it-manager/realtime-provider'
import { PermissionProvider } from '@/components/it-manager/permission-context'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { ROLE_COLORS } from '@/lib/portal-admin/types'
import { Lock } from 'lucide-react'

export default async function ITManagerLayout({ children }: { children: React.ReactNode }) {
  // Antes este layout reimplementaba la resolución de permisos del guard: dos
  // copias de la misma lógica que podían divergir.
  let datos
  try {
    datos = await requireITManagerPerms()
  } catch {
    redirect('/portales?sin_acceso=it-manager')
  }

  const { perms, rolDB } = datos
  const isFullAdmin = perms.canCreate && perms.canEdit && perms.canDelete && perms.canTicket
  const bannerLabel = rolDB?.label ?? perms.role
  const bannerColor = rolDB ? (ROLE_COLORS[rolDB.color] ?? ROLE_COLORS.gray) : ROLE_COLORS.gray
  const bannerDesc = perms.canDelete
    ? 'sin límites de permisos'
    : perms.canCreate
    ? 'sin permisos para eliminar registros'
    : 'solo lectura, sin modificaciones'

  return (
    <PermissionProvider perms={perms}>
      <div className="flex h-screen overflow-hidden bg-page">
        <ITManagerSidebar />
        <RealtimeProvider>
          <main className="flex-1 overflow-y-auto flex flex-col">
            {!isFullAdmin && (
              <div className={`flex-shrink-0 flex items-center gap-2 px-5 py-2 text-xs font-medium border-b ${bannerColor.bg} ${bannerColor.text} ${bannerColor.border}`}>
                <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
                <span>Estás viendo IT Manager como <strong>{bannerLabel}</strong> — {bannerDesc}</span>
              </div>
            )}
            {children}
          </main>
        </RealtimeProvider>
      </div>
    </PermissionProvider>
  )
}
```

Nota: `requireITManagerPerms` lanza `'No autenticado'` cuando no hay sesión, y
la puerta de `proxy.ts` ya redirige a `/` en ese caso, así que el `catch` que
manda a `/portales?sin_acceso=it-manager` cubre el caso real (sesión válida sin
acceso al portal). `redirect()` lanza internamente, por eso va fuera del `try`
del cuerpo pero dentro del `catch`.

- [ ] **Step 3: Estado de carga**

`app/portales/it-manager/loading.tsx`:

```tsx
export default function Loading() {
  return (
    <div className="p-6" aria-busy="true" aria-live="polite">
      <div className="mb-6 space-y-2">
        <div className="h-6 w-52 rounded-sm bg-ink-10 animate-pulse" />
        <div className="h-4 w-72 rounded-sm bg-ink-10 animate-pulse" />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        {[0, 1, 2, 3].map(i => (
          <div key={i} className="rounded-md border border-brand-10 bg-ink-0 p-3.5">
            <div className="h-3 w-20 rounded-sm bg-ink-10 animate-pulse mb-2" />
            <div className="h-7 w-14 rounded-sm bg-ink-10 animate-pulse" />
          </div>
        ))}
      </div>
      <div className="space-y-2">
        {[0, 1, 2, 3, 4].map(i => (
          <div key={i} className="h-16 rounded-md border border-brand-10 bg-ink-0 animate-pulse" />
        ))}
      </div>
      <span className="sr-only">Cargando información del portal…</span>
    </div>
  )
}
```

- [ ] **Step 4: Límite de error**

`app/portales/it-manager/error.tsx`:

```tsx
'use client'

import { useEffect } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[it-manager] error de renderizado', error)
  }, [error])

  return (
    <div className="p-6">
      <div className="max-w-md mx-auto mt-16 text-center bg-ink-0 border border-brand-10 rounded-md shadow-2 px-6 py-10">
        <AlertTriangle className="w-10 h-10 mx-auto mb-4 text-warning-150" strokeWidth={1.75} aria-hidden />
        <h1 className="text-lg font-bold text-brand-100 mb-2">No se pudo cargar esta sección</h1>
        <p className="text-sm text-ink-60 mb-6">
          Hubo un problema al consultar la información. Vuelve a intentarlo; si
          sigue igual, avisa al equipo de IT.
        </p>
        <button
          onClick={reset}
          className="inline-flex items-center gap-1.5 bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 py-2.5 rounded-sm transition-colors"
        >
          <RotateCcw className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden />
          Reintentar
        </button>
        {error.digest && (
          <p className="mt-4 text-[10px] text-ink-40 font-mono">Referencia: {error.digest}</p>
        )}
      </div>
    </div>
  )
}
```

- [ ] **Step 5: Verificar el build**

Run: `rm -rf .next && npm run build`
Expected: compila sin errores

- [ ] **Step 6: Commit**

```bash
git add app/portales/it-manager/layout.tsx app/portales/it-manager/loading.tsx app/portales/it-manager/error.tsx lib/it-manager/guard.ts
git commit -m "refactor(it-manager): layout usa el guard y añade estados de carga y error"
```

---

### Task 8: Portal de Soporte — sin datos escritos a mano y con seguimiento

**Files:**
- Modify: `app/portales/soporte/page.tsx`
- Create: `app/portales/soporte/mis-tickets/page.tsx`
- Create: `components/soporte/mis-tickets-view.tsx`

**Interfaces:**
- Consumes: `createTicketPublic(input: unknown)` (nueva firma sin identidad), `getTicketsDeUsuario(email)`, `INP` de `@/components/it-manager/ui`, `STATUS_META`/`TYPE_META`/`timeAgo` de `@/components/it-manager/tickets/meta`.
- Produces: `MisTicketsView({ tickets })`.

- [ ] **Step 1: Quitar nombre y correo del formulario**

En `app/portales/soporte/page.tsx`:

1. Borrar la constante local `INP` (línea 17) e importarla de
   `@/components/it-manager/ui`.
2. Borrar `nombre` y `email` del estado `form`, sus dos `<input>` y las dos
   primeras comprobaciones de `validate()` (líneas 38-39). La identidad la pone
   el servidor desde la sesión.
3. `handleSubmit` pasa a:
   ```tsx
   const res = await createTicketPublic({
     title: form.titulo.trim(),
     description: form.descripcion.trim(),
     type: form.tipo,
     sede: form.sede,
   })
   if (res.error) { setError(res.error); return }
   setSubmitted(res.number!)
   ```
4. En la pantalla de confirmación, el texto "Guarda este número para dar
   seguimiento a tu solicitud con el departamento de IT." se sustituye por un
   enlace real:
   ```tsx
   <Link
     href="/portales/soporte/mis-tickets"
     className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand hover:text-brand-hover mb-6"
   >
     Ver el estado de mis solicitudes
     <ArrowRight className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden />
   </Link>
   ```
   (`Link` de `next/link`; `ArrowRight` ya está importado.)
5. Añadir el mismo enlace en la cabecera del formulario, para quien entra a
   consultar sin reportar nada.

- [ ] **Step 2: Página "Mis solicitudes"**

`app/portales/soporte/mis-tickets/page.tsx`:

```tsx
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { auth } from '@/auth'
import { getTicketsDeUsuario } from '@/lib/it-manager/ticket-queries'
import { MisTicketsView } from '@/components/soporte/mis-tickets-view'

export default async function MisTicketsPage() {
  const session = await auth()
  const email = session?.user?.email
  if (!email) redirect('/')

  const tickets = await getTicketsDeUsuario(email)

  return (
    <div className="min-h-screen bg-page">
      <div className="max-w-3xl mx-auto px-4 py-10">
        <Link
          href="/portales/soporte"
          className="inline-flex items-center gap-1.5 text-sm text-ink-60 hover:text-brand mb-6"
        >
          <ArrowLeft className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden />
          Reportar una solicitud
        </Link>

        <h1 className="text-2xl font-bold text-brand-100">Mis solicitudes</h1>
        <p className="text-sm text-ink-60 mt-1 mb-8">
          {tickets.length === 0
            ? 'Todavía no has reportado ninguna solicitud.'
            : `${tickets.length} solicitud${tickets.length === 1 ? '' : 'es'} reportada${tickets.length === 1 ? '' : 's'} con ${email}`}
        </p>

        <MisTicketsView tickets={tickets} />
      </div>
    </div>
  )
}
```

- [ ] **Step 3: Vista de solo lectura**

`components/soporte/mis-tickets-view.tsx`:

```tsx
'use client'

import { Ticket as TicketIcon, MessageCircle } from 'lucide-react'
import { STATUS_META, PRIORITY_META, TYPE_META, timeAgo } from '@/components/it-manager/tickets/meta'
import type { Ticket } from '@/lib/it-manager/types'

/**
 * Seguimiento para quien reportó el ticket: solo lectura, sin acciones de IT.
 * Antes la única pista era "guarda este número" en la pantalla de envío.
 */
export function MisTicketsView({ tickets }: { tickets: Ticket[] }) {
  if (tickets.length === 0) {
    return (
      <div className="text-center py-16 text-ink-60 bg-ink-0 border border-brand-10 rounded-md">
        <TicketIcon className="w-10 h-10 mx-auto mb-3 opacity-30" strokeWidth={1.75} aria-hidden />
        <p className="text-sm">Cuando reportes una solicitud, aparecerá aquí con su estado.</p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {tickets.map(t => {
        const sm = STATUS_META[t.status]
        const pm = PRIORITY_META[t.priority]
        const tm = TYPE_META[t.type]
        return (
          <div key={t.id} className="bg-ink-0 border border-brand-10 rounded-md px-4 py-3.5 shadow-2">
            <div className="flex items-center gap-2 mb-1.5 flex-wrap">
              <span className="text-xs font-mono font-semibold text-ink-60">#{t.number}</span>
              <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${sm.bg} ${sm.color}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${sm.dot}`} />{sm.label}
              </span>
              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${pm.bg} ${pm.color}`}>{pm.label}</span>
              <span className="text-xs text-ink-60">{tm.icon} {tm.label}</span>
            </div>

            <p className="font-semibold text-brand-100 text-sm leading-snug">{t.title}</p>
            {t.description && (
              <p className="text-xs text-ink-60 mt-1 whitespace-pre-wrap">{t.description}</p>
            )}

            <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-2 text-xs text-ink-60">
              <span>Reportado {timeAgo(t.created_at)}</span>
              {t.assigned_to && (
                <span className="inline-flex items-center gap-1">
                  <MessageCircle className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
                  Atiende {t.assigned_to}
                </span>
              )}
              {t.resolved_at && (
                <span className="text-success-150 font-medium">
                  Resuelto {timeAgo(t.resolved_at)}
                </span>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
```

- [ ] **Step 4: Verificar el build**

Run: `rm -rf .next && npm run build`
Expected: compila sin errores

- [ ] **Step 5: Commit**

```bash
git add app/portales/soporte components/soporte
git commit -m "feat(soporte): identidad desde la sesion y seguimiento de solicitudes propias"
```

---

## Verificación final

- [ ] `npx vitest run` → todos los tests pasan (incluidos los del plan del núcleo)
- [ ] `rm -rf .next && npm run build` → compila
- [ ] `npx tsc --noEmit` → limpio, sin `as any` en `app/portales/it-manager/`
- [ ] `grep -rn "window.confirm\|[^.]confirm(" components/it-manager app/portales/soporte` → sin resultados
- [ ] `grep -rn "function useToast" components/it-manager` → solo en `ui.tsx`
- [ ] `grep -rn "const INP" components/it-manager app/portales/soporte` → solo en `ui.tsx`
- [ ] Prueba manual: abrir un modal, cerrarlo con Escape y comprobar que el foco
      vuelve al botón que lo abrió
- [ ] Prueba manual: exportar CSV desde los cinco listados y abrirlos en Excel
      con acentos correctos
- [ ] Prueba manual: reportar desde `/portales/soporte` sin escribir nombre ni
      correo, y verlo en `/portales/soporte/mis-tickets`
