import Link from 'next/link'
import { CalendarRange, Clock, Plane, TriangleAlert, Users } from 'lucide-react'
import type { DiaCalendario } from '@/lib/rrhh/calendario'
import { DIAS_SEMANA } from '@/lib/rrhh/calendario'
import { metaTipoAusencia } from '@/lib/rrhh/estados-solicitud'
import type { Saldo } from '@/lib/rrhh/saldo'
import type { AusenteHoy, Pendiente, SalidaProxima } from '@/lib/rrhh/tablero'

/**
 * El tablero. Componente de SERVIDOR: sin estado y sin acciones, a propósito.
 *
 * Todo lo que se puede hacer —pedir vacaciones, reportar una incapacidad, aprobar— ya vive en su
 * pantalla con su validación. Acá hay enlaces a esas pantallas, no formularios: un tablero que
 * además fuera un formulario duplicaría esas reglas en un segundo lugar. Es la misma decisión que
 * tomó `MisVacacionesView`, y por el mismo motivo.
 *
 * El cálculo entero está en lib/rrhh/tablero.ts, que es puro y tiene tests. Acá sólo se dibuja.
 */
interface Props {
  saldo: Saldo | null
  vencimiento: { numero: number; dias: number; fecha: string } | null
  pendientes: Pendiente[]
  ausentes: AusenteHoy[]
  salidas: SalidaProxima[]
  ventanaDias: number
  semanas: DiaCalendario[][]
  mes: string
  hoy: string
}

