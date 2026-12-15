'use client'
import { useState } from 'react'
import Link from 'next/link'
import { CalendarDays, ChevronLeft, ChevronRight, Info, TriangleAlert, Users } from 'lucide-react'
import type { DiaCalendario, GrupoCalendario } from '@/lib/rrhh/calendario'
import { DIAS_SEMANA } from '@/lib/rrhh/calendario'
import {
  TIPOS_AUSENCIA, TIPO_AUSENCIA_VELADA, metaTipoAusencia,
} from '@/lib/rrhh/estados-solicitud'

/*
  La clave de React es `employee_id + tipo`, no el uuid de la fila. `rrhh_ausencias` tiene
  `unique (employee_id, fecha, tipo)`, así que dentro de un mismo día ese par YA es único: usarlo
  evita que el calendario dependa de una columna que las funciones puras no necesitan.
*/

/** Cuántos nombres caben en una celda antes de resumir en "+n". */
const NOMBRES_POR_CELDA = 3

interface Props {
  mes: string
  etiquetaMes: string
  semanas: DiaCalendario[][]
  porSede: GrupoCalendario[]
  porDepartamento: GrupoCalendario[]
  anioSinFeriados: boolean
  mesAnterior: string
  mesSiguiente: string
  mesDeHoy: string
  /**
   * True cuando quien mira es un colaborador: ve su departamento, y de las ausencias ajenas
   * llegan veladas SÓLO las sensibles —incapacidad y falta injustificada— desde el servidor (ver
   * getAusenciasDelDepartamento). Acá sólo cambia la leyenda: el dato ya llegó velado, este flag
   * no esconde nada.
   */
  velado?: boolean
}

