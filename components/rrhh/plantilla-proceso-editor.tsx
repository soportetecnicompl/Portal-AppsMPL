'use client'
import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Plus } from 'lucide-react'
import { guardarTareaPlantilla, type TareaPlantilla } from '@/lib/rrhh/plantilla-proceso-actions'
import {
  CARRILES, CLASES, DATOS_REQUERIDOS, TIPOS_TICKET, claveUnica, type EntradaTarea, type TipoProceso,
} from '@/lib/rrhh/plantilla-proceso'
import { TIPOS_DOCUMENTO } from '@/lib/rrhh/documentos'
import type { Carril, ClaseTarea } from '@/lib/rrhh/procesos'
import { Button } from '@/components/ui/button'

/**
 * El editor de los pasos de los procesos de ingreso y de salida.
 *
 * Solo edita la plantilla: los procesos que ya están abiertos conservan los pasos con los que
 * nacieron (lo dice la línea bajo las pestañas). El servidor vuelve a validar todo; las reglas que
 * se repiten acá (qué campos se ven según la clase) son comodidad, no barrera.
 *
 * Pensado para el celular: cada campo mide 44 px de alto con texto de 16 px (que además evita el
 * zoom de iOS al enfocar) y desde `md` vuelve al tamaño de escritorio.
 */

const CAMPO = 'w-full min-h-11 md:min-h-0 px-3 py-2 rounded-sm border border-brand-20 bg-ink-0 text-base md:text-sm text-ink-100 outline-none focus:border-brand disabled:bg-coral-10 disabled:text-ink-60'

const CHIP_CLASE: Record<ClaseTarea, string> = {
  derivada: 'Automático', ticket: 'Ticket', declarativa: 'Manual', subida: 'Subida', firma: 'Firma',
}

const DATO_TEXTO: Record<string, string> = { num_ihss: 'pide número IHSS', num_rap: 'pide número RAP' }

interface Borrador {
  id?: string
  titulo: string
  carril: Carril
  clase: ClaseTarea
  tipo_documento: string
  dato_requerido: string
  ticket_type: string
  plantilla_firma_id: string
  orden: string
  obligatoria: boolean
  activo: boolean
  clave: string
}

function borradorDe(t: TareaPlantilla | null, siguienteOrden: number): Borrador {
  if (!t) {
    return {
      titulo: '', carril: 'rrhh', clase: 'declarativa', tipo_documento: '', dato_requerido: '', ticket_type: '', plantilla_firma_id: '',
      orden: String(siguienteOrden), obligatoria: true, activo: true, clave: '',
    }
  }
  return {
    id: t.id, titulo: t.titulo, carril: t.carril, clase: t.clase, tipo_documento: t.tipo_documento ?? '',
    dato_requerido: t.dato_requerido ?? '', ticket_type: t.ticket_type ?? '', plantilla_firma_id: t.plantilla_firma_id ?? '', orden: String(t.orden),
    obligatoria: t.obligatoria, activo: t.activo, clave: t.clave,
  }
}

function subtitulo(t: TareaPlantilla): string {
  return [
    t.obligatoria ? 'Obligatorio' : null,
    t.clase === 'subida' ? DATO_TEXTO[t.dato_requerido ?? ''] ?? null : null,
    `Orden ${t.orden}`,
  ].filter(Boolean).join(' · ')
}

