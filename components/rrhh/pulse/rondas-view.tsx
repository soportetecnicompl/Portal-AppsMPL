'use client'
import { Fragment, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Activity, CircleCheck, Plus, TriangleAlert } from 'lucide-react'
import { Button, clasesBoton } from '@/components/ui/button'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { fechaCorta } from '@/lib/formato'
import {
  abrirRonda, cerrarRonda, crearRonda, duplicarRonda, editarRonda, eliminarRonda,
} from '@/lib/rrhh/pulse/admin-actions'
import { agruparPorCategoria } from '@/lib/rrhh/pulse/categorias'
import { rondaTerminada } from '@/lib/rrhh/pulse/destino'
import { ETIQUETA_ESTADO, accionesPermitidas, type RondaParaLista } from '@/lib/rrhh/pulse/rondas'
import {
  ETIQUETA_TIPO, SEDES_PULSE, type CorteResultados, type PreguntaPulse,
} from '@/lib/rrhh/pulse/tipos'

/**
 * Las rondas del Pulse. RRHH las crea, edita (en borrador), abre, cierra, duplica y elimina (en
 * borrador); la jefatura solo ve las publicadas y entra a los resultados de su equipo.
 *
 * Los botones salen SOLO de `accionesPermitidas`: no hay "Reabrir" ni "Volver a borrador". Abrir,
 * cerrar y eliminar piden confirmación: abrir fija las preguntas y avisa a la gente, cerrar no se
 * deshace, y eliminar tampoco. Una ronda abierta cuyo cierre ya pasó se lista como "Terminada" (un
 * rótulo derivado: en la base sigue abierta). Toda ronda terminada —cerrada o por fecha— cuyas
 * respuestas no se mezclaron ofrece "Reintentar mezcla", que es la acción de cierre: idempotente con
 * una cerrada, y con una terminada por fecha la cierra y mezcla (ya no recibía respuestas).
 *
 * En el consolidado no se crea, ni se duplica, ni se edita: no hay empresa en la que escribir (el
 * servidor también lo rechaza), y el selector mezclaría departamentos de varias empresas.
 */

const INP = 'px-2.5 py-1.5 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand'
const ID_SIN_EMPRESA = 'pulse-sin-empresa'
const AVISO_CONSOLIDADO = 'Elige una empresa para crear una ronda'
const ERROR_INESPERADO = 'No se pudo completar la acción. Inténtalo de nuevo en un momento.'

const ETIQUETA_CORTE: Record<CorteResultados, string> = {
  departamento: 'Departamento',
  sede: 'Sede',
}

type Resultado = { ok: true; aviso?: string } | { ok: false; error: string }
type Departamento = { id: string; nombre: string; activo: boolean }
type Aviso = { msg: string; tipo: 'exito' | 'error' | 'advertencia' }

/** Un día 'AAAA-MM-DD' con el formato del portal. Al mediodía UTC: ningún huso lo corre de día. */
function dia(iso: string | null): string {
  return iso ? fechaCorta(`${iso}T12:00:00Z`) : '—'
}

