import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  ausentesHoy, diferenciaEnDias, pendientesDe, proximasSalidas, sumarDias,
  type AusenciaDeTablero,
} from './tablero'

const SIN_FERIADOS = new Set<string>()
const HOY = '2026-09-10' // jueves

const a = (employee_id: string, fecha: string, tipo = 'vacaciones', colaborador = employee_id):
  AusenciaDeTablero => ({ employee_id, fecha, tipo, colaborador })

// ── ausentesHoy ────────────────────────────────────────────────────────────────

describe('ausentesHoy', () => {
  it('lista sólo a quien falta HOY', () => {
    const r = ausentesHoy([a('ana', HOY), a('beto', '2026-09-11')], HOY, null)
    expect(r.map(x => x.employeeId)).toEqual(['ana'])
  })

  it('una persona con dos tipos el mismo día es UNA fila', () => {
    // rrhh_ausencias tiene unique(employee_id, fecha, tipo), así que dos tipos el mismo día son
    // dos filas legales. Sin agrupar, el encabezado diría que falta más gente de la que falta.
    const r = ausentesHoy([a('ana', HOY, 'vacaciones'), a('ana', HOY, 'home_office')], HOY, null)
    expect(r).toHaveLength(1)
    expect(r[0]!.tipos.sort()).toEqual(['home_office', 'vacaciones'])
  })

  it('no repite un tipo duplicado', () => {
    const r = ausentesHoy([a('ana', HOY), a('ana', HOY)], HOY, null)
    expect(r[0]!.tipos).toEqual(['vacaciones'])
  })

  it('marca cuál soy yo', () => {
    const r = ausentesHoy([a('ana', HOY), a('beto', HOY)], HOY, 'beto')
    expect(r.find(x => x.employeeId === 'beto')!.soyYo).toBe(true)
    expect(r.find(x => x.employeeId === 'ana')!.soyYo).toBe(false)
  })

  it('sin id propio nadie es "yo": no marca por descarte', () => {
    const r = ausentesHoy([a('ana', HOY)], HOY, null)
    expect(r[0]!.soyYo).toBe(false)
  })

  it('ordena por nombre, no por el orden en que llegaron las filas', () => {
    const r = ausentesHoy(
      [a('z', HOY, 'vacaciones', 'Zoe'), a('c', HOY, 'vacaciones', 'Ana')], HOY, null)
    expect(r.map(x => x.colaborador)).toEqual(['Ana', 'Zoe'])
  })

  it('respeta el velo que ya viene aplicado: no lo deshace ni lo reinterpreta', () => {
    // El tipo velado llega como 'ausente' desde el servidor. Este módulo lo pasa tal cual: si
    // volviera a decidir qué se publica, habría dos lugares que pueden discrepar.
    const r = ausentesHoy([a('otro', HOY, 'ausente')], HOY, 'yo')
    expect(r[0]!.tipos).toEqual(['ausente'])
  })

  it('con la lista vacía devuelve vacío', () => {
    expect(ausentesHoy([], HOY, null)).toEqual([])
  })
})

// ── proximasSalidas ────────────────────────────────────────────────────────────

