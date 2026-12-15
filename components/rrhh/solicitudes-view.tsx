'use client'
import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  CalendarDays, Check, CircleCheck, Hourglass, Info, MessageSquare, Pencil, Plus, Send,
  TriangleAlert,
  Users, X,
} from 'lucide-react'
import type { SolicitudConPersona } from '@/lib/rrhh/solicitudes'
import type { Colaborador } from '@/lib/rrhh/types'
import type { ResumenSolapamiento } from '@/lib/rrhh/calendario'
import {
  ESTADO_SOLICITUD_META, TIPOS_SOLICITABLES, metaTipoAusencia, puedeAccionar,
  type EstadoSolicitud, type TipoSolicitable,
} from '@/lib/rrhh/estados-solicitud'
// `editarSolicitud` no entra acá: editar pasa por `ModalEditarSolicitud`, que importa la
// acción y la llama por su cuenta. El import que había era un sobrante de cuando la vista
// la llamaba directo.
import { crearSolicitud, resolverSolicitud } from '@/lib/rrhh/solicitudes-actions'
import { EVALUACIONES_ANTERIORES_SOLO_LECTURA } from '@/lib/rrhh/desempeno'
import { enviarAvisosDeVencimiento } from '@/lib/rrhh/avisos-actions'
import { puedeEditarSolicitud } from '@/lib/rrhh/edicion'
import type { Comentario } from '@/lib/rrhh/comentarios-server'
import { HiloComentarios } from '@/components/rrhh/hilo-comentarios'
import { ModalEditarSolicitud } from '@/components/rrhh/modal-editar-solicitud'
import type { AccionesSolicitud } from '@/lib/rrhh/permisos-guiado/acciones'
import { esPorResolver, rangoDeSolicitud, textoDiasHabiles } from '@/lib/rrhh/permisos-guiado/presentacion'
import {
  GRUPOS_SOLICITUD, estaAtrasada, grupoDe, jefeDe, recordatorioMailto, type GrupoSolicitud,
} from '@/lib/rrhh/grupos-solicitudes'
import { diasEsperando } from '@/lib/rrhh/por-resolver-equipo'
import { capturaPorUnaEtapa } from '@/lib/rrhh/permisos-guiado/etapas'
import { AccionesGuiadas } from '@/components/rrhh/permisos/acciones-guiadas'
import { EtiquetaSueldo } from '@/components/rrhh/permisos/etiqueta-sueldo'
import { Button, clasesBoton } from '@/components/ui/button'
import { EstadoVacio } from '@/components/ui/estado-vacio'

const INP = 'px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors'

interface Props {
  /** Con el flujo anterior en solo lectura el recordatorio de firma está apagado. */
  soloLecturaEvaluaciones?: boolean
  solicitudes: SolicitudConPersona[]
  colaboradores: Colaborador[]
  aniosFaltantes: number[]
  /**
   * Quién más del mismo equipo está fuera en las fechas de cada pendiente, por id de solicitud.
   * Es un DATO, no una validación: ninguna de estas cifras impide aprobar.
   */
  solapamientos: Record<string, ResumenSolapamiento>
  /** Días disponibles de quien consulta, solo cuando su alcance llega a una sola persona. */
  saldoPropio: number | null
  /** El saldo propio correspondía y no se pudo calcular: se dice en vez de callarlo. */
  saldoPropioFallo?: boolean
  miEmail: string
  hoy: string
  /**
   * La anticipación mínima, ya resuelta por el servidor. `null` cuando no hay política
   * configurada. Es una AYUDA para no equivocarse —el `min` del selector y una línea que dice la
   * regla—, no la barrera: la barrera está en `crearSolicitud`, que la vuelve a comprobar con la
   * fecha del servidor.
   */
  anticipacion: { dias: number; unidad: string; primerDia: string } | null
  puedeAprobar: boolean
  puedeCrear: boolean
  puedeEditar: boolean
  /** Los hilos de cada solicitud, por id. Un id sin hilo simplemente no está. */
  comentarios: Record<string, Comentario[]>
  /**
   * Los botones de cada solicitud guiada (`flujo = 2`), por id, calculados en el servidor con las
   * reglas de las etapas. Un id que no está no muestra ninguno.
   */
  acciones?: Record<string, AccionesSolicitud>
  /** La ficha de quien consulta: lo propio no se captura por el formulario de una etapa. */
  miColaboradorId?: string | null
  /** El grupo con el que abre la bandeja. Sin él: «Para RRHH» para RRHH y «Con jefatura» para una jefatura. */
  grupoInicial?: GrupoSolicitud | 'todas'
}

