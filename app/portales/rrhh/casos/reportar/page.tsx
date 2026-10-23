import Link from 'next/link'
import { ChevronLeft, ShieldAlert } from 'lucide-react'
import { opcionesDeReporte } from '@/lib/rrhh/casos/casos-actions'
import { requireCasos } from '@/lib/rrhh/casos/guard-casos'
import { RUTA_CASOS } from '@/lib/rrhh/casos/tipos'
import { ReportarCasoForm } from '@/components/rrhh/casos/reportar-caso-form'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { Migaja } from '@/components/migaja'

/**
 * Reportar un caso. La puerta es `requireCasos`, como en toda página de casos; las opciones las da
 * `opcionesDeReporte`: si falla (p. ej. sin ficha en el padrón) se muestra su mensaje en vez del
 * formulario. Al formulario
 * llegan solo `anonimoPermitido` y los nombres de la empresa para elegir involucrados (sin quien
 * reporta), nunca una fila del servidor.
 */
export default async function ReportarCasoPage() {
  await requireCasos()
  const opciones = await opcionesDeReporte()

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-2xl">
      <Migaja />
      <header className="space-y-2">
        <Link href={RUTA_CASOS} className="inline-flex items-center gap-1 min-h-11 md:min-h-0 text-sm text-ink-60 hover:text-brand-100 transition-colors">
          <ChevronLeft className="w-4 h-4" strokeWidth={2} aria-hidden />
          Volver a Casos
        </Link>
        <h1 className="text-title text-brand-100">Reportar un caso</h1>
        <p className="text-sm text-ink-60">
          Cuéntale a Recursos Humanos lo que pasó, con tu nombre o de forma anónima.
        </p>
      </header>
      {opciones.ok ? (
        <ReportarCasoForm anonimoPermitido={opciones.anonimoPermitido} personas={opciones.personas} />
      ) : (
        <EstadoVacio icono={ShieldAlert} titulo="No puedes reportar un caso ahora" texto={opciones.error} />
      )}
    </div>
  )
}
