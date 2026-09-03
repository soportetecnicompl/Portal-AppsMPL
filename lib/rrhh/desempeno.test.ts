import { describe, it, expect } from 'vitest'
import {
  ESCALA_MAX, ESCALA_MIN, aplicablesA, calificacionGlobal, historialDisciplinario,
  progresoEvaluacion, puedeEnviar, puedeEvaluar, puedeFirmar, validarAmonestacion,
  type Amonestacion, type Competencia, type Respuesta,
  panoramaDesempeno,
  type EvaluacionResumible,
} from './desempeno'

const comp = (nombre: string, peso = 1, puestoId: string | null = null): Competencia =>
  ({ id: nombre, nombre, peso, puesto_id: puestoId, activo: true })

const resp = (nombre: string, calificacion: number, peso = 1): Respuesta =>
  ({ competencia_nombre: nombre, calificacion, peso })

// ════════════════════════════════════════════════════════════════════════════════
describe('calificacionGlobal', () => {
  /**
   * La global se DERIVA, no se guarda. El motivo es concreto: si estuviera en una columna, alguien
   * corrige la nota de una competencia y la evaluación firmada sigue mostrando un número que ya no
   * sale de sus propias respuestas.
   */
  it('sin respuestas no hay promedio, y lo dice en vez de devolver cero', () => {
    // Cero sería una calificación pésima; "todavía no hay respuestas" no es una calificación.
    expect(calificacionGlobal([])).toEqual({ ok: false, motivo: 'sin_respuestas' })
  })

  it('con pesos iguales es el promedio simple', () => {
    const r = calificacionGlobal([resp('a', 4), resp('b', 2)])
    expect(r.ok && r.valor).toBe(3)
    expect(r.ok && r.pesoTotal).toBe(2)
  })

  it('el peso pondera: una competencia de peso 2 pesa como dos de peso 1', () => {
    // (5*2 + 2*1) / 3 = 4
    const r = calificacionGlobal([resp('a', 5, 2), resp('b', 2, 1)])
    expect(r.ok && r.valor).toBe(4)
  })

  it('redondea a dos decimales, sin arrastrar la basura binaria', () => {
    // (4 + 5 + 3) / 3 = 4, y (5+4)/3 con pesos raros da un periódico
    const r = calificacionGlobal([resp('a', 5, 1), resp('b', 4, 2)])
    expect(r.ok && r.valor).toBe(4.33)
  })

  it('todas en el mínimo da el mínimo, y todas en el máximo da el máximo', () => {
    expect(calificacionGlobal([resp('a', ESCALA_MIN), resp('b', ESCALA_MIN)])).toMatchObject({ valor: ESCALA_MIN })
    expect(calificacionGlobal([resp('a', ESCALA_MAX), resp('b', ESCALA_MAX)])).toMatchObject({ valor: ESCALA_MAX })
  })

  /**
   * Una calificación fuera de escala no se promedia: se rechaza. El CHECK de la base ya lo impide,
   * y esto lo impide antes — pero sobre todo impide que un promedio salga de datos imposibles si
   * algún día alguien escribe en la tabla por fuera de la aplicación.
   */
  it('una calificación fuera de escala invalida el promedio en vez de contaminarlo', () => {
    expect(calificacionGlobal([resp('a', 4), resp('b', 7)]))
      .toEqual({ ok: false, motivo: 'calificacion_fuera_de_escala', competencia: 'b', calificacion: 7 })
    expect(calificacionGlobal([resp('a', 0)]))
      .toEqual({ ok: false, motivo: 'calificacion_fuera_de_escala', competencia: 'a', calificacion: 0 })
  })

  it('un peso cero o negativo también, en vez de dividir por cero', () => {
    expect(calificacionGlobal([resp('a', 4, 0)]))
      .toEqual({ ok: false, motivo: 'peso_invalido', competencia: 'a', peso: 0 })
    expect(calificacionGlobal([resp('a', 4, -1)]))
      .toEqual({ ok: false, motivo: 'peso_invalido', competencia: 'a', peso: -1 })
  })

  /**
   * NO hay etiqueta ni nivel ("Destacado", "Insuficiente"). Un rótulo así es una rúbrica, y MPL no
   * la definió: inventarla sería poner en el expediente de alguien un veredicto que el sistema se
   * sacó de encima. Lo que se muestra es el número y la escala.
   */
  it('el resultado es un número y su escala, sin veredicto', () => {
    const r = calificacionGlobal([resp('a', 4)])
    expect(r.ok && Object.keys(r).sort()).toEqual(['ok', 'pesoTotal', 'valor'])
  })
})

