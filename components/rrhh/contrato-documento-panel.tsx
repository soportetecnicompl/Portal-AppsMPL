'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  CircleCheck, FileSignature, FileText, Printer, TriangleAlert,
} from 'lucide-react'
import type { ContratoDocumento } from '@/lib/rrhh/contratos-documento-server'
import type { Resolucion } from '@/lib/rrhh/contrato-documento'
import { firmarContrato, generarContratoDocumento } from '@/lib/rrhh/contratos-documento-actions'
import { Button } from '@/components/ui/button'

/**
 * El contrato como documento: generarlo, leerlo y firmarlo.
 *
 * ── Qué ve cada quien ──
 * RRHH ve la vista previa con lo que falta cargar y el botón de generar. La persona del contrato ve
 * el texto ya generado y el campo para firmar. Nadie ve el botón del otro, y eso no es lo que
 * protege nada: las dos acciones vuelven a decidir en el servidor.
 *
 * ── La vista previa muestra el "casi contrato" ──
 * Cuando falta un dato, en vez de un error que diga "faltan datos" se muestra el texto con las
 * marcas «FALTA: …» en su lugar. Es la diferencia entre saber que algo falta y ver dónde falta.
 */

interface Props {
  contratoId: string
  /** El documento ya generado, o null si todavía no existe. */
  documento: ContratoDocumento | null
  /** Cómo quedaría con los datos de hoy. null cuando quien mira no puede generarlo. */
  vistaPrevia: Resolucion | null
  /** Si hay plantilla cargada. Sin ella no hay contrato que generar, hay un papel en blanco. */
  hayPlantilla: boolean
  nombreDelColaborador: string
  puedeGenerar: boolean
  /** Si quien mira ES la persona del contrato. Lo resuelve el servidor contra el padrón. */
  esElTitular: boolean
}

