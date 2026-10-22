'use client'
import { useEffect, useId, useRef, useState, useTransition, type KeyboardEvent } from 'react'
import { useRouter } from 'next/navigation'
import { agregarReceptorCasos, quitarReceptorCasos } from '@/lib/rrhh/casos/receptores-actions'
import type { CandidatoReceptor, ReceptorVisible } from '@/lib/rrhh/casos/tipos'
import { Button } from '@/components/ui/button'

const FALLO = 'No se pudo cambiar la lista de receptores, inténtalo de nuevo'
const BOTON = 'min-h-11 md:min-h-0'
const ENFOCABLES = 'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
/** Cuántas personas se ofrecen a la vez: con más, se pide afinar la búsqueda. */
const TOPE_OFRECIDOS = 20

type Resultado = { ok: true } | { ok: false; error: string }
interface EmpresaMinima { id: string; nombre: string }
/** `encabezado`: a dónde va el foco si el botón que abrió el diálogo ya no está (la fila se quitó). */
interface Quitando { receptor: ReceptorVisible; empresa: string; origen: HTMLButtonElement; encabezado: HTMLElement | null }

/** Sin mayúsculas ni tildes: "RAUL" encuentra a "Raúl". */
const plano = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/**
 * Los receptores de casos por empresa, en Catálogos (solo la ve el super admin: la página decide).
 * Agregar abre un buscador con las personas de ESA empresa que se pueden agregar y que todavía no son
 * receptoras (la acción las rechazaría). Quitar pide confirmación en un diálogo. Al terminar,
 * `router.refresh()`. Los errores de la acción se muestran tal cual (son mensajes fijos del servidor,
 * por ejemplo "No puedes agregarte a ti mismo como receptor"); si la acción lanza, uno genérico.
 */
export function ReceptoresCasosView({ receptores, candidatos, empresas }: {
  receptores: ReceptorVisible[]
  candidatos: CandidatoReceptor[]
  empresas: EmpresaMinima[]
}) {
  const router = useRouter()
  const titulo = useId()
  const [error, setError] = useState<string | null>(null)
  const [quitando, setQuitando] = useState<Quitando | null>(null)
  const [isPending, startTransition] = useTransition()
  const enviando = useRef(false)
  const focoPendiente = useRef<HTMLElement | null>(null)

  function ejecutar(accion: () => Promise<Resultado>, alTerminar?: (ok: boolean) => void) {
    if (enviando.current) return
    enviando.current = true
    setError(null)
    startTransition(async () => {
      let ok = false
      try {
        const r = await accion()
        ok = r.ok
        if (r.ok) router.refresh()
        else setError(r.error)
      } catch {
        setError(FALLO)
      } finally {
        enviando.current = false
        alTerminar?.(ok)
      }
    })
  }

  /**
   * Cancelado o fallido, el foco vuelve a "Quitar". Quitado, va al encabezado de la empresa: la fila
   * (y su botón) desaparece con el refresh, y el foco no debe caer al `body`.
   */
  function cerrarDialogo(quitado = false) {
    const q = quitando
    setQuitando(null)
    focoPendiente.current = (!quitado && q?.origen.isConnected ? q.origen : q?.encabezado) ?? null
  }

  // El foco se mueve cuando termina la transición: mientras dura, "Quitar" está desactivado y no
  // acepta el foco.
  useEffect(() => {
    if (isPending || !focoPendiente.current) return
    focoPendiente.current.focus()
    focoPendiente.current = null
  })

  // Una empresa del ámbito sin receptores también sale (para poder agregar); una fila de una empresa
  // que no llegó en la lista, también, con un nombre genérico, para que se pueda quitar.
  const conocidas = new Set(empresas.map(e => e.id))
  const grupos = [
    ...empresas,
    ...[...new Set(receptores.map(r => r.empresaId))].filter(id => !conocidas.has(id)).map(id => ({ id, nombre: 'Otra empresa' })),
  ]

  return (
    <section aria-labelledby={titulo} className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
      <div className="px-4 py-3 border-b border-brand-10">
        <h2 id={titulo} className="text-subtitle text-brand-100">Receptores de casos</h2>
        <p className="text-xs text-ink-60 mt-0.5 max-w-2xl leading-relaxed">
          Quienes reciben los casos nuevos de cada empresa. Solo el administrador del portal edita esta
          lista, y editarla no te deja ver ningún caso. «Ya no cumple» quiere decir que la persona perdió
          la ficha activa en esa empresa o el acceso a RRHH: mientras no cumpla, no recibe casos.
        </p>
        <p className="text-xs text-ink-60 mt-1">La lista sigue a la empresa elegida arriba; en el consolidado salen todas las de tu ámbito.</p>
      </div>

      {error && <p role="alert" className="px-4 py-2.5 text-sm bg-error-10 text-error-150 border-b border-error-150/25">{error}</p>}

      <div className="divide-y divide-brand-10">
        {grupos.map(e => {
          const suyos = receptores.filter(r => r.empresaId === e.id)
          const ya = new Set(suyos.map(r => r.employeeId))
          return (
            <PanelEmpresa
              key={e.id}
              empresa={e}
              receptores={suyos}
              candidatos={candidatos.filter(c => c.empresaId === e.id && !ya.has(c.employeeId))}
              ocupado={isPending}
              alAgregar={c => ejecutar(() => agregarReceptorCasos(c.employeeId))}
              alQuitar={(receptor, origen, encabezado) => setQuitando({ receptor, empresa: e.nombre, origen, encabezado })}
            />
          )
        })}
      </div>

      {quitando && (
        <ConfirmarQuitar
          quitando={quitando}
          ocupado={isPending}
          alCancelar={() => cerrarDialogo()}
          alConfirmar={() => ejecutar(() => quitarReceptorCasos(quitando.receptor.id), cerrarDialogo)}
        />
      )}
    </section>
  )
}