// ════════════════════════════════════════════════════════════════════════════════
describe('progresoEvaluacion y puedeEnviar', () => {
  const catalogo = [comp('Objetivos', 2), comp('Calidad'), comp('Equipo')]

  it('cuenta cuántas competencias están respondidas', () => {
    expect(progresoEvaluacion([resp('Objetivos', 4)], catalogo))
      .toEqual({ respondidas: 1, total: 3, faltan: ['Calidad', 'Equipo'] })
  })

  it('con todas respondidas no falta ninguna', () => {
    const todas = catalogo.map(c => resp(c.nombre, 3, c.peso))
    expect(progresoEvaluacion(todas, catalogo)).toEqual({ respondidas: 3, total: 3, faltan: [] })
  })

  /**
   * Una evaluación a medias NO se envía. Enviada quiere decir "el colaborador ya la puede firmar",
   * y firmar una evaluación con competencias en blanco es firmar algo que después se completa.
   */
  it('no se puede enviar con competencias sin responder, y dice cuáles', () => {
    expect(puedeEnviar([resp('Objetivos', 4)], catalogo))
      .toEqual({ ok: false, motivo: 'faltan_competencias', faltan: ['Calidad', 'Equipo'] })
  })

  it('se puede enviar cuando están todas', () => {
    const todas = catalogo.map(c => resp(c.nombre, 3, c.peso))
    expect(puedeEnviar(todas, catalogo)).toEqual({ ok: true })
  })

  it('una competencia inactiva del catálogo no bloquea el envío', () => {
    // Se desactivó a mitad del período: las evaluaciones en curso no se rompen por eso.
    const conInactiva = [...catalogo, { ...comp('Vieja'), activo: false }]
    const todas = catalogo.map(c => resp(c.nombre, 3, c.peso))
    expect(puedeEnviar(todas, conInactiva)).toEqual({ ok: true })
  })

  it('una respuesta de una competencia que ya no está en el catálogo no estorba', () => {
    // Es el caso de la competencia borrada: la respuesta sobrevive con su nombre copiado.
    const todas = [...catalogo.map(c => resp(c.nombre, 3, c.peso)), resp('Borrada', 5)]
    expect(puedeEnviar(todas, catalogo)).toEqual({ ok: true })
  })

  it('sin respuestas y sin catálogo no se envía: una evaluación vacía no es una evaluación', () => {
    expect(puedeEnviar([], [])).toEqual({ ok: false, motivo: 'sin_respuestas' })
  })
})

// ════════════════════════════════════════════════════════════════════════════════
describe('puedeEvaluar', () => {
  /**
   * LA regla dura de esta tarea, y la que el plan no tenía: nadie se evalúa a sí mismo.
   *
   * No es una preferencia. `colaborador` tiene `canCreate` desde el Incremento 2 —para pedir sus
   * vacaciones— con alcance propio, así que "canCreate + alcance" a secas dejaba que alguien se
   * evaluara y firmara su propia evaluación. Es la misma clase de regla que "nadie aprueba su propia
   * solicitud": ningún permiso la salta.
   */
  it('nadie se evalúa a sí mismo', () => {
    expect(puedeEvaluar('ana@mpl.hn', 'ana@mpl.hn'))
      .toEqual({ ok: false, motivo: 'no_se_evalua_a_si_mismo' })
  })

  it('ni con el correo escrito distinto: se compara normalizado', () => {
    expect(puedeEvaluar(' Ana.Cruz@MPL.HN ', 'ana.cruz@mpl.hn'))
      .toEqual({ ok: false, motivo: 'no_se_evalua_a_si_mismo' })
  })

  it('a otra persona sí', () => {
    expect(puedeEvaluar('jefe@mpl.hn', 'ana@mpl.hn')).toEqual({ ok: true })
  })

  it('sin correo del evaluado no se puede comprobar, así que no se permite', () => {
    // Un colaborador sin correo en el padrón existe. Permitirlo "porque no se puede comparar" sería
    // abrir justo el caso que la regla cierra.
    expect(puedeEvaluar('jefe@mpl.hn', '')).toEqual({ ok: false, motivo: 'sin_correo_del_evaluado' })
  })
})