export function ContratoDocumentoPanel({
  contratoId, documento, vistaPrevia, hayPlantilla, nombreDelColaborador,
  puedeGenerar, esElTitular,
}: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [nombre, setNombre] = useState('')

  function generar() {
    setError(null)
    startTransition(async () => {
      const r = await generarContratoDocumento(contratoId)
      if (!r.ok) { setError(r.error); return }
      router.refresh()
    })
  }

  function firmar() {
    setError(null)
    startTransition(async () => {
      const r = await firmarContrato(contratoId, nombre)
      if (!r.ok) { setError(r.error); return }
      setNombre('')
      router.refresh()
    })
  }

  // La vista previa y lo que le falta son de quien genera. La persona del contrato ve solo el texto ya
  // generado: un «no se puede generar» no le dice nada que pueda resolver, y la haría dudar al firmar.
  const previa = puedeGenerar && documento?.estado !== 'firmado' ? vistaPrevia : null
  const faltaAlgo =
    previa !== null && (previa.faltantes.length > 0 || previa.desconocidos.length > 0)

  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
      <header className="px-4 py-3 border-b border-brand-10 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-brand-60 flex items-center gap-1.5">
          <FileText className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
          Documento del contrato
        </h3>
        <div className="flex items-center gap-3">
          {documento && (
            <a href={`/portales/rrhh/contratos/${contratoId}/imprimir`} target="_blank"
               rel="noopener noreferrer"
               className="text-xs font-medium text-brand-100 hover:text-brand-hover inline-flex items-center gap-1">
              <Printer className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Imprimir o guardar PDF
            </a>
          )}
          <Estado documento={documento} />
        </div>
      </header>

      <div className="p-4 space-y-3">
        {!hayPlantilla && puedeGenerar && (
          <p className="text-sm text-warning-150 bg-warning-10 border border-warning-150/25 rounded-sm px-3 py-2 leading-relaxed">
            Todavía no hay una plantilla de contrato cargada. Se carga en <strong>Catálogos</strong>:
            se pega el texto que MPL ya tenga aprobado y se marcan los datos variables con
            {' '}<code className="text-xs">{'{{marcadores}}'}</code>. El texto no viene escrito de
            fábrica a propósito — cada cláusula de un contrato tiene consecuencias legales y ese
            texto lo aprueba el abogado de MPL, no el sistema.
          </p>
        )}

        {/*
          Lo que falta, ANTES del texto: quien va a generar el contrato necesita ver primero si
          puede, no descubrirlo al final de tres páginas.
        */}
        {faltaAlgo && (
          <div className="bg-warning-10 border border-warning-150/25 rounded-sm px-3 py-2.5 space-y-1">
            <p className="text-xs text-ink-60 flex items-start gap-1.5 leading-relaxed">
              <TriangleAlert className="w-3.5 h-3.5 text-warning-150 shrink-0 mt-px" strokeWidth={2} aria-hidden />
              <span>
                {documento
                  ? 'Este contrato no se puede regenerar todavía. El texto de abajo es el que ya se envió.'
                  : 'Este contrato no se puede generar todavía. En el texto de abajo, cada dato que falta aparece marcado en su lugar.'}
              </span>
            </p>
            {previa!.faltantes.length > 0 && (
              <p className="text-xs text-ink-60 pl-5">
                <strong>Faltan datos:</strong> {previa!.faltantes.join(', ')} — se cargan en el
                expediente, en el catálogo o en el contrato.
              </p>
            )}
            {previa!.desconocidos.length > 0 && (
              <p className="text-xs text-ink-60 pl-5">
                <strong>La plantilla usa marcadores que no existen:</strong>{' '}
                {previa!.desconocidos.join(', ')} — casi siempre es un error de tecleo.
              </p>
            )}
          </div>
        )}

        {/*
          El texto. Si ya hay documento se muestra el CONGELADO —lo que se firmó o se va a firmar—
          y no la vista previa: son dos cosas distintas y confundirlas haría que alguien firmara
          creyendo que firma lo que ve.
        */}
        {(documento || previa) && (
          <article className="bg-page border border-brand-10 rounded-sm px-4 py-3 max-h-[28rem] overflow-y-auto">
            <pre className="text-sm text-ink-100 whitespace-pre-wrap font-sans leading-relaxed">
              {documento ? documento.cuerpo : previa!.cuerpo}
            </pre>
          </article>
        )}

        {documento && (
          <p className="text-[10px] text-ink-40 leading-snug">
            Emitido por {documento.enviado_por_email} · huella{' '}
            <code className="tabular-nums">{documento.hash.slice(0, 16)}…</code> — sirve para
            comparar una copia impresa con la que quedó registrada.
          </p>
        )}

        {error && (
          <p className="text-sm text-error-150 bg-error-10 border border-error-150/25 rounded-sm px-3 py-2 leading-relaxed"
             role="alert">
            {error}
          </p>
        )}

        {/* ── Generar, para RRHH ── */}
        {puedeGenerar && documento?.estado !== 'firmado' && (
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={generar}
                    disabled={isPending || !hayPlantilla || faltaAlgo}>
              {isPending ? 'Generando…' : documento ? 'Regenerar y volver a enviar' : 'Generar y enviar a firma'}
            </Button>
            {documento && (
              <span className="text-xs text-ink-40">
                Regenerar reemplaza el texto con los datos de hoy. Mientras no esté firmado, no se
                pierde nada.
              </span>
            )}
          </div>
        )}

        {/* ── Firmar, sólo la persona del contrato ── */}
        {esElTitular && documento?.estado === 'enviado' && (
          <div className="bg-info-10 border border-info-150/25 rounded-sm px-3 py-3 space-y-2">
            <p className="text-xs text-ink-60 leading-relaxed">
              Al firmar quedan registrados tu nombre, tu correo y la fecha, junto con el texto
              exacto de arriba. Escribe tu nombre completo tal como aparece en el contrato:{' '}
              <strong className="text-ink-100">{nombreDelColaborador}</strong>.
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                className="flex-1 min-w-[14rem] px-3 py-2 rounded-sm border border-brand-20 bg-ink-0 text-sm text-ink-100 outline-none focus:border-brand"
                placeholder="Tu nombre completo"
                value={nombre} onChange={e => setNombre(e.target.value)}
              />
              <Button onClick={firmar} disabled={isPending || nombre.trim() === ''}>
                <FileSignature className="w-4 h-4" strokeWidth={2} aria-hidden />
                {isPending ? 'Firmando…' : 'Firmar'}
              </Button>
            </div>
          </div>
        )}

        {documento?.estado === 'firmado' && (
          <p className="text-xs text-success-200 bg-success-10 border border-success-150/25 rounded-sm px-3 py-2 flex items-start gap-1.5 leading-relaxed">
            <CircleCheck className="w-3.5 h-3.5 text-success-150 shrink-0 mt-px" strokeWidth={2} aria-hidden />
            <span>
              Firmado por <strong>{documento.nombre_firmante || documento.firmado_por_email}</strong>{' '}
              ({documento.firmado_por_email}) el{' '}
              {documento.firmado_el?.slice(0, 10)}. El texto ya no se puede modificar.
            </span>
          </p>
        )}

        {!documento && !puedeGenerar && (
          <p className="text-sm text-ink-60">
            Todavía no se generó el documento de este contrato.
          </p>
        )}
      </div>
    </section>
  )
}

function Estado({ documento }: { documento: ContratoDocumento | null }) {
  if (!documento) {
    return <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-ink-10 text-ink-40">Sin generar</span>
  }
  return documento.estado === 'firmado'
    ? <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-success-10 text-success-150">Firmado</span>
    : <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-warning-10 text-warning-150">Pendiente de firma</span>
}
