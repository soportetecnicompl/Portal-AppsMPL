import { etiquetaSueldo } from '@/lib/rrhh/permisos-guiado/presentacion'

/** Con/sin sueldo de un permiso guiado, solo para leer: nunca es un control. */
export function EtiquetaSueldo({ solicitud }: {
  solicitud: { sueldo_propuesto?: 'con_sueldo' | 'sin_sueldo' | null; sueldo_confirmado?: 'con_sueldo' | 'sin_sueldo' | null }
}) {
  const texto = etiquetaSueldo(solicitud)
  if (!texto) return null
  return (
    <span className="inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full bg-ink-10 text-ink-60 mt-0.5">
      {texto}
    </span>
  )
}
