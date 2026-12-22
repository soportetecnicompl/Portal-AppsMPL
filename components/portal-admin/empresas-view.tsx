'use client'
import { useState, useTransition } from 'react'
import { AlertCircle, Building2, Check, Plus, X } from 'lucide-react'
import type { EmpresaCompleta } from '@/lib/empresas/types'
import { CAMPOS_EMPRESA, datosPendientes } from '@/lib/portal-admin/empresa-datos'
import {
  alternarEmpresaActiva,
  crearEmpresa,
  editarEmpresa,
} from '@/lib/portal-admin/empresas-actions'

export function EmpresasView({ empresas }: { empresas: EmpresaCompleta[] }) {
  const [creando, setCreando] = useState(false)
  const [editando, setEditando] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pendiente, iniciar] = useTransition()

  const enviar = (accion: () => Promise<{ success: true } | { error: string }>) => {
    setError(null)
    iniciar(async () => {
      const r = await accion()
      if ('error' in r) setError(r.error)
      else {
        setCreando(false)
        setEditando(null)
      }
    })
  }

  return (
    <div className="space-y-4">
      {error && (
        <p
          role="alert"
          className="text-xs text-error-100 bg-error-10 border border-error-100/20 rounded-sm px-3 py-2 flex items-center gap-1.5"
        >
          <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={2} aria-hidden />
          {error}
        </p>
      )}

      <div className="bg-ink-0 border border-brand-10 rounded-sm shadow-2 divide-y divide-brand-10">
        {empresas.map(e => (
          <div key={e.id} className="px-4 py-3 flex items-center gap-3">
            <Building2 className="w-4 h-4 text-ink-40 shrink-0" strokeWidth={2} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-ink-100 truncate">
                {e.nombre}
                {e.codigo && <span className="ml-2 text-xs text-ink-40">{e.codigo}</span>}
                {e.es_principal && (
                  <span className="ml-2 text-[10px] uppercase tracking-wide text-brand-100">principal</span>
                )}
              </p>
              <p className="text-xs text-ink-40 truncate">
                {e.razon_social || 'Sin razón social'}
                {e.rtn && ` · RTN ${e.rtn}`}
              </p>
              {datosPendientes(e).length > 0 && (
                <p className="text-[11px] text-ink-60">
                  Pendiente de llenar: {datosPendientes(e).join(', ')}
                </p>
              )}
            </div>
            {!e.activo && <span className="text-xs text-ink-40">inactiva</span>}
            <button
              type="button"
              disabled={pendiente}
              onClick={() => setEditando(editando === e.id ? null : e.id)}
              className="text-xs text-ink-40 hover:text-brand-100 px-2 py-1 rounded-sm hover:bg-brand-10"
            >
              Editar
            </button>
            <button
              type="button"
              disabled={pendiente}
              onClick={() => enviar(() => alternarEmpresaActiva(e.id, !e.activo))}
              className="text-xs text-ink-40 hover:text-brand-100 px-2 py-1 rounded-sm hover:bg-brand-10"
            >
              {e.activo ? 'Desactivar' : 'Activar'}
            </button>
          </div>
        ))}
      </div>

      {/* Formulario de alta y de edición: mismos campos, distinta acción. */}
      {(creando || editando) && (
        <FormularioEmpresa
          empresa={editando ? empresas.find(e => e.id === editando) : undefined}
          pendiente={pendiente}
          onCancelar={() => { setCreando(false); setEditando(null); setError(null) }}
          onGuardar={datos =>
            enviar(() => (editando ? editarEmpresa(editando, datos) : crearEmpresa(datos)))
          }
        />
      )}

      {!creando && !editando && (
        <button
          type="button"
          onClick={() => setCreando(true)}
          className="flex items-center gap-2 text-sm text-brand-100 hover:underline"
        >
          <Plus className="w-4 h-4" strokeWidth={2} aria-hidden /> Agregar empresa
        </button>
      )}
    </div>
  )
}

function FormularioEmpresa({
  empresa, pendiente, onCancelar, onGuardar,
}: {
  empresa?: EmpresaCompleta
  pendiente: boolean
  onCancelar: () => void
  onGuardar: (datos: Record<string, string>) => void
}) {
  return (
    <form
      className="bg-ink-0 border border-brand-10 rounded-sm shadow-2 p-4 space-y-3"
      onSubmit={ev => {
        ev.preventDefault()
        const f = new FormData(ev.currentTarget)
        const nombres = ['nombre', 'codigo', ...CAMPOS_EMPRESA.map(c => c.campo)]
        onGuardar(Object.fromEntries(nombres.map(n => [n, String(f.get(n) ?? '')])))
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo nombre="nombre" etiqueta="Nombre" valor={empresa?.nombre} requerido />
        <Campo nombre="codigo" etiqueta="Código corto" valor={empresa?.codigo} ayuda="MPL, AISA, ACC" />
        {CAMPOS_EMPRESA.map(c => (
          <Campo key={c.campo} nombre={c.campo} etiqueta={c.etiqueta} valor={empresa?.[c.campo]} />
        ))}
      </div>
      <p className="text-[11px] text-ink-40">Solo el nombre es obligatorio; lo demás se puede llenar después.</p>
      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={pendiente}
          className="flex items-center gap-1.5 text-sm bg-brand-100 text-ink-0 px-3 py-1.5 rounded-sm disabled:opacity-50"
        >
          <Check className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
          {empresa ? 'Guardar' : 'Crear'}
        </button>
        <button
          type="button"
          onClick={onCancelar}
          className="flex items-center gap-1.5 text-sm text-ink-40 px-3 py-1.5 rounded-sm hover:bg-brand-10"
        >
          <X className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Cancelar
        </button>
      </div>
    </form>
  )
}

function Campo({
  nombre, etiqueta, valor, ayuda, requerido,
}: {
  nombre: string; etiqueta: string; valor?: string; ayuda?: string; requerido?: boolean
}) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-ink-60 mb-1">{etiqueta}</span>
      <input
        name={nombre}
        defaultValue={valor ?? ''}
        required={requerido}
        className="w-full text-sm border border-brand-10 rounded-sm px-2.5 py-1.5 focus:outline-none focus:border-brand-100"
      />
      {ayuda && <span className="block text-[11px] text-ink-40 mt-0.5">{ayuda}</span>}
    </label>
  )
}
