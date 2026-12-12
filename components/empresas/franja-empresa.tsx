import { Building2, Lock } from 'lucide-react'
import { esConsolidado, type Ambito } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'
import { SelectorEmpresa } from './selector-empresa'

/**
 * La franja de contexto: en qué empresa estás parado y, si tenés más de una, el selector.
 *
 * Se muestra SIEMPRE, también para el admin total. RRHH la escondía cuando el usuario tenía todos
 * los permisos, porque era una advertencia de permisos limitados. Con multiempresa dejó de serlo:
 * saber en qué empresa estás es contexto que necesita todo el mundo, y quien ve las tres es
 * justamente quien más lo necesita.
 *
 * En CONSOLIDADO cambia de color, porque es un modo distinto: se lee y se compara, no se opera.
 * Los formularios de alta se desactivan en ese modo (`empresaParaEscribir` lanza), y el color es
 * lo que hace que eso no se lea como un error.
 *
 * `etiquetaRol` y `claseRol` son opcionales: RRHH ya tenía su propia franja de rol y la sigue
 * pasando; IT Manager no tiene una y no pasa nada.
 *
 * En el celular la franja pasa a la línea siguiente (`flex-wrap`) y el aviso del consolidado va
 * en su propia línea completa: con `ml-auto` en una sola fila, el texto quedaba apretado en una
 * columna de ~90px y la franja ocupaba media pantalla. Desde `md` queda como siempre, a la derecha.
 *
 * `detalle` es el texto que va después de la etiqueta del rol: RRHH lo usaba para el alcance
 * ("tu equipo", "toda la organización") y el aviso de compensación, y sin este hueco esa franja
 * perdería esa información al pasar por acá.
 */
export function FranjaEmpresa({
  ambito,
  empresas,
  puedeVerConsolidado,
  modulo,
  etiquetaRol,
  claseRol,
  detalle,
}: {
  ambito: Ambito
  empresas: Empresa[]
  puedeVerConsolidado: boolean
  modulo: string
  etiquetaRol?: string
  claseRol?: string
  detalle?: React.ReactNode
}) {
  const consolidado = esConsolidado(ambito)
  const clases = consolidado
    ? 'bg-warning-10 text-warning-200 border-warning-150/25'
    : (claseRol ?? 'bg-brand-10 text-ink-60 border-brand-10')

  return (
    <div
      className={`flex-shrink-0 flex flex-wrap items-center gap-x-2 gap-y-1 px-4 md:px-5 py-2 text-xs font-medium border-b ${clases}`}
    >
      {etiquetaRol ? (
        <>
          <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
          <span>
            Estás viendo {modulo} como <strong>{etiquetaRol}</strong>
            {detalle}
          </span>
        </>
      ) : (
        <Building2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
      )}

      <span className="text-ink-40" aria-hidden>
        ·
      </span>
      <SelectorEmpresa ambito={ambito} empresas={empresas} puedeVerConsolidado={puedeVerConsolidado} />

      {consolidado && (
        <span className="basis-full md:basis-auto md:ml-auto">
          Consolidado del grupo: solo lectura. Elegí una empresa para crear o modificar.
        </span>
      )}
    </div>
  )
}