export function PlantillaProcesoEditor({
  tipo, tareas, plantillasFirma,
}: {
  tipo: TipoProceso
  tareas: TareaPlantilla[]
  /** Las plantillas de firma activas: lo que puede elegir un paso de firma. */
  plantillasFirma: { id: string; nombre: string }[]
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [editando, setEditando] = useState<{ original: TareaPlantilla | null; b: Borrador } | null>(null)
  const [error, setError] = useState('')

  const ordenadas = [...tareas].sort((a, b) => a.orden - b.orden)
  const siguienteOrden = ordenadas.length === 0 ? 10 : ordenadas[ordenadas.length - 1]!.orden + 10

  function abrir(t: TareaPlantilla | null) {
    setError('')
    setEditando({ original: t, b: borradorDe(t, siguienteOrden) })
  }
  const cambiar = (parcial: Partial<Borrador>) =>
    setEditando(e => (e ? { ...e, b: { ...e.b, ...parcial } } : e))

  function guardar() {
    if (!editando) return
    const { original, b } = editando
    setError('')
    const orden = b.orden.trim() === '' ? NaN : Number(b.orden)
    if (!Number.isInteger(orden) || orden < 0 || orden > 9999) {
      setError('El orden debe ser un número entero entre 0 y 9999')
      return
    }
    const entrada: EntradaTarea = {
      id: original?.id,
      tipo_proceso: tipo,
      clave: original ? original.clave : claveUnica(b.titulo, tareas.map(t => t.clave)),
      titulo: b.titulo,
      carril: b.carril,
      clase: b.clase,
      orden,
      obligatoria: b.obligatoria,
      ticket_type: b.ticket_type,
      tipo_documento: b.tipo_documento,
      dato_requerido: b.dato_requerido,
      activo: b.activo,
      plantilla_firma_id: b.clase === 'firma' ? b.plantilla_firma_id || null : null,
    }
    startTransition(async () => {
      const r = await guardarTareaPlantilla(entrada)
      if (!r.ok) { setError(r.error); return }
      setEditando(null)
      router.refresh()
    })
  }

  const pestana = (valor: TipoProceso, texto: string) => (
    <Link
      href={`?tipo=${valor}`}
      aria-current={tipo === valor ? 'page' : undefined}
      className={`flex-1 min-h-11 flex items-center justify-center rounded-sm text-sm font-semibold ${
        tipo === valor ? 'bg-accent text-ink-0' : 'bg-brand-10 text-brand-100 hover:bg-brand-20'
      }`}
    >
      {texto}
    </Link>
  )

  return (
    <div className="space-y-4 max-w-2xl">
      <nav aria-label="Tipo de proceso" className="flex gap-2">
        {pestana('onboarding', 'Ingreso')}
        {pestana('offboarding', 'Salida')}
      </nav>
      <p className="text-sm text-ink-60">
        Los cambios valen para los procesos nuevos. Los que ya están abiertos no se tocan.
      </p>

      {editando ? (
        <Formulario
          editando={editando} plantillasFirma={plantillasFirma} cambiar={cambiar} error={error} pendiente={isPending}
          guardar={guardar} cancelar={() => { setEditando(null); setError('') }}
        />
      ) : (
        <>
          <ul className="space-y-2">
            {ordenadas.map(t => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => abrir(t)}
                  className={`w-full text-left min-h-11 px-4 py-3 rounded-md border border-brand-10 bg-ink-0 hover:border-brand-20 ${t.activo ? '' : 'opacity-60'}`}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-ink-100">{t.titulo}</span>
                    <span className="shrink-0 flex gap-1.5">
                      {!t.activo && (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-coral-10 text-ink-60">Desactivado</span>
                      )}
                      <span className="text-xs px-2 py-0.5 rounded-full bg-brand-10 text-brand-100">
                        {CARRILES.find(c => c.valor === t.carril)?.label} · {CHIP_CLASE[t.clase]}
                      </span>
                    </span>
                  </span>
                  <span className="block text-xs text-ink-60 mt-1">{subtitulo(t)}</span>
                </button>
              </li>
            ))}
          </ul>
          <Button tamano="tactil" className="w-full" icono={<Plus className="w-4 h-4" aria-hidden />} onClick={() => abrir(null)}>
            Agregar un paso
          </Button>
        </>
      )}
    </div>
  )
}

function Campo({ id, etiqueta, children }: { id: string; etiqueta: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="block mb-1 text-xs font-medium text-ink-60">{etiqueta}</label>
      {children}
    </div>
  )
}

