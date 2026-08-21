import Link from 'next/link'
import { ChevronRight, CircleCheck, Lock, UserMinus, UserPlus, Workflow } from 'lucide-react'
import type { ProcesoEnLista } from '@/lib/rrhh/procesos-server'
import type { EstadoProceso } from '@/lib/rrhh/procesos'

/**
 * Los procesos de alta y baja en curso. Componente de SERVIDOR: no tiene estado ni acciones.
 *
 * El semáforo que se muestra acá es el **derivado**, no la columna `estado` de la base. Si alguien
 * le reasignó una licencia a una persona después de cerrar su baja, esta lista lo dice — porque
 * pregunta al inventario, no a un campo guardado.
 */

const ESTADO_META: Record<EstadoProceso, { label: string; chip: string; dot: string }> = {
  abierto:    { label: 'En curso',   chip: 'bg-info-10 text-info-150',       dot: 'bg-info-100'    },
  bloqueado:  { label: 'Bloqueado',  chip: 'bg-warning-10 text-warning-150', dot: 'bg-warning-100' },
  completado: { label: 'Completado', chip: 'bg-success-10 text-success-150', dot: 'bg-success-150' },
  cancelado:  { label: 'Cancelado',  chip: 'bg-ink-10 text-ink-40',          dot: 'bg-ink-40'      },
}

