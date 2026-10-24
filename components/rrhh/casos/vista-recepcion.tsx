'use client'
import { useRef, useState, useTransition } from 'react'
import { Download } from 'lucide-react'
import { descargarDocumentoCaso } from '@/lib/rrhh/casos/atencion-actions'
import { TIPO_CASO_META, type VistaRecepcion } from '@/lib/rrhh/casos/tipos'
import { fechaLarga } from '@/lib/rrhh/tramites/marcadores'
import { Button } from '@/components/ui/button'

const FALLO = 'No se pudo preparar el archivo, inténtalo de nuevo'
const BOTON = 'min-h-11 md:min-h-0'

/**
 * Lo que ve el receptor al abrir un caso (Ruling 19): tipo, fecha de los hechos, descripción,
 * involucrados y los documentos de quien reporta. Nunca quién reportó: la vista ni lo trae. Solo
 * presentación: la apertura (y su rastro) ya la hizo `abrirParaRecibir`; descargar pide una URL de
 * 60 s por documento, en el clic.
 */
export function VistaRecepcionCaso({ vista, alCerrar }: { vista: VistaRecepcion; alCerrar: () => void }) {
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const enviando = useRef(false)

  function descargar(documentoId: string) {
    if (enviando.current) return
    enviando.current = true
    setError(null)
    startTransition(async () => {
      try {
        const r = await descargarDocumentoCaso(vista.id, documentoId)
        if (!r.ok) {
          setError(r.error)
          return
        }
        window.open(r.url, '_blank', 'noopener,noreferrer')
      } catch {
        setError(FALLO)
      } finally {
        enviando.current = false
      }
    })
  }

  return (
    <div className="space-y-4 rounded-md border border-brand-20 bg-page px-4 py-3">
      <div>
        <p className="text-sm font-semibold text-ink-100">{TIPO_CASO_META[vista.tipo].label}</p>
        <p className="text-xs text-ink-60 mt-0.5">
          {vista.fechaHechos ? `Hechos del ${fechaLarga(vista.fechaHechos)}` : 'Sin fecha de los hechos'}
        </p>
      </div>

      <section className="space-y-1">
        <h3 className="text-xs font-semibold text-ink-60">Descripción</h3>
        <p className="text-sm text-ink-100 whitespace-pre-wrap break-words">{vista.descripcion}</p>
      </section>

      <section className="space-y-1">
        <h3 className="text-xs font-semibold text-ink-60">Involucrados</h3>
        {vista.involucrados.length === 0 ? (
          <p className="text-sm text-ink-60">No se indicó a nadie.</p>
        ) : (
          <ul className="text-sm text-ink-100 list-disc pl-5">
            {vista.involucrados.map((nombre, i) => <li key={i}>{nombre}</li>)}
          </ul>
        )}
      </section>

      <section className="space-y-1">
        <h3 className="text-xs font-semibold text-ink-60">Documentos</h3>
        {vista.documentos.length === 0 ? (
          <p className="text-sm text-ink-60">Sin documentos.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {vista.documentos.map(d => (
              <li key={d.id}>
                <Button variante="terciario" onClick={() => descargar(d.id)} disabled={isPending}
                        icono={<Download className="w-4 h-4" aria-hidden />}
                        className={`${BOTON} w-full sm:w-auto justify-start break-all`}>
                  {d.nombre}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {error && <p role="alert" className="text-sm text-error-150">{error}</p>}

      <Button variante="secundario" onClick={alCerrar} className={`${BOTON} w-full sm:w-auto`}>Cerrar</Button>
    </div>
  )
}
