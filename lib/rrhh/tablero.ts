// El tablero del colaborador: las cuatro preguntas que se hace al entrar.
//
// Módulo PURO. Las ausencias entran como lista, los feriados como conjunto y el "hoy" como
// parámetro — igual que lib/rrhh/calendario.ts, y por el mismo motivo: la pantalla tiene que
// verse igual en Tegucigalpa que en el runner de los tests.
//
// ── Por qué existe una pantalla más ──
// El colaborador entraba al portal y aterrizaba en una lista. Las cosas que necesita saber
// —cuántos días tengo, qué pedí y en qué va, quién está fuera hoy, quién sale pronto— estaban
// repartidas en cuatro pantallas, y ninguna de las cuatro era la primera.
//
// ── Lo que este módulo NO hace ──
// No decide nada ni prohíbe nada: cuenta y agrupa. Lo que se puede pedir, aprobar o registrar
// sigue viviendo en sus pantallas con su validación. Un tablero que además fuera un formulario
// duplicaría esas reglas en un segundo lugar, que es exactamente lo que `MisVacacionesView` se
// negó a hacer y por la misma razón.
//
// El VELO ya vino aplicado desde el servidor (ver velarAjenas): acá los tipos sensibles ajenos ya
// llegan como 'ausente'. Este módulo no vuelve a decidir eso — si lo hiciera habría dos lugares
// que pueden discrepar sobre qué se publica.

import { agruparEnTramos, type TramoAusencia } from './calendario'
import { EVALUACIONES_ANTERIORES_SOLO_LECTURA } from './desempeno'
import { metaTipoAusencia } from './estados-solicitud'
import { rangoCorto } from './solicitudes-recientes'

/** Lo mínimo que el tablero necesita de una ausencia. Subconjunto de `AusenciaConPersona`. */
export interface AusenciaDeTablero {
  employee_id: string
  fecha: string
  tipo: string
  colaborador: string
}

/** Una persona fuera, un día. Es lo que se lista en "hoy". */
export interface AusenteHoy {
  employeeId: string
  colaborador: string
  /** Los tipos que tiene ese día. Casi siempre uno; se guarda lista porque la base lo permite. */
  tipos: string[]
  /** `true` si es quien está mirando la pantalla. */
  soyYo: boolean
}

/**
 * Quién está fuera HOY, una fila por persona.
 *
 * `rrhh_ausencias` guarda una fila por día y por tipo, así que sin agrupar una persona con dos
 * tipos el mismo día aparecería dos veces y el conteo del encabezado diría que falta más gente de
 * la que falta. Se ordena por nombre para que la lista no cambie de orden entre recargas.
 */
export function ausentesHoy(
  ausencias: readonly AusenciaDeTablero[],
  hoy: string,
  miEmployeeId: string | null,
): AusenteHoy[] {
  const porPersona = new Map<string, AusenteHoy>()

  for (const a of ausencias) {
    if (a.fecha !== hoy) continue
    const ya = porPersona.get(a.employee_id)
    if (ya) {
      if (!ya.tipos.includes(a.tipo)) ya.tipos.push(a.tipo)
      continue
    }
    porPersona.set(a.employee_id, {
      employeeId: a.employee_id,
      colaborador: a.colaborador,
      tipos: [a.tipo],
      soyYo: a.employee_id === miEmployeeId,
    })
  }

  return [...porPersona.values()].sort((x, y) => x.colaborador.localeCompare(y.colaborador))
}

/** Un tramo de ausencia que todavía no empezó, con de quién es. */
export interface SalidaProxima extends TramoAusencia {
  employeeId: string
  colaborador: string
  soyYo: boolean
  /** Días de calendario entre hoy y el inicio. 1 = mañana. */
  enCuantosDias: number
}

/**
 * Quién SALE en los próximos días, agrupado en tramos.
 *
 * Sin agrupar, una semana de vacaciones de alguien serían cinco renglones idénticos y la lista se
 * volvería ilegible con dos personas. `agruparEnTramos` ya resuelve eso, pero trabaja sobre UNA
 * persona —junta por continuidad de fechas— así que acá se parte por persona antes de llamarlo:
 * pasarle la lista mezclada uniría el viernes de una con el lunes de otra en un solo tramo.
 *
 * Sólo los que EMPIEZAN después de hoy. Quien ya está fuera aparece en `ausentesHoy`, y repetirlo
 * acá haría que la misma ausencia se cuente dos veces en la pantalla.
 */