export function ProcesosView({ procesos, hoy }: { procesos: ProcesoEnLista[]; hoy: string }) {
  if (procesos.length === 0) {
    return (
      <div className="bg-ink-0 border border-brand-10 rounded-md p-10 text-center">
        <Workflow className="w-6 h-6 text-ink-40 mx-auto mb-2" strokeWidth={1.5} aria-hidden />
        <p className="text-sm text-ink-100 font-medium">No hay procesos de alta ni de baja.</p>
        <p className="text-sm text-ink-60 mt-1.5 max-w-md mx-auto leading-relaxed">
          Un onboarding se inicia al dar de alta a alguien en{' '}
          <Link href="/portales/rrhh/colaboradores"
                className="text-brand-100 hover:text-brand-hover underline decoration-brand-30">
            Colaboradores
          </Link>
          , o desde la ficha de la persona. Una baja se inicia desde su ficha.
        </p>
      </div>
    )
  }

  const bloqueados = procesos.filter(p => p.estadoReal === 'bloqueado')
  const totalBloqueado = bloqueados.reduce((n, p) => n + p.montoBloqueado, 0)

  return (
    <div className="space-y-4">
      {/*
        La cifra que hace que alguien mire esta pantalla. Es la suma de lo que la empresa sigue
        pagando por bajas que nadie terminó de cerrar: equipo sin devolver y licencias sin revocar.
      */}
      {totalBloqueado > 0 && (
        <div className="bg-warning-10 border border-warning-150/25 rounded-md px-4 py-3 flex items-start gap-2">
          <Lock className="w-4 h-4 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <p className="text-sm text-ink-60 leading-relaxed">
            <strong className="text-warning-200">
              {bloqueados.length === 1 ? 'Un proceso bloqueado' : `${bloqueados.length} procesos bloqueados`}
            </strong>{' '}
            retienen <strong className="text-warning-200">L {totalBloqueado.toLocaleString('es-HN')}</strong> en
            equipo sin devolver y licencias que se siguen pagando.
          </p>
        </div>
      )}

      <ul className="bg-ink-0 border border-brand-10 rounded-md divide-y divide-brand-10 overflow-hidden">
        {procesos.map(p => {
          const meta = ESTADO_META[p.estadoReal]
          const Icono = p.tipo === 'onboarding' ? UserPlus : UserMinus
          return (
            <li key={p.id}>
              <Link href={`/portales/rrhh/procesos/${p.id}`}
                    className="flex items-center gap-3 px-4 py-3 hover:bg-brand-10/40 transition-colors group">
                <span className={`w-8 h-8 rounded-full grid place-items-center shrink-0 ${
                  p.tipo === 'onboarding' ? 'bg-success-10 text-success-150' : 'bg-brand-10 text-brand-100'
                }`}>
                  <Icono className="w-4 h-4" strokeWidth={2} aria-hidden />
                </span>

                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-ink-100 truncate">
                    {p.colaborador}
                    <span className="text-ink-60 font-normal">
                      {' · '}{p.tipo === 'onboarding' ? 'Alta' : 'Baja'}
                      {p.sede && ` · ${p.sede}`}
                    </span>
                  </span>
                  <span className="block text-xs text-ink-60">
                    <Fecha proceso={p} hoy={hoy} />
                    {' · '}
                    {p.avance.completadas} de {p.avance.total} tareas
                    {p.avance.obligatoriasPendientes > 0 &&
                      ` · ${p.avance.obligatoriasPendientes} obligatorias pendientes`}
                  </span>
                  {/*
                    El monto del bloqueo va en la lista y no solo en el detalle: es lo que hace que
                    alguien entre. "1 bloqueo" se ignora; "L 36,500 sin devolver" no.
                  */}
                  {p.montoBloqueado > 0 && (
                    <span className="block text-xs text-warning-150 mt-0.5">
                      L {p.montoBloqueado.toLocaleString('es-HN')} retenidos ·{' '}
                      {p.bloqueos.map(b => b.motivo).join('; ')}
                    </span>
                  )}
                </span>

                <Barra avance={p.avance.porcentaje} />

                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${meta.chip}`}>
                  {meta.label}
                </span>
                <ChevronRight className="w-4 h-4 text-ink-40 group-hover:text-brand-100 transition-colors shrink-0"
                              strokeWidth={2} aria-hidden />
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/**
 * Cuántos días faltan para el ingreso o la salida.
 *
 * Un proceso vencido —la persona ya entró y su equipo no está listo— se marca en rojo. Es la
 * única urgencia real de esta pantalla.
 */
function Fecha({ proceso, hoy }: { proceso: ProcesoEnLista; hoy: string }) {
  if (!proceso.fecha_objetivo) return <span className="text-ink-40">Sin fecha</span>

  const d = proceso.diasRestantes
  const cerrado = proceso.estadoReal === 'completado' || proceso.estadoReal === 'cancelado'
  const verbo = proceso.tipo === 'onboarding' ? 'ingresa' : 'sale'
  const pasado = proceso.tipo === 'onboarding' ? 'ingresó' : 'salió'

  if (d === null || cerrado) return <>{proceso.fecha_objetivo}</>
  if (d < 0) {
    return (
      <span className="text-error-150 font-medium">
        {pasado} el {proceso.fecha_objetivo} · hace {Math.abs(d)} {Math.abs(d) === 1 ? 'día' : 'días'}
      </span>
    )
  }
  if (d === 0) return <span className="text-error-150 font-medium">{verbo} HOY</span>
  return (
    <span className={d <= 3 ? 'text-warning-150 font-medium' : ''}>
      {verbo} el {proceso.fecha_objetivo} · en {d} {d === 1 ? 'día' : 'días'}
      {/* `hoy` viene del servidor: la barra no cambia porque alguien mueva el reloj de su máquina. */}
      <span className="sr-only"> (calculado al {hoy})</span>
    </span>
  )
}

function Barra({ avance }: { avance: number }) {
  return (
    <span className="hidden sm:flex items-center gap-2 shrink-0 w-28" aria-hidden>
      <span className="flex-1 h-1.5 rounded-full bg-brand-10 overflow-hidden">
        <span
          className={`block h-full rounded-full ${avance === 100 ? 'bg-success-150' : 'bg-brand-60'}`}
          style={{ width: `${avance}%` }}
        />
      </span>
      <span className="text-xs text-ink-60 tabular-nums w-8 text-right">{avance}%</span>
      {avance === 100 && <CircleCheck className="w-3.5 h-3.5 text-success-150" strokeWidth={2} />}
    </span>
  )
}

export { ESTADO_META }