describe('proximasSalidas', () => {
  const opts = { dias: 30, miEmployeeId: null }

  it('junta los días corridos de una persona en UN tramo', () => {
    const dias = ['2026-09-14', '2026-09-15', '2026-09-16'].map(f => a('ana', f))
    const r = proximasSalidas(dias, SIN_FERIADOS, HOY, opts)
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ desde: '2026-09-14', hasta: '2026-09-16', dias: 3 })
  })

  it('NO une el tramo de una persona con el de otra', () => {
    // El bug que justifica partir por persona antes de agrupar: el viernes de ana y el lunes de
    // beto son continuos en el calendario, y mezclados darían un solo tramo de dos personas.
    const r = proximasSalidas(
      [a('ana', '2026-09-11'), a('beto', '2026-09-14')], SIN_FERIADOS, HOY, opts)
    expect(r).toHaveLength(2)
    expect(r.map(x => x.employeeId)).toEqual(['ana', 'beto'])
  })

  it('excluye a quien YA está fuera hoy: eso lo cuenta ausentesHoy', () => {
    const r = proximasSalidas([a('ana', HOY), a('ana', '2026-09-11')], SIN_FERIADOS, HOY, opts)
    expect(r).toHaveLength(0)
  })

  it('excluye lo que empezó antes de hoy', () => {
    const r = proximasSalidas([a('ana', '2026-09-01')], SIN_FERIADOS, HOY, opts)
    expect(r).toHaveLength(0)
  })

  it('excluye lo que empieza después de la ventana', () => {
    const r = proximasSalidas(
      [a('ana', '2026-09-20'), a('beto', '2026-11-01')], SIN_FERIADOS, HOY, { dias: 15, miEmployeeId: null })
    expect(r.map(x => x.employeeId)).toEqual(['ana'])
  })

  it('incluye el último día de la ventana, y excluye el siguiente', () => {
    const borde = sumarDias(HOY, 10)
    const pasado = sumarDias(HOY, 11)
    const o = { dias: 10, miEmployeeId: null }
    expect(proximasSalidas([a('ana', borde)], SIN_FERIADOS, HOY, o)).toHaveLength(1)
    expect(proximasSalidas([a('ana', pasado)], SIN_FERIADOS, HOY, o)).toHaveLength(0)
  })

  it('cuenta en cuántos días empieza', () => {
    const r = proximasSalidas([a('ana', '2026-09-11')], SIN_FERIADOS, HOY, opts)
    expect(r[0]!.enCuantosDias).toBe(1)
  })

  it('ordena por fecha, y a igual fecha por nombre', () => {
    const r = proximasSalidas([
      a('z', '2026-09-20', 'vacaciones', 'Zoe'),
      a('c', '2026-09-20', 'vacaciones', 'Ana'),
      a('m', '2026-09-14', 'vacaciones', 'Mia'),
    ], SIN_FERIADOS, HOY, opts)
    expect(r.map(x => x.colaborador)).toEqual(['Mia', 'Ana', 'Zoe'])
  })

  it('marca cuál soy yo', () => {
    const r = proximasSalidas([a('ana', '2026-09-14')], SIN_FERIADOS, HOY, { dias: 30, miEmployeeId: 'ana' })
    expect(r[0]!.soyYo).toBe(true)
  })

  it('separa tramos de tipos distintos aunque sean días contiguos', () => {
    const r = proximasSalidas(
      [a('ana', '2026-09-14', 'vacaciones'), a('ana', '2026-09-15', 'home_office')],
      SIN_FERIADOS, HOY, opts)
    expect(r).toHaveLength(2)
  })

  it('con la lista vacía devuelve vacío', () => {
    expect(proximasSalidas([], SIN_FERIADOS, HOY, opts)).toEqual([])
  })
})

// ── Aritmética de fechas ───────────────────────────────────────────────────────