// ════════════════════════════════════════════════════════════════════════════════
describe('puedeFirmar', () => {
  it('solo el evaluado firma, y solo cuando está enviada', () => {
    expect(puedeFirmar('enviada', true)).toEqual({ ok: true })
  })

  it('el evaluador no firma por el colaborador', () => {
    // Es lo único que hace que la firma signifique algo.
    expect(puedeFirmar('enviada', false)).toEqual({ ok: false, motivo: 'no_es_el_evaluado' })
  })

  it('un borrador no se firma: el colaborador todavía no lo vio', () => {
    expect(puedeFirmar('borrador', true)).toEqual({ ok: false, motivo: 'no_esta_enviada' })
  })

  it('firmar dos veces no es un error, pero tampoco vuelve a firmar', () => {
    expect(puedeFirmar('firmada', true)).toEqual({ ok: false, motivo: 'ya_firmada' })
  })
})

// ════════════════════════════════════════════════════════════════════════════════
describe('validarAmonestacion', () => {
  const base = { tipo: 'verbal' as const, fecha: '2026-06-01', motivo: 'llegadas tarde', diasSuspension: 0, documentoId: null }

  it('una verbal sin constancia está bien', () => {
    expect(validarAmonestacion(base)).toEqual({ ok: true })
  })

  /**
   * El espejo del CHECK de la migración. Existe para dar una frase en vez de un nombre de
   * constraint: la base es la que MANDA, esto es lo que la persona lee.
   */
  it('una escrita sin constancia no', () => {
    expect(validarAmonestacion({ ...base, tipo: 'escrita' }))
      .toEqual({ ok: false, motivo: 'falta_constancia', tipo: 'escrita' })
  })

  it('una suspensión sin constancia tampoco', () => {
    expect(validarAmonestacion({ ...base, tipo: 'suspension', diasSuspension: 3 }))
      .toEqual({ ok: false, motivo: 'falta_constancia', tipo: 'suspension' })
  })

  it('una suspensión de cero días no es una suspensión', () => {
    expect(validarAmonestacion({ ...base, tipo: 'suspension', documentoId: 'doc', diasSuspension: 0 }))
      .toEqual({ ok: false, motivo: 'suspension_sin_dias' })
  })

  it('una verbal o escrita CON días de suspensión es un error de captura', () => {
    expect(validarAmonestacion({ ...base, diasSuspension: 2 }))
      .toEqual({ ok: false, motivo: 'dias_sin_suspension', tipo: 'verbal' })
    expect(validarAmonestacion({ ...base, tipo: 'escrita', documentoId: 'doc', diasSuspension: 2 }))
      .toEqual({ ok: false, motivo: 'dias_sin_suspension', tipo: 'escrita' })
  })

  it('el motivo no puede estar vacío ni ser solo espacios', () => {
    expect(validarAmonestacion({ ...base, motivo: '   ' })).toEqual({ ok: false, motivo: 'sin_motivo' })
  })

  it('sin fecha tampoco', () => {
    expect(validarAmonestacion({ ...base, fecha: '' })).toEqual({ ok: false, motivo: 'sin_fecha' })
  })

  it('una escrita con constancia y sin días es válida', () => {
    expect(validarAmonestacion({ ...base, tipo: 'escrita', documentoId: 'doc' })).toEqual({ ok: true })
  })

  it('una suspensión con constancia y días es válida', () => {
    expect(validarAmonestacion({ ...base, tipo: 'suspension', documentoId: 'doc', diasSuspension: 3 }))
      .toEqual({ ok: true })
  })
})

