import Link from 'next/link'
import { metaTipoAusencia } from '@/lib/rrhh/estados-solicitud'
import { rangoCorto } from '@/lib/rrhh/solicitudes-recientes'
import { saldoTrasAprobar, textoCoincidencias, type ContextoSolicitud } from '@/lib/rrhh/por-resolver-equipo'
import type { AccionesSolicitud } from '@/lib/rrhh/permisos-guiado/acciones'
import type { PorResolverEquipo, FilaEquipo } from '@/lib/rrhh/por-resolver-equipo'
import { AccionesGuiadas } from '@/components/rrhh/permisos/acciones-guiadas'

const CHIP = 'text-xs px-2 py-0.5 rounded-full'

/** Las pistas para decidir: saldo que le quedaría y quién más falta esas fechas. */
function Pistas({ solicitud: s, contexto }: { solicitud: FilaEquipo; contexto: ContextoSolicitud | undefined }) {
  if (!contexto) return null
  const queda = saldoTrasAprobar(contexto.saldoDisponible, s.dias_habiles)
  const coincidencia = textoCoincidencias(contexto.coinciden)
  if (queda === null && !coincidencia) return null
  return (
    <ul className="flex flex-wrap gap-1.5 mt-2" aria-label="Para decidir">
      {queda !== null && (
        queda >= 0
          ? <li className={`${CHIP} bg-success-10 text-success-150`}>Le quedarían {queda} {queda === 1 ? 'día' : 'días'}</li>
          : <li className={`${CHIP} bg-error-10 text-error-150`}>Excede su saldo por {-queda} {-queda === 1 ? 'día' : 'días'}</li>
      )}
      {coincidencia && <li className={`${CHIP} bg-warning-10 text-warning-150`}>{coincidencia}</li>}
    </ul>
  )
}

/**
 * «Por resolver de tu equipo»: lo que la jefatura tiene que decidir, arriba de su Inicio y con los
 * botones en la misma fila. Aprobar pasa la solicitud a RRHH sin que nadie más tenga que
 * encaminarla; rechazar pide el motivo.
 *
 * Los botones son los de la bandeja (`AccionesGuiadas`): cada acción vuelve a validar en el
 * servidor. Sin nada que resolver ni nada en la bandeja, la franja no aparece.
 */
export function PorResolverEquipoView<T extends FilaEquipo & {
  sueldo_propuesto?: 'con_sueldo' | 'sin_sueldo' | null
  sueldo_confirmado?: 'con_sueldo' | 'sin_sueldo' | null
}>({ datos, acciones, contexto = {} }: {
  datos: PorResolverEquipo<T>
  acciones: Record<string, AccionesSolicitud>
  /** Saldo y coincidencias por id de solicitud. Sin esto la fila sale sin esas pistas. */
  contexto?: Record<string, ContextoSolicitud>
}) {
  const { items, enBandeja } = datos
  if (items.length === 0 && enBandeja === 0) return null

  return (
    <section aria-labelledby="por-resolver-equipo" className="bg-warning-10/50 border border-warning-150/25 rounded-md overflow-hidden">
      <div className="px-4 py-3 border-b border-warning-150/25 flex items-center justify-between gap-3">
        <h2 id="por-resolver-equipo" className="text-sm font-semibold text-brand-100">
          Por resolver de tu equipo
          <span className="ml-2 text-xs font-semibold text-warning-150">{items.length + enBandeja}</span>
        </h2>
      </div>
      <ul className="divide-y divide-warning-150/15">
        {items.map(({ solicitud: s, pasaARrhh, diasEsperando }) => (
          <li key={s.id} className="px-4 py-3 flex flex-col gap-3 md:flex-row md:items-center md:gap-x-4">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-ink-100">
                <span className="font-semibold">{s.colaborador}</span>
                <span className="text-ink-60"> · {metaTipoAusencia(s.tipo).label} · {rangoCorto(s.desde, s.hasta)}</span>
                {s.dias_habiles !== null && (
                  <span className="text-ink-60 tabular-nums"> · {s.dias_habiles} {s.dias_habiles === 1 ? 'día' : 'días'}</span>
                )}
              </p>
              {s.motivo && (
                <p className="text-sm text-ink-100 mt-1 break-words line-clamp-2">«{s.motivo}»</p>
              )}
              <p className="text-xs text-ink-60 mt-1">
                {diasEsperando === 0 ? 'Llegó hoy' : `Espera tu respuesta hace ${diasEsperando} ${diasEsperando === 1 ? 'día' : 'días'}`}
                {!pasaARrhh && ' · queda resuelta contigo'}
              </p>
              <Pistas solicitud={s} contexto={contexto[s.id]} />
            </div>
            <AccionesGuiadas
              solicitud={s}
              acciones={acciones[s.id]!}
              etiquetaAprobar={pasaARrhh ? 'Aprobar y pasar a RRHH' : 'Aprobar'}
            />
          </li>
        ))}
      </ul>
      {enBandeja > 0 && (
        <p className="px-4 py-2.5 text-sm text-ink-60 border-t border-warning-150/15">
          {enBandeja === 1 ? 'Otra solicitud se resuelve' : `Otras ${enBandeja} solicitudes se resuelven`} en{' '}
          <Link href="/portales/rrhh/vacaciones" className="font-semibold text-accent hover:underline">la bandeja de solicitudes</Link>.
        </p>
      )}
    </section>
  )
}
