import Link from 'next/link'
import { ChevronRight, ShieldAlert } from 'lucide-react'
import { ESTADO_CASO_META, RUTA_CASOS, TIPO_CASO_META, type FilaBandeja, type MiCasoEnLista } from '@/lib/rrhh/casos/tipos'
import { fechaLarga } from '@/lib/rrhh/tramites/marcadores'
import { clasesBoton } from '@/components/ui/button'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { BandejaCasos } from './bandeja-casos'

/**
 * La portada de Casos para quien reporta: reportar, seguir un caso anónimo con su código y la lista de
 * lo que reportó CON SU NOMBRE (los anónimos no salen aquí: se siguen solo con el código). Cada tarjeta
 * dice tipo, estado y día; nada de descripción, involucrados ni designados. Solo presentación: lo que
 * llega ya es la proyección `MiCasoEnLista`. A quien atiende casos de RRHH le sale arriba, además, su
 * bandeja ("Casos que atiendes"), con la proyección `FilaBandeja`. Si la bandeja no se pudo leer
 * (`bandejaFallo`), en su lugar va un aviso genérico, sin tapar nada de lo de quien reporta.
 */
export function CasosInicio({ misCasos, bandeja, bandejaFallo = false }: {
  misCasos: MiCasoEnLista[]
  bandeja: FilaBandeja[]
  bandejaFallo?: boolean
}) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row gap-3">
        <Link href={`${RUTA_CASOS}/reportar`}
              className={clasesBoton({ className: 'min-h-11 md:min-h-0 w-full sm:w-auto' })}>
          Reportar un caso
        </Link>
        <Link href={`${RUTA_CASOS}/seguimiento`}
              className={clasesBoton({ variante: 'secundario', className: 'min-h-11 md:min-h-0 w-full sm:w-auto' })}>
          Seguir con un código
        </Link>
      </div>

      {bandejaFallo ? (
        <section aria-labelledby="casos-atiendes-titulo" className="space-y-3">
          <h2 id="casos-atiendes-titulo" className="text-sm font-semibold text-ink-100">Casos que atiendes</h2>
          <p role="alert" className="text-sm text-error-150">No se pudo cargar tu bandeja. Inténtalo más tarde.</p>
        </section>
      ) : bandeja.length > 0 && <BandejaCasos filas={bandeja} />}

      <section aria-labelledby="mis-casos-titulo" className="space-y-3">
        <h2 id="mis-casos-titulo" className="text-sm font-semibold text-ink-100">Mis casos</h2>
        {misCasos.length === 0 ? (
          <EstadoVacio icono={ShieldAlert} titulo="No tienes casos reportados con tu nombre"
                       texto="Los casos que reportes con tu nombre aparecen aquí. Uno anónimo se sigue solo con su código." />
        ) : (
          <ul aria-labelledby="mis-casos-titulo" className="space-y-2">
            {misCasos.map(c => {
              const tipo = TIPO_CASO_META[c.tipo].label
              const estado = ESTADO_CASO_META[c.estado].label
              const dia = fechaLarga(c.creadoDia)
              return (
                <li key={c.id}>
                  <Link href={`${RUTA_CASOS}/mis/${c.id}`} aria-label={`${tipo}, ${estado}, reportado el ${dia}`}
                        className="flex items-center gap-3 min-h-11 md:min-h-0 bg-ink-0 border border-brand-10 rounded-md px-4 py-3 hover:border-brand-20 transition-colors">
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium text-ink-100">{tipo}</span>
                      <span className="block text-xs text-ink-60 mt-0.5">Reportado el {dia}</span>
                    </span>
                    <span className="text-xs font-medium text-brand-100 shrink-0">{estado}</span>
                    <ChevronRight className="w-4 h-4 text-ink-40 shrink-0" strokeWidth={2} aria-hidden />
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
