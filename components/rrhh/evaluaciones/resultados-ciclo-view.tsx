import Link from 'next/link'
import { clasesBoton } from '@/components/ui/button'
import type { LideresDelCiclo } from '@/lib/rrhh/evaluaciones/resultados-server'

/**
 * Lista de líderes de un ciclo para RRHH. Solo del servidor se importan TIPOS. Nunca se muestra
 * cuántas respuestas hay por líder: solo si ya hay resultados que se pueden abrir.
 */

const AVISO_VACIO = 'Los resultados se publican cuando el ciclo se cierra'
const AVISO_VACIO_CERRADO = 'Nadie evaluó a un líder en este ciclo'
const SIN_NOMBRE = 'Sin nombre en el padrón'

export function ResultadosCicloView({ datos, rutaBase }: { datos: LideresDelCiclo; rutaBase: string }) {
  const { ciclo, lideres } = datos
  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <header className="space-y-1">
        <h1 className="text-title text-brand-100">Resultados de liderazgo</h1>
        <p className="text-sm text-ink-60">{ciclo.nombre}</p>
      </header>

      {lideres.length === 0 ? (
        <p role="status" className="text-sm text-ink-100 bg-ink-10 rounded-md px-4 py-3">{ciclo.estado === 'cerrado' ? AVISO_VACIO_CERRADO : AVISO_VACIO}</p>
      ) : (
        <ul className="bg-ink-0 border border-brand-10 rounded-md divide-y divide-brand-10">
          {lideres.map(l => {
            const sinNombre = l.nombre === ''
            const enlazable = l.conResultados && !sinNombre
            return (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-sm font-medium ${sinNombre ? 'text-ink-60' : 'text-ink-100'}`}>
                    {sinNombre ? SIN_NOMBRE : l.nombre}
                  </span>
                  {l.conResultados ? (
                    <span className="rounded-full bg-success-10 text-success-200 text-xs font-medium px-2.5 py-1">Con resultados</span>
                  ) : (
                    <span className="rounded-full bg-ink-10 text-ink-60 text-xs font-medium px-2.5 py-1">Sin suficientes respuestas</span>
                  )}
                </div>
                {enlazable && (
                  <Link
                    href={`${rutaBase}/${l.id}`}
                    aria-label={`Ver resultados de ${l.nombre}`}
                    className={clasesBoton({ variante: 'secundario', tamano: 'tactil' })}
                  >
                    Ver
                  </Link>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
