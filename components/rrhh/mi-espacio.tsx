import {
  CalendarPlus, CalendarRange, FolderOpen, HeartPulse, LifeBuoy, Plane, Target, UserRound, FileText, BookUser,
} from 'lucide-react'
import { TarjetaAccion } from '@/components/ui/tarjeta-accion'
import { RejillaAjustable } from '@/components/ui/rejilla-ajustable'

/**
 * "Mi espacio": lo que una persona hace en RRHH, en tarjetas, para ir directo a ello sin recorrer
 * el menú. Es la vista del colaborador; quien administra RRHH aterriza en otro lado.
 *
 * Todo son enlaces a pantallas que ya existen y ya validan lo suyo (pedir vacaciones, reportar una
 * incapacidad…): acá no hay formularios, por la misma razón que el tablero de abajo no los tiene.
 * Las tarjetas que dependen de un permiso se arman con el mismo criterio que el menú lateral
 * (reportar incapacidad: no quien administra el padrón; trámites: todos menos el auditor).
 */
export function MiEspacio({ puedeReportarIncapacidad, puedeTramites }: {
  puedeReportarIncapacidad: boolean
  puedeTramites: boolean
}) {
  return (
    <section aria-labelledby="mi-espacio-titulo">
      <h2 id="mi-espacio-titulo" className="text-sm font-semibold text-brand-100 mb-1">Mi espacio</h2>
      <p className="text-xs text-ink-60 mb-3">Lo que más se hace aquí, a un clic. Ajuste el tamaño y la orientación a su gusto.</p>
      <RejillaAjustable clave="rrhh_mi_espacio">
        <TarjetaAccion
          href="/portales/rrhh/vacaciones"
          Icon={CalendarPlus}
          titulo="Solicitar vacaciones"
          descripcion="Elija las fechas y envíe la solicitud a su jefatura."
          destacada
        />
        {puedeReportarIncapacidad && (
          <TarjetaAccion
            href="/portales/rrhh/incapacidades"
            Icon={HeartPulse}
            titulo="Reportar una incapacidad"
            descripcion="Avise de una incapacidad y adjunte su constancia."
          />
        )}
        <TarjetaAccion
          href="/portales/rrhh/mis-vacaciones"
          Icon={Plane}
          titulo="Mi saldo y mi historial"
          descripcion="Días disponibles, vencimientos y solicitudes anteriores."
        />
        <TarjetaAccion
          href="/portales/rrhh/desempeno"
          Icon={Target}
          titulo="Mi desempeño"
          descripcion="Sus evaluaciones y objetivos."
        />
        {puedeTramites && (
          <TarjetaAccion
            href="/portales/rrhh/mis-tramites"
            Icon={FileText}
            titulo="Mis trámites"
            descripcion="Constancias y otras solicitudes a Recursos Humanos."
          />
        )}
        <TarjetaAccion
          href="/portales/rrhh/mi-expediente"
          Icon={UserRound}
          titulo="Mi expediente"
          descripcion="Sus datos y documentos."
        />
        <TarjetaAccion
          href="/portales/rrhh/vacaciones/calendario"
          Icon={CalendarRange}
          titulo="Calendario"
          descripcion="Quién está fuera y cuándo."
        />
        <TarjetaAccion
          href="/portales/rrhh/directorio"
          Icon={BookUser}
          titulo="Directorio"
          descripcion="Encuentre a una persona de la empresa."
        />
        <TarjetaAccion
          href="/portales/rrhh/archivos"
          Icon={FolderOpen}
          titulo="Archivos"
          descripcion="Políticas y documentos de la empresa."
        />
        <TarjetaAccion
          href="/portales/soporte"
          Icon={LifeBuoy}
          titulo="Pedir soporte de TI"
          descripcion="Equipo, correo, accesos o cualquier problema técnico."
        />
      </RejillaAjustable>
    </section>
  )
}
