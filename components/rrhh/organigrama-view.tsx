'use client'
import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import {
  CalendarClock, ChevronRight, CircleCheck, FolderTree, Info, Network, TriangleAlert, UserCog,
} from 'lucide-react'
import {
  agruparPorDepartamento, antiguedad, construirArbol, diasVacacionesPorAntiguedad, textoAntiguedad,
  type NodoArbol,
} from '@/lib/rrhh/organigrama'
import type { NodoPersona } from '@/lib/rrhh/organigrama-server'
import type { Departamento } from '@/lib/rrhh/types'
import type { GrupoOrganigrama } from '@/lib/rrhh/organigrama'
import { asignarJefe } from '@/lib/rrhh/expediente-actions'

const INP = 'px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors'

interface Props {
  padron: NodoPersona[]
  /** El catálogo, para poder nombrar cada departamento en la vista agrupada. */
  departamentos: Departamento[]
  hoy: string
  puedeEditar: boolean
}

type Vista = 'arbol' | 'departamentos' | 'antiguedad'

export function OrganigramaView({ padron, departamentos, hoy, puedeEditar }: Props) {
  /**
   * La vista inicial depende de si el árbol dice algo.
   *
   * Con `jefe_id` en NULL en todo el padrón —que es el estado de hoy— el árbol se dibuja como una
   * lista plana: técnicamente correcto y sin ninguna información. Abrir en "Por departamento", que
   * sí tiene datos, es lo que hace que la pantalla sirva antes de que alguien cargue la jerarquía.
   * En cuanto haya una sola jefatura asignada, la jerarquía vuelve a ser lo primero.
   */
  const arbolPlano = padron.length > 0 && padron.every(p => !p.jefe_id)
  const [vista, setVista] = useState<Vista>(arbolPlano ? 'departamentos' : 'arbol')
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [isPending, startTransition] = useTransition()
  const [asignando, setAsignando] = useState<NodoPersona | null>(null)

  const arbol = useMemo(() => construirArbol(padron), [padron])
  const nombreDeDepto = useMemo(
    () => new Map(departamentos.map(d => [d.id, d.nombre])), [departamentos])
  const grupos = useMemo(
    () => agruparPorDepartamento(padron, nombreDeDepto), [padron, nombreDeDepto])
  const nombre = (p: NodoPersona) => `${p.first_name} ${p.last_name}`

  function mostrar(msg: string, ok = true) {
    setAviso({ msg, ok })
    setTimeout(() => setAviso(null), 6000)
  }

  function asignar(persona: NodoPersona, jefeId: string | null) {
    startTransition(async () => {
      const r = await asignarJefe(persona.id, jefeId)
      if ('error' in r) { mostrar(r.error, false); return }
      mostrar(jefeId ? `Jefatura de ${nombre(persona)} actualizada` : `${nombre(persona)} quedó sin jefatura`)
      setAsignando(null)
    })
  }

  return (
    <div className="space-y-4">
      {aviso && (
        <div className={`flex items-start gap-2 px-4 py-2.5 rounded-sm text-sm border ${
          aviso.ok ? 'bg-success-10 text-success-200 border-success-150/25' : 'bg-error-10 text-error-150 border-error-150/25'
        }`} role="status">
          {aviso.ok ? <CircleCheck className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
                    : <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />}
          <span className="leading-relaxed">{aviso.msg}</span>
        </div>
      )}

      {/*
        El caso REAL de hoy: los 44 colaboradores tienen jefe_id en NULL. Una pantalla que se
        mostrara vacía o como una lista sin explicación haría pensar que está rota. Dice qué falta
        y quién lo puede resolver.
      */}
      {arbol.sinJefe === arbol.total && arbol.total > 0 && (
        <div className="bg-info-10 border border-info-150/25 rounded-md px-4 py-3 flex items-start gap-2">
          <Info className="w-4 h-4 text-info-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <p className="text-sm text-ink-60 leading-relaxed">
            Todavía no hay jerarquía cargada: ninguna de las {arbol.total} personas tiene jefatura
            asignada, así que la lista está plana. El organigrama no existe como dato en ningún
            sistema de MPL{puedeEditar ? ' — se construye asignando jefaturas desde acá.' : '.'}
            {' '}Mientras esté vacío, el rol <strong>Jefatura</strong> existe pero cada jefatura se
            ve solo a sí misma.
          </p>
        </div>
      )}

      {/* Un ciclo deja gente fuera del árbol. Se avisa: es un dato corrupto que hay que arreglar. */}
      {arbol.enCiclo.length > 0 && (
        <div className="bg-error-10 border border-error-150/25 rounded-md px-4 py-3 flex items-start gap-2">
          <TriangleAlert className="w-4 h-4 text-error-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <div className="text-sm text-ink-60 leading-relaxed">
            <p>
              <strong className="text-error-150">
                {arbol.enCiclo.length} {arbol.enCiclo.length === 1 ? 'persona' : 'personas'}
              </strong>{' '}
              {arbol.enCiclo.length === 1 ? 'queda' : 'quedan'} fuera del árbol porque su cadena de
              mando forma un ciclo. Hay que corregir su jefatura:
            </p>
            <p className="mt-1 text-xs">{arbol.enCiclo.map(nombre).join(', ')}</p>
          </div>
        </div>
      )}

      <div className="flex md:flex-wrap gap-1 border-b border-brand-10 overflow-x-auto">
        <Solapa activa={vista === 'arbol'} onClick={() => setVista('arbol')} Icon={Network} label="Jerarquía" />
        <Solapa activa={vista === 'departamentos'} onClick={() => setVista('departamentos')} Icon={FolderTree} label="Por departamento" />
        <Solapa activa={vista === 'antiguedad'} onClick={() => setVista('antiguedad')} Icon={CalendarClock} label="Antigüedad y vacaciones" />
      </div>

      {vista === 'departamentos' ? (
        <GruposPorDepartamento grupos={grupos} hoy={hoy} />
      ) : vista === 'arbol' ? (
        arbol.raices.length === 0 && arbol.enCiclo.length === 0 ? (
          <p className="text-sm text-ink-40 py-6">No hay personas dentro de tu alcance.</p>
        ) : (
          <ul className="bg-ink-0 border border-brand-10 rounded-md p-2 space-y-0.5">
            {arbol.raices.map(nodo => (
              <Rama
                key={nodo.dato.id}
                nodo={nodo}
                nivel={0}
                hoy={hoy}
                puedeEditar={puedeEditar}
                onAsignar={setAsignando}
              />
            ))}
          </ul>
        )
      ) : (
        <TablaAntiguedad padron={padron} hoy={hoy} />
      )}

      {asignando && (
        <ModalJefatura
          persona={asignando}
          padron={padron}
          isPending={isPending}
          onCerrar={() => setAsignando(null)}
          onElegir={jefeId => asignar(asignando, jefeId)}
        />
      )}
    </div>
  )
}

