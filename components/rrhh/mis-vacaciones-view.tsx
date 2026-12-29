import Link from 'next/link'
import { CalendarDays, CircleAlert, Hourglass, Info, Plus, TriangleAlert } from 'lucide-react'
import type { SolicitudConPersona } from '@/lib/rrhh/solicitudes'
import type { SaldoDeColaborador } from '@/lib/rrhh/saldo-server'
import type { TramoAusencia } from '@/lib/rrhh/calendario'
import { ESTADO_SOLICITUD_META, metaTipoAusencia } from '@/lib/rrhh/estados-solicitud'
import type { Comentario } from '@/lib/rrhh/comentarios-server'
import { rangoDeSolicitud, textoDiasHabiles } from '@/lib/rrhh/permisos-guiado/presentacion'
import { ConversacionSolicitud } from '@/components/rrhh/conversacion-solicitud'
import type { Credito } from '@/lib/rrhh/creditos'
import { CreditosLista } from '@/components/rrhh/creditos-lista'
import { LibroMayorSaldo } from '@/components/rrhh/libro-mayor-saldo'
import { CancelarSolicitud } from '@/components/rrhh/permisos/cancelar-solicitud'
import { EtiquetaSueldo } from '@/components/rrhh/permisos/etiqueta-sueldo'
import { clasesBoton } from '@/components/ui/button'
import { SeguimientoSolicitud } from '@/components/rrhh/seguimiento-solicitud'

/** Las dos vistas de la pantalla. Van en la URL (`?vista=saldo`) para que se puedan enlazar y para no hidratar nada. */
export type VistaMisVacaciones = 'solicitudes' | 'saldo'

interface Props {
  miEmail: string
  /** Los hilos de cada solicitud, por id. */
  comentarios: Record<string, Comentario[]>
  saldo: SaldoDeColaborador | null
  vencimiento: { numero: number; dias: number; fecha: string } | null
  solicitudes: SolicitudConPersona[]
  directas: TramoAusencia[]
  startDate: string | null
  /**
   * Las solicitudes que esta persona puede cancelar, por id, con la vía que les corresponde
   * (`2` → `cancelarGuiada`, `1` → la de siempre). Lo decide el servidor con las mismas reglas que
   * las acciones; una que no está no muestra el botón.
   */
  cancelables?: Record<string, 1 | 2>
  /** Qué pestaña se muestra. Sin ella, "Mis solicitudes". */
  vista?: VistaMisVacaciones
  /** Mis días por compensación, con los rechazados y anulados. null: no se pudieron leer. */
  creditos?: Credito[] | null
}

/**
 * Autoservicio del colaborador. Componente de SERVIDOR: lo único interactivo es Cancelar, en su
 * propio componente de cliente.
 *
 * Pedir vive en /mis-vacaciones/nueva (el flujo guiado) y aprobar en /vacaciones. Esta responde
 * tres preguntas: cuántos días tengo, cuáles se me vencen, y qué pedí. Con/sin sueldo se muestra
 * como etiqueta: el colaborador nunca lo elige.
 */
