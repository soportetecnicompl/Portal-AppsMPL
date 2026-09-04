'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CircleCheck, FileText, TriangleAlert } from 'lucide-react'
import { MARCADORES, resolverPlantilla } from '@/lib/rrhh/contrato-documento'
import type { PlantillaContrato } from '@/lib/rrhh/contratos-documento-server'
import { guardarPlantillaContrato } from '@/lib/rrhh/contratos-documento-actions'

/**
 * La plantilla del contrato: el texto que MPL aprueba, con los datos variables marcados.
 *
 * ── Por qué está vacía de fábrica ──
 * Cada cláusula de un contrato de trabajo tiene consecuencias legales. Sembrar un texto "que suene
 * bien" sería redactar derecho laboral hondureño y ponerlo en producción sin que ningún abogado lo
 * lea. Acá se pega el contrato que MPL ya tiene aprobado y se reemplazan los datos de la persona
 * por {{marcadores}}.
 *
 * ── Los marcadores desconocidos se avisan al escribir, y no se rechazan ──
 * Un texto largo se escribe a medias. Rechazar el guardado por un marcador mal tecleado obligaría
 * a dejarlo perfecto antes de poder guardar. La barrera está donde importa: `generarContratoDocumento`
 * se niega a emitir un contrato con marcadores sin resolver.
 */

export function PlantillaContratoView({
  plantillas, puedeEditar,
}: {
  plantillas: PlantillaContrato[]
  puedeEditar: boolean
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [borradores, setBorradores] = useState<Record<string, string>>({})

  if (plantillas.length === 0) return null

  function textoDe(p: PlantillaContrato) {
    return borradores[p.id] ?? p.cuerpo
  }

  function guardar(p: PlantillaContrato) {
    setAviso(null)
    startTransition(async () => {
      const r = await guardarPlantillaContrato(p.id, textoDe(p))
      if (!r.ok) { setAviso({ msg: r.error, ok: false }); return }
      setAviso({ msg: 'Plantilla guardada', ok: true })
      setBorradores(b => {
        const { [p.id]: _, ...resto } = b
        return resto
      })
      router.refresh()
    })
  }

  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
      <div className="px-4 py-3 border-b border-brand-10">
        <h2 className="text-subtitle text-brand-100 flex items-center gap-1.5">
          <FileText className="w-4 h-4 text-brand-60" strokeWidth={2} aria-hidden />
          Plantilla del contrato
        </h2>
        <p className="text-xs text-ink-60 mt-0.5 leading-relaxed max-w-3xl">
          El texto del contrato individual de trabajo, con los datos de cada persona marcados. No
          viene escrito de fábrica: cada cláusula tiene consecuencias legales, así que acá se pega
          el contrato que MPL ya tiene aprobado por su abogado y se reemplazan los datos variables
          por marcadores.
        </p>
      </div>

      {aviso && (
        <div className={`flex items-center gap-2 px-4 py-2.5 text-sm border-b ${
          aviso.ok ? 'bg-success-10 text-success-200 border-success-150/25'
                   : 'bg-error-10 text-error-150 border-error-150/25'
        }`} role="status">
          {aviso.ok ? <CircleCheck className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
                    : <TriangleAlert className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />}
          {aviso.msg}
        </div>
      )}

      <div className="p-4 space-y-4">
        {/*
          El catálogo de marcadores, a la vista. Quien redacta tiene que poder ver qué puede usar
          sin abrir el código ni preguntarle a nadie.
        */}
        <details className="bg-page border border-brand-10 rounded-sm">
          <summary className="px-3 py-2 text-xs font-semibold text-brand-60 cursor-pointer">
            Marcadores disponibles ({MARCADORES.length})
          </summary>
          <ul className="px-3 pb-3 grid gap-1 sm:grid-cols-2">
            {MARCADORES.map(m => (
              <li key={m.clave} className="text-xs text-ink-60">
                <code className="text-ink-100">{`{{${m.clave}}}`}</code> — {m.descripcion}
              </li>
            ))}
          </ul>
        </details>

        {plantillas.map(p => {
          const texto = textoDe(p)
          const sucia = borradores[p.id] !== undefined
          // Se resuelve contra un objeto VACÍO a propósito: no interesa qué datos falten (eso
          // depende de cada persona), sólo qué marcadores no existen — que es un error del texto.
          const desconocidos = resolverPlantilla(texto, {}).desconocidos

          return (
            <div key={p.id} className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm text-ink-100 font-medium">{p.nombre}</p>
                {p.actualizado_por_email && (
                  <p className="text-[10px] text-ink-40">
                    Última vez guardada por {p.actualizado_por_email}
                  </p>
                )}
              </div>

              {puedeEditar ? (
                <>
                  <textarea
                    className="w-full h-72 px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 font-mono leading-relaxed outline-none focus:border-brand"
                    value={texto}
                    aria-label={`Texto de ${p.nombre}`}
                    placeholder="Pegá acá el contrato aprobado y reemplazá los datos de la persona por {{marcadores}}."
                    onChange={e => setBorradores(b => ({ ...b, [p.id]: e.target.value }))}
                  />

                  {desconocidos.length > 0 && (
                    <p className="text-xs text-warning-150 leading-relaxed">
                      Estos marcadores no existen y ningún contrato se va a poder generar mientras
                      estén: <strong>{desconocidos.join(', ')}</strong>. Casi siempre es un error de
                      tecleo.
                    </p>
                  )}

                  {texto.trim() === '' && (
                    <p className="text-xs text-warning-150">
                      Sin texto no se puede generar ningún contrato.
                    </p>
                  )}

                  <button type="button" disabled={!sucia || isPending} onClick={() => guardar(p)}
                          className="px-4 py-2 rounded-sm bg-brand-hover text-ink-0 text-sm font-semibold disabled:bg-coral-60 disabled:text-coral-30">
                    {isPending ? 'Guardando…' : 'Guardar plantilla'}
                  </button>
                </>
              ) : (
                <p className="text-sm text-ink-60">
                  {texto.trim() === ''
                    ? 'Todavía no se cargó el texto del contrato.'
                    : `${texto.length} caracteres cargados.`}
                </p>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
