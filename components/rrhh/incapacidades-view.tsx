'use client'
import { useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  CircleCheck, FileText, HeartPulse, Info, MessageSquare, Paperclip, Pencil, Plus, Send,
  ShieldCheck, TriangleAlert, Wrench, X,
} from 'lucide-react'
import { crearUrlSubida, registrarDocumento } from '@/lib/rrhh/documentos-actions'
import { validarDocumento } from '@/lib/rrhh/documentos'
import { TIPOS_INCAPACIDAD_OFRECIDOS, type Reparto, type TipoIncapacidad } from '@/lib/rrhh/incapacidades'
import type { IncapacidadResuelta } from '@/lib/rrhh/incapacidades-server'
import {
  anularIncapacidad, confirmarIncapacidad, registrarIncapacidad, reportarIncapacidad, repararDias,
} from '@/lib/rrhh/incapacidades-actions'
import { puedeAdjuntarBoleta, puedeEditarIncapacidad } from '@/lib/rrhh/edicion'
import { AdjuntarBoleta } from '@/components/rrhh/adjuntar-boleta'
import type { Comentario } from '@/lib/rrhh/comentarios-server'
import { HiloComentarios } from '@/components/rrhh/hilo-comentarios'
import { ModalEditarIncapacidad } from '@/components/rrhh/modal-editar-incapacidad'
import { Button } from '@/components/ui/button'
import { EstadoVacio } from '@/components/ui/estado-vacio'

/**
 * Las incapacidades: registrarlas, verlas y anularlas.
 *
 * ── Lo que esta pantalla NO hace, y es la decisión de diseño del incremento ──
 * No muestra un reparto entre patrono e IHSS cuando no puede justificarlo. En su lugar dice POR QUÉ
 * no puede, con el nombre de lo que falta. Hoy falta el parámetro —los días a cargo de cada parte no
 * están confirmados por Recursos Humanos— así que eso es lo que se va a ver.
 *
 * Un reparto inventado se vería igual de bien que uno correcto, y saldría plausible. La incapacidad
 * se registra completa igual: los días, el tipo, la boleta, el médico. Nada de eso depende del
 * parámetro.
 *
 * ── Dos formularios, porque son dos cosas distintas ──
 * `puedeEditar` (RRHH) abre "Registrar una incapacidad": crea el caso YA registrado, con sus días
 * en `rrhh_ausencias`, que es lo que la planilla va a cobrar. `puedeReportar` (el colaborador sobre
 * sí mismo) abre "Reportar mi incapacidad": crea el caso en estado 'reportada', SIN días, para que
 * RRHH lo confirme cuando vea la boleta.
 *
 * No es el mismo formulario con otro permiso. El del colaborador no elige persona (es él), no pide
 * diagnóstico (ver ReporteIncapacidad) y no mueve la planilla. Un solo formulario con condicionales
 * escondería que la diferencia está en lo que cada uno ESCRIBE en la base, no en quién lo abre.
 */

// En el celular los campos miden 44 px y 16 px de letra: con menos, iOS hace zoom al tocarlos y el dedo no acierta.
const INP = 'px-3 py-2 min-h-11 md:min-h-0 md:px-2 md:py-1.5 rounded-sm border border-brand-20 bg-page text-base md:text-sm text-ink-100 outline-none focus:border-brand transition-colors w-full'

const TIPO_META: Record<TipoIncapacidad, { label: string; chip: string }> = {
  enfermedad:         { label: 'Enfermedad',          chip: 'bg-info-10 text-info-150' },
  prenatal:           { label: 'Prenatal',            chip: 'bg-brand-10 text-brand-100' },
  postnatal:          { label: 'Postnatal',           chip: 'bg-brand-10 text-brand-100' },
  maternidad:         { label: 'Maternidad',          chip: 'bg-brand-10 text-brand-100' },
  riesgo_profesional: { label: 'Riesgo profesional',  chip: 'bg-warning-10 text-warning-150' },
}

/**
 * Cada motivo por el que no hay reparto tiene su propio texto, porque cada uno se arregla distinto.
 * Colapsarlos en "no se pudo calcular" dejaría a la persona sin saber a quién preguntar.
 */