describe('sumarDias', () => {
  it('suma dentro del mes', () => {
    expect(sumarDias('2026-09-10', 5)).toBe('2026-09-15')
  })

  it('cruza el fin de mes', () => {
    expect(sumarDias('2026-09-28', 5)).toBe('2026-10-03')
  })

  it('cruza el fin de año', () => {
    expect(sumarDias('2026-12-30', 3)).toBe('2027-01-02')
  })

  it('resuelve el 29 de febrero de un bisiesto', () => {
    expect(sumarDias('2028-02-28', 1)).toBe('2028-02-29')
    expect(sumarDias('2027-02-28', 1)).toBe('2027-03-01')
  })

  it('sumar cero es la identidad', () => {
    expect(sumarDias('2026-09-10', 0)).toBe('2026-09-10')
  })

  it('acepta días negativos', () => {
    expect(sumarDias('2026-09-01', -1)).toBe('2026-08-31')
  })

  it('el primer día del año no se corre', () => {
    expect(sumarDias('2026-01-01', 1)).toBe('2026-01-02')
    expect(sumarDias('2026-01-01', 0)).toBe('2026-01-01')
  })

  /**
   * Esta propiedad es ESTRUCTURAL porque no se puede provocar desde acá.
   *
   * La versión con `d.setDate(d.getDate() + n)` da el MISMO resultado que ésta en cualquier huso de
   * offset fijo — se verificó corriendo las dos bajo TZ=America/Tegucigalpa, y coinciden en los
   * cuatro casos de arriba. La única forma de que difieran es un huso con horario de verano y una
   * fecha que cruce la transición, y eso pediría correr el proceso entero en otro huso.
   *
   * O sea: un test de comportamiento acá pasaría con las dos implementaciones y daría una
   * seguridad falsa. Se fija lo único que sí distingue a la buena.
   */
  it('la implementación usa Date.UTC y no aritmética de fecha local', () => {
    const fuente = readFileSync('lib/rrhh/tablero.ts', 'utf8')
    const cuerpo = fuente.slice(
      fuente.indexOf('export function sumarDias'),
      fuente.indexOf('export function diferenciaEnDias'),
    )
    expect(cuerpo).toContain('Date.UTC(')
    expect(cuerpo).not.toContain('setDate(')
  })
})

describe('diferenciaEnDias', () => {
  it('cuenta días de calendario', () => {
    expect(diferenciaEnDias('2026-09-10', '2026-09-15')).toBe(5)
  })

  it('la misma fecha es cero', () => {
    expect(diferenciaEnDias('2026-09-10', '2026-09-10')).toBe(0)
  })

  it('hacia atrás es negativo', () => {
    expect(diferenciaEnDias('2026-09-15', '2026-09-10')).toBe(-5)
  })

  it('cruza el cambio de año', () => {
    expect(diferenciaEnDias('2026-12-31', '2027-01-01')).toBe(1)
  })
})

// ── pendientesDe ───────────────────────────────────────────────────────────────