export function proximasSalidas(
  ausencias: readonly AusenciaDeTablero[],
  feriados: ReadonlySet<string>,
  hoy: string,
  opciones: { dias: number; miEmployeeId: string | null },
): SalidaProxima[] {
  const limite = sumarDias(hoy, opciones.dias)

  const porPersona = new Map<string, AusenciaDeTablero[]>()
  for (const a of ausencias) {
    const lista = porPersona.get(a.employee_id)
    if (lista) lista.push(a)
    else porPersona.set(a.employee_id, [a])
  }

  const salidas: SalidaProxima[] = []
  for (const [employeeId, propias] of porPersona) {
    const nombre = propias[0]?.colaborador ?? '—'
    for (const tramo of agruparEnTramos(propias, feriados)) {
      if (tramo.desde <= hoy || tramo.desde > limite) continue
      salidas.push({
        ...tramo,
        employeeId,
        colaborador: nombre,
        soyYo: employeeId === opciones.miEmployeeId,
        enCuantosDias: diferenciaEnDias(hoy, tramo.desde),
      })
    }
  }

  // Por fecha, y a igual fecha por nombre: el orden no puede depender del orden en que Postgres
  // devolvió las filas, o la lista se reacomoda sola entre recargas.
  return salidas.sort((x, y) => x.desde.localeCompare(y.desde) || x.colaborador.localeCompare(y.colaborador))
}

/**
 * Suma días de CALENDARIO a una fecha ISO.
 *
 * Se hace con `Date.UTC` y no con `d.setDate(d.getDate() + n)`. La diferencia entre las dos NO es
 * el meridiano —se comprobó: en un huso de offset fijo como el de Honduras (UTC-6 todo el año) las
 * dos dan exactamente el mismo resultado—. La diferencia es el HORARIO DE VERANO: `setDate` mueve
 * n×24 h de reloj local, y el día en que un huso adelanta o atrasa la hora eso no son n días, así
 * que el resultado se corre.
 *
 * Honduras no observa horario de verano hoy, pero lo observó en 2006, y esta función también corre
 * en el runner de los tests y en el servidor de Vercel, que pueden estar en cualquier huso. Con
 * `Date.UTC` la respuesta no depende de nada de eso.
 *
 * Consecuencia para las pruebas: la diferencia NO se puede provocar desde un test en este repo —
 * haría falta correr el proceso en un huso con DST y sobre una fecha de transición. Por eso el
 * test de esta propiedad es estructural, no de comportamiento (ver tablero.test.ts).
 */
export function sumarDias(fecha: string, dias: number): string {
  const [a, m, d] = fecha.split('-').map(Number)
  const t = Date.UTC(a!, (m! - 1), d! + dias)
  return new Date(t).toISOString().slice(0, 10)
}

/** Días de calendario entre dos fechas ISO. Negativo si `hasta` es anterior. */
export function diferenciaEnDias(desde: string, hasta: string): number {
  const ms = Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)
  return Math.round(ms / 86_400_000)
}

/** Un pendiente del colaborador: algo que pidió y todavía no tiene respuesta. */
export interface Pendiente {
  clave: string
  etiqueta: string
  detalle: string
  href: string
  /** En manos de quién está («Con tu jefe», «Con RRHH»). Solo lo llevan las solicitudes. */
  etapa?: string
}

/**
 * Lo que la persona está esperando, en una sola lista.
 *
 * Reemplaza la entrada "Solicitudes" del menú, que era una pantalla entera para responder una
 * pregunta de una línea. Junta las dos cosas que pueden estar esperando respuesta —una solicitud
 * de vacaciones o permiso, y una incapacidad reportada sin confirmar— porque desde el lado de
 * quien espera son lo mismo: algo que mandó y que alguien tiene que resolver.
 */