function explicarMotivo(r: Extract<Reparto, { ok: false }>): { titulo: string; detalle: string } {
  switch (r.motivo) {
    case 'sin_parametro':
      return {
        titulo: 'Falta el parámetro de días',
        detalle: `Los días a cargo del patrono para este tipo no están confirmados. Hay que ` +
          `cargar "${r.clave}" en los parámetros legales, con la norma que lo respalda.`,
      }
    case 'valor_invalido':
      return {
        titulo: 'El parámetro cargado no es válido',
        detalle: `"${r.clave}" tiene el valor ${r.valor}, que no es un número entero de días. ` +
          `Corregilo en los parámetros legales.`,
      }
    case 'unidad_desconocida':
      return {
        titulo: 'El parámetro no está en días',
        detalle: `"${r.clave}" está expresado en "${r.unidad}", que no sirve para repartir días. ` +
          `Tiene que ser días calendario o días hábiles.`,
      }
    case 'vigencia_ambigua':
      return {
        titulo: 'Hay dos parámetros vigentes',
        detalle: `${r.cuantos} filas de "${r.clave}" cubren esta fecha, así que no se puede saber ` +
          `cuál aplica. Cerrá la vigencia de la que ya no rige.`,
      }
    case 'feriados_incompletos':
      return {
        titulo: 'Faltan feriados por cargar',
        detalle: `El parámetro se cuenta en días hábiles y no hay feriados cargados para ` +
          `${r.anios.join(' y ')}. Sin ellos el conteo daría más días de los reales.`,
      }
  }
}

interface Colaborador { id: string; nombre: string }

interface Props {
  incapacidades: IncapacidadResuelta[]
  colaboradores: Colaborador[]
  /** RRHH: registra, confirma, anula. */
  puedeEditar: boolean
  /** El colaborador sobre sí mismo: avisa de una incapacidad para que RRHH la confirme. */
  puedeReportar: boolean
  miEmail: string
  /**
   * Quién ES quien mira, en el padrón. Null si su usuario no está ligado a un colaborador — un
   * contador externo administrando RRHH, por ejemplo. No abre nada: sólo decide si se le ofrece
   * adjuntar la boleta de SU propia incapacidad.
   */
  miEmployeeId: string | null
  /** Los hilos de cada caso, por id. Un id sin hilo simplemente no está. */
  comentarios: Record<string, Comentario[]>
  /** Consolidado «Todas las empresas»: es de solo lectura, así que registrar pide elegir una empresa. */
  sinEmpresaActiva?: boolean
}