export function CalendarioView({
  mes, etiquetaMes, semanas, porSede, porDepartamento, anioSinFeriados,
  mesAnterior, mesSiguiente, mesDeHoy, velado = false,
}: Props) {
  const [seleccionado, setSeleccionado] = useState<DiaCalendario | null>(null)
  const [agrupar, setAgrupar] = useState<'departamento' | 'sede'>('departamento')

  const grupos = agrupar === 'departamento' ? porDepartamento : porSede
  const diasConCoincidencia = semanas.flat().filter(d => d.delMes && d.personas > 1).length

  return (
    <div className="space-y-4">
      {/*
        Sin los feriados del año la rejilla pinta el feriado como día hábil cualquiera. No afecta
        el conteo de una solicitud (eso lo bloquean las acciones), pero sí lo que se lee acá.
      */}
      {anioSinFeriados && (
        <div className="bg-warning-10 border border-warning-150/25 rounded-md px-4 py-3 flex items-start gap-2">
          <TriangleAlert className="w-4 h-4 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <p className="text-sm text-ink-60 leading-relaxed">
            Faltan los feriados móviles de <strong className="text-warning-200">{mes.slice(0, 4)}</strong>
            — Semana Santa y la Semana Morazánica —, así que este mes los pinta como días hábiles
            cualquiera.
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Link href={`/portales/rrhh/vacaciones/calendario?mes=${mesAnterior}`}
                aria-label="Mes anterior"
                className="inline-flex items-center justify-center min-h-11 min-w-11 md:min-h-0 md:min-w-0 p-2 rounded-sm text-ink-60 hover:text-brand-100 hover:bg-brand-10 transition-colors">
            <ChevronLeft className="w-4 h-4" strokeWidth={2.5} aria-hidden />
          </Link>
          <span className="text-subtitle text-brand-100 capitalize min-w-[11rem] text-center">
            {etiquetaMes}
          </span>
          <Link href={`/portales/rrhh/vacaciones/calendario?mes=${mesSiguiente}`}
                aria-label="Mes siguiente"
                className="inline-flex items-center justify-center min-h-11 min-w-11 md:min-h-0 md:min-w-0 p-2 rounded-sm text-ink-60 hover:text-brand-100 hover:bg-brand-10 transition-colors">
            <ChevronRight className="w-4 h-4" strokeWidth={2.5} aria-hidden />
          </Link>
          {mes !== mesDeHoy && (
            <Link href={`/portales/rrhh/vacaciones/calendario?mes=${mesDeHoy}`}
                  className="ml-1 inline-flex items-center min-h-11 md:min-h-0 text-sm md:text-xs font-medium text-brand-100 hover:text-brand-hover underline decoration-brand-30">
              Volver al mes actual
            </Link>
          )}
        </div>
        <p className="text-xs text-ink-60 flex items-center gap-1.5">
          <Users className="w-3.5 h-3.5 text-ink-40" strokeWidth={2} aria-hidden />
          <strong className="text-ink-100 tabular-nums">{diasConCoincidencia}</strong> días con más de
          una persona fuera
        </p>
      </div>

      {/* La rejilla. Scroll horizontal en pantallas angostas antes que celdas ilegibles. */}
      <div className="bg-ink-0 border border-brand-10 rounded-md overflow-x-auto">
        <div className="min-w-[46rem]">
          <div className="grid grid-cols-7 border-b border-brand-10">
            {DIAS_SEMANA.map(d => (
              <div key={d} className="px-2 py-2 text-caption text-brand-60 text-center uppercase">
                {d}
              </div>
            ))}
          </div>
          {semanas.map((semana, i) => (
            <div key={i} className="grid grid-cols-7 border-b border-brand-10 last:border-b-0">
              {semana.map(dia => (
                <Celda key={dia.fecha} dia={dia}
                       activo={seleccionado?.fecha === dia.fecha}
                       onClick={() => setSeleccionado(s => s?.fecha === dia.fecha ? null : dia)} />
              ))}
            </div>
          ))}
        </div>
      </div>

      {seleccionado && <Detalle dia={seleccionado} onCerrar={() => setSeleccionado(null)} />}

      {/*
        La frase que define esta pantalla. No es decoración: es la respuesta a la pregunta que va a
        aparecer la primera semana de uso ("¿por qué no me impide aprobar la tercera?").
      */}
      <div className="bg-info-10 border border-info-150/25 rounded-md px-4 py-3 flex items-start gap-2">
        <Info className="w-4 h-4 text-info-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
        <p className="text-sm text-ink-60 leading-relaxed">
          El calendario <strong className="text-ink-100">muestra</strong> el solapamiento; no lo
          bloquea. Cuántas personas pueden faltar a la vez depende del cierre de mes, de quién cubre
          a quién y de cosas que no están en el sistema: es una decisión de la jefatura. Lo que sí
          hace el sistema es que el número esté a la vista antes de aprobar.
        </p>
      </div>

      <section className="bg-ink-0 border border-brand-10 rounded-md">
        <header className="px-4 py-3 border-b border-brand-10 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60">
            Cobertura de {etiquetaMes}
          </h2>
          <div className="flex gap-1">
            {(['departamento', 'sede'] as const).map(g => (
              <button key={g} onClick={() => setAgrupar(g)}
                aria-current={agrupar === g ? 'true' : undefined}
                className={`min-h-11 md:min-h-0 px-3 md:px-2.5 py-1 text-sm md:text-xs font-medium rounded-sm transition-colors ${
                  agrupar === g ? 'bg-brand-10 text-brand-100' : 'text-ink-60 hover:text-ink-100'
                }`}>
                Por {g}
              </button>
            ))}
          </div>
        </header>
        {grupos.length === 0 ? (
          <p className="px-4 py-8 text-sm text-ink-60 text-center">
            Nadie estuvo fuera en {etiquetaMes}.
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-ink-40 border-b border-brand-10">
                <th className="px-4 py-2 font-medium capitalize">{agrupar}</th>
                <th className="px-4 py-2 font-medium text-right">Días-persona</th>
                <th className="px-4 py-2 font-medium text-right">Personas</th>
                <th className="px-4 py-2 font-medium">Día de mayor coincidencia</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-10">
              {grupos.map(g => (
                <tr key={g.clave}>
                  <td className="px-4 py-2 text-ink-100">{g.etiqueta}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-ink-100">{g.diasPersona}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-ink-60">{g.personas}</td>
                  <td className="px-4 py-2 text-ink-60">
                    {g.pico === null ? '—' : (
                      <>
                        {g.pico.fecha}
                        {g.pico.cantidad > 1 && (
                          <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-warning-10 text-warning-150">
                            {g.pico.cantidad} a la vez
                          </span>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <Leyenda velado={velado} />
    </div>
  )
}

function Celda({ dia, activo, onClick }: { dia: DiaCalendario; activo: boolean; onClick: () => void }) {
  const visibles = dia.ausencias.slice(0, NOMBRES_POR_CELDA)
  const resto = dia.ausencias.length - visibles.length

  const fondo = activo ? 'bg-brand-10'
    : dia.feriado ? 'bg-warning-10'
    : dia.finDeSemana ? 'bg-page'
    : 'bg-ink-0'

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${dia.fecha}: ${dia.personas} personas fuera`}
      aria-pressed={activo}
      className={`text-left border-r border-brand-10 last:border-r-0 min-h-[5.5rem] p-1.5 align-top transition-colors ${fondo} ${
        dia.delMes ? '' : 'opacity-45'
      } hover:bg-brand-10/60`}
    >
      <span className="flex items-center justify-between gap-1">
        <span className={`text-xs tabular-nums w-5 h-5 flex items-center justify-center rounded-full ${
          dia.esHoy ? 'bg-brand text-ink-0 font-semibold' : 'text-ink-60'
        }`}>
          {dia.dia}
        </span>
        {/* Dos o más personas fuera el mismo día es la señal; una sola no necesita marca. */}
        {dia.personas > 1 && (
          <span className="text-[10px] font-semibold px-1.5 rounded-full bg-warning-10 text-warning-150 tabular-nums">
            {dia.personas}
          </span>
        )}
      </span>
      <span className="block mt-1 space-y-0.5">
        {visibles.map(a => {
          const meta = metaTipoAusencia(a.tipo)
          return (
            <span key={`${a.employee_id}-${a.tipo}`} className="flex items-center gap-1">
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dot}`} aria-hidden />
              <span className="text-[11px] text-ink-100 truncate">{a.colaborador}</span>
            </span>
          )
        })}
        {resto > 0 && <span className="block text-[10px] text-ink-40">+{resto} más</span>}
      </span>
    </button>
  )
}

function Detalle({ dia, onCerrar }: { dia: DiaCalendario; onCerrar: () => void }) {
  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md" aria-live="polite">
      <header className="px-4 py-3 border-b border-brand-10 flex items-center justify-between gap-2">
        <h2 className="text-subtitle text-brand-100">
          {dia.fecha}
          <span className="ml-2 text-sm font-normal text-ink-60">
            {dia.personas === 0 ? 'nadie fuera'
              : dia.personas === 1 ? '1 persona fuera'
              : `${dia.personas} personas fuera`}
            {dia.feriado && ' · feriado'}
            {dia.finDeSemana && ' · fin de semana'}
          </span>
        </h2>
        <button onClick={onCerrar} className="text-sm text-ink-60 hover:text-ink-100">Cerrar</button>
      </header>
      {dia.ausencias.length === 0 ? (
        <div className="px-4 py-8 text-center">
          <CalendarDays className="w-5 h-5 text-ink-40 mx-auto mb-2" strokeWidth={1.5} aria-hidden />
          <p className="text-sm text-ink-60">No hay ausencias registradas ese día.</p>
        </div>
      ) : (
        <ul className="divide-y divide-brand-10">
          {dia.ausencias.map(a => {
            const meta = metaTipoAusencia(a.tipo)
            return (
              <li key={`${a.employee_id}-${a.tipo}`}
                  className="px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dot}`} aria-hidden />
                <Link href={`/portales/rrhh/colaboradores/${a.employee_id}`}
                      className="text-sm text-ink-100 hover:text-brand-100 hover:underline decoration-brand-30">
                  {a.colaborador}
                </Link>
                <span className="text-xs text-ink-60">
                  {a.departamento || 'Sin departamento'}{a.sede && ` · ${a.sede}`}
                </span>
                <span className={`ml-auto text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${meta.chip}`}>
                  {meta.label}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function Leyenda({ velado }: { velado: boolean }) {
  // Los seis tipos siguen en la leyenda: cuatro se ven en cualquier ausencia y los otros dos en
  // las PROPIAS, que nunca se velan. Lo que se agrega es la entrada que explica el resto.
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-1">
      {velado && (
        <span className="flex items-center gap-1.5 text-xs text-ink-60">
          <span className={`w-2 h-2 rounded-full ${metaTipoAusencia(TIPO_AUSENCIA_VELADA).dot}`} aria-hidden />
          Ausente <span className="text-ink-40">— de tus compañeros, un motivo que no se comparte</span>
        </span>
      )}
      {TIPOS_AUSENCIA.map(t => {
        const meta = metaTipoAusencia(t)
        return (
          <span key={t} className="flex items-center gap-1.5 text-xs text-ink-60">
            <span className={`w-2 h-2 rounded-full ${meta.dot}`} aria-hidden />
            {meta.label}
          </span>
        )
      })}
    </div>
  )
}
