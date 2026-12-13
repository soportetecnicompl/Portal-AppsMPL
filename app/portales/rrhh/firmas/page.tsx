import { ShieldAlert } from 'lucide-react'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getBandejaFirmas, getPlantillasActivas } from '@/lib/firma/server'
import { BandejaFirmas } from '@/components/firma/bandeja-firmas'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { Migaja } from '@/components/migaja'

/**
 * La bandeja de firmas de RRHH: las solicitudes de firma de documentos y las plantillas.
 *
 * ── El permiso lo comprueba ESTA página ──
 * `getBandejaFirmas` no exige `canEdit` (no es una server action: recibe el ámbito y el alcance como
 * parámetros), así que sin esta puerta cualquiera con acceso al portal leería quién firmó qué. El
 * ámbito y el alcance salen del guard, nunca de la URL. Sin `canEdit` se muestra el motivo y NO se lee
 * nada de la base.
 *
 * Las plantillas solo se administran con alcance sobre toda la empresa (igual que los Archivos de la
 * empresa y que `registrarPlantillaFirma`): con otro alcance el panel explica por qué no hay formulario.
 */
export default async function FirmasPage() {
  const { perms, alcance, ambito } = await requireRrhhPerms()

  if (!perms.canEdit) {
    return (
      <div className="p-4 sm:p-6 space-y-5">
        <Migaja />
        <EstadoVacio
          icono={ShieldAlert}
          titulo="No tienes permiso para gestionar firmas"
          texto="La bandeja de firmas es de quien administra Recursos Humanos. Si la necesitas, pídele acceso a RRHH."
        />
      </div>
    )
  }

  const bandeja = await getBandejaFirmas(ambito, alcance)
  const plantillas = alcance.tipo === 'todos' ? await getPlantillasActivas(ambito) : null

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <Migaja />
      <header>
        <h1 className="text-title text-brand-100">Firmas</h1>
        <p className="text-sm text-ink-60 mt-1 max-w-2xl">
          Los documentos que se pidieron firmar por correo, de la más nueva a la más vieja. Una solicitud
          pendiente que pasó su fecha se ve vencida; reenviarla emite un enlace nuevo.
        </p>
      </header>

      {bandeja.ok ? (
        <BandejaFirmas
          filas={bandeja.filas}
          plantillas={plantillas === null ? null : plantillas.ok ? plantillas.plantillas : []}
          errorPlantillas={plantillas !== null && !plantillas.ok ? plantillas.error : undefined}
          consolidado={ambito.tipo === 'varias'}
        />
      ) : (
        <p className="text-sm text-error-150 bg-error-10 border border-error-150/25 rounded-sm px-4 py-3" role="alert">
          {bandeja.error}
        </p>
      )}
    </div>
  )
}