export function IncapacidadesView({
  incapacidades, colaboradores, puedeEditar, puedeReportar, miEmail, miEmployeeId, comentarios,
  sinEmpresaActiva = false,
}: Props) {
  // Uno a la vez: dos hilos abiertos hacen saltar la lista cada vez que se escribe.
  const [hilo, setHilo] = useState<string | null>(null)
  const [editando, setEditando] = useState<IncapacidadResuelta | null>(null)
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [abierto, setAbierto] = useState(false)
  const [subiendo, setSubiendo] = useState(false)
  const [anulando, setAnulando] = useState<string | null>(null)
  const [motivo, setMotivo] = useState('')
  const entrada = useRef<HTMLInputElement>(null)

  const [nueva, setNueva] = useState({
    employeeId: '', tipo: 'enfermedad' as TipoIncapacidad,
    desde: '', hasta: '', diasBoleta: '', diagnostico: '', medico: '', centroMedico: '', notas: '',
  })

  const [abiertoReporte, setAbiertoReporte] = useState(false)
  const REPORTE_VACIO = {
    tipo: 'enfermedad' as TipoIncapacidad,
    desde: '', hasta: '', diasBoleta: '', medico: '', centroMedico: '', notas: '',
  }
  const [reporte, setReporte] = useState(REPORTE_VACIO)

  function mostrar(msg: string, ok = true) {
    setAviso({ msg, ok })
    setTimeout(() => setAviso(null), 8000)
  }

  /** Abre o cierra un formulario. En el consolidado no se puede escribir: se dice por qué en vez de abrir uno que fallaría al enviar. */
  function alternarFormulario(poner: (f: (v: boolean) => boolean) => void) {
    if (sinEmpresaActiva) { mostrar('Elegí una empresa arriba, en «Empresa activa»: el consolidado es de solo lectura.', false); return }
    poner(v => !v)
  }

  /**
   * Las claves que hay que cargar, sin repetir. Es el aviso que resume la pantalla: en vez de
   * repetir "falta el parámetro" en cada fila, se dice una vez qué falta y para cuántos casos.
   */
  const clavesFaltantes = useMemo(() => {
    const claves = new Map<string, number>()
    for (const i of incapacidades) {
      if (i.reparto.ok || i.reparto.motivo !== 'sin_parametro') continue
      claves.set(i.reparto.clave, (claves.get(i.reparto.clave) ?? 0) + 1)
    }
    return [...claves.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [incapacidades])

  const incompletas = incapacidades.filter(i => i.diasIncompletos).length
  const reportadas = incapacidades.filter(i => i.estado === 'reportada').length

  // El alcance decide QUÉ colaboradores, el permiso decide si se puede escribir. Con uno solo en el
  // alcance no hay nada que elegir, y un `select` de un elemento se ve como si hubiera opciones.
  const unico = colaboradores.length === 1 ? colaboradores[0] : null
  const employeeIdElegido = unico ? unico.id : nueva.employeeId

  async function guardar() {
    if (!employeeIdElegido) { mostrar('Elegí a quién le corresponde la incapacidad', false); return }

    let boletaDocumentoId: string | null = null
    const archivo = entrada.current?.files?.[0] ?? null

    if (archivo) {
      // Se valida acá también, aunque el servidor lo repita: es lo que permite avisar al instante
      // en vez de después de subir 10 MB. La validación que MANDA es la del servidor.
      const valido = validarDocumento(archivo.name, archivo.type, archivo.size)
      if (!valido.ok) { mostrar(valido.error, false); return }

      setSubiendo(true)
      try {
        const preparado = await crearUrlSubida(employeeIdElegido, archivo.name, archivo.type, archivo.size)
        if (!preparado.ok) { mostrar(preparado.error, false); return }

        const respuesta = await fetch(preparado.url, {
          method: 'PUT', body: archivo, headers: { 'content-type': archivo.type },
        })
        if (!respuesta.ok) { mostrar(`No se pudo subir la boleta (${respuesta.status})`, false); return }

        const registrado = await registrarDocumento(employeeIdElegido, {
          storagePath: preparado.path,
          nombreOriginal: archivo.name,
          tipoMime: archivo.type,
          bytes: archivo.size,
          tipo: 'boleta_incapacidad',
          fechaEmision: nueva.desde || null,
        })
        if (!registrado.ok) { mostrar(registrado.error, false); return }
        boletaDocumentoId = registrado.id
      } finally {
        setSubiendo(false)
      }
    }

    startTransition(async () => {
      const r = await registrarIncapacidad({
        employeeId: employeeIdElegido,
        tipo: nueva.tipo,
        desde: nueva.desde,
        hasta: nueva.hasta,
        diasBoleta: nueva.diasBoleta === '' ? null : Number(nueva.diasBoleta),
        diagnostico: nueva.diagnostico,
        medico: nueva.medico,
        centroMedico: nueva.centroMedico,
        boletaDocumentoId,
        notas: nueva.notas,
      })
      if (!r.ok) { mostrar(r.error, false); return }

      mostrar(`Incapacidad registrada con ${r.dias} ${r.dias === 1 ? 'día' : 'días'} hábiles`)
      setAbierto(false)
      setNueva({
        employeeId: '', tipo: 'enfermedad', desde: '', hasta: '',
        diasBoleta: '', diagnostico: '', medico: '', centroMedico: '', notas: '',
      })
      if (entrada.current) entrada.current.value = ''
      router.refresh()
    })
  }

  function anular(id: string) {
    if (!motivo.trim()) { mostrar('Escribí por qué se anula: queda en el registro', false); return }
    startTransition(async () => {
      const r = await anularIncapacidad(id, motivo)
      if (!r.ok) { mostrar(r.error, false); return }
      mostrar(`Incapacidad anulada. Se revirtieron ${r.diasRevertidos} días de ausencia.`)
      setAnulando(null)
      setMotivo('')
      router.refresh()
    })
  }

  function reportar() {
    startTransition(async () => {
      const r = await reportarIncapacidad({
        tipo: reporte.tipo,
        desde: reporte.desde,
        hasta: reporte.hasta,
        diasBoleta: reporte.diasBoleta === '' ? null : Number(reporte.diasBoleta),
        medico: reporte.medico,
        centroMedico: reporte.centroMedico,
        notas: reporte.notas,
      })
      if (!r.ok) { mostrar(r.error, false); return }

      mostrar('Incapacidad reportada. Recursos Humanos la confirma cuando reciba la boleta.')
      setAbiertoReporte(false)
      setReporte(REPORTE_VACIO)
      router.refresh()
    })
  }

  function confirmar(id: string) {
    startTransition(async () => {
      const r = await confirmarIncapacidad(id)
      if (!r.ok) { mostrar(r.error, false); return }
      mostrar(`Incapacidad confirmada con ${r.dias} ${r.dias === 1 ? 'día' : 'días'} hábiles`)
      router.refresh()
    })
  }

  function reparar(id: string) {
    startTransition(async () => {
      const r = await repararDias(id)
      if (!r.ok) { mostrar(r.error, false); return }
      mostrar(`Días completados: ${r.dias}`)
      router.refresh()
    })
  }

  return (
    <div className="space-y-4">
      {editando && (
        <ModalEditarIncapacidad
          incapacidad={editando}
          miEmail={miEmail}
          puedeEditar={puedeEditar}
          onCerrar={() => setEditando(null)}
          onGuardado={msg => { setEditando(null); mostrar(msg) }}
        />
      )}

      {aviso && (
        <div className={`flex items-start gap-2 px-4 py-2.5 rounded-sm text-sm border ${
          aviso.ok ? 'bg-success-10 text-success-200 border-success-150/25'
                   : 'bg-error-10 text-error-150 border-error-150/25'
        }`} role="status">
          {aviso.ok ? <CircleCheck className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
                    : <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />}
          <span className="leading-relaxed">{aviso.msg}</span>
        </div>
      )}

      {/*
        El aviso que explica la pantalla entera. Aparece una vez y no en cada fila, y nombra las
        claves exactas que hay que cargar: sin ellas ninguna incapacidad puede mostrar su reparto.
      */}
      {clavesFaltantes.length > 0 && (
        <div className="bg-warning-10 border border-warning-150/25 rounded-md px-4 py-3 flex items-start gap-2">
          <Info className="w-4 h-4 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <div className="text-sm text-ink-60 leading-relaxed">
            <p>
              <strong className="text-warning-200">El reparto entre patrono e IHSS no se está calculando.</strong>{' '}
              Los días a cargo de cada parte son un parámetro, y Recursos Humanos todavía no
              los confirma. Las incapacidades se registran completas igual; lo único que no se muestra es
              el reparto.
            </p>
            <ul className="mt-2 space-y-0.5">
              {clavesFaltantes.map(([clave, cuantas]) => (
                <li key={clave} className="tabular-nums">
                  <code className="text-xs bg-ink-0 border border-brand-20 rounded-sm px-1.5 py-0.5">{clave}</code>
                  <span className="text-ink-40 ml-2">
                    {cuantas} {cuantas === 1 ? 'caso' : 'casos'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {incompletas > 0 && (
        <div className="bg-error-10 border border-error-150/25 rounded-md px-4 py-3 flex items-start gap-2">
          <TriangleAlert className="w-4 h-4 text-error-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <p className="text-sm text-ink-60 leading-relaxed">
            <strong className="text-error-150">
              {incompletas === 1 ? 'Una incapacidad' : `${incompletas} incapacidades`}
            </strong>{' '}
            tiene menos días registrados de los que le corresponden, así que la planilla no los ve
            todos. Usá &quot;completar días&quot; en cada una.
          </p>
        </div>
      )}

      {puedeEditar && reportadas > 0 && (
        <div className="bg-info-10 border border-info-150/25 rounded-md px-4 py-3 flex items-start gap-2">
          <Send className="w-4 h-4 text-info-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <p className="text-sm text-ink-60 leading-relaxed">
            <strong className="text-info-150">
              {reportadas === 1 ? 'Una incapacidad reportada' : `${reportadas} incapacidades reportadas`}
            </strong>{' '}
            {reportadas === 1 ? 'espera' : 'esperan'} confirmación. Mientras tanto{' '}
            {reportadas === 1 ? 'no tiene días' : 'no tienen días'} de ausencia, así que la planilla
            todavía no {reportadas === 1 ? 'la' : 'las'} ve. Confirmalas cuando tengas la boleta.
          </p>
        </div>
      )}

      {/*
        El formulario del COLABORADOR. Separado del de RRHH a propósito: no elige persona, no pide
        diagnóstico y no materializa días. Ver el bloque de cabecera.
      */}
      {puedeReportar && (
        <div className="bg-ink-0 border border-brand-10 rounded-md">
          <div className="p-3">
            <Button variante={abiertoReporte ? 'secundario' : 'primario'} tamano="tactil"
                   onClick={() => alternarFormulario(setAbiertoReporte)}>
              {abiertoReporte ? <X className="w-4 h-4" strokeWidth={2} aria-hidden /> : <Plus className="w-4 h-4" strokeWidth={2} aria-hidden />}
              {abiertoReporte ? 'Cancelar' : 'Reportar mi incapacidad'}
            </Button>
          </div>

          {abiertoReporte && (
            <div className="border-t border-brand-10 p-4 grid gap-3 sm:grid-cols-2">
              <p className="sm:col-span-2 text-xs text-ink-40 leading-relaxed bg-page border border-brand-10 rounded-sm px-3 py-2">
                Esto avisa a Recursos Humanos. Los días de ausencia se registran cuando alguien de
                RRHH reciba tu boleta y confirme el caso, no ahora — así que{' '}
                <strong className="text-ink-60">entregá la boleta igual</strong>. No hace falta que
                escribas tu diagnóstico acá.
              </p>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">Tipo</span>
                <select className={INP} value={reporte.tipo}
                        onChange={e => setReporte({ ...reporte, tipo: e.target.value as TipoIncapacidad })}>
                  {TIPOS_INCAPACIDAD_OFRECIDOS.map(t => (
                    <option key={t} value={t}>{TIPO_META[t].label}</option>
                  ))}
                </select>
              </label>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">
                  Días según la boleta <span className="text-ink-40">(opcional)</span>
                </span>
                <input type="number" min={1} className={`${INP} tabular-nums`} value={reporte.diasBoleta}
                       onChange={e => setReporte({ ...reporte, diasBoleta: e.target.value })}
                       placeholder="Lo que escribió el médico" />
              </label>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">Desde</span>
                <input type="date" className={INP} value={reporte.desde}
                       onChange={e => setReporte({ ...reporte, desde: e.target.value })} />
              </label>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">Hasta</span>
                <input type="date" className={INP} value={reporte.hasta}
                       onChange={e => setReporte({ ...reporte, hasta: e.target.value })} />
              </label>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">Médico</span>
                <input className={INP} value={reporte.medico}
                       onChange={e => setReporte({ ...reporte, medico: e.target.value })} />
              </label>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">Centro médico</span>
                <input className={INP} value={reporte.centroMedico}
                       onChange={e => setReporte({ ...reporte, centroMedico: e.target.value })} />
              </label>

              <label className="text-sm sm:col-span-2">
                <span className="block text-ink-60 mb-1">
                  Notas <span className="text-ink-40">(opcional)</span>
                </span>
                <input className={INP} value={reporte.notas}
                       onChange={e => setReporte({ ...reporte, notas: e.target.value })}
                       placeholder="Algo que RRHH deba saber" />
              </label>

              <div className="sm:col-span-2 flex justify-end">
                <button type="button" onClick={reportar} disabled={isPending}
                        className="px-4 py-2 min-h-11 md:min-h-0 rounded-sm bg-brand-100 text-ink-0 text-sm font-medium hover:bg-brand-hover disabled:opacity-50 transition-colors inline-flex items-center gap-1.5">
                  <Send className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
                  {isPending ? 'Enviando…' : 'Reportar'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {puedeEditar && (
        <div className="bg-ink-0 border border-brand-10 rounded-md">
          <div className="p-3">
            <Button variante={abierto ? 'secundario' : 'primario'} tamano="tactil"
                   onClick={() => alternarFormulario(setAbierto)}>
              {abierto ? <X className="w-4 h-4" strokeWidth={2} aria-hidden /> : <Plus className="w-4 h-4" strokeWidth={2} aria-hidden />}
              {abierto ? 'Cancelar' : 'Registrar una incapacidad'}
            </Button>
          </div>

          {abierto && (
            <div className="border-t border-brand-10 p-4 grid gap-3 sm:grid-cols-2">
              <label className="text-sm sm:col-span-2">
                <span className="block text-ink-60 mb-1">Colaborador</span>
                {unico ? (
                  <input className={`${INP} text-ink-60`} value={unico.nombre} disabled readOnly />
                ) : (
                  <select className={INP} value={nueva.employeeId}
                          onChange={e => setNueva({ ...nueva, employeeId: e.target.value })}>
                    <option value="">Elegí a quién</option>
                    {colaboradores.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                  </select>
                )}
              </label>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">Tipo</span>
                <select className={INP} value={nueva.tipo}
                        onChange={e => setNueva({ ...nueva, tipo: e.target.value as TipoIncapacidad })}>
                  {TIPOS_INCAPACIDAD_OFRECIDOS.map(t => (
                    <option key={t} value={t}>{TIPO_META[t].label}</option>
                  ))}
                </select>
              </label>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">
                  Días según la boleta <span className="text-ink-40">(opcional)</span>
                </span>
                <input type="number" min={1} className={`${INP} tabular-nums`} value={nueva.diasBoleta}
                       onChange={e => setNueva({ ...nueva, diasBoleta: e.target.value })}
                       placeholder="Lo que escribió el médico" />
              </label>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">Desde</span>
                <input type="date" className={INP} value={nueva.desde}
                       onChange={e => setNueva({ ...nueva, desde: e.target.value })} />
              </label>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">Hasta</span>
                <input type="date" className={INP} value={nueva.hasta}
                       onChange={e => setNueva({ ...nueva, hasta: e.target.value })} />
              </label>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">Médico</span>
                <input className={INP} value={nueva.medico}
                       onChange={e => setNueva({ ...nueva, medico: e.target.value })} />
              </label>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">Centro médico</span>
                <input className={INP} value={nueva.centroMedico}
                       onChange={e => setNueva({ ...nueva, centroMedico: e.target.value })} />
              </label>

              <label className="text-sm sm:col-span-2">
                <span className="block text-ink-60 mb-1">
                  Diagnóstico <span className="text-ink-40">(opcional)</span>
                </span>
                <input className={INP} value={nueva.diagnostico}
                       onChange={e => setNueva({ ...nueva, diagnostico: e.target.value })} />
              </label>

              <label className="text-sm sm:col-span-2">
                <span className="block text-ink-60 mb-1">
                  Boleta escaneada <span className="text-ink-40">(opcional, PDF o imagen)</span>
                </span>
                <input ref={entrada} type="file" accept=".pdf,image/*" className={`${INP} py-1`} />
                <span className="block text-xs text-ink-40 mt-1">
                  Se guarda en el expediente de la persona como boleta de incapacidad.
                </span>
              </label>

              <div className="sm:col-span-2 flex justify-end">
                <button type="button" onClick={guardar} disabled={isPending || subiendo}
                        className="px-4 py-2 min-h-11 md:min-h-0 rounded-sm bg-brand-100 text-ink-0 text-sm font-medium hover:bg-brand-hover disabled:opacity-50 transition-colors">
                  {subiendo ? 'Subiendo la boleta…' : isPending ? 'Guardando…' : 'Registrar'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {incapacidades.length === 0 ? (
        <EstadoVacio
          icono={HeartPulse}
          titulo={puedeReportar ? 'No tenés incapacidades registradas.' : 'No hay incapacidades registradas.'}
          texto={puedeReportar ? 'Si te dieron una boleta, reportala acá arriba y entregala en Recursos Humanos.' : 'Se registran cuando alguien entrega su boleta, con los días que dice el médico.'}
        />
      ) : (
        <ul className="bg-ink-0 border border-brand-10 rounded-md divide-y divide-brand-10">
          {incapacidades.map(i => {
            const meta = TIPO_META[i.tipo]
            const anulada = i.estado === 'anulada'
            const reportada = i.estado === 'reportada'
            return (
              <li key={i.id} className={`px-4 py-3 ${anulada ? 'opacity-60' : ''}`}>
                {/* Bajo md el texto y el reparto van uno debajo del otro, cada uno a todo el ancho. */}
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0 basis-full md:basis-auto">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium text-ink-100">{i.colaborador}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${meta.chip}`}>{meta.label}</span>
                      {anulada && (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-ink-10 text-ink-40">Anulada</span>
                      )}
                      {reportada && (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-info-10 text-info-150">
                          Sin confirmar
                        </span>
                      )}
                      {i.diasIncompletos && (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-error-10 text-error-150">
                          Días incompletos
                        </span>
                      )}
                      {i.boleta_documento_id && (
                        <Paperclip className="w-3.5 h-3.5 text-ink-40" strokeWidth={2} aria-label="Con boleta" />
                      )}
                    </div>

                    <p className="text-sm text-ink-60 mt-1 tabular-nums">
                      {i.desde} al {i.hasta} — {i.conteo.calendario} calendario,{' '}
                      {i.conteo.habiles} hábiles
                      {/*
                        Una reportada no tiene días y eso NO es un faltante: los pone la
                        confirmación. Pintarlo en rojo diría que algo falló.
                      */}
                      {reportada ? (
                        <span className="text-ink-40"> — sin días hasta que se confirme</span>
                      ) : !anulada && i.diasRegistrados !== i.conteo.habiles && (
                        <span className="text-error-150"> ({i.diasRegistrados} registrados)</span>
                      )}
                    </p>

                    {i.contraste.estado === 'difiere' && (
                      <p className="text-xs text-warning-150 mt-1 leading-relaxed">
                        La boleta dice {i.contraste.diasBoleta} días y el rango capturado da{' '}
                        {i.contraste.calendario} calendario / {i.contraste.habiles} hábiles.
                        Revisá las fechas o la transcripción.
                      </p>
                    )}

                    {/*
                      "Diagnóstico reservado" y "nadie escribió un diagnóstico" se ven igual si se
                      pinta un vacío, y no son lo mismo. El servidor no manda la columna cuando el
                      alcance es de equipo; acá se dice por qué falta.
                    */}
                    {(i.medico || i.centro_medico || i.diagnostico || !i.verDiagnostico) && (
                      <p className="text-xs text-ink-40 mt-1">
                        {[
                          i.verDiagnostico ? i.diagnostico : 'Diagnóstico reservado',
                          i.medico,
                          i.centro_medico,
                        ].filter(Boolean).join(' · ')}
                      </p>
                    )}

                    {anulada && i.motivo_anulacion && (
                      <p className="text-xs text-ink-40 mt-1">
                        Anulada por {i.anulado_por_email || 'alguien'}: {i.motivo_anulacion}
                      </p>
                    )}

                    {i.motivo_modificacion && (
                      <p className="text-xs text-warning-150 mt-1 leading-relaxed">
                        Modificada por {i.modificado_por_email}: {i.motivo_modificacion}
                      </p>
                    )}
                  </div>

                  {/* El reparto, o el motivo por el que no hay. Nunca un número sin respaldo. */}
                  <div className="text-left md:text-right md:shrink-0 max-w-xs min-w-0 basis-full md:basis-auto">
                    {i.reparto.ok ? (
                      <>
                        <p className="text-sm text-ink-100 tabular-nums">
                          Patrono <strong>{i.reparto.patrono}</strong> · IHSS{' '}
                          <strong>{i.reparto.ihss}</strong>
                        </p>
                        <p className="text-xs text-ink-40 mt-0.5">
                          {i.reparto.parametro.fuente || 'sin fuente'} · rige desde{' '}
                          {i.reparto.parametro.vigente_desde}
                        </p>
                      </>
                    ) : (
                      <div className="text-left bg-page border border-brand-10 rounded-sm px-2.5 py-2">
                        <p className="text-xs font-medium text-ink-100">
                          {explicarMotivo(i.reparto).titulo}
                        </p>
                        <p className="text-xs text-ink-40 mt-0.5 leading-relaxed">
                          {explicarMotivo(i.reparto).detalle}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-2 flex items-center gap-2 flex-wrap">
                  {/*
                    El hilo y el botón de editar NO dependen de `puedeEditar`: quien reportó su
                    propia incapacidad puede corregirla mientras no esté confirmada, y comentar es
                    de cualquiera cuyo alcance llegue a la fila. Lo que sí sigue siendo de RRHH es
                    confirmar, completar días y anular.
                  */}
                  <button type="button" onClick={() => setHilo(h => (h === i.id ? null : i.id))}
                          aria-expanded={hilo === i.id}
                          className={`text-xs px-2.5 py-1 rounded-sm border transition-colors inline-flex items-center gap-1.5 ${
                            hilo === i.id
                              ? 'border-brand text-brand-100 bg-brand-10'
                              : 'border-brand-20 text-ink-60 hover:border-brand hover:text-ink-100'
                          }`}>
                    <MessageSquare className="w-3 h-3" strokeWidth={2} aria-hidden />
                    Comentarios
                    {(comentarios[i.id]?.length ?? 0) > 0 && (
                      <span className="tabular-nums font-semibold">{comentarios[i.id]!.length}</span>
                    )}
                  </button>

                  {/*
                    Adjuntar la boleta NO sigue la regla de editar: no mueve un solo día, agrega la
                    evidencia de algo ya registrado. Por eso quien tiene la incapacidad puede
                    adjuntarla incluso después de que RRHH la confirme, cuando editarla ya no puede
                    — que es el caso real, porque el papel escaneado llega días después del aviso.
                    Y "propia" acá es de la PERSONA de la incapacidad, no de quien la reportó.
                  */}
                  {puedeAdjuntarBoleta(i.estado, {
                    esPropia: i.employee_id === miEmployeeId,
                    canEdit: puedeEditar,
                    yaTieneBoleta: i.boleta_documento_id !== null,
                  }).ok && (
                    <AdjuntarBoleta
                      incapacidadId={i.id}
                      yaTiene={i.boleta_documento_id !== null}
                    />
                  )}

                  {puedeEditarIncapacidad(i.estado, {
                    esPropia: i.registrado_por_email === miEmail, canEdit: puedeEditar,
                  }).ok && (
                    <button type="button" onClick={() => setEditando(i)} disabled={isPending}
                            className="text-xs px-2.5 py-1 rounded-sm border border-brand-20 text-ink-60 hover:border-brand hover:text-ink-100 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5">
                      <Pencil className="w-3 h-3" strokeWidth={2} aria-hidden />
                      Modificar
                    </button>
                  )}

                  {puedeEditar && !anulada && (
                    <div className="flex flex-wrap items-center gap-3 basis-full md:basis-auto">
                    {reportada && (
                      <Button tamano="tactil" onClick={() => confirmar(i.id)} disabled={isPending}
                              icono={<ShieldCheck className="w-4 h-4" strokeWidth={2} aria-hidden />}>
                        Confirmar y registrar los días
                      </Button>
                    )}
                    {i.diasIncompletos && (
                      <Button tamano="tactil" variante="secundario" onClick={() => reparar(i.id)}
                              disabled={isPending}
                              icono={<Wrench className="w-4 h-4" strokeWidth={2} aria-hidden />}>
                        Completar días
                      </Button>
                    )}
                    {anulando === i.id ? (
                      <div className="flex items-center gap-3 flex-1 min-w-0 basis-full sm:basis-auto">
                        <input className={`${INP} text-xs py-1`} value={motivo} autoFocus
                               placeholder="¿Por qué se anula?"
                               onChange={e => setMotivo(e.target.value)} />
                        <Button tamano="tactil" variante="destructivo" onClick={() => anular(i.id)}
                                disabled={isPending} className="shrink-0">
                          Anular
                        </Button>
                        <Button tamano="tactil" variante="terciario"
                                onClick={() => { setAnulando(null); setMotivo('') }}
                                className="shrink-0">
                          Cancelar
                        </Button>
                      </div>
                    ) : (
                      <Button tamano="tactil" variante="secundario"
                              onClick={() => { setAnulando(i.id); setMotivo('') }}
                              icono={<FileText className="w-4 h-4" strokeWidth={2} aria-hidden />}>
                        Anular
                      </Button>
                    )}
                    </div>
                  )}
                </div>

                {hilo === i.id && (
                  <HiloComentarios
                    sobre={{ tipo: 'incapacidad', id: i.id }}
                    comentarios={comentarios[i.id] ?? []}
                    miEmail={miEmail}
                    vacio="Nadie comentó esta incapacidad todavía."
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
