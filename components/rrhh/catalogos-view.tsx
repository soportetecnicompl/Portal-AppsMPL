'use client'
import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Building2, Briefcase, Coins, EyeOff, FolderTree, Merge, Pencil, Plus, RotateCcw, Trash2, TriangleAlert, UserMinus, X, CircleCheck } from 'lucide-react'
import type { PuestoVisible } from '@/lib/rrhh/compensacion'
import type { CentroCosto, Colaborador, Departamento } from '@/lib/rrhh/types'
import { normalizarNombre } from '@/lib/rrhh/normalizar'
import {
  actualizarCentroCosto, actualizarDepartamento, actualizarPuesto, asignarDepartamento, crearCentroCosto,
  crearDepartamento, crearPuesto, eliminarPuesto, fusionarDepartamentos,
} from '@/lib/rrhh/actions'

const SEDES = ['TGU', 'SPS', 'OS', 'CHL'] as const
import {
  RESUMEN_VACIO, etiquetaContrato, type ResumenPuesto,
} from '@/lib/rrhh/puestos-resumen'
import { Button } from '@/components/ui/button'

const INP = 'w-full px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors'

interface Props {
  /** Cuántas empresas ve este usuario. El número, no la lista: ver el comentario en page.tsx. */
  cantidadEmpresas: number
  /**
   * El NOMBRE de la empresa en la que se van a crear los catálogos nuevos, o `null` si quien mira
   * está en el consolidado. Igual que en el alta de colaboradores: no es una lista para elegir,
   * es el dato que decide el ámbito, mostrado. La empresa la resuelve el servidor.
   */
  empresaActiva: string | null
  departamentos: Departamento[]
  centrosCosto: CentroCosto[]
  puestos: PuestoVisible[]
  conteos: { porDepartamento: Record<string, number>; sinDepartamento: number }
  /** Ocupación de cada puesto, por id. Un puesto sin gente simplemente no está. */
  resumenPuestos: Record<string, ResumenPuesto>
  colaboradores: Colaborador[]
  puedeEditar: boolean
  puedeEliminar: boolean
}

