'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cambiarActivaTareaFirma } from '@/lib/rrhh/checklist-firmas-actions'
import { tareaTieneDocumento, type NombreDelCatalogo, type TareaFirmaChecklist, type TextoDelCatalogo, type TipoProcesoChecklist } from '@/lib/rrhh/checklist-firmas'
import { DOCUMENTO_PERDIDO, FormularioTareaFirma, SIN_CONEXION } from './checklist-firmas-form'

const PROCESOS: Array<{ tipo: TipoProcesoChecklist; titulo: string }> = [
  { tipo: 'onboarding', titulo: 'Onboarding' },
  { tipo: 'offboarding', titulo: 'Offboarding' },
]

/**
 * La checklist de firmas: las tareas de firma de Onboarding y Offboarding, agrupadas por proceso.
 * Solo la renderiza la página para `admin_rrhh`; las acciones vuelven a comprobar el rol.
 *
 * `editando` es el id de la tarea abierta, 'nueva' para el alta, o null. Los cambios no tocan los
 * procesos ya iniciados: por eso el aviso fijo.
 */
export function ChecklistFirmas({ tareas, catalogo, textos }: {
  tareas: TareaFirmaChecklist[]
  catalogo: NombreDelCatalogo[]
  textos: TextoDelCatalogo[]
}) {
  const router = useRouter()
  const [editando, setEditando] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)

  const pdfs = new Set(catalogo.map(n => n.nombre))
  const titulos = new Map(textos.map(t => [t.codigo, t.titulo]))

  /** Lo que se muestra del documento y si ya no existe en su catálogo. */
  function documentoDe(t: TareaFirmaChecklist): { nombre: string; perdido: boolean } {
    const tiene = tareaTieneDocumento({
      plantilla_firma_tipo: t.plantillaTipo, plantilla_firma_nombre: t.plantillaNombre, plantilla_firma_codigo: t.plantillaCodigo,
    })
    if (t.plantillaTipo === 'texto') {
      return { nombre: tiene ? (titulos.get(t.plantillaCodigo) ?? t.plantillaCodigo) : 'Sin documento', perdido: !titulos.has(t.plantillaCodigo) }
    }
    return { nombre: tiene ? t.plantillaNombre : 'Sin documento', perdido: !pdfs.has(t.plantillaNombre) }
  }

  async function cambiarActiva(t: TareaFirmaChecklist) {
    if (ocupado) return
    setOcupado(t.id)
    setError(null)
    setOk(null)
    try {
      const r = await cambiarActivaTareaFirma(t.id, !t.activo)
      if (!r.ok) { setError(r.error); return }
      setOk(t.activo ? 'Tarea desactivada.' : 'Tarea reactivada.')
      router.refresh()
    } catch {
      setError(SIN_CONEXION)
    } finally {
      setOcupado(null)
    }
  }

  function abrir(id: string) { setEditando(id); setError(null); setOk(null) }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-60 bg-brand-10 rounded-sm px-3 py-2">
          Los cambios aplican a los procesos que se inicien después
        </p>
        <Button icono={<Plus className="w-4 h-4" strokeWidth={2} aria-hidden />}
          disabled={editando !== null} onClick={() => abrir('nueva')}>
          Agregar tarea
        </Button>
      </div>

      {error && (
        <p className="text-sm text-error-150 bg-error-10 border border-error-150/25 rounded-sm px-4 py-3" role="alert">
          {error}
        </p>
      )}
      {ok && <p className="text-sm text-ink-60" role="status">{ok}</p>}

      {editando === 'nueva' && (
        <FormularioTareaFirma tarea={null} catalogo={catalogo} textos={textos}
          onCerrar={() => setEditando(null)} onGuardada={() => setOk('Tarea guardada.')} />
      )}

      {PROCESOS.map(p => {
        const delProceso = tareas.filter(t => t.tipo === p.tipo)
        return (
          <section key={p.tipo} aria-label={p.titulo} className="bg-ink-0 border border-brand-10 rounded-md">
            <header className="px-4 py-3 border-b border-brand-10">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60">{p.titulo}</h2>
            </header>
            {delProceso.length === 0 ? (
              <p className="px-4 py-4 text-sm text-ink-60">No hay tareas de firma en este proceso.</p>
            ) : (
              <ul className="divide-y divide-brand-10">
                {delProceso.map(t => {
                  const doc = documentoDe(t)
                  return (
                  <li key={t.id} className="px-4 py-3">
                    {editando === t.id ? (
                      <FormularioTareaFirma tarea={t} catalogo={catalogo} textos={textos}
                        onCerrar={() => setEditando(null)} onGuardada={() => setOk('Tarea guardada.')} />
                    ) : (
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-ink-100">{t.titulo}</p>
                          <p className="text-xs text-ink-60 mt-0.5">
                            {doc.nombre}
                            {' · '}Orden {t.orden}
                            {' · '}{t.carril === 'it' ? 'IT' : 'RRHH'}
                            {' · '}{t.obligatoria ? 'Obligatoria' : 'Opcional'}
                            {t.bloqueaCierre ? ' · Bloquea el cierre' : ''}
                          </p>
                          {doc.perdido && (
                            <p className="mt-1 text-xs text-error-150 flex items-start gap-1.5">
                              <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
                              {DOCUMENTO_PERDIDO}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`text-xs font-medium ${t.activo ? 'text-ink-100' : 'text-ink-40'}`}>
                            {t.activo ? 'Activa' : 'Desactivada'}
                          </span>
                          <Button variante="secundario" tamano="sm" aria-label={`Editar ${t.titulo}`}
                            disabled={editando !== null || ocupado !== null} onClick={() => abrir(t.id)}>
                            Editar
                          </Button>
                          <Button variante="secundario" tamano="sm" cargando={ocupado === t.id}
                            aria-label={`${t.activo ? 'Desactivar' : 'Reactivar'} ${t.titulo}`}
                            disabled={ocupado !== null} onClick={() => cambiarActiva(t)}>
                            {t.activo ? 'Desactivar' : 'Reactivar'}
                          </Button>
                        </div>
                      </div>
                    )}
                  </li>
                  )
                })}
              </ul>
            )}
          </section>
        )
      })}
    </div>
  )
}