function Solapa({ activa, onClick, Icon, label }: {
  activa: boolean; onClick: () => void; Icon: typeof Network; label: string
}) {
  return (
    <button
      onClick={onClick}
      aria-current={activa ? 'page' : undefined}
      className={`flex items-center gap-1.5 shrink-0 whitespace-nowrap min-h-11 md:min-h-0 px-3 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
        activa ? 'border-brand text-brand-100' : 'border-transparent text-ink-60 hover:text-ink-100'
      }`}
    >
      <Icon className="w-4 h-4" strokeWidth={2} aria-hidden />
      {label}
    </button>
  )
}

function Rama({ nodo, nivel, hoy, puedeEditar, onAsignar }: {
  nodo: NodoArbol<NodoPersona>
  nivel: number
  hoy: string
  puedeEditar: boolean
  onAsignar: (p: NodoPersona) => void
}) {
  const p = nodo.dato
  const a = antiguedad(p.start_date, hoy)
  return (
    <li>
      <div
        className="flex items-center gap-2 px-2 py-1.5 rounded-sm hover:bg-brand-10/40 transition-colors group"
        style={{ paddingLeft: `${nivel * 1.25 + 0.5}rem` }}
      >
        {nivel > 0 && <ChevronRight className="w-3 h-3 text-ink-40 shrink-0" strokeWidth={2} aria-hidden />}
        <Link
          href={`/portales/rrhh/colaboradores/${p.id}`}
          className="text-sm text-ink-100 hover:text-brand-100 transition-colors truncate"
        >
          {p.first_name} {p.last_name}
        </Link>
        {p.dept && <span className="text-xs text-ink-40 shrink-0 hidden sm:inline">{p.dept}</span>}
        {nodo.hijos.length > 0 && (
          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-brand-10 text-brand-100 shrink-0">
            {nodo.hijos.length}
          </span>
        )}
        {a && <span className="text-xs text-ink-40 shrink-0 hidden md:inline">{textoAntiguedad(a)}</span>}
        {puedeEditar && (
          <button
            onClick={() => onAsignar(p)}
            className="ml-auto text-ink-40 hover:text-brand-100 transition-colors shrink-0 opacity-0 group-hover:opacity-100 focus:opacity-100"
            aria-label={`Cambiar jefatura de ${p.first_name} ${p.last_name}`}
          >
            <UserCog className="w-4 h-4" strokeWidth={2} aria-hidden />
          </button>
        )}
      </div>
      {nodo.hijos.length > 0 && (
        <ul className="space-y-0.5">
          {nodo.hijos.map(h => (
            <Rama key={h.dato.id} nodo={h} nivel={nivel + 1} hoy={hoy} puedeEditar={puedeEditar} onAsignar={onAsignar} />
          ))}
        </ul>
      )}
    </li>
  )
}