export function MisVacacionesView({
  miEmail, comentarios, saldo, vencimiento, solicitudes, directas, startDate, cancelables = {},
  vista = 'solicitudes', creditos = [],
}: Props) {
  // El saldo y lo que depende de él van en su propio bloque: si no se pudo calcular, el error se acota ahí
  // y el resto de la pantalla (pedir, el historial, las ausencias de RRHH) sigue viva.
  const sinPeriodos = saldo !== null && saldo.saldo.detalle.length === 0

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/portales/rrhh/mis-vacaciones/nueva"
              className={clasesBoton({ tamano: 'tactil' })}>
          <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden /> Pedir vacaciones o permiso
        </Link>
        <Link href="/portales/rrhh/vacaciones/calendario"
              className="inline-flex items-center min-h-11 text-sm font-medium text-brand-100 hover:text-brand-hover underline decoration-brand-30">
          Ver quién más está fuera
        </Link>
      </div>

      <nav aria-label="Vistas" className="flex gap-1 border-b border-brand-10">
        <PestanaVista href="/portales/rrhh/mis-vacaciones" activa={vista === 'solicitudes'}>Mis solicitudes</PestanaVista>
        <PestanaVista href="/portales/rrhh/mis-vacaciones?vista=saldo" activa={vista === 'saldo'}>Mi saldo y mi historial</PestanaVista>
      </nav>

      {vista === 'saldo' && (
        saldo === null
          ? <SaldoNoCalculado />
          : <BloqueSaldo saldo={saldo} vencimiento={vencimiento} startDate={startDate} />
      )}
      {vista === 'saldo' && creditos === null && (
        <p role="alert" className="text-sm text-error-150">No se pudieron leer tus días por compensación. Recargá en un momento.</p>
      )}
      {vista === 'saldo' && creditos !== null && creditos.length > 0 && (
        <section className="bg-ink-0 border border-brand-10 rounded-md">
          <h2 className="px-4 py-3 border-b border-brand-10 text-xs font-semibold uppercase tracking-wide text-brand-60">
            Mis días por compensación
          </h2>
          <CreditosLista creditos={creditos.map(c => ({ ...c, puedeResolver: false }))} vacio="" etiqueta="Mis días por compensación" />
        </section>
      )}

      {vista === 'solicitudes' && (<>
      <section className="bg-ink-0 border border-brand-10 rounded-md">
        <header className="px-4 py-3 border-b border-brand-10">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60">
            Mis solicitudes
          </h2>
        </header>
        {solicitudes.length === 0 ? (
          <p className="px-4 py-8 text-sm text-ink-60 text-center">Todavía no pediste nada.</p>
        ) : (
          <ul className="divide-y divide-brand-10" aria-label="Mis solicitudes">
            {solicitudes.map(sol => {
              const meta = ESTADO_SOLICITUD_META[sol.estado]
              const porHoras = !!sol.hora_desde && !!sol.hora_hasta
              const viaCancelar = cancelables[sol.id]
              return (
                <li key={sol.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dot}`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-ink-100">
                      {metaTipoAusencia(sol.tipo).label}
                      <span className="text-ink-60">
                        {' · '}{rangoDeSolicitud(sol)}
                        {!porHoras && (
                          <>
                            {' · '}
                            <strong className="text-ink-100 tabular-nums">{sol.dias_habiles}</strong>{' '}
                            {textoDiasHabiles(sol.dias_habiles)}
                          </>
                        )}
                      </span>
                    </span>
                    <EtiquetaSueldo solicitud={sol} />
                    {sol.motivo && <span className="block text-xs text-ink-60">{sol.motivo}</span>}
                    {sol.destino && <span className="block text-xs text-ink-60 break-words">Destino: {sol.destino}</span>}
                    {sol.resolucion && (
                      <span className="block text-xs text-ink-40 mt-0.5">
                        {sol.aprobador_email}: {sol.resolucion}
                      </span>
                    )}
                    {sol.excepcion_anticipacion && (
                      <span className="block text-xs text-warning-150 mt-0.5">
                        Autorizada sin la anticipación mínima: {sol.excepcion_anticipacion}
                      </span>
                    )}
                    {sol.motivo_modificacion && (
                      <span className="block text-xs text-warning-150 mt-0.5">
                        Modificada por {sol.modificado_por_email}: {sol.motivo_modificacion}
                      </span>
                    )}
                  </span>
                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${meta.bg} ${meta.color}`}>
                    {meta.label}
                  </span>
                  {viaCancelar && <CancelarSolicitud solicitudId={sol.id} flujo={viaCancelar} />}
                  </div>
                  <div className="mt-2"><SeguimientoSolicitud estado={sol.estado} /></div>
                  {/*
                    El hilo de la conversación, acá también. Es donde el colaborador entra a ver en
                    qué va lo que pidió: si la respuesta de su jefatura vive sólo en la bandeja de
                    /vacaciones, la pregunta "¿podés mover al lunes?" no le llega nunca.
                  */}
                  <ConversacionSolicitud
                    solicitudId={sol.id}
                    comentarios={comentarios[sol.id] ?? []}
                    miEmail={miEmail}
                  />
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {/*
        Las incapacidades y las faltas las registra RRHH directamente: no hay solicitud, así que no
        aparecerían arriba. Van agrupadas en tramos porque la base guarda una fila por día y una
        incapacidad de cinco días serían cinco renglones idénticos.
      */}
      {directas.length > 0 && (
        <section className="bg-ink-0 border border-brand-10 rounded-md">
          <header className="px-4 py-3 border-b border-brand-10">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60">
              Ausencias registradas por Recursos Humanos
            </h2>
          </header>
          <ul className="divide-y divide-brand-10">
            {directas.map(t => {
              const meta = metaTipoAusencia(t.tipo)
              return (
                <li key={`${t.tipo}-${t.desde}`}
                    className="px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dot}`} aria-hidden />
                  <span className="text-sm text-ink-100">{meta.label}</span>
                  <span className="text-xs text-ink-60">
                    {t.desde === t.hasta ? t.desde : `${t.desde} a ${t.hasta}`} ·{' '}
                    <strong className="text-ink-100 tabular-nums">{t.dias}</strong>{' '}
                    {t.dias === 1 ? 'día' : 'días'}
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {saldo !== null && solicitudes.length === 0 && directas.length === 0 && !sinPeriodos && (
        <p className="text-xs text-ink-40 flex items-center gap-1.5 px-1">
          <CalendarDays className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
          No hay ausencias registradas a tu nombre.
        </p>
      )}
      </>)}
    </div>
  )
}

function PestanaVista({ href, activa, children }: { href: string; activa: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} aria-current={activa ? 'page' : undefined}
          className={`min-h-11 inline-flex items-center px-4 text-sm font-semibold border-b-2 -mb-px transition-colors ${
            activa ? 'border-accent text-brand-100' : 'border-transparent text-ink-60 hover:text-brand-100'}`}>
      {children}
    </Link>
  )
}

/** El saldo no se pudo calcular: ni un número ni un cero, que se leería como «no te quedan días». */
function SaldoNoCalculado() {
  return (
    <div role="alert" className="bg-ink-0 border border-brand-10 rounded-md p-8 text-center">
      <CircleAlert className="w-6 h-6 text-ink-40 mx-auto mb-3" strokeWidth={1.5} aria-hidden />
      <p className="text-sm text-ink-100 font-medium">No se pudo calcular tu saldo.</p>
      <p className="text-sm text-ink-60 mt-1">Recarga la página en un momento. Tus solicitudes siguen acá abajo.</p>
    </div>
  )
}

function BloqueSaldo({ saldo, vencimiento, startDate }: {
  saldo: SaldoDeColaborador
  vencimiento: Props['vencimiento']
  startDate: string | null
}) {
  const s = saldo.saldo
  const sinPeriodos = s.detalle.length === 0

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tarjeta etiqueta="Días disponibles" valor={s.disponible} destacada />
        <Tarjeta etiqueta="Días tomados" valor={s.tomado} />
        <Tarjeta etiqueta="Días vencidos" valor={s.vencido} alerta={s.vencido > 0} />
        <Tarjeta etiqueta="Tomados de más" valor={s.excedido} alerta={s.excedido > 0} />
      </div>

      {/*
        El único número de esta pantalla que sirve para ACTUAR. "Tenés 10 días" no apura a nadie;
        "10 días se vencen el 15 de marzo" sí.
      */}
      {vencimiento !== null && (
        <div className="bg-warning-10 border border-warning-150/25 rounded-md px-4 py-3 flex items-start gap-2">
          <Hourglass className="w-4 h-4 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <p className="text-sm text-ink-60 leading-relaxed">
            <strong className="text-warning-200">
              {vencimiento.dias} {vencimiento.dias === 1 ? 'día se vence' : 'días se vencen'} el{' '}
              {vencimiento.fecha}
            </strong>{' '}
            — son los del período {vencimiento.numero}, que se cierra cuando cumplís tu próximo año
            de servicio. Los días que se piden se descuentan siempre del período más viejo, así que
            pedirlos antes de esa fecha es lo que evita perderlos.
          </p>
        </div>
      )}

      {s.excedido > 0 && (
        <div className="bg-error-10 border border-error-150/25 rounded-md px-4 py-3 flex items-start gap-2">
          <TriangleAlert className="w-4 h-4 text-error-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <p className="text-sm text-ink-60 leading-relaxed">
            Tenés <strong className="text-error-200">{s.excedido} días tomados por encima</strong> de
            lo que otorgan tus períodos. Normalmente es un adelanto acordado o un error de captura;
            en cualquier caso conviene revisarlo con Recursos Humanos.
          </p>
        </div>
      )}

      {sinPeriodos ? (
        <div className="bg-info-10 border border-info-150/25 rounded-md px-4 py-3 flex items-start gap-2">
          <Info className="w-4 h-4 text-info-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <p className="text-sm text-ink-60 leading-relaxed">
            {startDate === null
              ? 'Tu expediente no tiene fecha de ingreso, así que todavía no se puede calcular tu derecho a vacaciones. Recursos Humanos puede cargarla.'
              : `Ingresaste el ${startDate} y el derecho a vacaciones se gana al CUMPLIR el año de servicio, no durante. Tu primer período se abre en tu primer aniversario.`}
          </p>
        </div>
      ) : (
        <>
          <section className="hidden md:block bg-ink-0 border border-brand-10 rounded-md overflow-x-auto">
            <EncabezadoPeriodos origen={saldo.origen} />
            <table className="w-full text-sm min-w-[34rem]">
              <thead>
                <tr className="text-left text-xs text-ink-40 border-b border-brand-10">
                  <th className="px-4 py-2 font-medium">Período</th>
                  <th className="px-4 py-2 font-medium">Año de servicio</th>
                  <th className="px-4 py-2 font-medium text-right">Derecho</th>
                  <th className="px-4 py-2 font-medium text-right">Tomado</th>
                  <th className="px-4 py-2 font-medium text-right">Disponible</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-10">
                {s.detalle.map(d => (
                  <tr key={d.numero} className={d.vencido_total ? 'text-ink-40' : ''}>
                    <td className="px-4 py-2 tabular-nums">
                      {d.numero}
                      {d.vencido_total && <MarcaVencido />}
                    </td>
                    <td className="px-4 py-2 text-ink-60">{rangoDeServicio(d)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{d.derecho}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{d.tomado}</td>
                    <td className={`px-4 py-2 text-right tabular-nums ${
                      d.vencido_total ? '' : 'text-ink-100 font-medium'
                    }`}>
                      {d.disponible}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* Bajo md la tabla de cinco columnas obliga a deslizar de lado: cada período es una tarjeta. */}
          <section className="bg-ink-0 border border-brand-10 rounded-md md:hidden">
            <EncabezadoPeriodos origen={saldo.origen} />
            <ul className="divide-y divide-brand-10 md:hidden">
              {s.detalle.map(d => <PeriodoTarjeta key={d.numero} d={d} />)}
            </ul>
          </section>
        </>
      )}

      {s.creditos.otorgado > 0 && (
        <p className="bg-ink-0 border border-brand-10 rounded-md px-4 py-3 text-sm text-ink-60 leading-relaxed">
          <strong className="text-ink-100">Días por compensación:</strong>{' '}
          <span className="tabular-nums">{s.creditos.otorgado}</span> agregados,{' '}
          <span className="tabular-nums">{s.creditos.tomado}</span> tomados,{' '}
          <strong className="text-ink-100 tabular-nums">{s.creditos.disponible}</strong> disponibles. No
          se vencen y se usan después de los de tus períodos.
        </p>
      )}

      {/*
        El libro mayor va DEBAJO de la tabla de períodos y no en su lugar. Son dos preguntas
        distintas: la tabla dice cuánto hay en cada período, el libro dice cómo se llegó hasta acá.
        La segunda es la que explica una baja que la persona no pidió —un vencimiento— y por eso
        no alcanza con la primera.
      */}
      <LibroMayorSaldo movimientos={s.movimientos} />
    </>
  )
}

function Tarjeta({
  etiqueta, valor, destacada = false, alerta = false,
}: { etiqueta: string; valor: number; destacada?: boolean; alerta?: boolean }) {
  return (
    <div className={`rounded-md border px-4 py-3 ${
      alerta ? 'bg-warning-10 border-warning-150/25'
        : destacada ? 'bg-brand-10 border-brand-20'
        : 'bg-ink-0 border-brand-10'
    }`}>
      <p className="text-xs text-ink-60">{etiqueta}</p>
      <p className={`text-2xl font-semibold tabular-nums mt-0.5 ${
        alerta ? 'text-warning-200' : destacada ? 'text-brand-100' : 'text-ink-100'
      }`}>
        {valor}
      </p>
    </div>
  )
}

type Detalle = SaldoDeColaborador['saldo']['detalle'][number]

/** El formato del año de servicio, el mismo en la tabla y en la tarjeta. */
function rangoDeServicio(d: Detalle): string {
  return `${d.desde} a ${d.hasta}`
}

function MarcaVencido() {
  return (
    <span className="ml-2 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-ink-10 text-ink-40">
      Vencido
    </span>
  )
}

function EncabezadoPeriodos({ origen }: { origen: SaldoDeColaborador['origen'] }) {
  return (
    <header className="px-4 py-3 border-b border-brand-10 flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60">
        Mis períodos de vacaciones
      </h2>
      {/*
        De dónde salió el número. Es la diferencia entre "el sistema lo calculó del artículo
        346" y "RRHH lo declaró en la carga inicial", y sin decirlo un saldo importado con un
        error se lee igual que uno bien calculado.
      */}
      <span className="text-xs text-ink-40">
        {origen === 'cargados'
          ? 'Incluye el saldo que Recursos Humanos declaró en la carga inicial'
          : 'Calculados desde tu fecha de ingreso según el artículo 346'}
      </span>
    </header>
  )
}

/** Un período como tarjeta, para el celular: los mismos datos que una fila de la tabla. */
function PeriodoTarjeta({ d }: { d: Detalle }) {
  return (
    <li className={`px-4 py-3 ${d.vencido_total ? 'text-ink-40' : ''}`}>
      <p className="text-sm font-medium tabular-nums">
        Período {d.numero}
        {d.vencido_total && <MarcaVencido />}
      </p>
      <p className="text-xs text-ink-60 mt-0.5">{rangoDeServicio(d)}</p>
      <dl className="mt-2 grid grid-cols-3 gap-2 text-center">
        <div>
          <dt className="text-xs text-ink-40">Derecho</dt>
          <dd className="text-sm tabular-nums">{d.derecho}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-40">Tomado</dt>
          <dd className="text-sm tabular-nums">{d.tomado}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-40">Disponible</dt>
          <dd className={`text-sm tabular-nums ${d.vencido_total ? '' : 'text-ink-100 font-medium'}`}>
            {d.disponible}
          </dd>
        </div>
      </dl>
    </li>
  )
}