describe('pendientesDe', () => {
  const sol = (id: string, estado: string) =>
    ({ id, estado, tipo: 'vacaciones', desde: '2026-09-14', hasta: '2026-09-18' })
  const inc = (id: string, estado: string) =>
    ({ id, estado, desde: '2026-08-01', hasta: '2026-08-05' })

  it('junta solicitudes pendientes e incapacidades sin confirmar', () => {
    const r = pendientesDe({ solicitudes: [sol('s1', 'pendiente')], incapacidades: [inc('i1', 'reportada')], contratos: [], autoevaluaciones: [] })
    expect(r.map(x => x.clave)).toEqual(['incapacidad:i1', 'solicitud:s1'])
  })

  it('la solicitud dice qué es, cuántos días son, en qué etapa va y cuánto lleva esperando', () => {
    const r = pendientesDe({
      hoy: '2026-12-15',
      solicitudes: [{ id: 's1', estado: 'pendiente', tipo: 'vacaciones', desde: '2026-12-22', hasta: '2026-12-23', dias_habiles: 2, created_at: '2026-12-12T15:00:00Z', flujo: 2 }],
      incapacidades: [], contratos: [], autoevaluaciones: [],
    })
    expect(r[0]).toMatchObject({
      etiqueta: 'Vacaciones · 22–23 dic',
      detalle: '2 días · enviada hace 3 días',
      etapa: 'Con tu jefe',
    })
  })

  it('tras la etapa del jefe sigue esperando, ahora a RRHH', () => {
    const r = pendientesDe({
      hoy: '2026-12-15',
      solicitudes: [{ id: 's1', estado: 'pendiente_rrhh', tipo: 'vacaciones', desde: '2026-12-22', hasta: '2026-12-22', dias_habiles: 1, created_at: '2026-12-15T08:00:00Z', flujo: 2 }],
      incapacidades: [], contratos: [], autoevaluaciones: [],
    })
    expect(r[0]).toMatchObject({ detalle: '1 día · enviada hoy', etapa: 'Con RRHH' })
  })

  it('una solicitud de una sola etapa espera aprobación, sin decir de quién', () => {
    const r = pendientesDe({ solicitudes: [sol('s1', 'pendiente')], incapacidades: [], contratos: [], autoevaluaciones: [] })
    expect(r[0]!.etapa).toBe('Esperando aprobación')
  })

  it('se ordena por fecha de la solicitud, no por el texto que se muestra', () => {
    const mas = (id: string, desde: string) => ({ id, estado: 'pendiente', tipo: 'vacaciones', desde, hasta: desde })
    const r = pendientesDe({ solicitudes: [mas('b', '2026-12-22'), mas('a', '2026-11-03')], incapacidades: [], contratos: [], autoevaluaciones: [] })
    expect(r.map(x => x.clave)).toEqual(['solicitud:a', 'solicitud:b'])
  })

  it('ignora lo ya resuelto', () => {
    const r = pendientesDe({ solicitudes: [sol('s1', 'aprobada'), sol('s2', 'rechazada'), sol('s3', 'cancelada')], incapacidades: [inc('i1', 'registrada'), inc('i2', 'anulada')], contratos: [], autoevaluaciones: [] })
    expect(r).toEqual([])
  })

  it('un borrador todavía no espera respuesta de nadie', () => {
    expect(pendientesDe({ solicitudes: [sol('s1', 'borrador')], incapacidades: [], contratos: [], autoevaluaciones: [] })).toEqual([])
  })

  it('cada pendiente lleva a dónde resolverlo', () => {
    const r = pendientesDe({ solicitudes: [sol('s1', 'pendiente')], incapacidades: [inc('i1', 'reportada')], contratos: [], autoevaluaciones: [] })
    expect(r.find(x => x.clave === 'solicitud:s1')!.href).toBe('/portales/rrhh/mis-vacaciones')
    expect(r.find(x => x.clave === 'incapacidad:i1')!.href).toBe('/portales/rrhh/incapacidades')
  })

  /**
   * Un contrato sin firmar no caduca solo ni se resuelve esperando. Si no apareciera acá, el
   * colaborador tendría que entrar a su expediente y abrir la pestaña de contrato para enterarse
   * de que hay algo esperándolo — y nadie hace eso.
   */
  it('un contrato emitido espera la firma y lo dice', () => {
    const r = pendientesDe({ solicitudes: [], incapacidades: [], contratos: [{ contratoId: 'c1', enviadoEl: '2026-10-01T12:00:00Z' }], autoevaluaciones: [] })
    expect(r).toEqual([{
      clave: 'contrato:c1',
      etiqueta: 'Contrato pendiente de firma',
      detalle: 'Emitido el 2026-10-01',
      href: '/portales/rrhh/mi-expediente',
    }])
  })

  /**
   * La autoevaluación tiene una ventana que se cierra sola: cuando la jefatura envía la suya, ya no
   * se puede escribir. Enterarse tarde no es llegar tarde, es perder el turno.
   */
  it('el tablero no incluye el pendiente de autoevaluación con la constante activa', () => {
    const entrada = {
      solicitudes: [sol('s1', 'pendiente')], incapacidades: [], contratos: [],
      autoevaluaciones: [{ evaluacionId: 'e1', periodo: '2026-S1' }],
    }
    // Sin segundo argumento rige la constante real, hoy en `true`.
    expect(pendientesDe(entrada).map(x => x.clave)).toEqual(['solicitud:s1'])
    expect(pendientesDe(entrada, true).map(x => x.clave)).toEqual(['solicitud:s1'])
  })

  it('con la constante apagada lo incluye como antes', () => {
    const r = pendientesDe({
      solicitudes: [], incapacidades: [], contratos: [],
      autoevaluaciones: [{ evaluacionId: 'e1', periodo: '2026-S1' }],
    }, false)
    expect(r.map(x => x.clave)).toEqual(['autoevaluacion:e1'])
  })

  it('una autoevaluación abierta espera a la persona y lo dice', () => {
    const r = pendientesDe({
      solicitudes: [], incapacidades: [], contratos: [],
      autoevaluaciones: [{ evaluacionId: 'e1', periodo: '2026-S1' }],
    }, false)
    expect(r).toEqual([{
      clave: 'autoevaluacion:e1',
      etiqueta: 'Autoevaluación pendiente',
      detalle: 'Período 2026-S1',
      href: '/portales/rrhh/desempeno',
    }])
  })

  it('ninguna de las cuatro claves choca con otra', () => {
    const r = pendientesDe({
      solicitudes: [sol('mismo', 'pendiente')],
      incapacidades: [inc('mismo', 'reportada')],
      contratos: [{ contratoId: 'mismo', enviadoEl: '2026-10-01T12:00:00Z' }],
      autoevaluaciones: [{ evaluacionId: 'mismo', periodo: '2026-S1' }],
    }, false)
    expect(new Set(r.map(x => x.clave)).size).toBe(4)
  })

  it('las claves de contrato tampoco chocan con las otras dos', () => {
    const r = pendientesDe({ solicitudes: [sol('mismo', 'pendiente')], incapacidades: [inc('mismo', 'reportada')], contratos: [{ contratoId: 'mismo', enviadoEl: '2026-10-01T12:00:00Z' }], autoevaluaciones: [] })
    expect(new Set(r.map(x => x.clave)).size).toBe(3)
  })

  it('las claves no chocan entre los dos orígenes', () => {
    // Un id de solicitud y uno de incapacidad podrían coincidir; sin prefijo, React vería dos
    // hijos con la misma key y descartaría uno.
    const r = pendientesDe({ solicitudes: [sol('mismo', 'pendiente')], incapacidades: [inc('mismo', 'reportada')], contratos: [], autoevaluaciones: [] })
    expect(new Set(r.map(x => x.clave)).size).toBe(2)
  })

  it('sin nada pendiente devuelve vacío', () => {
    expect(pendientesDe({ solicitudes: [], incapacidades: [], contratos: [], autoevaluaciones: [] })).toEqual([])
  })
})