/** El puente al Incremento 2: los días que corresponden por el artículo 346. */
function TablaAntiguedad({ padron, hoy }: { padron: NodoPersona[]; hoy: string }) {
  const filas = useMemo(
    () => padron
      .map(p => ({ p, a: antiguedad(p.start_date, hoy) }))
      .sort((x, y) => (y.a?.anios ?? -1) - (x.a?.anios ?? -1)),
    [padron, hoy],
  )

  return (
    <div className="space-y-2">
      <p className="text-xs text-ink-40 leading-relaxed">
        Días según el artículo 346 del Código del Trabajo: 10 al cumplir el primer año, 12 al
        segundo, 15 al tercero y 20 del cuarto en adelante. Es el derecho que corresponde por
        antigüedad, no el saldo disponible — el saldo descuenta lo ya tomado y llega en el
        Incremento 2.
      </p>
      <div className="bg-ink-0 border border-brand-10 rounded-md overflow-x-auto">
        <table className="w-full text-sm min-w-[32rem]">
          <thead>
            <tr className="bg-page text-left text-[10px] uppercase tracking-wide text-brand-60">
              <th className="px-4 py-2 font-semibold">Colaborador</th>
              <th className="px-4 py-2 font-semibold">Ingreso</th>
              <th className="px-4 py-2 font-semibold">Antigüedad</th>
              <th className="px-4 py-2 font-semibold text-right">Días por año</th>
            </tr>
          </thead>
          <tbody>
            {filas.map(({ p, a }) => (
              <tr key={p.id} className="border-t border-brand-10">
                <td className="px-4 py-2">
                  <Link href={`/portales/rrhh/colaboradores/${p.id}`} className="text-ink-100 hover:text-brand-100 transition-colors">
                    {p.first_name} {p.last_name}
                  </Link>
                </td>
                <td className="px-4 py-2 text-ink-60 tabular-nums">{p.start_date ?? '—'}</td>
                <td className="px-4 py-2 text-ink-60">{textoAntiguedad(a)}</td>
                <td className="px-4 py-2 text-right tabular-nums font-medium text-ink-100">
                  {a ? diasVacacionesPorAntiguedad(a.anios) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function ModalJefatura({ persona, padron, isPending, onCerrar, onElegir }: {
  persona: NodoPersona
  padron: NodoPersona[]
  isPending: boolean
  onCerrar: () => void
  onElegir: (jefeId: string | null) => void
}) {
  const [busqueda, setBusqueda] = useState('')
  const candidatos = padron
    .filter(p => p.id !== persona.id)
    .filter(p => !busqueda || `${p.first_name} ${p.last_name}`.toLowerCase().includes(busqueda.toLowerCase()))

  return (
    <div className="fixed inset-0 bg-black-100/40 flex items-center justify-center p-4 z-50" role="dialog" aria-modal="true">
      <div className="bg-ink-0 rounded-md shadow-12 max-w-md w-full p-5 space-y-3">
        <h3 className="text-subtitle text-brand-100">
          Jefatura de {persona.first_name} {persona.last_name}
        </h3>
        {/*
          El aviso de ciclo NO se anticipa acá: la validación vive en el servidor, que es donde
          está el organigrama completo. Comprobarlo en el cliente solo con lo que se ve dejaría
          pasar los ciclos que pasan por alguien fuera del alcance.
        */}
        <p className="text-xs text-ink-40 leading-relaxed">
          Si la persona que elegís ya reporta a este colaborador, el sistema lo rechaza: sería un
          ciclo.
        </p>
        <input
          className={`${INP} w-full`}
          placeholder="Buscar…"
          value={busqueda}
          onChange={e => setBusqueda(e.target.value)}
          autoFocus
        />
        <div className="max-h-64 overflow-y-auto space-y-1">
          <button
            disabled={isPending}
            onClick={() => onElegir(null)}
            className="min-h-11 md:min-h-0 w-full text-left px-3 py-2 rounded-sm border border-brand-10 hover:border-brand-30 text-sm text-ink-60 transition-colors"
          >
            Sin jefatura
          </button>
          {candidatos.map(p => (
            <button
              key={p.id}
              disabled={isPending}
              onClick={() => onElegir(p.id)}
              className="min-h-11 md:min-h-0 w-full text-left px-3 py-2 rounded-sm border border-brand-10 hover:border-brand-30 hover:bg-brand-10/40 text-sm text-ink-100 transition-colors flex items-center justify-between gap-2"
            >
              <span className="truncate">{p.first_name} {p.last_name}</span>
              {p.dept && <span className="text-xs text-ink-40 shrink-0">{p.dept}</span>}
            </button>
          ))}
        </div>
        <button onClick={onCerrar} className="min-h-11 md:min-h-0 text-sm text-ink-60 hover:text-ink-100">Cancelar</button>
      </div>
    </div>
  )
}

/**
 * El padrón por departamento: la otra lectura de "quién trabaja con quién".
 *
 * Existe porque el árbol de jerarquía no sirve hasta que alguien cargue las jefaturas —hoy las 44
 * personas tienen `jefe_id` en NULL— y el departamento sí está cargado. No es un reemplazo: son
 * dos cortes de la misma organización, y los dos siguen sirviendo después.
 *
 * Cada tarjeta muestra la cuenta arriba, porque "cuánta gente hay en Ventas" es la pregunta que
 * más se hace de una lista así y no debería requerir contar renglones.
 */
function GruposPorDepartamento({ grupos, hoy }: {
  grupos: GrupoOrganigrama<NodoPersona>[]
  hoy: string
}) {
  if (grupos.length === 0) {
    return <p className="text-sm text-ink-40 py-6">No hay personas dentro de tu alcance.</p>
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 items-start">
      {grupos.map(g => (
        <section key={g.departamentoId ?? 'sin'}
                 className={`bg-ink-0 border rounded-md overflow-hidden ${
                   g.departamentoId === null ? 'border-warning-150/25' : 'border-brand-10'
                 }`}>
          <h3 className={`px-3 py-2 text-sm font-semibold border-b flex items-center justify-between gap-2 ${
            g.departamentoId === null
              ? 'text-warning-200 border-warning-150/25 bg-warning-10'
              : 'text-brand-100 border-brand-10'
          }`}>
            <span className="truncate">{g.nombre}</span>
            <span className="text-xs text-ink-40 tabular-nums shrink-0">{g.personas.length}</span>
          </h3>
          <ul className="divide-y divide-brand-10">
            {g.personas.map(p => {
              const a = antiguedad(p.start_date, hoy)
              return (
                <li key={p.id}>
                  <Link href={`/portales/rrhh/colaboradores/${p.id}`}
                        className="block px-3 py-2 hover:bg-brand-10/40 transition-colors">
                    <span className="block text-sm text-ink-100 truncate">
                      {p.first_name} {p.last_name}
                      {p.status !== 'active' && (
                        <span className="text-xs text-ink-40 ml-1.5">(inactivo)</span>
                      )}
                    </span>
                    <span className="block text-xs text-ink-40 truncate">
                      {p.sede || 'Sin sede'}{a && ` · ${textoAntiguedad(a)}`}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
