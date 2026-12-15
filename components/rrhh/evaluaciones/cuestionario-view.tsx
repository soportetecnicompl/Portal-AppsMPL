'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, CircleCheck, Lock, TriangleAlert, X } from 'lucide-react'
import { Button, clasesBoton } from '@/components/ui/button'
import {
  enviarEvaluacion, guardarCambios, guardarRespuesta,
} from '@/lib/rrhh/evaluaciones/mis-evaluaciones-actions'
import type { CuestionarioDe } from '@/lib/rrhh/evaluaciones/mis-evaluaciones-server'
import { guardarNotasJefatura } from '@/lib/rrhh/evaluaciones/recibida-actions'
import {
  COMENTARIO_MAX, estaRespondida, hitoAlcanzado, mensajeDeAnimo, progreso, puedeResponder,
  type PreguntaDelCuestionario, type RespuestaDada,
} from '@/lib/rrhh/evaluaciones/respuestas'
import { Anillo, iniciales } from './anillo'

/**
 * El cuestionario de una evaluación 360: responder con guardado automático, confirmar el envío, la
 * pantalla final, la lectura de lo enviado y la edición (sobre una copia local, sin autoguardado).
 *
 * Del servidor solo se importan TIPOS (los módulos son `server-only`); las acciones son `'use server'`.
 * Nada de otra persona llega aquí: la lectura ya filtra por evaluador y las respuestas no llevan
 * identidad. Las preguntas llegan con su texto resuelto: la vista solo muestra `texto`.
 */

const RAIZ = '/portales/rrhh/mis-evaluaciones'
const SIN_INFO = 'No cuento con la información suficiente para responder esta pregunta'
const SIN_INFO_CORTO = 'No cuento con información suficiente'
const AVISO_FIRMADA_LIDER = 'La persona ya firmó esta evaluación: no se puede cambiar'
const AVISO_FIRMADA_AUTO = 'Ya firmaste tu evaluación: tu autoevaluación no se puede cambiar'
type Notas = { comentario: string; plan: string }

type Modo = 'responder' | 'lectura' | 'edicion' | 'exito'
type Tipo = CuestionarioDe['asignacion']['tipo']
type Mapa = Map<string, RespuestaDada>

const TIPO_ETIQUETA: Record<Tipo, string> = { auto: 'Autoevaluación', lider: 'Tu líder', equipo: 'Tu equipo' }

const TEXTO_HITO: Record<25 | 50 | 75 | 100, string> = {
  25: 'Llevas el 25 % de tu evaluación',
  50: 'Llegaste al 50 % de tu evaluación',
  75: 'Llegaste al 75 % de tu evaluación',
  100: 'Completaste el 100 % de tu evaluación',
}

const aMapa = (lista: readonly RespuestaDada[]): Mapa => new Map(lista.map(r => [r.preguntaId, r]))
const aLista = (m: Mapa) => [...m.values()]
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

const fechaLarga = (iso: string) =>
  new Date(iso).toLocaleDateString('es-HN', { timeZone: 'America/Tegucigalpa', day: 'numeric', month: 'long', year: 'numeric' })

/** Lo que se manda al servidor de una respuesta: solo lo que tiene sentido para el tipo de pregunta. */
function entradaDe(p: PreguntaDelCuestionario, r: RespuestaDada) {
  if (p.tipo === 'texto') return { preguntaId: p.id, comentario: r.comentario }
  if (r.sinInfo) return { preguntaId: p.id, sinInfo: true }
  return { preguntaId: p.id, valor: r.valor }
}

function faltanTexto(n: number): string {
  return n === 1
    ? 'Te falta 1 pregunta obligatoria para poder enviar.'
    : `Te faltan ${n} preguntas obligatorias para poder enviar.`
}

// ─────────────────────────── piezas ───────────────────────────

function Dialogo({ titulo, children, confirmar, cargando, onConfirmar, onVolver }: {
  titulo: string; children: React.ReactNode; confirmar: string; cargando: boolean
  onConfirmar: () => void; onVolver: () => void
}) {
  const volver = useRef<HTMLButtonElement>(null)
  useEffect(() => { volver.current?.focus() }, [])
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-ink-100/40 p-4"
      onKeyDown={e => { if (e.key === 'Escape' && !cargando) onVolver() }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="cuest-dialogo-titulo" className="w-full max-w-md bg-ink-0 rounded-md border border-brand-10 p-5 space-y-3 shadow-lg">
        <h2 id="cuest-dialogo-titulo" className="text-subtitle text-brand-100">{titulo}</h2>
        <div className="text-sm text-ink-60 space-y-1.5">{children}</div>
        <div className="flex justify-end gap-2 pt-1">
          <Button ref={volver} variante="secundario" tamano="tactil" onClick={onVolver} disabled={cargando}>Volver</Button>
          <Button variante="primario" tamano="tactil" onClick={onConfirmar} cargando={cargando}>{confirmar}</Button>
        </div>
      </div>
    </div>
  )
}