export function RondasView({
  rondas, administrar, departamentos, catalogo, consolidado, hoy,
}: {
  rondas: RondaParaLista[]
  administrar: boolean
  departamentos: Departamento[]
  catalogo: PreguntaPulse[]
  /** El ámbito es el consolidado: no se crea ni se duplica. */
  consolidado: boolean
  /** 'AAAA-MM-DD' de Honduras, del servidor: decide si una ronda ya terminó. */
  hoy: string
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const enCurso = useRef(false)
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [creando, setCreando] = useState(false)
  const [editando, setEditando] = useState<string | null>(null)
  const columnas = administrar ? 8 : 7
  const puedeCrear = administrar && !consolidado

  function correr(accion: () => Promise<Resultado>, exito: string, confirmar?: string) {
    // El ref cubre el doble clic que llega antes de que `isPending` deshabilite el botón.
    if (enCurso.current) return
    if (confirmar && !window.confirm(confirmar)) return
    enCurso.current = true
    setAviso(null)
    startTransition(async () => {
      try {
        const r = await accion()
        if (!r.ok) { setAviso({ msg: r.error, tipo: 'error' }); return }
        setAviso(r.aviso ? { msg: r.aviso, tipo: 'advertencia' } : { msg: exito, tipo: 'exito' })
        setCreando(false)
        setEditando(null)
        router.refresh()
      } catch {
        setAviso({ msg: ERROR_INESPERADO, tipo: 'error' })
      } finally {
        enCurso.current = false
      }
    })
  }

  return (
    <section aria-label="Rondas" className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
      <div className="px-4 py-3 border-b border-brand-10 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-subtitle text-brand-100">Rondas</h2>
          <p className="text-xs text-ink-60 mt-0.5 max-w-2xl">
            {administrar
              ? 'Cada ronda pregunta a un grupo entre dos fechas. Los resultados se ven cuando termina, y nunca de grupos de menos de 5 personas.'
              : 'Los resultados de tu equipo se ven cuando la ronda termina y respondieron 5 personas o más.'}
          </p>
        </div>
        {administrar && !creando && (
          <div className="flex flex-col items-end gap-1">
            <Button
              tamano="sm"
              icono={<Plus className="w-4 h-4" strokeWidth={2} aria-hidden />}
              disabled={!puedeCrear}
              aria-describedby={consolidado ? ID_SIN_EMPRESA : undefined}
              onClick={() => setCreando(true)}
            >
              Nueva ronda
            </Button>
            {consolidado && <p id={ID_SIN_EMPRESA} className="text-xs text-ink-60">{AVISO_CONSOLIDADO}</p>}
          </div>
        )}
      </div>

      {aviso && (
        <div
          role={aviso.tipo === 'exito' ? 'status' : 'alert'}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm border-b ${
            aviso.tipo === 'exito' ? 'bg-success-10 text-success-200 border-success-150/25'
              : aviso.tipo === 'advertencia' ? 'bg-warning-10 text-warning-150 border-warning-150/25'
                : 'bg-error-10 text-error-150 border-error-150/25'
          }`}
        >
          {aviso.tipo === 'exito'
            ? <CircleCheck className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
            : <TriangleAlert className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />}
          {aviso.msg}
        </div>
      )}

      {puedeCrear && creando && (
        <FormularioRonda
          departamentos={departamentos}
          catalogo={catalogo}
          isPending={isPending}
          onCancelar={() => setCreando(false)}
          onGuardar={datos => correr(() => crearRonda(datos), 'Ronda creada en borrador')}
        />
      )}

      {rondas.length === 0 ? (
        <EstadoVacio
          className="border-0 rounded-none"
          icono={Activity}
          titulo="Todavía no hay rondas"
          texto={administrar ? 'Crea la primera con “Nueva ronda”.' : 'Cuando RRHH abra una ronda, aparecerá aquí.'}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-ink-60 border-b border-brand-10">
                <th scope="col" className="px-4 py-2 font-medium">Ronda</th>
                <th scope="col" className="px-4 py-2 font-medium">Estado</th>
                <th scope="col" className="px-4 py-2 font-medium">Fechas</th>
                <th scope="col" className="px-4 py-2 font-medium">Destino</th>
                <th scope="col" className="px-4 py-2 font-medium">Resultados por</th>
                <th scope="col" className="px-4 py-2 font-medium">Preguntas</th>
                {administrar && <th scope="col" className="px-4 py-2 font-medium">Respondieron</th>}
                <th scope="col" className="px-4 py-2 font-medium"><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-10">
              {rondas.map(r => {
                const acciones = accionesPermitidas(r.estado)
                const terminada = rondaTerminada(r, hoy)
                // Terminada por fecha: sigue 'abierta' en la base, pero ya no recibe respuestas.
                const etiqueta = r.estado === 'abierta' && terminada ? 'Terminada' : ETIQUETA_ESTADO[r.estado]
                const sinMezclar = terminada && !r.mezclada
                return (
                  <Fragment key={r.id}>
                    <tr aria-label={r.nombre}>
                      <td className="px-4 py-2.5 text-ink-100 font-medium">{r.nombre}</td>
                      <td className="px-4 py-2.5 text-ink-60">{etiqueta}</td>
                      <td className="px-4 py-2.5 text-ink-60 whitespace-nowrap">
                        {r.abre || r.cierra ? `${dia(r.abre)} al ${dia(r.cierra)}` : 'Sin fechas'}
                      </td>
                      <td className="px-4 py-2.5 text-ink-60">{r.destino}</td>
                      <td className="px-4 py-2.5 text-ink-60">{ETIQUETA_CORTE[r.corte]}</td>
                      <td className="px-4 py-2.5 text-ink-60">{r.preguntas}</td>
                      {administrar && <td className="px-4 py-2.5 text-ink-60">{r.participaciones ?? '—'}</td>}
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {r.estado !== 'borrador' && (
                            <Link href={`/portales/rrhh/pulse/${r.id}`} className={clasesBoton({ variante: 'terciario', tamano: 'sm' })}>
                              {terminada ? 'Ver resultados' : 'Ver participación'}
                            </Link>
                          )}
                          {puedeCrear && acciones.includes('editar') && (
                            <Button variante="secundario" tamano="sm" disabled={isPending}
                                    aria-expanded={editando === r.id}
                                    onClick={() => setEditando(editando === r.id ? null : r.id)}>
                              Editar
                            </Button>
                          )}
                          {administrar && acciones.includes('abrir') && (
                            <Button tamano="sm" disabled={isPending} onClick={() => correr(
                              () => abrirRonda(r.id), 'Ronda abierta',
                              `¿Abrir "${r.nombre}"? Desde la fecha de apertura, las personas del destino la verán, y sus preguntas y su corte ya no se podrán cambiar.`,
                            )}>
                              Abrir
                            </Button>
                          )}
                          {administrar && acciones.includes('cerrar') && (
                            <Button variante="secundario" tamano="sm" disabled={isPending} onClick={() => correr(
                              () => cerrarRonda(r.id), 'Ronda cerrada',
                              `¿Cerrar "${r.nombre}"? Ya no se podrá responder ni volver a abrir.`,
                            )}>
                              Cerrar
                            </Button>
                          )}
                          {administrar && sinMezclar && (
                            <Button variante="secundario" tamano="sm" disabled={isPending}
                                    onClick={() => correr(() => cerrarRonda(r.id), 'Respuestas mezcladas')}>
                              Reintentar mezcla
                            </Button>
                          )}
                          {puedeCrear && (
                            <Button variante="secundario" tamano="sm" disabled={isPending}
                                    onClick={() => correr(() => duplicarRonda(r.id), 'Copia creada en borrador')}>
                              Duplicar
                            </Button>
                          )}
                          {administrar && acciones.includes('eliminar') && (
                            <Button variante="destructivo" tamano="sm" disabled={isPending} onClick={() => correr(
                              () => eliminarRonda(r.id), 'Ronda eliminada',
                              `¿Eliminar "${r.nombre}"? No se puede deshacer.`,
                            )}>
                              Eliminar
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {puedeCrear && editando === r.id && acciones.includes('editar') && (
                      <tr>
                        <td colSpan={columnas} className="p-0">
                          <FormularioRonda
                            inicial={r}
                            departamentos={departamentos}
                            catalogo={catalogo}
                            isPending={isPending}
                            onCancelar={() => setEditando(null)}
                            onGuardar={datos => correr(() => editarRonda(r.id, datos), 'Ronda guardada')}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function FormularioRonda({
  inicial, departamentos, catalogo, isPending, onGuardar, onCancelar,
}: {
  inicial?: RondaParaLista
  departamentos: Departamento[]
  catalogo: PreguntaPulse[]
  isPending: boolean
  onGuardar: (datos: Record<string, unknown>) => void
  onCancelar: () => void
}) {
  const [nombre, setNombre] = useState(inicial?.nombre ?? '')
  const [abre, setAbre] = useState(inicial?.abre ?? '')
  const [cierra, setCierra] = useState(inicial?.cierra ?? '')
  const [departamentoId, setDepartamentoId] = useState(inicial?.departamentoId ?? '')
  const [sede, setSede] = useState<string>(inicial?.sede ?? '')
  // El formulario elige el corte por defecto (el esquema no tiene `.default()`).
  const [corte, setCorte] = useState<CorteResultados>(inicial?.corte ?? 'departamento')
  const [elegidas, setElegidas] = useState<Set<string>>(new Set())
  const idForm = inicial ? `ronda-${inicial.id}` : 'ronda-nueva'
  // Los activos y, al editar, el departamento que el borrador YA tiene aunque se haya desactivado:
  // si faltara, el <select> mostraría "Todos" y guardar reenviaría un id que nadie ve.
  const opcionesDepartamento = departamentos.filter(d => d.activo || d.id === inicial?.departamentoId)

  function alternar(id: string) {
    setElegidas(s => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }

  /** Marca o desmarca las preguntas de un grupo, sin tocar las de los demás. */
  function marcarGrupo(ids: string[], marcar: boolean) {
    setElegidas(s => {
      const n = new Set(s)
      for (const id of ids) {
        if (marcar) n.add(id)
        else n.delete(id)
      }
      return n
    })
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    if (isPending) return
    const base = { nombre, abre, cierra, departamentoId, sede, corte }
    // Al editar no viajan preguntas: una ronda guarda las que tenía al crearse.
    onGuardar(inicial ? base : { ...base, preguntaIds: catalogo.filter(p => elegidas.has(p.id)).map(p => p.id) })
  }

  return (
    <form onSubmit={enviar} aria-label={inicial ? `Editar ${inicial.nombre}` : 'Nueva ronda'}
          className="px-4 py-4 border-b border-brand-10 bg-page space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="text-xs text-ink-60 space-y-1 block lg:col-span-2">
          <span>Nombre</span>
          <input aria-label="Nombre" className={`${INP} w-full`} value={nombre} maxLength={120} required
                 onChange={e => setNombre(e.target.value)} />
        </label>
        <label className="text-xs text-ink-60 space-y-1 block">
          <span>Abre</span>
          <input aria-label="Abre" type="date" className={`${INP} w-full`} value={abre} onChange={e => setAbre(e.target.value)} />
        </label>
        <label className="text-xs text-ink-60 space-y-1 block">
          <span>Cierra</span>
          <input aria-label="Cierra" type="date" className={`${INP} w-full`} value={cierra} onChange={e => setCierra(e.target.value)} />
        </label>
        <label className="text-xs text-ink-60 space-y-1 block">
          <span>Departamento</span>
          <select aria-label="Departamento" className={`${INP} w-full`} value={departamentoId}
                  onChange={e => setDepartamentoId(e.target.value)}>
            <option value="">Todos</option>
            {opcionesDepartamento.map(d => (
              <option key={d.id} value={d.id}>{d.activo ? d.nombre : `${d.nombre} (inactivo)`}</option>
            ))}
          </select>
        </label>
        <label className="text-xs text-ink-60 space-y-1 block">
          <span>Sede</span>
          <select aria-label="Sede" className={`${INP} w-full`} value={sede} onChange={e => setSede(e.target.value)}>
            <option value="">Todas</option>
            {SEDES_PULSE.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
      </div>

      <fieldset className="space-y-1" aria-describedby={`${idForm}-corte-ayuda`}>
        <legend className="text-xs text-ink-60">Agrupar los resultados por:</legend>
        <div className="flex flex-wrap gap-4">
          {(['departamento', 'sede'] as const).map(c => (
            <label key={c} className="flex items-center gap-1.5 text-sm text-ink-100">
              <input type="radio" name={`${idForm}-corte`} value={c} checked={corte === c} required
                     onChange={() => setCorte(c)} />
              {ETIQUETA_CORTE[c]}
            </label>
          ))}
        </div>
        <p id={`${idForm}-corte-ayuda`} className="text-xs text-ink-40">
          No se puede cambiar después de abrir la ronda: publicar los dos cortes permitiría restar uno del otro y descubrir grupos pequeños.
        </p>
      </fieldset>

      {!inicial && (
        <fieldset className="space-y-1.5">
          <legend className="text-xs text-ink-60">
            Preguntas (se copian a la ronda: cambiar el catálogo después no la cambia)
          </legend>
          {catalogo.length === 0 ? (
            <p className="text-sm text-ink-60">El catálogo no tiene preguntas activas: agrégalas en Catálogos.</p>
          ) : (
            agruparPorCategoria(catalogo).map((g, i) => {
              const ids = g.preguntas.map(p => p.id)
              const marcadas = ids.filter(id => elegidas.has(id)).length
              const todas = marcadas === ids.length
              const idTitulo = `${idForm}-categoria-${i}`
              return (
                <div key={g.categoria} role="group" aria-labelledby={idTitulo}
                     className="rounded-sm border border-brand-10 bg-ink-0">
                  <div className="px-3 py-1.5 border-b border-brand-10 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <h3 id={idTitulo} className={`text-sm font-semibold ${g.categoria ? 'text-brand-100' : 'text-ink-60'}`}>
                      {g.titulo}
                    </h3>
                    <div className="flex items-center gap-2">
                      {marcadas > 0 && <span className="text-xs text-ink-60">{marcadas} de {ids.length}</span>}
                      <Button variante="terciario" tamano="tactil"
                              aria-label={`${todas ? 'Quitar' : 'Marcar'} todas las preguntas de «${g.titulo}»`}
                              onClick={() => marcarGrupo(ids, !todas)}>
                        {todas ? 'Quitar todas' : 'Marcar todas'}
                      </Button>
                    </div>
                  </div>
                  <div className="px-3 py-2 space-y-1.5">
                    {g.preguntas.map(p => (
                      <label key={p.id} className="flex items-start gap-2 text-sm text-ink-100 min-h-11 md:min-h-0">
                        <input type="checkbox" className="mt-0.5" checked={elegidas.has(p.id)} onChange={() => alternar(p.id)} />
                        <span>{p.texto} <span className="text-xs text-ink-40">· {ETIQUETA_TIPO[p.tipo]}</span></span>
                      </label>
                    ))}
                  </div>
                </div>
              )
            })
          )}
        </fieldset>
      )}

      <div className="flex gap-1.5">
        <Button type="submit" tamano="sm" cargando={isPending}>{inicial ? 'Guardar' : 'Crear ronda'}</Button>
        <Button variante="terciario" tamano="sm" onClick={onCancelar}>Cancelar</Button>
      </div>
    </form>
  )
}