// ════════════════════════════════════════════════════════════════════════════════
describe('historialDisciplinario', () => {
  const am = (tipo: Amonestacion['tipo'], fecha: string): Amonestacion => ({ tipo, fecha, dias_suspension: tipo === 'suspension' ? 3 : 0 })
  const HOY = '2026-08-21'

  it('sin amonestaciones el historial está en cero', () => {
    expect(historialDisciplinario([], HOY, 12)).toEqual({
      ventanaMeses: 12, desde: '2025-08-21',
      enVentana: { verbal: 0, escrita: 0, suspension: 0, total: 0, diasSuspension: 0 },
      historico: { verbal: 0, escrita: 0, suspension: 0, total: 0, diasSuspension: 0 },
    })
  })

  /**
   * Se cuentan las dos cosas: lo de la ventana y lo histórico. Solo la ventana esconde el
   * antecedente viejo; solo el histórico hace que algo de hace seis años pese igual que lo de ayer.
   */
  it('separa lo de la ventana de lo histórico', () => {
    const lista = [am('verbal', '2026-08-01'), am('escrita', '2026-01-15'), am('escrita', '2019-03-02')]
    const h = historialDisciplinario(lista, HOY, 12)
    expect(h.enVentana).toEqual({ verbal: 1, escrita: 1, suspension: 0, total: 2, diasSuspension: 0 })
    expect(h.historico).toEqual({ verbal: 1, escrita: 2, suspension: 0, total: 3, diasSuspension: 0 })
  })

  it('el borde de la ventana está incluido', () => {
    const h = historialDisciplinario([am('verbal', '2025-08-21')], HOY, 12)
    expect(h.enVentana.total).toBe(1)
  })

  it('un día antes del borde ya es histórico y no de la ventana', () => {
    const h = historialDisciplinario([am('verbal', '2025-08-20')], HOY, 12)
    expect(h.enVentana.total).toBe(0)
    expect(h.historico.total).toBe(1)
  })

  it('suma los días de suspensión', () => {
    const h = historialDisciplinario([am('suspension', '2026-05-01'), am('suspension', '2026-07-01')], HOY, 12)
    expect(h.enVentana).toEqual({ verbal: 0, escrita: 0, suspension: 2, total: 2, diasSuspension: 6 })
  })

  /**
   * NO devuelve un veredicto ("procede despido", "amerita suspensión"). La escalada disciplinaria es
   * política de MPL y no está definida: un umbral inventado acá aparecería como recomendación del
   * sistema en el expediente de alguien. Devuelve números; quien decide, decide.
   */
  it('devuelve conteos y nada más: ninguna recomendación', () => {
    const h = historialDisciplinario([am('escrita', '2026-01-01'), am('escrita', '2026-02-01'), am('escrita', '2026-03-01')], HOY, 12)
    expect(Object.keys(h).sort()).toEqual(['desde', 'enVentana', 'historico', 'ventanaMeses'])
  })
})

// ════════════════════════════════════════════════════════════════════════════════
/**
 * El filtro que unifica la lista con el detalle.
 *
 * Antes cada uno armaba su catálogo por su cuenta: la lista usaba sólo las generales y el detalle las
 * del puesto. El resultado era que una competencia de puesto NO se podía calificar desde la lista, y
 * el promedio que la lista mostraba salía de menos competencias de las que correspondían. Un bug
 * silencioso: los dos números se veían plausibles.
 */
describe('aplicablesA', () => {
  const generales = [comp('Objetivos', 2), comp('Calidad')]
  const deVentas = comp('Cierre de ventas', 3, 'puesto-ventas')
  const deTI = comp('Resolución de incidentes', 2, 'puesto-ti')
  const inactiva = { ...comp('Vieja'), activo: false }
  const todas = [...generales, deVentas, deTI, inactiva]

  it('sin puesto devuelve sólo las generales activas', () => {
    expect(aplicablesA(null, todas).map(c => c.nombre)).toEqual(['Objetivos', 'Calidad'])
  })

  it('con puesto devuelve las generales MÁS las de ese puesto', () => {
    expect(aplicablesA('puesto-ventas', todas).map(c => c.nombre))
      .toEqual(['Objetivos', 'Calidad', 'Cierre de ventas'])
  })

  it('nunca devuelve las de OTRO puesto', () => {
    expect(aplicablesA('puesto-ventas', todas).map(c => c.nombre)).not.toContain('Resolución de incidentes')
  })

  it('las inactivas quedan fuera: el catálogo es lo que hay para calificar hoy', () => {
    expect(aplicablesA('puesto-ventas', todas).map(c => c.nombre)).not.toContain('Vieja')
  })

  it('un puesto sin competencias propias recibe las generales, no una lista vacía', () => {
    expect(aplicablesA('puesto-sin-nada', todas).map(c => c.nombre)).toEqual(['Objetivos', 'Calidad'])
  })

  /**
   * La propiedad que hacía falta y no existía: medir la MISMA evaluación desde la lista y desde el
   * detalle tiene que dar el mismo progreso. Con dos catálogos armados distinto, no daba.
   */
  it('el progreso de una evaluación es el mismo se mida por lista o por detalle', () => {
    const catalogo = aplicablesA('puesto-ventas', todas)
    const respuestas = catalogo.map(c => resp(c.nombre, 4, c.peso))

    expect(progresoEvaluacion(respuestas, catalogo)).toEqual({ respondidas: 3, total: 3, faltan: [] })
    // Y con el catálogo general —lo que hacía la lista antes— la de puesto ni aparecía:
    expect(progresoEvaluacion(respuestas, aplicablesA(null, todas)).total).toBe(2)
  })
})

