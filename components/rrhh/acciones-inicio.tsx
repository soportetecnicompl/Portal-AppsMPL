import { CalendarPlus, FileText, HeartPulse, LifeBuoy } from 'lucide-react'
import { TarjetaAccion } from '@/components/ui/tarjeta-accion'

/**
 * Lo que una persona viene a HACER a RRHH, como botones grandes en su Inicio. Reemplaza a las diez
 * tarjetas de "Mi espacio": lo demás (desempeño, expediente, calendario, directorio, archivos)
 * está en el menú y no necesita repetirse aquí.
 *
 * «Pedir vacaciones o un permiso» va directo al flujo guiado, que ya pregunta el tipo; la antigua
 * puerta a /vacaciones era la bandeja de la jefatura.
 *
 * Los permisos se arman con el mismo criterio que el menú: reportar una incapacidad, no quien
 * administra el padrón; las constancias, todos menos el auditor.
 */
export function AccionesInicio({ puedeReportarIncapacidad, puedeTramites }: {
  puedeReportarIncapacidad: boolean
  puedeTramites: boolean
}) {
  return (
    <section aria-label="Qué quiere hacer">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <TarjetaAccion
          href="/portales/rrhh/mis-vacaciones/nueva"
          Icon={CalendarPlus}
          titulo="Pedir vacaciones o un permiso"
          descripcion="Elija el tipo y las fechas; sigue su camino hasta RRHH."
          destacada
        />
        {puedeReportarIncapacidad && (
          <TarjetaAccion
            href="/portales/rrhh/incapacidades"
            Icon={HeartPulse}
            titulo="Reportar una incapacidad"
            descripcion="Avise y adjunte su constancia médica."
          />
        )}
        {puedeTramites && (
          <TarjetaAccion
            href="/portales/rrhh/mis-tramites"
            Icon={FileText}
            titulo="Pedir una constancia"
            descripcion="Constancias y otros trámites con Recursos Humanos."
          />
        )}
        <TarjetaAccion
          href="/portales/soporte"
          Icon={LifeBuoy}
          titulo="Pedir soporte de TI"
          descripcion="Equipo, correo o accesos."
        />
      </div>
    </section>
  )
}