export function CatalogosView({ cantidadEmpresas, empresaActiva, departamentos, centrosCosto, puestos, conteos, resumenPuestos, colaboradores, puedeEditar, puedeEliminar }: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [nuevoDepto, setNuevoDepto] = useState({ nombre: '', sede: '', centro_costo_id: '' })
  const [nuevoCentro, setNuevoCentro] = useState({ codigo: '', nombre: '' })
  const [editandoCentro, setEditandoCentro] = useState<{ id: string; codigo: string; nombre: string } | null>(null)
  const [nuevoPuesto, setNuevoPuesto] = useState({ nombre: '', descripcion: '', departamento_id: '' })
  const [editandoPuesto, setEditandoPuesto] =
    useState<{
      id: string; nombre: string; descripcion: string; departamento_id: string
      /** Texto, no número: un campo numérico vacío o a medio escribir no puede ser `NaN`. */
      salario_min: string; salario_max: string
    } | null>(null)
  const [fusion, setFusion] = useState<{ origen: Departamento } | null>(null)
  /**
   * La edición de un departamento. Antes se llamaba `renombrando` y sólo llevaba el nombre — la
   * acción ya aceptaba sede y centro de costo, pero la pantalla nunca los mandaba, así que
   * cambiarlos era imposible una vez creado el departamento.
   */
  const [editando, setEditando] =
    useState<{ id: string; nombre: string; sede: string; centro_costo_id: string } | null>(null)

  /**
   * En el consolidado no se crea nada: las tres acciones lo rechazan porque
   * `empresaParaEscribir` lanza, y enterarse al apretar es peor que verlo antes. Es el mismo
   * criterio que el botón del alta de colaboradores.
   *
   * Acá vivía `empresas.find(es_principal)`, que era el bug: la pantalla elegía la empresa y
   * elegía SIEMPRE la principal, así que un admin de AISA creaba en MPL Asesores y después no
   * veía lo que había creado.
   */
  const puedeCrear = puedeEditar && Boolean(empresaActiva)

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
  const centrosActivos = centrosCosto.filter(c => c.activo)
  const centrosInactivos = centrosCosto.filter(c => !c.activo)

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
          Al final de la página están las políticas internas, como la anticipación para pedir vacaciones.
        </p>
      </header>

      {/*
        Dónde van a quedar los catálogos nuevos. Un solo aviso para los tres formularios en vez de
        repetir el dato tres veces: lo que decide es el ámbito, que es uno solo para la pantalla.
      */}
      {puedeEditar && (
        <p className={`text-xs px-4 py-2.5 rounded-sm border ${
          empresaActiva
            ? 'text-ink-60 bg-page/60 border-brand-10'
            : 'text-error-150 bg-error-10 border-error-150/25'
        }`}>
          {empresaActiva
            ? <>Lo que crees acá —departamentos, puestos y centros de costo— queda en <strong className="font-semibold text-ink-100">{empresaActiva}</strong>. Para crear en otra empresa, cambiá de empresa en la franja de arriba.</>
            : 'Estás viendo el consolidado: elegí una empresa en la franja de arriba para crear departamentos, puestos o centros de costo.'}
        </p>
      )}

      {/* Resumen */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tarjeta icono={<Building2 className="w-4 h-4" strokeWidth={2} aria-hidden />} etiqueta="Empresas" valor={cantidadEmpresas} />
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

      {/*
        Centros de costo. Va ANTES de Departamentos a propósito: un departamento elige su centro de
        esta lista, así que si está vacía hay que poder llenarla sin buscar dónde.
      */}
      <section className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-brand-10 flex items-center justify-between gap-3">
          <h2 className="text-subtitle text-brand-100 flex items-center gap-2">
            <Coins className="w-4 h-4" strokeWidth={2} aria-hidden />
            Centros de costo
          </h2>
          <span className="text-xs text-ink-40 font-mono tabular-nums">
            {centrosActivos.length} activos{centrosInactivos.length > 0 && ` · ${centrosInactivos.length} inactivos`}
          </span>
        </div>

        {puedeEditar && (
          <div className="px-4 py-3 border-b border-brand-10 bg-page/60 grid gap-2 sm:grid-cols-[10rem_1fr_auto]">
            <input className={`${INP} font-mono`} placeholder="Código" value={nuevoCentro.codigo}
              aria-label="Código del centro de costo"
              onChange={e => setNuevoCentro(c => ({ ...c, codigo: e.target.value }))} />
            <input className={INP} placeholder="Nombre (opcional)" value={nuevoCentro.nombre}
              aria-label="Nombre del centro de costo"
              onChange={e => setNuevoCentro(c => ({ ...c, nombre: e.target.value }))} />
            <Button
              disabled={isPending || !puedeCrear || !nuevoCentro.codigo.trim()}
              onClick={() => {
                correr(
                  () => crearCentroCosto(nuevoCentro),
                  `Centro de costo "${nuevoCentro.codigo.trim()}" creado`,
                )
                setNuevoCentro({ codigo: '', nombre: '' })
              }}
            >
              <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden /> Agregar
            </Button>
          </div>
        )}

        <ul className="divide-y divide-brand-10">
          {[...centrosActivos, ...centrosInactivos].map(c => {
            const cuantos = departamentos.filter(d => d.centro_costo_id === c.id).length
            return (
              <li key={c.id} className={`px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 ${c.activo ? '' : 'opacity-60'}`}>
                {editandoCentro?.id === c.id ? (
                  <>
                    <input autoFocus className={`${INP} max-w-[10rem] font-mono`} value={editandoCentro.codigo}
                      aria-label="Código" onChange={e => setEditandoCentro({ ...editandoCentro, codigo: e.target.value })} />
                    <input className={`${INP} max-w-[16rem]`} value={editandoCentro.nombre}
                      aria-label="Nombre" onChange={e => setEditandoCentro({ ...editandoCentro, nombre: e.target.value })} />
                    <button disabled={isPending}
                      onClick={() => {
                        correr(
                          () => actualizarCentroCosto(c.id, {
                            codigo: editandoCentro.codigo,
                            nombre: editandoCentro.nombre,
                          }),
                          'Centro de costo actualizado',
                        )
                        setEditandoCentro(null)
                      }}
                      className="text-xs font-semibold text-brand-100 hover:text-brand-hover">Guardar</button>
                    <button onClick={() => setEditandoCentro(null)} className="text-xs text-ink-60 hover:text-ink-100">Cancelar</button>
                  </>
                ) : (
                  <>
                    <span className="text-sm font-medium text-ink-100 font-mono">{c.codigo}</span>
                    {c.nombre && <span className="text-sm text-ink-60">{c.nombre}</span>}
                    {!c.activo && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-ink-10 text-ink-40">Inactivo</span>
                    )}
                    <span className="text-xs text-ink-60 font-mono tabular-nums">
                      {cuantos} {cuantos === 1 ? 'departamento' : 'departamentos'}
                    </span>
                    {puedeEditar && (
                      <span className="ml-auto flex items-center gap-2">
                        <button onClick={() => setEditandoCentro({ id: c.id, codigo: c.codigo, nombre: c.nombre })}
                          className="text-ink-40 hover:text-brand-100 transition-colors" aria-label={`Editar ${c.codigo}`}>
                          <Pencil className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
                        </button>
                        {/*
                          Se desactiva, no se borra. Un centro con historia en la planilla no puede
                          desaparecer sin dejar sin explicación los períodos que ya se pagaron con
                          él — y desactivarlo lo saca de las listas, que es lo que se busca.
                        */}
                        <button
                          onClick={() => correr(
                            () => actualizarCentroCosto(c.id, { activo: !c.activo }),
                            c.activo ? `"${c.codigo}" desactivado` : `"${c.codigo}" reactivado`,
                          )}
                          className="text-ink-40 hover:text-brand-100 transition-colors"
                          aria-label={`${c.activo ? 'Desactivar' : 'Reactivar'} ${c.codigo}`}>
                          {c.activo
                            ? <EyeOff className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
                            : <RotateCcw className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />}
                        </button>
                      </span>
                    )}
                  </>
                )}
              </li>
            )
          })}
          {centrosCosto.length === 0 && (
            <li className="px-4 py-6 text-sm text-ink-40">
              Todavía no hay centros de costo. Se crean acá y los departamentos los eligen de esta
              lista.
            </li>
          )}
        </ul>
      </section>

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
            {/*
              Era un <input> de texto libre, y así entraban 'ADM-01', 'adm 01' y 'ADM01' como tres
              centros. Ahora se elige del catálogo de abajo.
            */}
            <select className={INP} value={nuevoDepto.centro_costo_id}
              onChange={e => setNuevoDepto(d => ({ ...d, centro_costo_id: e.target.value }))}>
              <option value="">Centro de costo…</option>
              {centrosCosto.filter(c => c.activo).map(c => (
                <option key={c.id} value={c.id}>{c.codigo}{c.nombre ? ` — ${c.nombre}` : ''}</option>
              ))}
            </select>
            <Button
              disabled={isPending || !puedeCrear || !nuevoDepto.nombre.trim()}
              onClick={() => {
                correr(
                  () => crearDepartamento(nuevoDepto),
                  `Departamento "${nuevoDepto.nombre.trim()}" creado`,
                )
                setNuevoDepto({ nombre: '', sede: '', centro_costo_id: '' })
              }}
            >
              <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden /> Agregar
            </Button>
          </div>
        )}

        <ul className="divide-y divide-brand-10">
          {activos.map(d => (
            <li key={d.id} className="px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              {editando?.id === d.id ? (
                <>
                  <input autoFocus className={`${INP} max-w-[14rem]`} value={editando.nombre}
                    aria-label="Nombre del departamento"
                    onChange={e => setEditando({ ...editando, nombre: e.target.value })} />
                  <select className={`${INP} max-w-[7rem]`} value={editando.sede}
                    aria-label="Sede del departamento"
                    onChange={e => setEditando({ ...editando, sede: e.target.value })}>
                    <option value="">Sin sede</option>
                    {SEDES.map(x => <option key={x} value={x}>{x}</option>)}
                  </select>
                  <select className={`${INP} max-w-[14rem]`} value={editando.centro_costo_id}
                    aria-label="Centro de costo del departamento"
                    onChange={e => setEditando({ ...editando, centro_costo_id: e.target.value })}>
                    <option value="">Sin centro de costo</option>
                    {centrosCosto.filter(c => c.activo || c.id === d.centro_costo_id).map(c => (
                      <option key={c.id} value={c.id}>
                        {c.codigo}{c.nombre ? ` — ${c.nombre}` : ''}{c.activo ? '' : ' (inactivo)'}
                      </option>
                    ))}
                  </select>
                  <button disabled={isPending}
                    onClick={() => {
                      // Los tres campos van juntos: la acción acepta un parche parcial, pero
                      // mandar sólo lo que cambió obligaría a comparar contra el valor original
                      // y a acertar en esa comparación. Mandarlos siempre es más simple y no
                      // pierde nada — el `update` escribe lo mismo que ya estaba.
                      correr(
                        () => actualizarDepartamento(d.id, {
                          nombre: editando.nombre,
                          sede: editando.sede,
                          centro_costo_id: editando.centro_costo_id || null,
                        }),
                        'Departamento actualizado',
                      )
                      setEditando(null)
                    }}
                    className="text-xs font-semibold text-brand-100 hover:text-brand-hover">Guardar</button>
                  <button onClick={() => setEditando(null)} className="text-xs text-ink-60 hover:text-ink-100">Cancelar</button>
                </>
              ) : (
                <>
                  <span className="text-sm font-medium text-ink-100">{d.nombre}</span>
                  {d.sede && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-brand-10 text-brand-100">{d.sede}</span>}
                  {d.centro_costo_id && (
                    <span className="text-xs text-ink-40 font-mono">
                      {centrosCosto.find(c => c.id === d.centro_costo_id)?.codigo ?? '—'}
                    </span>
                  )}
                  <span className="text-xs text-ink-60 font-mono tabular-nums">
                    {conteos.porDepartamento[d.id] ?? 0} {(conteos.porDepartamento[d.id] ?? 0) === 1 ? 'persona' : 'personas'}
                  </span>
                  {puedeEditar && (
                    <span className="ml-auto flex items-center gap-2">
                      <button onClick={() => setEditando({
                          id: d.id,
                          nombre: d.nombre,
                          sede: d.sede ?? '',
                          centro_costo_id: d.centro_costo_id ?? '',
                        })}
                        className="text-ink-40 hover:text-brand-100 transition-colors" aria-label={`Editar ${d.nombre}`}>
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

      {/*
        Puestos. Va JUNTO a Departamentos y antes de "sin departamento": las dos son la
        estructura —dónde trabaja alguien y qué hace— mientras que la lista de gente sin
        departamento es una TAREA pendiente sobre esa estructura, no parte de ella.
      */}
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
            <Button
              disabled={isPending || !puedeCrear || !nuevoPuesto.nombre.trim()}
              onClick={() => { correr(() => crearPuesto({
                departamento_id: nuevoPuesto.departamento_id || null,
                nombre: nuevoPuesto.nombre,
                descripcion: nuevoPuesto.descripcion,
              }), `Puesto "${nuevoPuesto.nombre.trim()}" creado`); setNuevoPuesto({ nombre: '', descripcion: '', departamento_id: '' }) }}
            >
              <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden /> Agregar
            </Button>
          </div>
        )}
        <ul className="divide-y divide-brand-10">
          {[...puestos.filter(p => p.activo), ...puestos.filter(p => !p.activo)].map(p => {
            const r = resumenPuestos[p.id] ?? RESUMEN_VACIO
            const hayBanda = p.compensacion && (p.salario_min ?? 0) > 0 && (p.salario_max ?? 0) > 0
            return (
            <li key={p.id} className={`px-4 py-2.5 ${p.activo ? '' : 'opacity-60'}`}>
              {editandoPuesto?.id === p.id ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input autoFocus className={`${INP} max-w-[14rem]`} value={editandoPuesto.nombre}
                    aria-label="Nombre del puesto"
                    onChange={e => setEditandoPuesto({ ...editandoPuesto, nombre: e.target.value })} />
                  <input className={`${INP} max-w-[16rem]`} value={editandoPuesto.descripcion}
                    aria-label="Descripción del puesto"
                    onChange={e => setEditandoPuesto({ ...editandoPuesto, descripcion: e.target.value })} />
                  <select className={`${INP} max-w-[14rem]`} value={editandoPuesto.departamento_id}
                    aria-label="Departamento del puesto"
                    onChange={e => setEditandoPuesto({ ...editandoPuesto, departamento_id: e.target.value })}>
                    <option value="">Sin departamento</option>
                    {departamentos.filter(d => d.activo || d.id === p.departamento_id).map(d => (
                      <option key={d.id} value={d.id}>{d.nombre}{d.activo ? '' : ' (inactivo)'}</option>
                    ))}
                  </select>
                  {/* La banda solo existe en la rama con compensación: sin el permiso ni se pide. */}
                  {p.compensacion && (
                    <>
                      <input type="number" min={0} step="0.01" inputMode="decimal" className={`${INP} max-w-[8rem]`}
                        placeholder="Mínimo" aria-label="Salario mínimo de la banda"
                        value={editandoPuesto.salario_min}
                        onChange={e => setEditandoPuesto({ ...editandoPuesto, salario_min: e.target.value })} />
                      <input type="number" min={0} step="0.01" inputMode="decimal" className={`${INP} max-w-[8rem]`}
                        placeholder="Máximo" aria-label="Salario máximo de la banda"
                        value={editandoPuesto.salario_max}
                        onChange={e => setEditandoPuesto({ ...editandoPuesto, salario_max: e.target.value })} />
                    </>
                  )}
                  <button disabled={isPending || !editandoPuesto.nombre.trim()}
                    onClick={() => {
                      // Vacío = sin banda (null). Solo se manda la banda si la fila la trae.
                      const num = (t: string) => (t.trim() === '' ? null : Number(t))
                      correr(
                        () => actualizarPuesto(p.id, {
                          nombre: editandoPuesto.nombre,
                          descripcion: editandoPuesto.descripcion,
                          departamento_id: editandoPuesto.departamento_id || null,
                          ...(p.compensacion && {
                            salario_min: num(editandoPuesto.salario_min),
                            salario_max: num(editandoPuesto.salario_max),
                          }),
                        }),
                        'Puesto actualizado',
                      )
                      setEditandoPuesto(null)
                    }}
                    className="text-xs font-semibold text-brand-100 hover:text-brand-hover">Guardar</button>
                  <button onClick={() => setEditandoPuesto(null)} className="text-xs text-ink-60 hover:text-ink-100">Cancelar</button>
                </div>
              ) : (
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-sm font-medium text-ink-100">{p.nombre}</span>
                {!p.activo && (
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-ink-10 text-ink-40">Inactivo</span>
                )}
                <span className="text-xs text-ink-40">
                  {departamentos.find(d => d.id === p.departamento_id)?.nombre ?? 'Sin departamento'}
                </span>
                {p.descripcion && <span className="text-xs text-ink-60">{p.descripcion}</span>}
                {/*
                  La banda salarial del puesto, si el permiso la dejó viajar. La unión discriminada
                  obliga a comprobarlo: sin el `p.compensacion` estos campos no existen y no compila.
                */}
                {hayBanda && (
                  <span className="text-xs text-ink-60 tabular-nums ml-auto">
                    {p.salario_min!.toLocaleString('es-HN')} – {p.salario_max!.toLocaleString('es-HN')}
                  </span>
                )}
                {puedeEditar && (
                  <span className={`flex items-center gap-2 ${hayBanda ? '' : 'ml-auto'}`}>
                  {p.activo && <button onClick={() => setEditandoPuesto({
                      id: p.id,
                      nombre: p.nombre,
                      descripcion: p.descripcion ?? '',
                      departamento_id: p.departamento_id ?? '',
                      salario_min: p.compensacion && p.salario_min != null ? String(p.salario_min) : '',
                      salario_max: p.compensacion && p.salario_max != null ? String(p.salario_max) : '',
                    })}
                    className="text-ink-40 hover:text-brand-100 transition-colors"
                    aria-label={`Editar ${p.nombre}`}>
                    <Pencil className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
                  </button>}
                  {/*
                    Se desactiva, no se borra: el puesto tiene historia en contratos y bitácora. Las
                    personas que ya lo ocupan lo conservan; solo deja de ofrecerse para asignar.
                  */}
                  <button
                    onClick={() => {
                      if (p.activo && r.personas > 0 && !confirm(
                        `"${p.nombre}" lo ocupan ${r.personas} ${r.personas === 1 ? 'persona' : 'personas'}. Seguirán con ese puesto, pero ya no aparecerá para asignarlo a nadie más. ¿Desactivarlo?`,
                      )) return
                      correr(
                        () => actualizarPuesto(p.id, { activo: !p.activo }),
                        p.activo ? `"${p.nombre}" desactivado` : `"${p.nombre}" reactivado`,
                      )
                    }}
                    disabled={isPending}
                    className="text-ink-40 hover:text-brand-100 transition-colors"
                    aria-label={`${p.activo ? 'Desactivar' : 'Reactivar'} ${p.nombre}`}>
                    {p.activo
                      ? <EyeOff className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
                      : <RotateCcw className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />}
                  </button>
                  {/*
                    Eliminar solo se ofrece sobre un puesto ya desactivado y sin nadie: es el
                    segundo paso, no el primero. El servidor lo vuelve a comprobar (personas y
                    competencias) porque las llaves foráneas borrarían en silencio.
                  */}
                  {puedeEliminar && !p.activo && r.personas === 0 && (
                    <button
                      onClick={() => {
                        if (!confirm(`¿Eliminar el puesto "${p.nombre}"? No se puede deshacer.`)) return
                        correr(() => eliminarPuesto(p.id), `"${p.nombre}" eliminado`)
                      }}
                      disabled={isPending}
                      className="text-ink-40 hover:text-error-150 transition-colors"
                      aria-label={`Eliminar ${p.nombre}`}>
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
                    </button>
                  )}
                  </span>
                )}
              </div>
              )}

              {/*
                Cómo se está USANDO el puesto: cuánta gente lo ocupa y con qué contratos. No es una
                regla del puesto —un contrato es de una persona, no del puesto— sino la composición
                real de hoy, que es lo que hace falta para saber si el catálogo refleja la empresa.
              */}
              <p className="text-xs text-ink-40 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                {r.personas === 0 ? (
                  <span>Sin nadie asignado</span>
                ) : (
                  <>
                    <span className="tabular-nums">
                      {r.personas} {r.personas === 1 ? 'persona' : 'personas'}
                    </span>
                    {r.porTipo.map(t => (
                      <span key={t.tipo} className="px-1.5 py-0.5 rounded-full bg-brand-10 text-ink-60 tabular-nums">
                        {t.cuantas} {etiquetaContrato(t.tipo)}
                      </span>
                    ))}
                    {r.parciales > 0 && (
                      <span className="tabular-nums">· {r.parciales} a media jornada</span>
                    )}
                    {r.sinContrato > 0 && (
                      <span className="text-warning-150 tabular-nums">
                        · {r.sinContrato} sin contrato vigente
                      </span>
                    )}
                  </>
                )}
              </p>
            </li>
            )
          })}
          {puestos.length === 0 && (
            <li className="px-4 py-6 text-sm text-ink-40">Todavía no hay puestos.</li>
          )}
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
                  className="min-h-11 md:min-h-0 w-full text-left px-3 py-2 rounded-sm border border-brand-10 hover:border-brand-30 hover:bg-brand-10/40 transition-colors text-sm text-ink-100 flex items-center justify-between gap-2">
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
