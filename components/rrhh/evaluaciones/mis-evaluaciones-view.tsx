'use client'
import { useState } from 'react'
import Link from 'next/link'
import { CircleCheck, ClipboardCheck, Lock } from 'lucide-react'
import { clasesBoton } from '@/components/ui/button'
import { Anillo, iniciales } from './anillo'
import type { AsignacionMia, MisEvaluaciones, RecibidaResumen } from '@/lib/rrhh/evaluaciones/mis-evaluaciones-server'

/**
 * «Mis evaluaciones»: lo que ESTA persona responde en el ciclo de su empresa. Solo recibe sus propias
 * asignaciones (la lectura ya las filtra por evaluador), así que no hay forma de mostrar cuántas
 * evaluaciones al líder han enviado otras personas: no llega ese dato a la vista.
 *
 * Las filas sin enviar van en secciones por tipo; las enviadas, abajo, en «Completadas». Ciclo cerrado:
 * todo queda en solo lectura. Del servidor solo se importan TIPOS (el módulo es `server-only`).
 */

type Tipo = AsignacionMia['tipo']
type Filtro = 'todas' | Tipo

const RAIZ = '/portales/rrhh/mis-evaluaciones'

const FILTROS: { clave: Filtro; label: string }[] = [
  { clave: 'todas', label: 'Todas' },
  { clave: 'auto', label: 'Mi autoevaluación' },
  { clave: 'equipo', label: 'Mi equipo' },
  { clave: 'lider', label: 'Mi líder' },
]

/** Orden de las secciones: la autoevaluación, luego el líder, luego el equipo. */
const SECCIONES: { tipo: Tipo; titulo: string; subtitulo: string }[] = [
  { tipo: 'auto', titulo: 'Tu autoevaluación', subtitulo: 'Reflexiona sobre tu propio desempeño en el período.' },
  { tipo: 'lider', titulo: 'Evalúa a tu líder', subtitulo: 'Tus respuestas sobre tu líder son anónimas.' },
  { tipo: 'equipo', titulo: 'Evalúa a tu equipo', subtitulo: 'Comparte tu valoración sobre las personas de tu equipo.' },
]

const primerNombre = (nombre: string) => nombre.trim().split(/\s+/)[0] ?? ''

