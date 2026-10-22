'use client'
import { useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { abrirParaRecibir } from '@/lib/rrhh/casos/atencion-actions'
import { ESTADO_CASO_META, RUTA_CASOS, TIPO_CASO_META, type FilaBandeja, type VistaRecepcion } from '@/lib/rrhh/casos/tipos'
import { fechaLarga } from '@/lib/rrhh/tramites/marcadores'
import { Button, clasesBoton } from '@/components/ui/button'
import { Declaracion } from './declaracion'
import { DesignarDialogo } from './designar-dialogo'
import { VistaRecepcionCaso } from './vista-recepcion'

const FALLO = 'No se pudo completar la acción en el caso, inténtalo de nuevo'
const BOTON = 'min-h-11 md:min-h-0'

/**
 * "Casos que atiendes": la bandeja de RRHH. Llega la proyección `FilaBandeja` (semana, nunca el día;
 * sin descripción ni quién reportó). Las acciones van por relación: el receptor "Abrir" y "Designar";
 * el gestor y el respaldo "Designar" y "Quitar"; el designado "Atender" (su página, Task 20).
 *
 * Nada se abre al pintar: abrir deja `abrir` en el rastro, así que solo pasa con el clic, por
 * `abrirParaRecibir`. Si la persona aún no declaró, "Abrir" muestra primero la declaración; decir que
 * sí la excusa del caso y la tarjeta sale de la lista.
 */
export function BandejaCasos({ filas }: { filas: FilaBandeja[] }) {
  const [fuera, setFuera] = useState<ReadonlySet<string>>(new Set())
  const visibles = filas.filter(f => !fuera.has(f.id))

  return (
    <section aria-labelledby="casos-atiendes-titulo" className="space-y-3">
      <h2 id="casos-atiendes-titulo" className="text-sm font-semibold text-ink-100">Casos que atiendes</h2>
      {visibles.length === 0 ? (
        <p className="text-sm text-ink-60">No tienes casos que atender.</p>
      ) : (
        <ul aria-labelledby="casos-atiendes-titulo" className="space-y-2">
          {visibles.map(f => (
            <TarjetaCaso key={f.id} fila={f} alExcusarse={() => setFuera(prev => new Set(prev).add(f.id))} />
          ))}
        </ul>
      )}
    </section>
  )
}

type Paso = { tipo: 'cerrado' } | { tipo: 'declarar' } | { tipo: 'abierto'; vista: VistaRecepcion }

function TarjetaCaso({ fila, alExcusarse }: { fila: FilaBandeja; alExcusarse: () => void }) {
  const router = useRouter()
  const [paso, setPaso] = useState<Paso>({ tipo: 'cerrado' })
  const [declarado, setDeclarado] = useState(fila.declarado)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const enviando = useRef(false)

  const tipo = TIPO_CASO_META[fila.tipo].label
  const estado = ESTADO_CASO_META[fila.estado].label
  const designados = fila.designados.length === 0
    ? 'Sin designar'
    : `Designado a ${fila.designados.map(d => d.nombre).join(', ')}`

  function abrir() {
    if (enviando.current) return
    enviando.current = true
    setError(null)
    startTransition(async () => {
      try {
        const r = await abrirParaRecibir(fila.id)
        if (!r.ok) {
          setError(r.error)
          return
        }
        setPaso({ tipo: 'abierto', vista: r.vista })
      } catch {
        setError(FALLO)
      } finally {
        enviando.current = false
      }
    })
  }

  function alDeclarar(involucrado: boolean) {
    if (involucrado) {
      alExcusarse()
      router.refresh()
      return
    }
    setDeclarado(true)
    setPaso({ tipo: 'cerrado' })
    abrir()
  }

  return (
    <li className="bg-ink-0 border border-brand-10 rounded-md px-4 py-3 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink-100">{tipo}</p>
          <p className="text-xs text-ink-60 mt-0.5">
            Semana del {fechaLarga(fila.semana)} · {fila.conNombre ? 'Con nombre' : 'Anónimo'}
          </p>
          <p className="text-xs text-ink-60 mt-0.5 break-words">{designados}</p>
        </div>
        <span className="text-xs font-medium text-brand-100 shrink-0">{estado}</span>
      </div>

      <div className="flex flex-wrap gap-2">
        {fila.relacion === 'designado' ? (
          <Link href={`${RUTA_CASOS}/atender/${fila.id}`} className={clasesBoton({ className: BOTON })}>
            Atender
          </Link>
        ) : (
          <>
            {fila.relacion === 'receptor' && paso.tipo === 'cerrado' && (
              <Button onClick={() => (declarado ? abrir() : setPaso({ tipo: 'declarar' }))} disabled={isPending}
                      className={BOTON}>
                Abrir
              </Button>
            )}
            <DesignarDialogo casoId={fila.id} designados={fila.designados} />
          </>
        )}
      </div>

      {error && <p role="alert" className="text-sm text-error-150">{error}</p>}
      {paso.tipo === 'declarar' && (
        <Declaracion casoId={fila.id} alDeclarar={alDeclarar} alCancelar={() => setPaso({ tipo: 'cerrado' })} />
      )}
      {paso.tipo === 'abierto' && <VistaRecepcionCaso vista={paso.vista} alCerrar={() => setPaso({ tipo: 'cerrado' })} />}
    </li>
  )
}