describe('pendientesDe — Pulse', () => {
  const vacio = { solicitudes: [], incapacidades: [], contratos: [], autoevaluaciones: [] }

  it('una encuesta Pulse abierta sin responder es un pendiente que lleva a responderla', () => {
    const r = pendientesDe({ ...vacio, pulse: [{ rondaId: 'r1', nombre: 'Clima de octubre', cierra: '2026-10-31' }] })
    expect(r).toEqual([{
      clave: 'pulse:r1',
      etiqueta: 'Tienes una encuesta Pulse abierta',
      detalle: 'Clima de octubre · cierra el 2026-10-31',
      href: '/portales/rrhh/pulse/responder',
    }])
  })

  it('una ronda sin fecha de cierre no dice "cierra el" sin fecha', () => {
    const r = pendientesDe({ ...vacio, pulse: [{ rondaId: 'r1', nombre: 'Clima', cierra: null }] })
    expect(r[0]!.detalle).toBe('Clima')
  })

  it('sin la lista del Pulse el tablero queda como estaba', () => {
    expect(pendientesDe(vacio)).toEqual([])
  })

  it('la clave del Pulse no choca con las otras cuatro', () => {
    const r = pendientesDe({
      solicitudes: [{ id: 'mismo', estado: 'pendiente', tipo: 'vacaciones', desde: '2026-09-14', hasta: '2026-09-18' }],
      incapacidades: [{ id: 'mismo', estado: 'reportada', desde: '2026-08-01', hasta: '2026-08-05' }],
      contratos: [{ contratoId: 'mismo', enviadoEl: '2026-10-01T12:00:00Z' }],
      autoevaluaciones: [{ evaluacionId: 'mismo', periodo: '2026-S1' }],
      pulse: [{ rondaId: 'mismo', nombre: 'Clima', cierra: '2026-10-31' }],
    }, false)
    expect(new Set(r.map(x => x.clave)).size).toBe(5)
  })
})