function Formulario({
  editando, plantillasFirma, cambiar, error, pendiente, guardar, cancelar,
}: {
  plantillasFirma: { id: string; nombre: string }[]
  editando: { original: TareaPlantilla | null; b: Borrador }
  cambiar: (p: Partial<Borrador>) => void
  error: string
  pendiente: boolean
  guardar: () => void
  cancelar: () => void
}) {
  const { original, b } = editando
  // El documento que el paso ya pide, si es de firma: elegir «Sin cambios» lo conserva.
  const actual = original?.clase !== 'firma' ? ''
    : original.plantilla_firma_tipo === 'texto' ? 'texto ya elegido' : original.plantilla_firma_nombre ?? ''
  const bloqueada = original?.clase === 'derivada'
  // Una derivada ya existente conserva su clase; a un paso nuevo (o a uno que no lo es) no se le ofrece.
  const clases = CLASES.filter(c => c.valor !== 'derivada' || bloqueada)

  return (
    <form
      aria-label={original ? 'Editar paso' : 'Agregar un paso'}
      onSubmit={e => { e.preventDefault(); guardar() }}
      className="space-y-3 bg-ink-0 border border-brand-10 rounded-md p-4"
    >
      <Campo id="pp-titulo" etiqueta="Título">
        <input id="pp-titulo" className={CAMPO} value={b.titulo} onChange={e => cambiar({ titulo: e.target.value })} maxLength={120} />
      </Campo>

      <Campo id="pp-carril" etiqueta="Quién lo hace">
        <select id="pp-carril" className={CAMPO} value={b.carril} disabled={bloqueada}
                onChange={e => cambiar({ carril: e.target.value as Carril })}>
          {CARRILES.map(c => <option key={c.valor} value={c.valor}>{c.label}</option>)}
        </select>
      </Campo>

      <Campo id="pp-clase" etiqueta="Cómo se comprueba">
        <select id="pp-clase" className={CAMPO} value={b.clase} disabled={bloqueada}
                onChange={e => cambiar({ clase: e.target.value as ClaseTarea })}>
          {clases.map(c => <option key={c.valor} value={c.valor}>{c.label}</option>)}
        </select>
      </Campo>

      {(b.clase === 'subida' || b.clase === 'firma') && (
        <Campo id="pp-documento" etiqueta="Tipo de documento">
          <select id="pp-documento" className={CAMPO} value={b.tipo_documento}
                  onChange={e => cambiar({ tipo_documento: e.target.value })}>
            <option value="">Elige un tipo…</option>
            {TIPOS_DOCUMENTO.map(t => <option key={t.valor} value={t.valor}>{t.label}</option>)}
          </select>
        </Campo>
      )}

      {b.clase === 'firma' && (
        <Campo id="pp-firma" etiqueta="Documento a firmar">
          {plantillasFirma.length === 0 ? (
            <p className="text-sm text-error-150">Primero sube la plantilla en Plantillas</p>
          ) : (
            <select id="pp-firma" className={CAMPO} value={b.plantilla_firma_id}
                    onChange={e => cambiar({ plantilla_firma_id: e.target.value })}>
              <option value="">{actual ? `Sin cambios: ${actual}` : 'Elige un documento…'}</option>
              {plantillasFirma.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          )}
        </Campo>
      )}

      {b.clase === 'subida' && (
        <Campo id="pp-dato" etiqueta="Dato que se pide al subirlo">
          <select id="pp-dato" className={CAMPO} value={b.dato_requerido}
                  onChange={e => cambiar({ dato_requerido: e.target.value })}>
            {DATOS_REQUERIDOS.map(d => <option key={d.valor} value={d.valor}>{d.label}</option>)}
          </select>
        </Campo>
      )}

      {b.clase === 'ticket' && (
        <Campo id="pp-ticket" etiqueta="Tipo de ticket">
          <select id="pp-ticket" className={CAMPO} value={b.ticket_type}
                  onChange={e => cambiar({ ticket_type: e.target.value })}>
            <option value="">Elige un tipo…</option>
            {TIPOS_TICKET.map(t => <option key={t.valor} value={t.valor}>{t.label}</option>)}
          </select>
        </Campo>
      )}

      <Campo id="pp-orden" etiqueta="Orden">
        <input id="pp-orden" type="number" inputMode="numeric" className={CAMPO} value={b.orden}
               onChange={e => cambiar({ orden: e.target.value })} />
      </Campo>

      <label className="flex items-center gap-3 min-h-11 text-base md:text-sm text-ink-100">
        <input type="checkbox" className="w-5 h-5" checked={b.obligatoria}
               onChange={e => cambiar({ obligatoria: e.target.checked })} />
        Obligatorio
      </label>
      <label className="flex items-center gap-3 min-h-11 text-base md:text-sm text-ink-100">
        <input type="checkbox" className="w-5 h-5" checked={b.activo}
               onChange={e => cambiar({ activo: e.target.checked })} />
        Activo
      </label>

      {error && <p role="alert" className="text-sm text-error-150">{error}</p>}

      <div className="flex gap-2">
        <Button type="submit" tamano="tactil" className="flex-1" disabled={pendiente || (b.clase === 'firma' && plantillasFirma.length === 0)} cargando={pendiente}>Guardar</Button>
        <Button variante="secundario" tamano="tactil" className="flex-1" onClick={cancelar} disabled={pendiente}>Cancelar</Button>
      </div>
    </form>
  )
}