function Ficha({ seleccionada, onClick, etiquetaAccesible, numero, children, gris = false }: {
  seleccionada: boolean; onClick: () => void; etiquetaAccesible: string; numero?: number
  children?: React.ReactNode; gris?: boolean
}) {
  return (
    <button
      type="button" aria-pressed={seleccionada} aria-label={etiquetaAccesible} onClick={onClick}
      className={`inline-flex items-center gap-2 min-h-11 md:min-h-0 px-3 py-2 rounded-md border text-sm text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
        seleccionada
          ? 'bg-brand-100 text-ink-0 border-brand-100'
          : gris ? 'bg-ink-10 text-ink-60 border-ink-40/30 hover:bg-ink-40/20' : 'bg-ink-0 text-brand-100 border-brand-20 hover:bg-brand-10'
      }`}
    >
      {numero !== undefined && (
        <span aria-hidden className={`w-6 h-6 shrink-0 rounded-full text-xs font-semibold flex items-center justify-center ${
          seleccionada ? 'bg-ink-0 text-brand-100' : 'bg-brand-10 text-brand-100'
        }`}>{numero}</span>
      )}
      {children && <span aria-hidden>{children}</span>}
    </button>
  )
}

function etiquetasDe(p: PreguntaDelCuestionario): { n: number; label: string }[] {
  if (p.tipo === 'niveles') return p.niveles.map((label, i) => ({ n: i + 1, label }))
  if (p.tipo === 'escala5') return [1, 2, 3, 4, 5].map(n => ({ n, label: '' }))
  return []
}

/** Lo que la persona respondió de sí misma, como texto corto; `null` si no respondió esa pregunta. */
function textoDeAuto(p: PreguntaDelCuestionario, r: RespuestaDada | undefined): string | null {
  if (!r) return null
  if (p.tipo === 'texto') return r.comentario.trim() ? r.comentario : null
  if (r.sinInfo) return SIN_INFO_CORTO
  if (r.valor == null) return null
  const e = etiquetasDe(p).find(x => x.n === r.valor)
  return e?.label ? `${e.n}. ${e.label}` : `${r.valor}`
}

function TarjetaPregunta({ p, indice, total, r, editable, deLaPersona, onValor, onSinInfo, onTexto, onSalir }: {
  p: PreguntaDelCuestionario; indice: number; total: number; r: RespuestaDada | undefined; editable: boolean
  /** Lo que la persona evaluada respondió de sí misma (ya como texto), o `null`. */
  deLaPersona: string | null
  onValor: (valor: number) => void; onSinInfo: () => void
  onTexto: (comentario: string) => void; onSalir: () => void
}) {
  const respondida = estaRespondida(p, r)
  const estado = respondida ? 'Respondida' : p.obligatoria ? (p.tipo === 'texto' ? 'Escribe tu respuesta' : 'Elige una opción') : 'Opcional'
  const comentario = r?.comentario ?? ''
  return (
    <article
      id={`cuest-pregunta-${p.id}`} tabIndex={-1} aria-label={`Pregunta ${indice}: ${p.texto}`}
      className="bg-ink-0 border border-brand-10 rounded-md p-4 space-y-3 scroll-mt-28 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-ink-60">Pregunta {indice} de {total}</span>
        <span className={`rounded-full px-2 py-0.5 font-medium ${respondida ? 'bg-success-10 text-success-200' : 'bg-brand-10 text-brand-100'}`}>
          {estado}
        </span>
      </div>
      <p className="text-sm font-medium text-ink-100">{p.texto}</p>
      {deLaPersona && (
        <p className="text-xs text-ink-60 border-l-2 border-brand-20 pl-2 whitespace-pre-wrap">{deLaPersona}</p>
      )}

      {p.tipo === 'texto' ? (
        editable ? (
          <div className="space-y-1">
            <textarea
              aria-label={`Tu respuesta a: ${p.texto}`} value={comentario} maxLength={COMENTARIO_MAX} rows={4}
              onChange={e => onTexto(e.target.value)} onBlur={onSalir}
              className="w-full rounded-md border border-brand-20 bg-ink-0 px-3 py-2 text-base md:text-sm text-ink-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            />
            <div className="flex items-start justify-between gap-2 text-xs text-ink-60">
              <span>{p.obligatoria ? 'Esta pregunta es obligatoria.' : 'Puedes dejarlo en blanco si no tienes nada que agregar.'}</span>
              <span>{comentario.length} / {COMENTARIO_MAX}</span>
            </div>
          </div>
        ) : (
          <p className="text-sm text-ink-100 whitespace-pre-wrap bg-ink-10 rounded-md px-3 py-2">
            {comentario.trim() ? comentario : <span className="text-ink-60">Sin comentario</span>}
          </p>
        )
      ) : editable ? (
        <div className="flex flex-wrap gap-2">
          {etiquetasDe(p).map(({ n, label }) => (
            <Ficha
              key={n} numero={n} seleccionada={!r?.sinInfo && r?.valor === n}
              etiquetaAccesible={label ? `Opción ${n}: ${label}` : `Opción ${n}`}
              onClick={() => onValor(n)}
            >{label}</Ficha>
          ))}
          {p.permiteSinInfo && (
            <Ficha gris seleccionada={r?.sinInfo === true} etiquetaAccesible={SIN_INFO} onClick={onSinInfo}>{SIN_INFO}</Ficha>
          )}
        </div>
      ) : (
        <p className="text-sm text-ink-100 bg-ink-10 rounded-md px-3 py-2">
          {r?.sinInfo
            ? SIN_INFO
            : r?.valor != null
              ? (() => { const e = etiquetasDe(p).find(x => x.n === r.valor); return e?.label ? `${e.n}. ${e.label}` : `${r.valor}` })()
              : <span className="text-ink-60">Sin respuesta</span>}
        </p>
      )}
    </article>
  )
}