function Tarjeta({ a, abierto }: { a: AsignacionMia; abierto: boolean }) {
  const enviada = a.estado === 'enviada'
  const accion = !abierto || enviada ? 'Ver mis respuestas' : a.estado === 'en_curso' ? 'Continuar' : 'Empezar'
  const primaria = abierto && !enviada
  return (
    <li aria-label={a.evaluado.nombre} className="flex items-center gap-3 bg-ink-0 border border-brand-10 rounded-md px-4 py-3">
      <span aria-hidden className="w-10 h-10 shrink-0 rounded-full bg-brand-10 text-brand-100 text-sm font-semibold flex items-center justify-center">
        {iniciales(a.evaluado.nombre)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink-100 truncate">{a.evaluado.nombre}</p>
        {a.evaluado.puesto && <p className="text-xs text-ink-60 truncate">{a.evaluado.puesto}</p>}
      </div>
      <Anillo
        valor={a.respondidas} total={a.total} tamano={36} grosor={4}
        etiqueta={`${a.respondidas} de ${a.total} preguntas respondidas`}
      >
        <span className="text-[10px] font-semibold text-ink-60">{a.respondidas}/{a.total}</span>
      </Anillo>
      <Link
        href={`${RAIZ}/${a.id}`}
        className={clasesBoton({ variante: primaria ? 'primario' : 'secundario', tamano: 'tactil', className: 'shrink-0' })}
      >
        {accion}
        <span className="sr-only"> a {a.evaluado.nombre}</span>
      </Link>
    </li>
  )
}

function Lista({ titulo, subtitulo, items, abierto, region = false }: {
  titulo: string; subtitulo?: string; items: AsignacionMia[]; abierto: boolean; region?: boolean
}) {
  const id = `mis-eval-${titulo.toLowerCase().replace(/[^a-z]+/g, '-')}`
  const Contenedor = region ? 'section' : 'div'
  return (
    <Contenedor aria-labelledby={id} className="space-y-2">
      <div>
        <h2 id={id} className="text-subtitle text-brand-100">{titulo}</h2>
        {subtitulo && <p className="text-xs text-ink-60 mt-0.5">{subtitulo}</p>}
      </div>
      <ul className="space-y-2">
        {items.map(a => <Tarjeta key={a.id} a={a} abierto={abierto} />)}
      </ul>
    </Contenedor>
  )
}

const fechaLarga = (iso: string) =>
  new Date(iso).toLocaleDateString('es-HN', { timeZone: 'America/Tegucigalpa', day: 'numeric', month: 'long', year: 'numeric' })

function TarjetaRecibida({ r }: { r: RecibidaResumen }) {
  const firmable = r.esLaMasReciente && !r.firmada
  return (
    <li aria-label={`Evaluación de ${r.lider.nombre}`} className="flex items-center gap-3 bg-ink-0 border border-brand-10 rounded-md px-4 py-3">
      <span aria-hidden className="w-10 h-10 shrink-0 rounded-full bg-brand-10 text-brand-100 text-sm font-semibold flex items-center justify-center">
        {iniciales(r.lider.nombre)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink-100 truncate">{r.lider.nombre}</p>
        <p className="text-xs text-ink-60 truncate">{r.cicloNombre}</p>
        <p className="text-xs text-ink-60">Enviada el {fechaLarga(r.enviadaEl)}</p>
      </div>
      {r.firmada && (
        <span className="inline-flex items-center gap-1 rounded-full bg-success-10 text-success-200 text-xs font-medium px-2.5 py-1 shrink-0">
          <CircleCheck className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />Firmada
        </span>
      )}
      <Link
        href={`${RAIZ}/recibida/${r.id}`}
        className={clasesBoton({ variante: firmable ? 'primario' : 'secundario', tamano: 'tactil', className: 'shrink-0' })}
      >
        {firmable ? 'Ver y firmar' : 'Ver'}{' '}
        <span className="sr-only">la evaluación de {r.lider.nombre}</span>
      </Link>
    </li>
  )
}

function SeccionRecibidas({ recibidas }: { recibidas: RecibidaResumen[] }) {
  if (recibidas.length === 0) return null
  return (
    <section aria-labelledby="mis-eval-recibidas" className="space-y-2">
      <div>
        <h2 id="mis-eval-recibidas" className="text-subtitle text-brand-100">Evaluación de tu líder sobre ti</h2>
        <p className="text-xs text-ink-60 mt-0.5">Revisa lo que tu líder envió sobre ti y firma tu evaluación.</p>
      </div>
      <ul className="space-y-2">
        {recibidas.map(r => <TarjetaRecibida key={r.id} r={r} />)}
      </ul>
    </section>
  )
}

/**
 * Los ciclos cerrados en que la persona evaluó a su equipo: un enlace por ciclo a lo que su equipo
 * opina de su liderazgo. Sin ciclos no aparece. Aquí no hay ningún número: los resultados (o el aviso
 * de que no hay suficientes respuestas) están en la pantalla de cada ciclo.
 */
function SeccionLiderazgo({ liderazgo }: { liderazgo: MisEvaluaciones['liderazgo'] }) {
  if (liderazgo.length === 0) return null
  return (
    <section aria-labelledby="mis-eval-liderazgo" className="space-y-2">
      <div>
        <h2 id="mis-eval-liderazgo" className="text-subtitle text-brand-100">Lo que tu equipo opina de tu liderazgo</h2>
        <p className="text-xs text-ink-60 mt-0.5">Resultados anónimos de los ciclos cerrados en los que evaluaste a tu equipo.</p>
      </div>
      <ul className="space-y-2">
        {liderazgo.map(l => (
          <li key={l.cicloId} aria-label={l.cicloNombre} className="flex items-center gap-3 bg-ink-0 border border-brand-10 rounded-md px-4 py-3">
            <p className="min-w-0 flex-1 text-sm font-medium text-ink-100 truncate">{l.cicloNombre}</p>
            <Link
              href={`${RAIZ}/liderazgo/${l.cicloId}`}
              className={clasesBoton({ variante: 'secundario', tamano: 'tactil', className: 'shrink-0' })}
            >
              Ver resultados
              <span className="sr-only"> de {l.cicloNombre}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

export function MisEvaluacionesView({ datos }: { datos: MisEvaluaciones }) {
  const [filtro, setFiltro] = useState<Filtro>('todas')
  const { ciclo, yo, asignaciones, recibidas, liderazgo } = datos

  if (!ciclo) {
    return (
      <div className="space-y-5">
      <div className="bg-ink-0 border border-brand-10 rounded-md p-10 text-center">
        <ClipboardCheck className="w-6 h-6 text-ink-40 mx-auto mb-3" strokeWidth={1.5} aria-hidden />
        <p className="text-sm text-ink-100 font-medium">No hay una evaluación abierta por ahora.</p>
        <p className="text-sm text-ink-60 mt-1.5">Cuando tu empresa abra un ciclo, tus evaluaciones aparecerán aquí.</p>
      </div>
      <SeccionRecibidas recibidas={recibidas} />
      <SeccionLiderazgo liderazgo={liderazgo} />
      </div>
    )
  }

  const abierto = ciclo.abierto
  const completadas = asignaciones.filter(a => a.estado === 'enviada').length
  const pendientes = asignaciones.length - completadas
  const porcentaje = asignaciones.length > 0 ? Math.round((completadas / asignaciones.length) * 100) : 0
  const cuenta = (f: Filtro) => (f === 'todas' ? asignaciones.length : asignaciones.filter(a => a.tipo === f).length)
  const visibles = filtro === 'todas' ? asignaciones : asignaciones.filter(a => a.tipo === filtro)
  const hechas = visibles.filter(a => a.estado === 'enviada')

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-title text-brand-100">Hola, {primerNombre(yo?.nombre ?? '')}</h1>
        <p className="text-sm text-ink-60">{ciclo.nombre}</p>
        {abierto && asignaciones.length > 0 && (
          <p className="text-sm text-ink-100">
            {pendientes === 0 ? 'No tienes evaluaciones pendientes' : `Tienes ${plural(pendientes, 'evaluación', 'evaluaciones')} ${pendientes === 1 ? 'pendiente' : 'pendientes'}`}
          </p>
        )}
      </header>

      {!abierto && (
        <div role="status" className="flex items-center gap-2 px-4 py-2.5 rounded-md border border-brand-10 bg-brand-10 text-sm text-brand-100">
          <Lock className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
          <span>El ciclo ya cerró</span>
          <span className="text-ink-60">Puedes revisar lo que respondiste, pero ya no editarlo.</span>
        </div>
      )}

      <SeccionRecibidas recibidas={recibidas} />

      <SeccionLiderazgo liderazgo={liderazgo} />

      {asignaciones.length === 0 ? (
        <p className="bg-ink-0 border border-brand-10 rounded-md px-4 py-6 text-sm text-ink-60">
          No tienes evaluaciones asignadas en este ciclo.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-4 bg-ink-0 border border-brand-10 rounded-md px-4 py-3">
            <Anillo
              valor={completadas} total={asignaciones.length} tamano={72} grosor={7}
              etiqueta={`${completadas} de ${asignaciones.length} evaluaciones completadas, ${porcentaje} por ciento`}
            >
              <span className="text-sm font-semibold text-brand-100">{porcentaje}%</span>
            </Anillo>
            <div className="space-y-1.5">
              <p className="text-sm text-ink-100 font-medium">{completadas} de {asignaciones.length}</p>
              <div className="flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-success-10 text-success-200 text-xs font-medium px-2.5 py-1">
                  <CircleCheck className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
                  {plural(completadas, 'completada', 'completadas')}
                </span>
                <span className="inline-flex items-center rounded-full bg-brand-10 text-brand-100 text-xs font-medium px-2.5 py-1">
                  {plural(pendientes, 'pendiente', 'pendientes')}
                </span>
              </div>
            </div>
          </div>

          <div role="group" aria-label="Filtrar por tipo" className="flex flex-wrap gap-2">
            {FILTROS.map(f => {
              const activo = filtro === f.clave
              return (
                <button
                  key={f.clave} type="button" aria-pressed={activo} onClick={() => setFiltro(f.clave)}
                  className={`inline-flex items-center gap-1.5 min-h-11 md:min-h-0 px-3 py-1.5 rounded-full border text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                    activo ? 'bg-brand-100 text-ink-0 border-brand-100' : 'bg-ink-0 text-brand-100 border-brand-20 hover:bg-brand-10'
                  }`}
                >
                  {f.label}
                  <span className={`text-xs ${activo ? 'text-ink-0' : 'text-ink-60'}`}>{cuenta(f.clave)}</span>
                </button>
              )
            })}
          </div>

          {SECCIONES.map(s => {
            const items = visibles.filter(a => a.tipo === s.tipo && a.estado !== 'enviada')
            if (items.length === 0) return null
            return <Lista key={s.tipo} titulo={s.titulo} subtitulo={s.subtitulo} items={items} abierto={abierto} />
          })}

          {hechas.length > 0 && <Lista titulo="Completadas" items={hechas} abierto={abierto} region />}
        </>
      )}
    </div>
  )
}