/** El saldo no se pudo calcular: ni un número ni un cero, que se leería como «no te quedan días». */
function AvisoSaldoNoCalculado() {
  return (
    <span role="status" className="text-xs text-warning-200">
      No se pudo calcular tu saldo de vacaciones. Recarga en un momento.
    </span>
  )
}

export function SolicitudesView({
  solicitudes, colaboradores: alcanzables, aniosFaltantes, solapamientos, saldoPropio, saldoPropioFallo = false, miEmail, hoy,
  anticipacion, puedeAprobar, puedeCrear, puedeEditar, comentarios, acciones = {}, miColaboradorId = null, grupoInicial,
  soloLecturaEvaluaciones = EVALUACIONES_ANTERIORES_SOLO_LECTURA,
}: Props) {
  // Sin canEdit (la jefatura) el formulario de una etapa es solo para OTRA persona del equipo.
  const colaboradores = puedeEditar ? alcanzables : alcanzables.filter(c => c.id !== miColaboradorId)
  // El formulario de una etapa: RRHH (canEdit) o quien aprueba (permisos de su equipo). El
  // colaborador pide todo por "Nueva solicitud".
  const conFormulario = puedeCrear && (puedeEditar || puedeAprobar)
  // Qué hilo está abierto. Uno a la vez: dos hilos abiertos en una bandeja de 40 filas hacen que
  // la lista salte cada vez que se escribe.
  const [hilo, setHilo] = useState<string | null>(null)
  const [avisando, setAvisando] = useState(false)
  const [editando, setEditando] = useState<SolicitudConPersona | null>(null)
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [filtro, setFiltro] = useState<GrupoSolicitud | 'todas'>(grupoInicial ?? (puedeEditar ? 'rrhh' : 'jefatura'))
  const [nueva, setNueva] = useState({
    employeeId: '', tipo: 'vacaciones' as TipoSolicitable,
    desde: '', hasta: '', motivo: '', excepcionAnticipacion: '',
  })
  const [resolviendo, setResolviendo] = useState<{ s: SolicitudConPersona; a: EstadoSolicitud } | null>(null)
  const [nota, setNota] = useState('')

  /*
    Sólo las vacaciones tienen mínimo: un permiso por un velorio es inherentemente de hoy para hoy
    (ver TIPOS_CON_ANTICIPACION en lib/rrhh/anticipacion.ts). La comparación es entre dos textos
    ISO, así que no hay aritmética de fechas en el navegador que pueda correrse un día.
  */
  // Los tipos que esta vía acepta para la persona elegida, con la misma regla que `crearSolicitud`.
  const elegido = colaboradores.length > 1 ? nueva.employeeId : colaboradores[0]?.id
  const tiposForm = TIPOS_SOLICITABLES.filter(t => capturaPorUnaEtapa({
    tipo: t, canEdit: puedeEditar, canApprove: puedeAprobar,
    propia: !!miColaboradorId && elegido === miColaboradorId,
  }))
  const tipoForm: TipoSolicitable = tiposForm.includes(nueva.tipo) ? nueva.tipo : (tiposForm[0] ?? 'permiso_con_sueldo')

  const pideAnticipacion = anticipacion !== null && tipoForm === 'vacaciones'
  const necesitaExcepcion =
    pideAnticipacion && puedeAprobar && nueva.desde !== '' && nueva.desde < anticipacion!.primerDia

  // Los tres grupos de la bandeja. «Para RRHH» incluye lo que `esPorResolver` ya cuenta como pendiente
  // (la etapa de RRHH y el sueldo sin confirmar de una diligencia): el mismo criterio que la cabecera.
  const porGrupo = useMemo(() => {
    const g: Record<GrupoSolicitud, SolicitudConPersona[]> = { rrhh: [], jefatura: [], listas: [] }
    for (const s of solicitudes) {
      const grupo = grupoDe(s, {
        esRrhh: puedeEditar,
        esperaResolucion: esPorResolver(s, acciones[s.id]),
        aprobaComoJefe: acciones[s.id]?.acciones.includes('aprobar_jefe'),
      })
      if (grupo) g[grupo].push(s)
    }
    return g
  }, [solicitudes, acciones, puedeEditar])
  const visibles = filtro === 'todas' ? solicitudes : porGrupo[filtro]

  function mostrar(msg: string, ok = true) {
    setAviso({ msg, ok })
    setTimeout(() => setAviso(null), 7000)
  }

  function resolver(s: SolicitudConPersona, a: EstadoSolicitud, resolucion: string) {
    startTransition(async () => {
      const r = await resolverSolicitud(s.id, a, resolucion)
      if (!r.ok) { mostrar(r.error, false); return }
      mostrar(`Solicitud de ${s.colaborador} ${ESTADO_SOLICITUD_META[a].label.toLowerCase()}`)
      setResolviendo(null); setNota('')
      router.refresh()
    })
  }

  /**
   * El envío manual de los avisos de vencimiento.
   *
   * Existe además del cron porque un proceso automático que nadie puede disparar es un proceso que
   * nadie puede comprobar. Y es idempotente: apretarlo cinco veces manda los correos UNA vez,
   * porque la reserva por clave hace que las otras cuatro no encuentren nada que enviar. Por eso
   * no pide confirmación.
   */
  function mandarAvisos() {
    setAvisando(true)
    startTransition(async () => {
      const r = await enviarAvisosDeVencimiento()
      setAvisando(false)
      if (!r.ok) { mostrar(r.error, false); return }

      // Los dos procesos se resumen juntos: para quien aprieta el botón es una sola corrida.
      const enviados = r.resultado.enviados + r.firmas.enviados
      const fallidos = [...r.resultado.fallidos, ...r.firmas.fallidos]
      const sinCorreo = [...r.resultado.omitidos, ...r.firmas.omitidos]
        .filter(o => o.motivo === 'sin_correo')

      const partes = [
        enviados === 0
          ? 'No había ningún aviso pendiente de mandar'
          : `${enviados} ${enviados === 1 ? 'aviso enviado' : 'avisos enviados'}` +
            ` (${r.resultado.enviados} de vacaciones, ${r.firmas.enviados} de firma)`,
      ]
      if (sinCorreo.length > 0) {
        // Los nombres sin repetir: alguien puede estar en las dos listas por la misma razón.
        const nombres = [...new Set(sinCorreo.map(o => o.nombre))]
        partes.push(`${nombres.length} sin correo en el padrón (${nombres.join(', ')})`)
      }
      if (fallidos.length > 0) {
        partes.push(`${fallidos.length} no salieron: ${fallidos.map(f => f.error).join(' · ')}`)
      }

      mostrar(partes.join(' · '), fallidos.length === 0)
      router.refresh()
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
        Sin los feriados de un año, el conteo de días hábiles da MÁS días de los reales y el número
        sale plausible: nadie lo notaría. Las acciones lo rechazan; esto lo avisa antes.
      */}
      {aniosFaltantes.length > 0 && (
        <div className="bg-warning-10 border border-warning-150/25 rounded-md px-4 py-3 flex items-start gap-2">
          <TriangleAlert className="w-4 h-4 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <p className="text-sm text-ink-60 leading-relaxed">
            Faltan los feriados móviles de <strong className="text-warning-200">{aniosFaltantes.join(' y ')}</strong>.
            Sin ellos el conteo de días hábiles daría más días de los reales, así que crear y
            aprobar solicitudes en esos años está bloqueado. Los fijos pueden estar sembrados y aun así
            faltar éstos: Semana Santa y la Semana Morazánica.
          </p>
        </div>
      )}

      {/*
        El envío de los avisos de vencimiento. Sólo para quien administra RRHH: alcanza a todo el
        padrón, así que la acción también exige alcance de toda la empresa.

        Está acá y no en un panel de configuración porque es donde se mira el saldo de la gente —
        el mismo lugar donde se nota que alguien va a perder días.
      */}
      {puedeEditar && (
        <div className="bg-ink-0 border border-brand-10 rounded-md px-4 py-3 flex flex-wrap items-center gap-3">
          <p className="text-xs text-ink-60 flex-1 leading-relaxed min-w-0 basis-full sm:basis-auto">
            El sistema avisa por correo a quien está por perder días —a los 60, 30 y 15 del
            vencimiento—
            {soloLecturaEvaluaciones
              ? '. El recordatorio de firma de evaluaciones está apagado mientras las evaluaciones anteriores sean de solo lectura.'
              : ' y a quien lleva una semana sin firmar su evaluación.'}
            {' '}Corre solo una vez al
            día; este botón lo adelanta y muestra el resultado. Repetirlo no manda nada dos veces.
          </p>
          <button
            type="button"
            onClick={mandarAvisos}
            disabled={isPending || avisando}
            className="px-3 py-1.5 rounded-sm border border-brand-20 text-ink-60 text-xs font-medium hover:border-brand hover:text-ink-100 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5 shrink-0"
          >
            <Send className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
            {avisando ? 'Enviando…' : 'Enviar avisos del día'}
          </button>
        </div>
      )}

      {/* Sin canEdit, lo propio y vacaciones/Home Office van por el flujo guiado (crearSolicitud ya los rechaza). */}
      {puedeCrear && !puedeEditar && (
        <section className="bg-ink-0 border border-brand-10 rounded-md p-4 flex flex-wrap items-center gap-3">
          <a href="/portales/rrhh/mis-vacaciones/nueva" className={clasesBoton({ tamano: 'tactil' })}>
            <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden /> Nueva solicitud
          </a>
          {saldoPropio !== null && (
            <span className="text-xs text-ink-60">
              Tienes <strong className="text-ink-100 tabular-nums">{saldoPropio}</strong> días de vacaciones disponibles
            </span>
          )}
          {saldoPropioFallo && <AvisoSaldoNoCalculado />}
        </section>
      )}

      {conFormulario && (
        <section className="bg-ink-0 border border-brand-10 rounded-md p-4 space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60">Nueva solicitud</h2>
            {saldoPropio !== null && (
              <span className="text-xs text-ink-60">
                Tenés <strong className="text-ink-100 tabular-nums">{saldoPropio}</strong> días de
                vacaciones disponibles ·{' '}
                <a href="/portales/rrhh/mis-vacaciones"
                   className="text-brand-100 hover:text-brand-hover underline decoration-brand-30">
                  ver el detalle
                </a>
              </span>
            )}
            {saldoPropioFallo && <AvisoSaldoNoCalculado />}
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_9rem_9rem]">
            {/*
              Quién elige NO depende del permiso, depende del ALCANCE.

              Esto miraba `puedeEditar`, y estaba mal: una jefatura tiene canCreate sin canEdit y
              alcance 'equipo', así que caía en la rama del campo fijo y el formulario quedaba
              atado a `colaboradores[0]` — el primero de su equipo por orden alfabético. Registrar
              la solicitud de otra persona del equipo la habría creado a nombre de esa primera, en
              silencio y con la fecha correcta.

              El criterio correcto es cuántas personas alcanza: si es UNA, no hay nada que elegir
              (el alcance 'propio' del colaborador); si son varias, hay que elegir, tenga canEdit
              o no.
            */}
            {colaboradores.length > 1 ? (
              <select className={INP} value={nueva.employeeId} aria-label="Colaborador"
                onChange={e => setNueva(n => ({ ...n, employeeId: e.target.value }))}>
                <option value="">Colaborador…</option>
                {colaboradores.map(c => (
                  <option key={c.id} value={c.id}>{c.first_name} {c.last_name}</option>
                ))}
              </select>
            ) : (
              <input className={INP} disabled
                value={colaboradores[0] ? `${colaboradores[0].first_name} ${colaboradores[0].last_name}` : ''} />
            )}
            <select className={INP} value={tipoForm} aria-label="Tipo de solicitud"
              onChange={e => setNueva(n => ({ ...n, tipo: e.target.value as typeof n.tipo }))}>
              {tiposForm.map(t => (
                <option key={t} value={t}>{metaTipoAusencia(t).label}</option>
              ))}
            </select>
            {/*
              El `min` del selector es lo que evita el error ANTES de cometerlo: quien no puede
              autorizar excepciones no llega siquiera a elegir una fecha que el servidor le va a
              rechazar. A quien SÍ puede se le deja elegirla y se le pide el motivo abajo — si el
              selector se lo bloqueara, la excepción no existiría en la práctica.
            */}
            <input type="date" className={INP} value={nueva.desde}
              min={pideAnticipacion && !puedeAprobar ? anticipacion!.primerDia : hoy}
              onChange={e => setNueva(n => ({ ...n, desde: e.target.value }))} />
            <input type="date" className={INP} value={nueva.hasta} min={nueva.desde || hoy}
              onChange={e => setNueva(n => ({ ...n, hasta: e.target.value }))} />
          </div>
          {pideAnticipacion && (
            <p className="text-xs text-ink-40 leading-relaxed">
              Las vacaciones se piden con al menos{' '}
              <strong className="text-ink-60">
                {anticipacion!.dias} {anticipacion!.unidad}
              </strong>{' '}
              de anticipación: el primer día que se puede pedir es el {anticipacion!.primerDia}.
            </p>
          )}

          {/*
            La excepción, sólo cuando de verdad hace falta: aparece al elegir una fecha que no
            cumple, y sólo para quien aprueba. Un campo siempre visible se llenaría por costumbre y
            dejaría de significar algo.
          */}
          {necesitaExcepcion && (
            <div className="bg-warning-10 border border-warning-150/25 rounded-md px-3 py-2.5 space-y-2">
              <p className="text-xs text-ink-60 leading-relaxed">
                Esta fecha no cumple la anticipación mínima. Podés autorizarla, pero el motivo queda
                guardado en la solicitud para quien la apruebe.
              </p>
              <input className={`${INP} w-full`} placeholder="Por qué se autoriza la excepción"
                value={nueva.excepcionAnticipacion}
                onChange={e => setNueva(n => ({ ...n, excepcionAnticipacion: e.target.value }))} />
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <input className={`${INP} flex-1 min-w-0 basis-full sm:basis-auto`} placeholder="Motivo (opcional)"
              value={nueva.motivo} onChange={e => setNueva(n => ({ ...n, motivo: e.target.value }))} />
            <Button
              disabled={isPending || !nueva.desde || !nueva.hasta}
              onClick={() => startTransition(async () => {
                const employeeId = colaboradores.length > 1 ? nueva.employeeId : colaboradores[0]?.id
                if (!employeeId) { mostrar('Elegí un colaborador', false); return }
                const r = await crearSolicitud({ ...nueva, tipo: tipoForm, employeeId })
                if (!r.ok) { mostrar(r.error, false); return }
                mostrar('Solicitud creada y enviada a aprobación')
                setNueva({ employeeId: '', tipo: 'vacaciones', desde: '', hasta: '', motivo: '', excepcionAnticipacion: '' })
                router.refresh()
              })}
            >
              <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden /> Solicitar
            </Button>
          </div>
        </section>
      )}

      <div className="flex gap-1 border-b border-brand-10">
        {([...GRUPOS_SOLICITUD, { id: 'todas' as const, titulo: 'Todas' }]).map(g => (
          <button key={g.id} onClick={() => setFiltro(g.id)}
            aria-current={filtro === g.id ? 'page' : undefined}
            className={`min-h-11 md:min-h-0 px-3 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              filtro === g.id ? 'border-brand text-brand-100' : 'border-transparent text-ink-60 hover:text-ink-100'
            }`}>
            {g.titulo}
            <span className="ml-1.5 text-xs text-ink-40 tabular-nums">
              {g.id === 'todas' ? solicitudes.length : porGrupo[g.id].length}
            </span>
          </button>
        ))}
      </div>

      {visibles.length === 0 ? (
        <EstadoVacio
          icono={CalendarDays}
          titulo={filtro === 'todas' ? 'No hay solicitudes todavía.' : `No hay solicitudes en «${GRUPOS_SOLICITUD.find(g => g.id === filtro)!.titulo}».`}
        />
      ) : (
        <ul className="bg-ink-0 border border-brand-10 rounded-md divide-y divide-brand-10">
          {visibles.map(s => {
            const meta = ESTADO_SOLICITUD_META[s.estado]
            const esPropia = s.solicitante_email.trim().toLowerCase() === miEmail.trim().toLowerCase()
            // Se consulta la MISMA función que valida en el servidor, así que el botón no aparece
            // cuando la acción va a rechazarse — incluida la regla de la solicitud propia. Una guiada
            // (flujo 2) no usa estos botones: los suyos llegan en `acciones` (AccionesGuiadas).
            const guiada = s.flujo === 2
            const accionesGuiada = guiada ? acciones[s.id] : undefined
            const puedeOk = !guiada && puedeAccionar(s, 'aprobada', { email: miEmail, canApprove: puedeAprobar, canEdit: puedeEditar }).ok
            const puedeNo = !guiada && puedeAccionar(s, 'rechazada', { email: miEmail, canApprove: puedeAprobar, canEdit: puedeEditar }).ok
            const porHoras = !!s.hora_desde && !!s.hora_hasta

            return (
              <li key={s.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dot}`} aria-hidden />
                {/*
                  Bajo md el texto ocupa TODO el ancho (va primero) y el punto, el chip, el aviso y
                  los íconos pasan a la línea de abajo: en una fila a 375px el texto quedaba en una
                  columna de ~120px y cinco líneas. Desde md vuelve a ser una sola fila.
                */}
                <span className="min-w-0 order-first basis-full md:order-none md:flex-1">
                  <span className="block break-words text-sm text-ink-100">
                    {s.colaborador}
                    <span className="text-ink-60"> · {metaTipoAusencia(s.tipo).label}</span>
                  </span>
                  <span className="block text-xs text-ink-60">
                    {rangoDeSolicitud(s)}
                    {!porHoras && <> · <strong className="text-ink-100 tabular-nums">{s.dias_habiles}</strong> {textoDiasHabiles(s.dias_habiles)}</>}
                    {s.motivo && ` · ${s.motivo}`}
                    {s.destino && ` · Destino: ${s.destino}`}
                  </span>
                  <EtiquetaSueldo solicitud={s} />
                  {s.resolucion && (
                    <span className="block text-xs text-ink-40 mt-0.5">
                      {s.aprobador_email}: {s.resolucion}
                    </span>
                  )}
                  {s.estado === 'pendiente' && <SolapeCompacto resumen={solapamientos[s.id]} />}
                </span>
                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${meta.bg} ${meta.color}`}>
                  {meta.label}
                </span>
                {estaAtrasada(s, hoy) && !(puedeEditar && accionesGuiada?.acciones.includes('aprobar_jefe')) && (
                  <AtrasoConRecordatorio
                    dias={diasEsperando(s.created_at, hoy)}
                    // Solo RRHH recuerda: es quien tiene la solicitud en su bandeja esperando a la jefatura.
                    recordatorio={!puedeEditar ? undefined : (() => {
                      const jefe = jefeDe(s.employee_id, alcanzables)
                      return jefe
                        ? { jefe, href: recordatorioMailto({
                            jefe, colaborador: s.colaborador, tipo: metaTipoAusencia(s.tipo).label,
                            rango: rangoDeSolicitud(s), dias: diasEsperando(s.created_at, hoy),
                          }) }
                        : null
                    })()}
                  />
                )}

                {s.estado === 'pendiente' && esPropia && !puedeOk && (
                  <span className="text-[10px] text-ink-40 flex items-center gap-1 shrink-0">
                    <Info className="w-3 h-3" strokeWidth={2} aria-hidden />
                    La tuya la resuelve otra persona
                  </span>
                )}

                <span className="flex items-center gap-1 shrink-0">
                  {/*
                    El botón de editar se muestra según la MISMA función pura que valida el
                    servidor, así que no aparece cuando la acción va a rechazarlo. Ofrecer un botón
                    que siempre falla es peor que no tenerlo.
                  */}
                  {!guiada && puedeEditarSolicitud(s.estado, {
                    esPropia: s.solicitante_email === miEmail, canEdit: puedeEditar,
                  }).ok && (
                    <button onClick={() => setEditando(s)} disabled={isPending}
                      className="min-h-11 min-w-11 md:min-h-0 md:min-w-0 md:p-1.5 inline-flex items-center justify-center rounded-sm text-ink-40 hover:text-brand-100 hover:bg-brand-10 transition-colors"
                      aria-label={`Modificar la solicitud de ${s.colaborador}`}>
                      <Pencil className="w-4 h-4" strokeWidth={2} aria-hidden />
                    </button>
                  )}
                  <button onClick={() => setHilo(h => (h === s.id ? null : s.id))}
                    aria-expanded={hilo === s.id}
                    className={`min-h-11 min-w-11 md:min-h-0 md:min-w-0 md:p-1.5 justify-center rounded-sm transition-colors inline-flex items-center gap-1 ${
                      hilo === s.id ? 'text-brand-100 bg-brand-10' : 'text-ink-40 hover:text-brand-100 hover:bg-brand-10'
                    }`}
                    aria-label={`Comentarios de la solicitud de ${s.colaborador}`}>
                    <MessageSquare className="w-4 h-4" strokeWidth={2} aria-hidden />
                    {(comentarios[s.id]?.length ?? 0) > 0 && (
                      <span className="text-[10px] font-semibold tabular-nums">
                        {comentarios[s.id]!.length}
                      </span>
                    )}
                  </button>
                </span>

                {(puedeOk || puedeNo) && (
                  <span className="flex items-center gap-3 basis-full md:basis-auto">
                    {puedeOk && (
                      <Button tamano="tactil" onClick={() => setResolviendo({ s, a: 'aprobada' })}
                        disabled={isPending}
                        icono={<Check className="w-4 h-4" strokeWidth={2.5} aria-hidden />}
                        aria-label={`Aprobar la solicitud de ${s.colaborador}`}>
                        Aprobar
                      </Button>
                    )}
                    {puedeNo && (
                      <Button tamano="tactil" variante="destructivo"
                        onClick={() => setResolviendo({ s, a: 'rechazada' })}
                        disabled={isPending}
                        icono={<X className="w-4 h-4" strokeWidth={2.5} aria-hidden />}
                        aria-label={`Rechazar la solicitud de ${s.colaborador}`}>
                        Rechazar
                      </Button>
                    )}
                  </span>
                )}
                {accionesGuiada && <AccionesGuiadas solicitud={s} acciones={accionesGuiada} />}
                </div>

                {/* La excepción a la anticipación mínima, EN LA BANDEJA. Quien aprueba tiene que
                    verla mientras decide: una solicitud que llegó tarde con permiso se ve, si no,
                    igual que una que llegó a tiempo. */}
                {s.excepcion_anticipacion && (
                  <p className="text-xs text-warning-150 mt-1 leading-relaxed flex items-start gap-1">
                    <Hourglass className="w-3 h-3 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
                    <span>
                      Pedida sin la anticipación mínima, autorizada: {s.excepcion_anticipacion}
                    </span>
                  </p>
                )}

                {/* El rastro de una modificación posterior a la aprobación. Sin esto, un rango
                    cambiado se ve igual que uno bien capturado desde el principio. */}
                {s.motivo_modificacion && (
                  <p className="text-xs text-warning-150 mt-1 leading-relaxed">
                    Modificada por {s.modificado_por_email}: {s.motivo_modificacion}
                  </p>
                )}

                {hilo === s.id && (
                  <HiloComentarios
                    sobre={{ tipo: 'solicitud', id: s.id }}
                    comentarios={comentarios[s.id] ?? []}
                    miEmail={miEmail}
                    vacio="Nadie comentó esta solicitud todavía."
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}

      {editando && (
        <ModalEditarSolicitud
          puedeAprobar={puedeAprobar}
          anticipacion={anticipacion}
          solicitud={editando}
          miEmail={miEmail}
          puedeEditar={puedeEditar}
          onCerrar={() => setEditando(null)}
          onGuardado={msg => { setEditando(null); mostrar(msg) }}
        />
      )}

      {resolviendo && (
        <div className="fixed inset-0 bg-black-100/40 flex items-center justify-center p-4 z-50" role="dialog" aria-modal="true">
          <div className="bg-ink-0 rounded-md shadow-12 max-w-md w-full p-5 space-y-3 max-h-[90vh] overflow-y-auto">
            <h3 className="text-subtitle text-brand-100">
              {resolviendo.a === 'aprobada' ? 'Aprobar' : 'Rechazar'} la solicitud de {resolviendo.s.colaborador}
            </h3>
            <p className="text-sm text-ink-60 leading-relaxed">
              {rangoDeSolicitud(resolviendo.s)} ·{' '}
              <strong className="text-ink-100">{resolviendo.s.dias_habiles} {textoDiasHabiles(resolviendo.s.dias_habiles)}</strong> de{' '}
              {metaTipoAusencia(resolviendo.s.tipo).label}.
              {resolviendo.a === 'aprobada' && ' Al aprobar se registran las ausencias día por día.'}
            </p>
            {resolviendo.a === 'aprobada' && (
              <SolapeBloque resumen={solapamientos[resolviendo.s.id]} />
            )}
            <textarea className={`${INP} w-full h-20 resize-none`} value={nota}
              onChange={e => setNota(e.target.value)}
              placeholder={resolviendo.a === 'aprobada' ? 'Nota (opcional)' : 'Motivo del rechazo'} />
            <div className="flex gap-2 justify-end">
              {/* 44px de alto en el celular; desde md se ven como siempre. */}
              <button onClick={() => { setResolviendo(null); setNota('') }}
                className="min-h-11 md:min-h-0 px-3 py-2 text-sm text-ink-60 hover:text-ink-100">Cancelar</button>
              <button
                disabled={isPending}
                onClick={() => resolver(resolviendo.s, resolviendo.a, nota)}
                className={`min-h-11 md:min-h-0 px-4 py-2 rounded-sm text-ink-0 text-sm font-semibold disabled:bg-coral-60 disabled:text-coral-30 ${
                  resolviendo.a === 'aprobada' ? 'bg-success-150' : 'bg-error-150'
                }`}
              >
                {resolviendo.a === 'aprobada' ? 'Aprobar' : 'Rechazar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/*
  ── El solapamiento como dato, no como prohibición ──

  Estos dos componentes MUESTRAN cuánta gente del mismo equipo va a estar fuera en las mismas
  fechas. Ninguno bloquea nada, y eso es deliberado: cuántas personas pueden faltar a la vez
  depende del cierre de mes, de quién cubre a quién y de cosas que no están en la base. Un límite
  duro acá sería la primera regla que alguien pediría saltarse, y la salida sería un permiso
  especial para saltarla — peor que no tenerla.

  Lo que sí resuelve el problema real (aprobar tres vacaciones simultáneas en un equipo de cuatro)
  es que el número esté delante de los ojos EN EL MOMENTO de aprobar. Por eso el bloque grande
  aparece solo cuando la acción es 'aprobada': al rechazar no cambia la decisión.
*/

/**
 * «Atrasada»: lleva más de 3 días con la jefatura. RRHH ve además «Recordarle a [jefe]», que abre un
 * correo ya escrito desde su propio buzón: no sube sola a RRHH ni se resuelve sin la jefatura.
 * Sin jefe conocido, el botón no aparece: no se inventa un destinatario.
 */
function AtrasoConRecordatorio({ dias, recordatorio }: {
  dias: number
  recordatorio?: { jefe: { nombre: string }; href: string } | null
}) {
  return (
    <>
      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 bg-error-10 text-error-150">
        Atrasada · {dias} días con la jefatura
      </span>
      {recordatorio && (
        <a href={recordatorio.href}
           className="min-h-11 md:min-h-0 inline-flex items-center text-xs font-semibold text-accent hover:underline shrink-0">
          Recordarle a {recordatorio.jefe.nombre}
        </a>
      )}
    </>
  )
}

function SolapeCompacto({ resumen }: { resumen: ResumenSolapamiento | undefined }) {
  if (resumen === undefined || resumen.pico === null) return null
  return (
    <span className="flex items-center gap-1 text-xs text-warning-150 mt-0.5">
      <Users className="w-3 h-3 shrink-0" strokeWidth={2} aria-hidden />
      {resumen.personas.length === 1
        ? `${resumen.personas[0]} también está fuera esos días`
        : `${resumen.personas.length} personas del equipo también están fuera`}
      {resumen.pico.cantidad > 1 && ` · ${resumen.pico.cantidad} a la vez el ${resumen.pico.fecha}`}
    </span>
  )
}

function SolapeBloque({ resumen }: { resumen: ResumenSolapamiento | undefined }) {
  if (resumen === undefined) return null

  if (resumen.pico === null) {
    return (
      <p className="flex items-start gap-2 text-sm text-ink-60 bg-success-10 border border-success-150/25 rounded-sm px-3 py-2">
        <Users className="w-4 h-4 text-success-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
        <span>Nadie más del equipo está fuera en esas fechas.</span>
      </p>
    )
  }

  return (
    <div className="flex items-start gap-2 bg-warning-10 border border-warning-150/25 rounded-sm px-3 py-2">
      <Users className="w-4 h-4 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
      <div className="text-sm text-ink-60 leading-relaxed">
        <p>
          <strong className="text-warning-200">
            {resumen.personas.length === 1 ? '1 persona' : `${resumen.personas.length} personas`}
          </strong>{' '}
          del equipo van a estar fuera en esas fechas: {resumen.personas.join(', ')}.
        </p>
        <p className="text-xs text-ink-40 mt-0.5">
          {resumen.dias === 1 ? 'Coincide 1 día' : `Coinciden ${resumen.dias} días`}; el de mayor
          coincidencia es el {resumen.pico.fecha} con {resumen.pico.cantidad}
          {resumen.pico.cantidad === 1 ? ' persona' : ' personas'} fuera. Cuántas pueden faltar a la
          vez lo decidís vos: el sistema no lo impide.
        </p>
      </div>
    </div>
  )
}