// ── El panorama ────────────────────────────────────────────────────────────────

describe('panoramaDesempeno', () => {
  const ESTADOS = ['borrador', 'enviada', 'firmada']
  const con = (estado: string, valor: number): EvaluacionResumible =>
    ({ estado, global: { ok: true, valor, pesoTotal: 1 } })
  const sin = (
    estado: string,
    motivo: 'sin_respuestas' | 'peso_invalido' = 'sin_respuestas',
  ): EvaluacionResumible => ({
    estado,
    global: motivo === 'sin_respuestas'
      ? { ok: false, motivo: 'sin_respuestas' }
      : { ok: false, motivo: 'peso_invalido', competencia: 'X', peso: 0 },
  })

  it('cuenta por estado, en el orden que le pasan', () => {
    const p = panoramaDesempeno([con('firmada', 4), con('borrador', 3)], ESTADOS)
    expect(p.porEstado.map(x => x.estado)).toEqual(ESTADOS)
  })

  it('un estado sin evaluaciones aparece en CERO, no desaparece', () => {
    // Una fila faltante se lee como "no existe ese estado".
    const p = panoramaDesempeno([con('firmada', 4)], ESTADOS)
    expect(p.porEstado.find(x => x.estado === 'borrador')).toEqual({ estado: 'borrador', cuantas: 0 })
  })

  it('el histograma tiene un casillero por punto de la escala', () => {
    expect(panoramaDesempeno([], ESTADOS).histograma).toHaveLength(5)
  })

  it('ubica cada nota en su casillero, con el índice 0 en la nota mínima', () => {
    const p = panoramaDesempeno([con('firmada', 1), con('firmada', 5), con('firmada', 5)], ESTADOS)
    expect(p.histograma).toEqual([1, 0, 0, 0, 2])
  })

  it('redondea al más cercano, no trunca', () => {
    // Truncar correría el histograma entero hacia abajo: un 3.5 pertenece más al 4 que al 3.
    expect(panoramaDesempeno([con('firmada', 3.5)], ESTADOS).histograma).toEqual([0, 0, 0, 1, 0])
    expect(panoramaDesempeno([con('firmada', 3.4)], ESTADOS).histograma).toEqual([0, 0, 1, 0, 0])
  })

  it('promedia sólo las que tienen nota', () => {
    const p = panoramaDesempeno([con('firmada', 4), con('firmada', 2), sin('borrador')], ESTADOS)
    expect(p.promedio).toBe(3)
  })

  it('sin ninguna nota el promedio es null, NO cero', () => {
    // Cero se leería como "el equipo sacó cero", que es una nota fuera de escala y una mentira.
    expect(panoramaDesempeno([sin('borrador')], ESTADOS).promedio).toBeNull()
    expect(panoramaDesempeno([], ESTADOS).promedio).toBeNull()
  })

  it('cuenta las que no se pudieron calificar y AGRUPA por motivo', () => {
    const p = panoramaDesempeno(
      [con('firmada', 4), sin('borrador'), sin('borrador'), sin('enviada', 'peso_invalido')],
      ESTADOS,
    )
    expect(p.sinCalificar.cuantas).toBe(3)
    expect(p.sinCalificar.motivos).toEqual([
      { motivo: 'sin_respuestas', cuantas: 2 },
      { motivo: 'peso_invalido', cuantas: 1 },
    ])
  })

  it('las calificadas más las sin calificar suman el total', () => {
    const lista = [con('firmada', 4), con('firmada', 1), sin('borrador')]
    const p = panoramaDesempeno(lista, ESTADOS)
    const enHistograma = p.histograma.reduce((a, b) => a + b, 0)
    expect(enHistograma + p.sinCalificar.cuantas).toBe(lista.length)
  })

  it('no pone etiquetas: sólo cuenta', () => {
    // La escala de MPL no está definida y el sistema no la inventa — misma regla que con los
    // parámetros de incapacidad. Contar no requiere interpretar nada.
    const p = panoramaDesempeno([con('firmada', 5)], ESTADOS)
    expect(JSON.stringify(p)).not.toMatch(/excelente|bueno|malo|regular|deficiente/i)
  })

  it('con la lista vacía no rompe', () => {
    const p = panoramaDesempeno([], ESTADOS)
    expect(p.sinCalificar.cuantas).toBe(0)
    expect(p.histograma).toEqual([0, 0, 0, 0, 0])
  })
})