function CampoNota({ etiqueta, valor, editable, onCambio, onSalir }: {
  etiqueta: string; valor: string; editable: boolean; onCambio: (v: string) => void; onSalir: () => void
}) {
  return (
    <div className="space-y-1">
      {editable ? (
        <label className="block text-sm font-medium text-ink-100">
          {etiqueta}
          <textarea
            value={valor} maxLength={COMENTARIO_MAX} rows={4} onChange={e => onCambio(e.target.value)} onBlur={onSalir}
            className="mt-1 w-full rounded-md border border-brand-20 bg-ink-0 px-3 py-2 text-base md:text-sm font-normal text-ink-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          />
        </label>
      ) : (
        <p className="text-sm font-medium text-ink-100">{etiqueta}</p>
      )}
      {editable ? (
        <div className="flex items-start justify-between gap-2 text-xs text-ink-60">
          <span>Opcional.</span>
          <span>{valor.length} / {COMENTARIO_MAX}</span>
        </div>
      ) : (
        <p className="text-sm text-ink-100 whitespace-pre-wrap bg-ink-10 rounded-md px-3 py-2">
          {valor.trim() ? valor : <span className="text-ink-60">Sin comentario</span>}
        </p>
      )}
    </div>
  )
}

// ─────────────────────────── vista ───────────────────────────