export function pendientesDe(entrada: {
  solicitudes: readonly {
    id: string; estado: string; tipo: string; desde: string; hasta: string
    /** Opcionales: con ellos la línea dice cuántos días son, en qué etapa va y cuánto lleva esperando. */
    dias_habiles?: number | null; created_at?: string; flujo?: number
  }[]
  /** Hoy ('AAAA-MM-DD'), para decir «hace 3 días». Sin él no se dice cuánto lleva esperando. */
  hoy?: string
  incapacidades: readonly { id: string; estado: string; desde: string; hasta: string }[]
  /** Contratos emitidos que esperan la firma de la persona. */
  contratos: readonly { contratoId: string; enviadoEl: string }[]
  /** Evaluaciones en borrador cuya autoevaluación la persona todavía no envió. */
  autoevaluaciones: readonly { evaluacionId: string; periodo: string }[]
  /**
   * Encuestas Pulse abiertas para su grupo que todavía no respondió. Opcional: quien no la pasa
   * (los tests de antes del Pulse) obtiene el mismo tablero de siempre.
   */
  pulse?: readonly { rondaId: string; nombre: string; cierra: string | null }[]
}, soloLectura: boolean = EVALUACIONES_ANTERIORES_SOLO_LECTURA): Pendiente[] {
  const p: Pendiente[] = []
  // El orden de la lista es por fecha, no por el texto que se muestra: las solicitudes ahora dicen
  // «Vacaciones · 12–13 ene», que no ordena. Cada una lleva su clave de orden aparte.
  const orden = new Map<string, string>()

  for (const s of entrada.solicitudes) {
    // `pendiente_rrhh` es la segunda etapa de un permiso guiado: sigue esperando, ahora a RRHH.
    if (s.estado !== 'pendiente' && s.estado !== 'pendiente_rrhh') continue
    const clave = `solicitud:${s.id}`
    const dias = s.dias_habiles ?? null
    const partes: string[] = []
    if (dias !== null) partes.push(`${dias} ${dias === 1 ? 'día' : 'días'}`)
    if (s.created_at && entrada.hoy) {
      const hace = diferenciaEnDias(s.created_at.slice(0, 10), entrada.hoy)
      partes.push(hace <= 0 ? 'enviada hoy' : `enviada hace ${hace} ${hace === 1 ? 'día' : 'días'}`)
    }
    p.push({
      clave,
      etiqueta: `${metaTipoAusencia(s.tipo).label} · ${rangoCorto(s.desde, s.hasta)}`,
      detalle: partes.join(' · '),
      href: '/portales/rrhh/mis-vacaciones',
      etapa: s.estado === 'pendiente_rrhh' ? 'Con RRHH' : s.flujo === 2 ? 'Con tu jefe' : 'Esperando aprobación',
    })
    orden.set(clave, `${s.desde} al ${s.hasta}`)
  }

  for (const i of entrada.incapacidades) {
    if (i.estado !== 'reportada') continue
    p.push({
      clave: `incapacidad:${i.id}`,
      etiqueta: 'Incapacidad sin confirmar',
      detalle: `${i.desde} al ${i.hasta}`,
      href: '/portales/rrhh/incapacidades',
    })
  }

  // Un contrato sin firmar no caduca solo ni se resuelve esperando: si no aparece acá, el
  // colaborador tendría que entrar a su expediente y abrir la pestaña de contrato para enterarse
  // de que hay algo esperándolo. Nadie hace eso.
  for (const c of entrada.contratos) {
    p.push({
      clave: `contrato:${c.contratoId}`,
      etiqueta: 'Contrato pendiente de firma',
      detalle: `Emitido el ${c.enviadoEl.slice(0, 10)}`,
      href: '/portales/rrhh/mi-expediente',
    })
  }

  // Y la autoevaluación tiene una ventana que se cierra sola: cuando la jefatura envía la suya,
  // ya no se puede escribir. Enterarse tarde no es "llegar tarde", es perder el turno.
  // Con el flujo anterior en solo lectura nadie puede escribir esa autoevaluación: no se avisa de ella.
  for (const a of soloLectura ? [] : entrada.autoevaluaciones) {
    p.push({
      clave: `autoevaluacion:${a.evaluacionId}`,
      etiqueta: 'Autoevaluación pendiente',
      detalle: `Período ${a.periodo}`,
      href: '/portales/rrhh/desempeno',
    })
  }

  // El Pulse tiene fecha de cierre y una sola oportunidad: si no aparece acá, nadie entra a buscarlo.
  for (const e of entrada.pulse ?? []) {
    p.push({
      clave: `pulse:${e.rondaId}`,
      etiqueta: 'Tienes una encuesta Pulse abierta',
      // Sin fecha de cierre se omite la cláusula: "cierra el " sin fecha no dice nada.
      detalle: e.cierra ? `${e.nombre} · cierra el ${e.cierra}` : e.nombre,
      href: '/portales/rrhh/pulse/responder',
    })
  }

  return p.sort((a, b) => (orden.get(a.clave) ?? a.detalle).localeCompare(orden.get(b.clave) ?? b.detalle))
}
