'use client'
import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Building2, Briefcase, FolderTree, Merge, Pencil, Plus, TriangleAlert, UserMinus, X, CircleCheck } from 'lucide-react'
import type { PuestoVisible } from '@/lib/rrhh/compensacion'
import type { Colaborador, Departamento, Empresa } from '@/lib/rrhh/types'
import { normalizarNombre } from '@/lib/rrhh/normalizar'
import {
  actualizarDepartamento, asignarDepartamento, crearDepartamento,
  crearPuesto, fusionarDepartamentos,
} from '@/lib/rrhh/actions'

const SEDES = ['TGU', 'SPS', 'OS', 'CHL'] as const
const INP = 'w-full px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors'

interface Props {
  empresas: Empresa[]
  departamentos: Departamento[]
  puestos: PuestoVisible[]
  conteos: { porDepartamento: Record<string, number>; sinDepartamento: number }
  colaboradores: Colaborador[]
  puedeEditar: boolean
  puedeEliminar: boolean
}

export function CatalogosView({ empresas, departamentos, puestos, conteos, colaboradores, puedeEditar }: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [nuevoDepto, setNuevoDepto] = useState({ nombre: '', sede: '', centro_costo: '' })
  const [nuevoPuesto, setNuevoPuesto] = useState({ nombre: '', descripcion: '', departamento_id: '' })
  const [fusion, setFusion] = useState<{ origen: Departamento } | null>(null)
  const [renombrando, setRenombrando] = useState<{ id: string; nombre: string } | null>(null)

  const principal = empresas.find(e => e.es_principal) ?? empresas[0]

  function mostrar(msg: string, ok = true) {
    setAviso({ msg, ok })
    setTimeout(() => setAviso(null), 4000)
  }

  function correr(accion: () => Promise<{ error: string } | { ok: true }>, exito: string) {
    startTransition(async () => {
      const res = await accion()
      if ('error' in res) { mostrar(res.error, false); return }
      mostrar(exito)
      router.refresh()
    })
  }

  const activos = departamentos.filter(d => d.activo)
  const inactivos = departamentos.filter(d => !d.activo)

  /**
   * Departamentos que el backfill probablemente duplicó: distinto nombre, misma forma
   * normalizada salvo por acentos o mayúsculas. Es el aviso que hace útil esta pantalla —
   * los nombres vienen de un <input> de texto libre.
   */
  const posiblesDuplicados = useMemo(() => {
    const porNorma = new Map<string, Departamento[]>()
    for (const d of activos) {
      const k = normalizarNombre(d.nombre)
      porNorma.set(k, [...(porNorma.get(k) ?? []), d])
    }
    return [...porNorma.values()].filter(g => g.length > 1)
  }, [activos])

  const sinDepto = colaboradores.filter(c => !c.departamento_id)

  return (
    <div className="space-y-6">
      {aviso && (
        <div className={`flex items-center gap-2 px-4 py-2.5 rounded-sm text-sm border ${
          aviso.ok ? 'bg-success-10 text-success-200 border-success-150/25' : 'bg-error-10 text-error-150 border-error-150/25'
        }`} role="status">
          {aviso.ok ? <CircleCheck className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
                    : <TriangleAlert className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />}
          {aviso.msg}
        </div>
      )}

      <header>
        <h1 className="text-title text-brand-100">Catálogos</h1>
        <p className="text-sm text-ink-60 mt-1">
          Empresas, departamentos y puestos. Es la base sobre la que se construye el expediente.
        </p>
      </header>

      {/* Resumen */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tarjeta icono={<Building2 className="w-4 h-4" strokeWidth={2} aria-hidden />} etiqueta="Empresas" valor={empresas.length} />
        <Tarjeta icono={<FolderTree className="w-4 h-4" strokeWidth={2} aria-hidden />} etiqueta="Departamentos activos" valor={activos.length} />
        <Tarjeta icono={<Briefcase className="w-4 h-4" strokeWidth={2} aria-hidden />} etiqueta="Puestos" valor={puestos.filter(p => p.activo).length} />
        <Tarjeta
          icono={<UserMinus className="w-4 h-4" strokeWidth={2} aria-hidden />}
          etiqueta="Sin departamento"
          valor={conteos.sinDepartamento}
          alerta={conteos.sinDepartamento > 0}
        />
      </div>

      {posiblesDuplicados.length > 0 && (
        <section className="bg-warning-10 border border-warning-150/25 rounded-md p-4">
          <h2 className="text-subtitle text-warning-200 flex items-center gap-2 mb-1.5">
            <TriangleAlert className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
            {posiblesDuplicados.length === 1 ? 'Un departamento duplicado' : `${posiblesDuplicados.length} departamentos duplicados`}
          </h2>
          <p className="text-xs text-ink-60 mb-3 leading-relaxed">
            Estos nombres son equivalentes salvo por acentos o mayúsculas: vienen del campo de
            texto libre de IT Manager. Fusionalos para que el reporte de costos por departamento
            deje de partirlos en dos.
          </p>
          <ul className="space-y-1.5">
            {posiblesDuplicados.map((g, i) => (
              <li key={i} className="text-sm text-ink-100 flex flex-wrap items-center gap-2">
                {g.map(d => (
                  <span key={d.id} className="px-2 py-0.5 rounded-full bg-ink-0 border border-warning-150/25 text-xs font-medium">
                    {d.nombre} <span className="text-ink-40">({conteos.porDepartamento[d.id] ?? 0})</span>
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Departamentos */}
      <section className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-brand-10 flex items-center justify-between gap-3">
          <h2 className="text-subtitle text-brand-100">Departamentos</h2>
          <span className="text-xs text-ink-40 font-mono tabular-nums">{activos.length} activos · {inactivos.length} inactivos</span>
        </div>

        {puedeEditar && (
          <div className="px-4 py-3 border-b border-brand-10 bg-page/60 grid gap-2 sm:grid-cols-[1fr_7rem_1fr_auto]">
            <input className={INP} placeholder="Nombre del departamento" value={nuevoDepto.nombre}
              onChange={e => setNuevoDepto(d => ({ ...d, nombre: e.target.value }))} />
            <select className={INP} value={nuevoDepto.sede} onChange={e => setNuevoDepto(d => ({ ...d, sede: e.target.value }))}>
              <option value="">Sede…</option>
              {SEDES.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            <input className={INP} placeholder="Centro de costo" value={nuevoDepto.centro_costo}
              onChange={e => setNuevoDepto(d => ({ ...d, centro_costo: e.target.value }))} />
            <button
              disabled={isPending || !nuevoDepto.nombre.trim()}
              onClick={() => {
                correr(
                  () => crearDepartamento({ empresa_id: principal?.id ?? null, ...nuevoDepto }),
                  `Departamento "${nuevoDepto.nombre.trim()}" creado`,
                )
                setNuevoDepto({ nombre: '', sede: '', centro_costo: '' })
              }}
              className="px-3 py-2 rounded-sm bg-brand-hover text-ink-0 text-sm font-semibold disabled:bg-coral-60 disabled:text-coral-30 flex items-center gap-1.5 justify-center"
            >
              <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden /> Agregar
            </button>
          </div>
        )}

        <ul className="divide-y divide-brand-10">
          {activos.map(d => (
            <li key={d.id} className="px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              {renombrando?.id === d.id ? (
                <>
                  <input autoFocus className={`${INP} max-w-xs`} value={renombrando.nombre}
                    onChange={e => setRenombrando({ id: d.id, nombre: e.target.value })} />
                  <button disabled={isPending}
                    onClick={() => { correr(() => actualizarDepartamento(d.id, { nombre: renombrando.nombre }), 'Departamento renombrado'); setRenombrando(null) }}
                    className="text-xs font-semibold text-brand-100 hover:text-brand-hover">Guardar</button>
                  <button onClick={() => setRenombrando(null)} className="text-xs text-ink-60 hover:text-ink-100">Cancelar</button>
                </>
              ) : (
                <>
                  <span className="text-sm font-medium text-ink-100">{d.nombre}</span>
                  {d.sede && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-brand-10 text-brand-100">{d.sede}</span>}
                  {d.centro_costo && <span className="text-xs text-ink-40">{d.centro_costo}</span>}
                  <span className="text-xs text-ink-60 font-mono tabular-nums">
                    {conteos.porDepartamento[d.id] ?? 0} {(conteos.porDepartamento[d.id] ?? 0) === 1 ? 'persona' : 'personas'}
                  </span>
                  {puedeEditar && (
                    <span className="ml-auto flex items-center gap-2">
                      <button onClick={() => setRenombrando({ id: d.id, nombre: d.nombre })}
                        className="text-ink-40 hover:text-brand-100 transition-colors" aria-label={`Renombrar ${d.nombre}`}>
                        <Pencil className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
                      </button>
                      <button onClick={() => setFusion({ origen: d })}
                        className="text-ink-40 hover:text-brand-100 transition-colors" aria-label={`Fusionar ${d.nombre}`}>
                        <Merge className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
                      </button>
                    </span>
                  )}
                </>
              )}
            </li>
          ))}
          {activos.length === 0 && <li className="px-4 py-6 text-sm text-ink-40">Todavía no hay departamentos.</li>}
        </ul>
      </section>

      {/* Colaboradores sin departamento */}
      {sinDepto.length > 0 && (
        <section className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-brand-10">
            <h2 className="text-subtitle text-brand-100">Sin departamento</h2>
            <p className="text-xs text-ink-60 mt-0.5">
              El backfill no pudo ligarlos porque su campo de departamento estaba vacío en IT Manager.
            </p>
          </div>
          <ul className="divide-y divide-brand-10 max-h-96 overflow-y-auto">
            {sinDepto.map(c => (
              <li key={c.id} className="px-4 py-2.5 flex flex-wrap items-center gap-3">
                <span className="text-sm text-ink-100">{c.first_name} {c.last_name}</span>
                <span className="text-xs text-ink-40">{c.sede}</span>
                {puedeEditar && (
                  <select
                    className={`${INP} ml-auto max-w-[14rem]`}
                    defaultValue=""
                    disabled={isPending}
                    onChange={e => e.target.value && correr(
                      () => asignarDepartamento(c.id, e.target.value),
                      `${c.first_name} asignado`,
                    )}
                  >
                    <option value="">Asignar departamento…</option>
                    {activos.map(d => <option key={d.id} value={d.id}>{d.nombre}</option>)}
                  </select>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Puestos */}
      <section className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-brand-10">
          <h2 className="text-subtitle text-brand-100">Puestos</h2>
        </div>
        {puedeEditar && (
          <div className="px-4 py-3 border-b border-brand-10 bg-page/60 grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
            <input className={INP} placeholder="Nombre del puesto" value={nuevoPuesto.nombre}
              onChange={e => setNuevoPuesto(p => ({ ...p, nombre: e.target.value }))} />
            <input className={INP} placeholder="Descripción" value={nuevoPuesto.descripcion}
              onChange={e => setNuevoPuesto(p => ({ ...p, descripcion: e.target.value }))} />
            <select className={INP} value={nuevoPuesto.departamento_id}
              onChange={e => setNuevoPuesto(p => ({ ...p, departamento_id: e.target.value }))}>
              <option value="">Sin departamento</option>
              {activos.map(d => <option key={d.id} value={d.id}>{d.nombre}</option>)}
            </select>
            <button
              disabled={isPending || !nuevoPuesto.nombre.trim()}
              onClick={() => { correr(() => crearPuesto({
                empresa_id: principal?.id ?? null,
                departamento_id: nuevoPuesto.departamento_id || null,
                nombre: nuevoPuesto.nombre,
                descripcion: nuevoPuesto.descripcion,
              }), `Puesto "${nuevoPuesto.nombre.trim()}" creado`); setNuevoPuesto({ nombre: '', descripcion: '', departamento_id: '' }) }}
              className="px-3 py-2 rounded-sm bg-brand-hover text-ink-0 text-sm font-semibold disabled:bg-coral-60 disabled:text-coral-30 flex items-center gap-1.5 justify-center"
            >
              <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden /> Agregar
            </button>
          </div>
        )}
        <ul className="divide-y divide-brand-10">
          {puestos.filter(p => p.activo).map(p => (
            <li key={p.id} className="px-4 py-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-sm font-medium text-ink-100">{p.nombre}</span>
              <span className="text-xs text-ink-40">
                {activos.find(d => d.id === p.departamento_id)?.nombre ?? 'Sin departamento'}
              </span>
              {p.descripcion && <span className="text-xs text-ink-60">{p.descripcion}</span>}
            </li>
          ))}
          {puestos.filter(p => p.activo).length === 0 && (
            <li className="px-4 py-6 text-sm text-ink-40">Todavía no hay puestos.</li>
          )}
        </ul>
      </section>

      {/* Fusión */}
      {fusion && (
        <div className="fixed inset-0 bg-black-100/40 flex items-center justify-center p-4 z-50" role="dialog" aria-modal="true">
          <div className="bg-ink-0 rounded-md shadow-12 max-w-md w-full p-5">
            <div className="flex items-start justify-between gap-3 mb-3">
              <h3 className="text-subtitle text-brand-100">Fusionar «{fusion.origen.nombre}»</h3>
              <button onClick={() => setFusion(null)} className="text-ink-40 hover:text-ink-100" aria-label="Cerrar">
                <X className="w-4 h-4" strokeWidth={2} aria-hidden />
              </button>
            </div>
            <p className="text-sm text-ink-60 mb-4 leading-relaxed">
              Los {conteos.porDepartamento[fusion.origen.id] ?? 0} colaboradores de este
              departamento pasan al que elijas, y «{fusion.origen.nombre}» queda inactivo. No se
              borra: el historial futuro de movimientos lo necesita.
            </p>
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {activos.filter(d => d.id !== fusion.origen.id).map(d => (
                <button key={d.id} disabled={isPending}
                  onClick={() => { correr(() => fusionarDepartamentos(fusion.origen.id, d.id), `Fusionado en «${d.nombre}»`); setFusion(null) }}
                  className="w-full text-left px-3 py-2 rounded-sm border border-brand-10 hover:border-brand-30 hover:bg-brand-10/40 transition-colors text-sm text-ink-100 flex items-center justify-between gap-2">
                  <span>{d.nombre}</span>
                  <span className="text-xs text-ink-40 font-mono tabular-nums">{conteos.porDepartamento[d.id] ?? 0}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Tarjeta({ icono, etiqueta, valor, alerta }: { icono: React.ReactNode; etiqueta: string; valor: number; alerta?: boolean }) {
  return (
    <div className={`bg-ink-0 border rounded-md p-4 ${alerta ? 'border-warning-150/30' : 'border-brand-10'}`}>
      <div className={`flex items-center gap-1.5 text-xs font-semibold ${alerta ? 'text-warning-150' : 'text-brand-60'}`}>
        {icono}{etiqueta}
      </div>
      <p className={`text-2xl font-semibold mt-1.5 tabular-nums ${alerta ? 'text-warning-200' : 'text-brand-100'}`}>{valor}</p>
    </div>
  )
}