export function CuestionarioView({ datos }: { datos: CuestionarioDe }) {
  const router = useRouter()
  const { asignacion, ciclo, preguntas } = datos
  const asignacionId = asignacion.id
  const { evaluado, tipo } = asignacion

  // `hoy` no hace falta: el servidor ya dijo si el ciclo está abierto; con `cierre` como «hoy» la regla
  // (ciclo abierto y no firmada) se decide solo por ese dato, sin depender del reloj del navegador.
  // La firma deja fija la evaluación: la `equipo` firmada, o la `auto` de quien ya firmó la suya.
  const bloqueada = datos.bloqueadaPorFirma || (tipo === 'equipo' && datos.firmada)
  const avisoFirma = tipo === 'equipo' ? AVISO_FIRMADA_LIDER : AVISO_FIRMADA_AUTO
  const [estado, setEstado] = useState(asignacion.estado)
  const [enviadaEl, setEnviadaEl] = useState(asignacion.enviadaEl)
  const puedeEditar = puedeResponder(
    { estado },
    { estado: ciclo.abierto ? 'abierto' : 'cerrado', cierre: ciclo.cierre },
    ciclo.cierre,
    bloqueada,
  ).ok

  const [modo, setModo] = useState<Modo>(estado === 'enviada' || !ciclo.abierto || bloqueada ? 'lectura' : 'responder')
  // Solo la evaluación hacia abajo tiene comentario y plan de acción de la jefatura.
  const conNotas = tipo === 'equipo' && datos.notas !== null
  const [notas, setNotas] = useState<Notas>(datos.notas ?? { comentario: '', plan: '' })
  /** Lo que el servidor ya confirmó de las notas: base para reintentar y para descartar una edición. */
  const notasConfirmadas = useRef<Notas>(datos.notas ?? { comentario: '', plan: '' })
  const autoDeLaPersona = useMemo(
    () => (tipo === 'equipo' && datos.autoevaluacionDeLaPersona ? aMapa(datos.autoevaluacionDeLaPersona.respuestas) : null),
    [tipo, datos.autoevaluacionDeLaPersona],
  )
  const [respuestas, setRespuestas] = useState<Mapa>(() => aMapa(datos.respuestas))
  const [borrador, setBorrador] = useState<Mapa | null>(null)
  const [aviso, setAviso] = useState<{ texto: string; error: boolean } | null>(null)
  const [hito, setHito] = useState<25 | 50 | 75 | 100 | null>(null)
  const [confirmando, setConfirmando] = useState<'enviar' | 'cambios' | null>(null)
  const [trabajando, setTrabajando] = useState(false)
  const [pendientes, setPendientes] = useState(0)
  const [guardado, setGuardado] = useState(false)

  /** Lo que el servidor ya confirmó: base para los hitos y para volver atrás ante un error. */
  const confirmadas = useRef<Mapa>(aMapa(datos.respuestas))
  const vistos = useRef<Set<number>>(new Set())
  const enCurso = useRef<Set<Promise<boolean>>>(new Set())
  const enviando = useRef(false)

  const enEdicion = modo === 'edicion'
  const vista: Mapa = enEdicion && borrador ? borrador : respuestas
  const p = useMemo(() => progreso(preguntas, aLista(vista)), [preguntas, vista])
  const opcionales = preguntas.filter(x => !x.obligatoria).length
  const editable = modo === 'responder' || modo === 'edicion'

  useEffect(() => {
    if (!hito) return
    const t = setTimeout(() => setHito(null), 4000)
    return () => clearTimeout(t)
  }, [hito])

  const secciones = useMemo(() => {
    const grupos: { clave: string; nombre: string; items: { p: PreguntaDelCuestionario; indice: number }[] }[] = []
    preguntas.forEach((q, i) => {
      const clave = `${q.seccionOrden}|${q.seccion}`
      const ultimo = grupos[grupos.length - 1]
      if (ultimo && ultimo.clave === clave) ultimo.items.push({ p: q, indice: i + 1 })
      else grupos.push({ clave, nombre: q.seccion, items: [{ p: q, indice: i + 1 }] })
    })
    return grupos
  }, [preguntas])

  const cambiar = (q: PreguntaDelCuestionario, r: RespuestaDada) => {
    if (enEdicion) setBorrador(b => new Map(b ?? respuestas).set(q.id, r))
    else setRespuestas(m => new Map(m).set(q.id, r))
  }

  /** Guarda UNA respuesta (autoguardado). Devuelve si quedó guardada. */
  const guardarUna = (q: PreguntaDelCuestionario, r: RespuestaDada): Promise<boolean> => {
    const antes = progreso(preguntas, aLista(confirmadas.current)).porcentaje
    setAviso(null)
    const trabajo = (async () => {
      let res
      try {
        res = await guardarRespuesta(asignacionId, entradaDe(q, r))
      } catch {
        res = { ok: false as const, error: 'No se pudo guardar tu respuesta. Revisa tu conexión e intenta de nuevo.' }
      }
      if (!res.ok) {
        setAviso({ texto: res.error, error: true })
        if (q.tipo !== 'texto') {
          const previa = confirmadas.current.get(q.id)
          // Solo si lo que se ve sigue siendo lo que falló: una opción más nueva de la misma pregunta
          // (otro clic mientras este guardado estaba en vuelo) no se deshace.
          setRespuestas(m => {
            if (m.get(q.id) !== r) return m
            const n = new Map(m)
            if (previa) n.set(q.id, previa); else n.delete(q.id)
            return n
          })
        }
        return false
      }
      const base = new Map(confirmadas.current).set(q.id, r)
      confirmadas.current = base
      const despues = progreso(preguntas, aLista(base)).porcentaje
      const h = hitoAlcanzado(antes, despues)
      if (h && !vistos.current.has(h)) {
        // Un hito intermedio que se saltó (por ejemplo de 0 a 60) cuenta como visto: no vuelve después.
        for (const x of [25, 50, 75, 100]) if (x <= h) vistos.current.add(x)
        setHito(h)
      }
      return true
    })()
    enCurso.current.add(trabajo)
    void trabajo.finally(() => enCurso.current.delete(trabajo))
    return trabajo
  }

  const elegirValor = (q: PreguntaDelCuestionario, valor: number) => {
    const actual = vista.get(q.id)
    if (actual && !actual.sinInfo && actual.valor === valor) return
    const r: RespuestaDada = { preguntaId: q.id, valor, sinInfo: false, comentario: '' }
    cambiar(q, r)
    if (!enEdicion) void guardarUna(q, r)
  }
  const elegirSinInfo = (q: PreguntaDelCuestionario) => {
    if (vista.get(q.id)?.sinInfo) return
    const r: RespuestaDada = { preguntaId: q.id, valor: null, sinInfo: true, comentario: '' }
    cambiar(q, r)
    if (!enEdicion) void guardarUna(q, r)
  }
  const escribir = (q: PreguntaDelCuestionario, comentario: string) =>
    cambiar(q, { preguntaId: q.id, valor: null, sinInfo: false, comentario })
  const salirDelCampo = (q: PreguntaDelCuestionario) => {
    if (enEdicion) return
    const r = respuestas.get(q.id)
    if (!r) return
    const previo = confirmadas.current.get(q.id)?.comentario ?? ''
    if (r.comentario === previo) return
    void guardarUna(q, r)
  }

  /** Guarda las notas de la jefatura (autoguardado al salir del campo). Devuelve si quedaron guardadas. */
  const guardarNotas = (valor: Notas): Promise<boolean> => {
    setAviso(null)
    const trabajo = (async () => {
      let res
      try {
        res = await guardarNotasJefatura(asignacionId, { comentario: valor.comentario, plan: valor.plan })
      } catch {
        res = { ok: false as const, error: 'No se pudo guardar tu comentario. Revisa tu conexión e intenta de nuevo.' }
      }
      if (!res.ok) { setAviso({ texto: res.error, error: true }); return false }
      notasConfirmadas.current = valor
      return true
    })()
    enCurso.current.add(trabajo)
    void trabajo.finally(() => enCurso.current.delete(trabajo))
    return trabajo
  }
  const notasSinGuardar = (v: Notas) =>
    v.comentario !== notasConfirmadas.current.comentario || v.plan !== notasConfirmadas.current.plan
  const salirDeNota = () => {
    if (enEdicion || !conNotas || !notasSinGuardar(notas)) return
    void guardarNotas(notas)
  }

  /**
   * Antes de enviar o salir: espera los guardados en vuelo y vuelve a guardar todo comentario cuyo
   * texto local difiere del confirmado (un autoguardado que falló lo dejaría fuera). `false` si algo
   * no quedó guardado: la acción se bloquea y el error ya se muestra.
   */
  const esperarGuardados = async () => {
    const enVuelo = (await Promise.all([...enCurso.current])).every(Boolean)
    const sueltos = preguntas.filter(q => q.tipo === 'texto'
      && (respuestas.get(q.id)?.comentario ?? '') !== (confirmadas.current.get(q.id)?.comentario ?? ''))
    const vueltos = await Promise.all(sueltos.map(q => guardarUna(q, respuestas.get(q.id) ?? { preguntaId: q.id, valor: null, sinInfo: false, comentario: '' })))
    const notasOk = !conNotas || !notasSinGuardar(notas) || await guardarNotas(notas)
    return enVuelo && vueltos.every(Boolean) && notasOk
  }

  const irA = (q: PreguntaDelCuestionario) => {
    const el = document.getElementById(`cuest-pregunta-${q.id}`)
    if (!el) return
    el.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
    el.focus({ preventScroll: true })
  }

  const pedirEnvio = () => {
    if (p.faltanObligatorias > 0) { setAviso({ texto: faltanTexto(p.faltanObligatorias), error: false }); return }
    setAviso(null)
    setConfirmando('enviar')
  }
  const pedirGuardarCambios = () => {
    if (p.faltanObligatorias > 0) {
      setAviso({ texto: faltanTexto(p.faltanObligatorias).replace('para poder enviar', 'para poder guardar'), error: false })
      return
    }
    setAviso(null)
    setConfirmando('cambios')
  }

  const confirmarEnvio = async () => {
    if (enviando.current) return
    enviando.current = true
    setTrabajando(true)
    try {
      if (!(await esperarGuardados())) { setConfirmando(null); return }
      let r
      try {
        r = await enviarEvaluacion(asignacionId)
      } catch {
        r = { ok: false as const, error: 'No se pudo enviar tu evaluación. Revisa tu conexión e intenta de nuevo.' }
      }
      setConfirmando(null)
      if (!r.ok) { setAviso({ texto: r.error, error: true }); return }
      setAviso(null)
      setPendientes(r.pendientes)
      setEstado('enviada')
      setEnviadaEl(new Date().toISOString())
      setModo('exito')
      window.scrollTo?.({ top: 0 })
    } finally {
      enviando.current = false
      setTrabajando(false)
    }
  }

  const confirmarCambios = async () => {
    if (enviando.current || !borrador) return
    enviando.current = true
    setTrabajando(true)
    try {
      const lista = preguntas
        .map(q => ({ q, r: borrador.get(q.id) }))
        .filter(x => x.r && estaRespondida(x.q, x.r))
        .map(x => entradaDe(x.q, x.r!))
      let r
      try {
        r = await guardarCambios(asignacionId, conNotas ? { respuestas: lista, notas: { comentario: notas.comentario, plan: notas.plan } } : lista)
      } catch {
        r = { ok: false as const, error: 'No se pudieron guardar los cambios. Revisa tu conexión e intenta de nuevo.' }
      }
      setConfirmando(null)
      if (!r.ok) { setAviso({ texto: r.error, error: true }); return }
      const nuevas: Mapa = new Map()
      for (const x of preguntas) {
        const v = borrador.get(x.id)
        if (v && estaRespondida(x, v)) nuevas.set(x.id, v)
      }
      confirmadas.current = nuevas
      if (conNotas) notasConfirmadas.current = notas
      setRespuestas(nuevas)
      setBorrador(null)
      setAviso(null)
      setGuardado(true)
      setModo('lectura')
    } finally {
      enviando.current = false
      setTrabajando(false)
    }
  }

  const guardarYVolver = async () => {
    if (await esperarGuardados()) router.push(RAIZ)
  }

  const empezarEdicion = () => {
    setBorrador(new Map(respuestas))
    setAviso(null)
    setGuardado(false)
    setModo('edicion')
  }
  const cancelarEdicion = () => {
    setNotas(notasConfirmadas.current)
    setBorrador(null)
    setAviso(null)
    setModo('lectura')
  }

  // ───── pantalla final ─────
  if (modo === 'exito') {
    return (
      <div className="max-w-xl mx-auto bg-ink-0 border border-brand-10 rounded-md p-8 text-center space-y-4">
        <CircleCheck className="w-10 h-10 text-success-150 mx-auto" strokeWidth={1.5} aria-hidden />
        <h1 className="text-title text-brand-100">Listo, gracias por tu evaluación</h1>
        <p className="text-sm text-ink-60">
          {tipo === 'lider'
            ? 'Enviaste tu evaluación sobre tu líder. Es anónima.'
            : tipo === 'auto'
              ? 'Enviaste tu autoevaluación.'
              : `Enviaste tu evaluación sobre ${evaluado.nombre}.`}
        </p>
        <p className="text-sm text-ink-100">
          {pendientes === 0 ? 'No te quedan evaluaciones pendientes.' : `Te ${pendientes === 1 ? 'queda' : 'quedan'} ${plural(pendientes, 'evaluación pendiente', 'evaluaciones pendientes')}.`}
        </p>
        <div className="flex flex-wrap justify-center gap-2 pt-1">
          <Button variante="secundario" tamano="tactil" onClick={() => setModo('lectura')}>Ver lo que respondí</Button>
          <Link href={RAIZ} className={clasesBoton({ variante: 'primario', tamano: 'tactil' })}>Ver mis evaluaciones</Link>
        </div>
      </div>
    )
  }

  const tituloHeader = tipo === 'auto' ? 'Cuéntanos cómo te ves hoy' : `Elige lo que mejor describa a ${evaluado.nombre}`
  const solicitaTodo = p.total > 0
  const animo = modo === 'responder' ? mensajeDeAnimo(p) : null
  const etiquetaAnillo = `${p.respondidas} de ${p.total} preguntas obligatorias respondidas`

  const puntos = (
    <ol className="flex flex-wrap gap-1.5" aria-label="Preguntas">
      {preguntas.map((q, i) => {
        const ok = estaRespondida(q, vista.get(q.id))
        return (
          <li key={q.id}>
            <button
              type="button" onClick={() => irA(q)}
              aria-label={`Ir a la pregunta ${i + 1}, ${ok ? 'respondida' : 'sin responder'}`}
              className={`w-7 h-7 rounded-full text-xs font-semibold border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                ok ? 'bg-success-10 text-success-200 border-success-150' : 'bg-ink-0 text-ink-60 border-brand-20 hover:bg-brand-10'
              }`}
            >{i + 1}</button>
          </li>
        )
      })}
    </ol>
  )

  return (
    <div>
      <div className="sticky top-0 z-20 -mx-6 px-6 py-2.5 bg-ink-0 border-b border-brand-10 flex items-center gap-3">
        <Link href={RAIZ} className="inline-flex items-center gap-1 text-sm text-brand-100 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-sm">
          <ArrowLeft className="w-4 h-4" strokeWidth={2} aria-hidden />Regresar
        </Link>
        <span aria-hidden className="w-9 h-9 shrink-0 rounded-full bg-brand-10 text-brand-100 text-sm font-semibold flex items-center justify-center">
          {iniciales(evaluado.nombre)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-ink-100 truncate">{evaluado.nombre}</p>
          <p className="text-xs text-ink-60 truncate">{TIPO_ETIQUETA[tipo]}{animo ? ` · ${animo}` : ''}</p>
        </div>
        {solicitaTodo && (
          <Anillo valor={p.respondidas} total={p.total} tamano={40} grosor={4} etiqueta={etiquetaAnillo}>
            <span className="text-[10px] font-semibold text-ink-60">{p.respondidas}/{p.total}</span>
          </Anillo>
        )}
      </div>

      <div className="max-w-3xl mx-auto space-y-5 pt-5">
        <header className="bg-ink-0 border border-brand-10 rounded-md p-5 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-title text-brand-100">{tituloHeader}</h1>
            {modo === 'lectura' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-brand-10 text-brand-100 text-xs font-medium px-2.5 py-1">
                <Lock className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />Solo lectura
              </span>
            )}
          </div>
          <p className="text-sm text-ink-60">
            {ciclo.nombre}
            {tipo === 'lider' && ' · Tus respuestas sobre tu líder son anónimas.'}
          </p>
          {bloqueada && (
            <p role="status" className="inline-flex items-center gap-1.5 rounded-md bg-brand-10 text-brand-100 text-sm font-medium px-3 py-1.5">
              <Lock className="w-4 h-4" strokeWidth={2} aria-hidden />{avisoFirma}
            </p>
          )}
          {modo === 'lectura' && (
            <p className="text-sm text-ink-100">
              {enviadaEl ? `Enviada el ${fechaLarga(enviadaEl)}.` : 'Esta evaluación no se envió.'}
              {!ciclo.abierto && ' El ciclo ya cerró: puedes revisar lo que respondiste, pero ya no editarlo.'}
            </p>
          )}
          {modo === 'responder' && (
            <p className="text-sm text-ink-60">
              Responde con calma. Cada opción que elijas se guarda en el momento y puedes volver más tarde para terminar.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <span className="rounded-full bg-brand-10 text-brand-100 text-xs font-medium px-2.5 py-1">{plural(preguntas.length, 'pregunta', 'preguntas')}</span>
            <span className="rounded-full bg-brand-10 text-brand-100 text-xs font-medium px-2.5 py-1">{plural(opcionales, 'opcional', 'opcionales')}</span>
            {modo === 'responder' && <span className="rounded-full bg-brand-10 text-brand-100 text-xs font-medium px-2.5 py-1">Tu avance se guarda solo</span>}
          </div>
        </header>

        {enEdicion && (
          <div role="status" className="flex items-center gap-2 px-4 py-2.5 rounded-md border border-brand-20 bg-brand-10 text-sm text-brand-100">
            Los cambios solo se aplican cuando pulses Guardar cambios
          </div>
        )}

        {preguntas.length === 0 && (
          <p className="bg-ink-0 border border-brand-10 rounded-md px-4 py-6 text-sm text-ink-60">Este ciclo no tiene preguntas para esta evaluación.</p>
        )}

        {secciones.map(s => {
          const hechas = s.items.filter(x => estaRespondida(x.p, vista.get(x.p.id))).length
          return (
            <section key={s.clave} aria-label={s.nombre} className="space-y-3">
              <div className="flex items-center gap-2">
                <span aria-hidden className="w-1 h-6 rounded-full bg-brand" />
                <h2 className="text-subtitle text-brand-100 flex-1">{s.nombre}</h2>
                <span className="text-xs text-ink-60">{hechas}/{s.items.length}</span>
              </div>
              {s.items.map(({ p: q, indice }) => (
                <TarjetaPregunta
                  key={q.id} p={q} indice={indice} total={preguntas.length} r={vista.get(q.id)} editable={editable}
                  deLaPersona={autoDeLaPersona ? ((t) => (t ? `${evaluado.nombre} respondió: ${t}` : null))(textoDeAuto(q, autoDeLaPersona.get(q.id))) : null}
                  onValor={v => elegirValor(q, v)} onSinInfo={() => elegirSinInfo(q)}
                  onTexto={t => escribir(q, t)} onSalir={() => salirDelCampo(q)}
                />
              ))}
            </section>
          )
        })}

        {conNotas && (
          <section aria-label="Comentario y plan de acción" className="bg-ink-0 border border-brand-10 rounded-md p-4 space-y-4">
            <h2 className="text-subtitle text-brand-100">Para cerrar</h2>
            <CampoNota
              etiqueta={`Tu comentario para ${evaluado.nombre}`} valor={notas.comentario} editable={editable}
              onCambio={v => setNotas(n => ({ ...n, comentario: v }))} onSalir={salirDeNota}
            />
            <CampoNota
              etiqueta="Plan de acción" valor={notas.plan} editable={editable}
              onCambio={v => setNotas(n => ({ ...n, plan: v }))} onSalir={salirDeNota}
            />
          </section>
        )}
      </div>

      {/* Pegada al borde de `main` (que es el contenedor con scroll): no tapa la barra lateral ni, en el
          celular, la barra inferior de navegación (4rem + zona segura). */}
      <div role="region" aria-label="Acciones del cuestionario" className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] md:bottom-0 z-20 -mx-6 mt-6 bg-ink-0 border-t border-brand-10 px-6 py-3">
        <div className="max-w-3xl mx-auto space-y-2">
          {(aviso || hito || guardado) && (
            <div className="space-y-2">
              {aviso && (
                <div
                  role={aviso.error ? 'alert' : 'status'}
                  className={`flex items-start gap-2 px-4 py-2.5 rounded-md border text-sm ${
                    aviso.error ? 'border-error-100 bg-error-10 text-error-150' : 'border-brand-20 bg-brand-10 text-brand-100'
                  }`}
                >
                  <TriangleAlert className="w-4 h-4 mt-0.5 shrink-0" strokeWidth={2} aria-hidden />
                  <span>{aviso.texto}</span>
                </div>
              )}
              {hito && (
                <div role="status" className="flex items-center gap-2 px-4 py-2.5 rounded-md border border-success-150 bg-success-10 text-sm text-success-200">
                  <CircleCheck className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
                  <span className="flex-1">{TEXTO_HITO[hito]}</span>
                  <button type="button" aria-label="Cerrar aviso" onClick={() => setHito(null)} className="rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                    <X className="w-4 h-4" strokeWidth={2} aria-hidden />
                  </button>
                </div>
              )}
              {guardado && !aviso && (
                <div role="status" className="flex items-center gap-2 px-4 py-2.5 rounded-md border border-success-150 bg-success-10 text-sm text-success-200">
                  <CircleCheck className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />Tus cambios se guardaron.
                </div>
              )}
            </div>
          )}
          {editable && (
            <>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <p className="text-sm font-medium text-ink-100">{p.respondidas} de {p.total} respondidas</p>
                <p className="text-xs text-ink-60">
                  {p.faltanObligatorias > 0
                    ? `Te faltan ${p.faltanObligatorias} para poder ${enEdicion ? 'guardar' : 'enviar'}. Toca un número para ir a esa pregunta.`
                    : enEdicion ? 'Todo listo, ya puedes guardar.' : 'Todo listo, ya puedes enviar.'}
                </p>
              </div>
              {puntos}
            </>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {modo === 'responder' && (
              <>
                <Button variante="secundario" tamano="tactil" onClick={guardarYVolver}>Guardar y volver</Button>
                <Button
                  variante="primario" tamano="tactil" onClick={pedirEnvio}
                  aria-disabled={p.faltanObligatorias > 0 ? true : undefined}
                  className={p.faltanObligatorias > 0 ? 'opacity-50' : undefined}
                >Enviar evaluación</Button>
              </>
            )}
            {modo === 'edicion' && (
              <>
                <Button variante="secundario" tamano="tactil" onClick={cancelarEdicion}>Cancelar</Button>
                <Button
                  variante="primario" tamano="tactil" onClick={pedirGuardarCambios}
                  aria-disabled={p.faltanObligatorias > 0 ? true : undefined}
                  className={p.faltanObligatorias > 0 ? 'opacity-50' : undefined}
                >Guardar cambios</Button>
              </>
            )}
            {modo === 'lectura' && (
              <>
                <Link href={RAIZ} className={clasesBoton({ variante: 'secundario', tamano: 'tactil' })}>Ver mis evaluaciones</Link>
                {puedeEditar && estado === 'enviada' && (
                  <Button variante="primario" tamano="tactil" onClick={empezarEdicion}>Editar mis respuestas</Button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {confirmando === 'enviar' && (
        <Dialogo
          titulo="¿Enviar tu evaluación?" confirmar="Sí, enviar" cargando={trabajando}
          onConfirmar={confirmarEnvio} onVolver={() => setConfirmando(null)}
        >
          {tipo === 'lider' ? (
            <p>Vas a enviar tu evaluación sobre tu líder, {evaluado.nombre}. Es anónima: nadie verá que la enviaste tú.</p>
          ) : tipo === 'auto' ? (
            <p>Vas a enviar tu autoevaluación.</p>
          ) : (
            <p>Vas a enviar tu evaluación sobre {evaluado.nombre}.</p>
          )}
          <p>Mientras el ciclo siga abierto podrás volver a revisarla y editarla.</p>
        </Dialogo>
      )}
      {confirmando === 'cambios' && (
        <Dialogo
          titulo="¿Guardar los cambios?" confirmar="Sí, guardar" cargando={trabajando}
          onConfirmar={confirmarCambios} onVolver={() => setConfirmando(null)}
        >
          <p>Vas a reemplazar tus respuestas anteriores.</p>
        </Dialogo>
      )}
    </div>
  )
}