export function TableroView({
  saldo, vencimiento, pendientes, ausentes, salidas, ventanaDias, semanas, mes, hoy,
}: Props) {
  return (
    <div className="space-y-4">
      {/* ── La tarjeta de vacaciones y los dos números que importan hoy ── */}
      <div className="grid gap-3 lg:grid-cols-[2fr_1fr_1fr]">
        <TarjetaVacaciones saldo={saldo} vencimiento={vencimiento} />
        <Tarjeta
          Icon={Clock}
          etiqueta="Pendientes de respuesta"
          valor={String(pendientes.length)}
          nota={pendientes.length === 0 ? 'Nada esperando' : undefined}
        />
        <Tarjeta
          Icon={Users}
          etiqueta="Fuera hoy"
          valor={String(ausentes.length)}
          nota={ausentes.length === 0 ? 'Nadie de tu equipo' : undefined}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-4">
          {pendientes.length > 0 && (
            <Panel titulo="Esperando respuesta" Icon={Clock}>
              <ul className="divide-y divide-brand-10">
                {pendientes.map(p => (
                  <li key={p.clave}>
                    <Link href={p.href}
                          className="flex min-h-11 flex-col gap-1 px-4 py-2.5 hover:bg-brand-10/40 transition-colors md:min-h-0">
                      <span className="flex items-start justify-between gap-3">
                        <span className="min-w-0 break-words text-sm font-medium text-ink-100">{p.etiqueta}</span>
                        {p.etapa && (
                          <span className="shrink-0 rounded-full bg-warning-10 px-2 py-0.5 text-xs text-warning-150">{p.etapa}</span>
                        )}
                      </span>
                      {p.detalle && <span className="text-xs text-ink-60 tabular-nums">{p.detalle}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          <Panel titulo="Fuera hoy" Icon={Users}>
            {ausentes.length === 0 ? (
              <Vacio>Hoy no falta nadie de tu equipo.</Vacio>
            ) : (
              <ul className="divide-y divide-brand-10">
                {ausentes.map(a => (
                  <li key={a.employeeId} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span className="text-sm text-ink-100">
                      {a.colaborador}
                      {a.soyYo && <span className="text-xs text-ink-40 ml-1.5">(usted)</span>}
                    </span>
                    <span className="flex gap-1 shrink-0">
                      {a.tipos.map(t => {
                        const m = metaTipoAusencia(t)
                        return (
                          <span key={t} className={`text-xs px-2 py-0.5 rounded-full ${m.chip}`}>
                            {m.label}
                          </span>
                        )
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel titulo={`Salen en los próximos ${ventanaDias} días`} Icon={CalendarRange}>
            {salidas.length === 0 ? (
              <Vacio>Nadie de tu equipo sale en las próximas dos semanas.</Vacio>
            ) : (
              <ul className="divide-y divide-brand-10">
                {salidas.map(s => {
                  const m = metaTipoAusencia(s.tipo)
                  return (
                    <li key={`${s.employeeId}:${s.desde}:${s.tipo}`}
                        className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <span className="min-w-0">
                        <span className="text-sm text-ink-100">
                          {s.colaborador}
                          {s.soyYo && <span className="text-xs text-ink-40 ml-1.5">(usted)</span>}
                        </span>
                        <span className="block text-xs text-ink-40 tabular-nums">
                          {s.desde} al {s.hasta} · {s.dias} {s.dias === 1 ? 'día' : 'días'}
                        </span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        <span className="text-xs text-ink-60 tabular-nums">
                          {s.enCuantosDias === 1 ? 'mañana' : `en ${s.enCuantosDias} días`}
                        </span>
                        <span className={`w-2 h-2 rounded-full ${m.dot}`} aria-label={m.label} />
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </Panel>
        </div>

        <MiniCalendario semanas={semanas} mes={mes} hoy={hoy} />
      </div>
    </div>
  )
}

/**
 * La tarjeta grande del tablero: los días de vacaciones disponibles, y lo único del saldo que
 * caduca. El vencimiento va acá, a la vista, porque es la razón por la que alguien pide vacaciones
 * ESTE mes en vez del que viene. Los anillos y el punto son el motivo de la marca (isotipo).
 */
function TarjetaVacaciones({ saldo, vencimiento }: {
  saldo: Saldo | null; vencimiento: { numero: number; dias: number; fecha: string } | null
}) {
  return (
    <section
      aria-label="Días de vacaciones disponibles"
      className="relative overflow-hidden rounded-md bg-gradient-brand-h text-ink-0 p-6 shadow-8"
    >
      <span aria-hidden className="absolute -right-16 -top-20 w-64 h-64 rounded-full border-[1.5px] border-ink-0/30" />
      <span aria-hidden className="absolute right-6 -top-8 w-36 h-36 rounded-full border-[1.5px] border-ink-0/30" />
      <span aria-hidden className="absolute right-[5.5rem] -top-[2.3rem] w-3.5 h-3.5 rounded-full bg-ink-0" />

      <p className="relative text-sm font-semibold text-ink-0/85 flex items-center gap-1.5">
        <Plane className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
        Días de vacaciones disponibles
      </p>
      <p className="relative mt-1 text-6xl font-bold tabular-nums leading-none">
        {saldo ? String(saldo.disponible) : '—'}
      </p>
      {saldo === null && (
        <p className="relative text-sm text-ink-0/85 mt-2">No se pudo calcular tu saldo. Recarga en un momento.</p>
      )}
      {vencimiento && (
        <p className="relative text-sm text-ink-0/90 mt-2 flex items-start gap-1.5">
          <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <span>
            <strong className="tabular-nums">
              {vencimiento.dias} {vencimiento.dias === 1 ? 'día' : 'días'}
            </strong>{' '}
            de tu período {vencimiento.numero} se vencen el{' '}
            <strong className="tabular-nums">{vencimiento.fecha}</strong>. Después de esa fecha se pierden.
          </span>
        </p>
      )}
      <Link
        href="/portales/rrhh/vacaciones"
        className="relative mt-4 inline-flex items-center h-9 px-4 rounded-pill bg-ink-0 text-brand-100 text-sm font-semibold hover:bg-accent-10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-0 focus-visible:ring-offset-2 focus-visible:ring-offset-brand-100"
      >
        Solicitar vacaciones
      </Link>
    </section>
  )
}

function Tarjeta({ Icon, etiqueta, valor, nota, destacada = false }: {
  Icon: typeof Plane; etiqueta: string; valor: string; nota?: string; destacada?: boolean
}) {
  return (
    <div className={`rounded-md border p-4 ${
      destacada ? 'bg-brand-10/40 border-brand-20' : 'bg-ink-0 border-brand-10'
    }`}>
      <div className="flex items-center gap-1.5 text-ink-60 text-xs font-medium">
        <Icon className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
        {etiqueta}
      </div>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${destacada ? 'text-brand-100' : 'text-ink-100'}`}>
        {valor}
      </p>
      {nota && <p className="text-xs text-ink-40 mt-0.5">{nota}</p>}
    </div>
  )
}

function Panel({ titulo, Icon, children }: {
  titulo: string; Icon: typeof Plane; children: React.ReactNode
}) {
  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
      <h2 className="flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-brand-100 border-b border-brand-10">
        <Icon className="w-4 h-4" strokeWidth={2} aria-hidden />
        {titulo}
      </h2>
      {children}
    </section>
  )
}

function Vacio({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-5 text-sm text-ink-40">{children}</p>
}

/**
 * El mes de un vistazo. No repite el calendario grande: no navega entre meses, no abre el detalle
 * del día y no lleva leyenda — para eso está el enlace de arriba.
 *
 * Lo que sí conserva es el punto de color por tipo, porque un día pintado sin decir de qué se lee
 * igual que un feriado.
 */
function MiniCalendario({ semanas, mes, hoy }: {
  semanas: DiaCalendario[][]; mes: string; hoy: string
}) {
  const etiqueta = new Date(`${mes}-01T00:00:00Z`).toLocaleDateString('es-HN', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  })

  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md p-3 h-fit">
      <h2 className="text-sm font-semibold text-brand-100 capitalize mb-2 px-1">{etiqueta}</h2>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {DIAS_SEMANA.map(d => (
          <span key={d} className="text-[10px] text-ink-40 font-medium py-1">{d.slice(0, 1)}</span>
        ))}
        {semanas.flat().map(dia => {
          const esHoy = dia.fecha === hoy
          return (
            <div key={dia.fecha}
                 title={dia.ausencias.length > 0
                   ? dia.ausencias.map(a => `${a.colaborador}: ${metaTipoAusencia(a.tipo).label}`).join('\n')
                   : undefined}
                 className={`aspect-square flex flex-col items-center justify-center rounded-sm text-[11px] tabular-nums ${
                   !dia.delMes ? 'text-ink-40/40'
                     : esHoy ? 'bg-brand-100 text-ink-0 font-bold'
                     : dia.feriado ? 'bg-brand-10 text-ink-60'
                     : 'text-ink-100'
                 }`}>
              {dia.dia}
              {/*
                Los puntos van SIEMPRE, también en los días de relleno de otro mes: una ausencia
                invisible se lee como un día en que no falta nadie.
              */}
              <span className="flex gap-px h-1 mt-px">
                {dia.ausencias.slice(0, 3).map((a, i) => (
                  <span key={i} className={`w-1 h-1 rounded-full ${
                    esHoy ? 'bg-ink-0' : metaTipoAusencia(a.tipo).dot
                  }`} />
                ))}
              </span>
            </div>
          )
        })}
      </div>
    </section>
  )
}