function PanelEmpresa({ empresa, receptores, candidatos, ocupado, alAgregar, alQuitar }: {
  empresa: EmpresaMinima
  receptores: ReceptorVisible[]
  candidatos: CandidatoReceptor[]
  ocupado: boolean
  alAgregar: (c: CandidatoReceptor) => void
  alQuitar: (r: ReceptorVisible, origen: HTMLButtonElement, encabezado: HTMLElement | null) => void
}) {
  const buscador = useId()
  const encabezado = useRef<HTMLHeadingElement>(null)
  const [abierto, setAbierto] = useState(false)
  const [filtro, setFiltro] = useState('')
  const buscado = plano(filtro)
  const coinciden = candidatos.filter(c => plano(c.nombre).includes(buscado))
  const ofrecidos = coinciden.slice(0, TOPE_OFRECIDOS)

  return (
    <section aria-label={`Receptores de ${empresa.nombre}`} className="px-4 py-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 ref={encabezado} tabIndex={-1} className="text-sm font-medium text-ink-100 outline-none">{empresa.nombre}</h3>
        <Button variante="secundario" aria-expanded={abierto} aria-controls={buscador}
                onClick={() => setAbierto(a => !a)} className={BOTON}>
          Agregar receptor
        </Button>
      </div>

      {receptores.length === 0 ? (
        <p className="text-sm text-ink-60">{empresa.nombre} todavía no tiene receptores.</p>
      ) : (
        <ul aria-label={`Receptores de ${empresa.nombre}`} className="space-y-2">
          {receptores.map(r => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-ink-100 min-w-0 break-words">
                {r.nombre}
                {!r.vigente && (
                  <span className="ml-2 inline-block rounded-sm bg-warning-10 px-1.5 py-0.5 text-xs text-warning-200">
                    Ya no cumple
                  </span>
                )}
              </span>
              <Button variante="secundario" aria-label={`Quitar a ${r.nombre}`} disabled={ocupado}
                      onClick={ev => alQuitar(r, ev.currentTarget, encabezado.current)} className={`${BOTON} shrink-0`}>
                Quitar
              </Button>
            </li>
          ))}
        </ul>
      )}

      {abierto && (
        <div id={buscador} className="space-y-2 rounded-sm border border-brand-10 p-3">
          {candidatos.length === 0 ? (
            <p className="text-sm text-ink-60">
              No hay nadie más que pueda ser receptor en {empresa.nombre}: hace falta ficha activa en la
              empresa y acceso a RRHH.
            </p>
          ) : (
            <>
              <label className="block text-sm text-ink-100">
                Buscar persona en {empresa.nombre}
                <input type="search" value={filtro} onChange={ev => setFiltro(ev.target.value)}
                       className="mt-1 block w-full min-h-11 md:min-h-0 px-2.5 py-1.5 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand" />
              </label>
              {ofrecidos.length === 0 ? (
                <p className="text-sm text-ink-60">Nadie coincide con «{filtro.trim()}».</p>
              ) : (
                <ul aria-label="Personas que se pueden agregar" className="space-y-2">
                  {ofrecidos.map(c => (
                    <li key={c.employeeId} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm text-ink-100 min-w-0 break-words">{c.nombre}</span>
                      <Button aria-label={`Agregar a ${c.nombre}`} disabled={ocupado}
                              onClick={() => alAgregar(c)} className={`${BOTON} shrink-0`}>
                        Agregar
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              {coinciden.length > ofrecidos.length && (
                <p className="text-xs text-ink-60">Hay más personas: escribe para afinar la búsqueda.</p>
              )}
            </>
          )}
        </div>
      )}
    </section>
  )
}

/**
 * La confirmación de Quitar: enfoca "Cancelar" (lo seguro), encierra el Tab, se cierra con Escape y
 * devuelve el foco al botón que la abrió.
 */
function ConfirmarQuitar({ quitando, ocupado, alCancelar, alConfirmar }: {
  quitando: Quitando
  ocupado: boolean
  alCancelar: () => void
  alConfirmar: () => void
}) {
  const titulo = useId()
  const texto = useId()
  const caja = useRef<HTMLDivElement>(null)
  const cancelar = useRef<HTMLButtonElement>(null)

  useEffect(() => { cancelar.current?.focus() }, [])

  function teclado(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      alCancelar()
      return
    }
    if (e.key !== 'Tab' || !caja.current) return
    const enfocables = [...caja.current.querySelectorAll<HTMLElement>(ENFOCABLES)]
    if (enfocables.length === 0) return
    const primero = enfocables[0]
    const ultimo = enfocables[enfocables.length - 1]
    if (e.shiftKey && document.activeElement === primero) {
      e.preventDefault()
      ultimo.focus()
    } else if (!e.shiftKey && document.activeElement === ultimo) {
      e.preventDefault()
      primero.focus()
    }
  }

  return (
    <div className="fixed inset-0 bg-black-100/40 flex items-end sm:items-center justify-center p-4 z-50">
      <div ref={caja} role="alertdialog" aria-modal="true" aria-labelledby={titulo} aria-describedby={texto}
           onKeyDown={teclado} className="w-full max-w-md bg-ink-0 rounded-md shadow-lg p-4 space-y-4">
        <h2 id={titulo} className="text-base font-semibold text-ink-100">¿Quitar a {quitando.receptor.nombre}?</h2>
        <p id={texto} className="text-sm text-ink-60">
          Deja de recibir los casos nuevos de {quitando.empresa}. Puedes volver a agregarlo después.
        </p>
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <Button ref={cancelar} variante="secundario" onClick={alCancelar} className={BOTON}>Cancelar</Button>
          <Button variante="destructivo" onClick={alConfirmar} disabled={ocupado} className={BOTON}>Quitar</Button>
        </div>
      </div>
    </div>
  )
}
