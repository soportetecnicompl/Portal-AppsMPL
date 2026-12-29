import { describe, it, expect } from 'vitest'
import {
  PERIODOS_ACUMULABLES, agruparTomas, calcularSaldo, periodosDe, periodosVigentes, proximoVencimiento,
} from './saldo'

const HOY = '2026-08-21'

describe('periodosDe', () => {
  it('antes del primer año no hay ningún período', () => {
    expect(periodosDe('2026-01-01', HOY)).toEqual([])
  })

  it('al cumplir el primer año aparece el período 1 con 10 días', () => {
    const p = periodosDe('2025-08-21', HOY)
    expect(p).toHaveLength(1)
    expect(p[0]).toMatchObject({ numero: 1, dias_derecho: 10, desde: '2025-08-21' })
  })

  it('el día ANTES del aniversario todavía no genera el período', () => {
    expect(periodosDe('2025-08-22', HOY)).toEqual([])
  })

  /** La escala del artículo 346 aplicada período por período. */
  it('seis años dan seis períodos con la escala completa', () => {
    const p = periodosDe('2020-08-21', HOY)
    expect(p.map(x => x.numero)).toEqual([1, 2, 3, 4, 5, 6])
    expect(p.map(x => x.dias_derecho)).toEqual([10, 12, 15, 20, 20, 20])
  })

  it('cada período va de aniversario a aniversario', () => {
    const p = periodosDe('2020-08-21', HOY)
    expect(p[0]).toMatchObject({ desde: '2020-08-21', hasta: '2021-08-20' })
    expect(p[1]).toMatchObject({ desde: '2021-08-21', hasta: '2022-08-20' })
  })

  it('sin fecha de ingreso no inventa períodos', () => {
    expect(periodosDe(null, HOY)).toEqual([])
  })
})

/**
 * Una toma de un día. Casi todos los casos de acá solo necesitan la fecha y los días, y escribir
 * el objeto entero en cada uno escondería lo que cada test está mirando.
 */
function toma(fecha: string, dias: number, periodo: number | null = null) {
  return { fecha, dias, periodo }
}

describe('calcularSaldo', () => {
  const seisAnios = periodosDe('2020-08-21', HOY)
  const vivos = seisAnios.slice(-PERIODOS_ACUMULABLES)
  const derechoVivo = vivos.reduce((n, p) => n + p.dias_derecho, 0)

  it('sin ausencias, todo lo no vencido está disponible', () => {
    const s = calcularSaldo({ periodos: seisAnios, tomas: [] })
    expect(s.disponible).toBe(derechoVivo)
    expect(s.tomado).toBe(0)
  })

  it('lo que excede los períodos acumulables se marca vencido, no desaparece', () => {
    const s = calcularSaldo({ periodos: seisAnios, tomas: [] })
    const total = seisAnios.reduce((n, p) => n + p.dias_derecho, 0)
    expect(s.vencido).toBe(total - s.disponible)
    // El invariante: nada se pierde sin quedar contabilizado.
    expect(s.disponible + s.tomado + s.vencido).toBe(total)
  })

  it('descuenta los días tomados del período al que se imputaron', () => {
    const s = calcularSaldo({ periodos: seisAnios, tomas: [toma('2026-08-25', 5, 6)] })
    const p6 = s.detalle.find(d => d.numero === 6)!
    expect(p6.tomado).toBe(5)
    expect(p6.disponible).toBe(p6.derecho - 5)
    expect(s.tomado).toBe(5)
  })

  /**
   * Los días sin período imputado se consumen del más VIEJO que estuviera abierto ese día. Es lo
   * favorable al colaborador: gasta primero lo que está por vencerse. La alternativa —consumir del
   * más nuevo— haría que se le venzan días teniendo saldo, que es el peor resultado posible.
   */
  it('los días sin imputar consumen primero el período abierto más viejo', () => {
    const s = calcularSaldo({ periodos: seisAnios, tomas: [toma('2026-08-25', 3)] })
    const abiertos = s.detalle.filter(d => !d.vencido_total)
    expect(abiertos[0]!.tomado).toBe(3)
    expect(abiertos[1]!.tomado).toBe(0)
  })

  it('un consumo sin imputar que excede un período se derrama al siguiente', () => {
    const primero = vivos[0]!.dias_derecho
    const s = calcularSaldo({ periodos: seisAnios, tomas: [toma('2026-08-25', primero + 4)] })
    const d = s.detalle.filter(x => !x.vencido_total)
    expect(d[0]!.tomado).toBe(primero)
    expect(d[1]!.tomado).toBe(4)
  })

  it('no deja disponible negativo aunque se hayan tomado más días que el derecho', () => {
    const s = calcularSaldo({ periodos: seisAnios, tomas: [toma('2026-08-25', 9999)] })
    expect(s.disponible).toBe(0)
    expect(s.detalle.every(d => d.disponible >= 0)).toBe(true)
    // El exceso se reporta en vez de esconderse: es un dato que RRHH tiene que ver.
    expect(s.excedido).toBeGreaterThan(0)
  })

  it('los días iniciales del Excel suman al derecho del período', () => {
    const uno = periodosDe('2025-08-21', HOY)
    const conCarga = uno.map(p => ({ ...p, dias_iniciales: 4 }))
    const s = calcularSaldo({ periodos: conCarga, tomas: [] })
    expect(s.disponible).toBe(10 + 4)
  })

  it('alguien sin períodos tiene saldo cero, no error', () => {
    const s = calcularSaldo({ periodos: [], tomas: [] })
    expect(s).toMatchObject({ disponible: 0, tomado: 0, vencido: 0, excedido: 0 })
    expect(s.detalle).toEqual([])
    expect(s.movimientos).toEqual([])
  })

  /**
   * ── La regresión que motivó reproducir la historia en orden ──
   *
   * El motor anterior repartía lo no imputado entre los períodos vivos AL DÍA DE HOY. Con eso,
   * unas vacaciones tomadas en 2021 —cuando el único período abierto era el 1— se le cobraban al
   * período 5, y la persona perdía hoy diez días que ya había pagado con un período que de todas
   * formas se le iba a vencer.
   */
  it('una toma vieja se cobra del período que estaba abierto ese día, no del más viejo de hoy', () => {
    // El período 1 abrió el 2021-08-21 y da 10 días; en septiembre de 2021 era el único abierto.
    const s = calcularSaldo({ periodos: seisAnios, tomas: [toma('2021-09-01', 10)] })

    expect(s.detalle.find(d => d.numero === 1)!.tomado).toBe(10)
    expect(s.detalle.find(d => d.numero === 5)!.tomado).toBe(0)
    // Y por eso el disponible de hoy NO baja: lo que se gastó era de un período ya vencido.
    expect(s.disponible).toBe(derechoVivo)
    // Esos 10 días salieron del período 1, así que no se cuentan además como vencidos.
    expect(s.vencido).toBe(
      seisAnios.reduce((n, p) => n + p.dias_derecho, 0) - derechoVivo - 10,
    )
  })

  /**
   * Un adelanto: días tomados antes de que exista un período que los respalde. No queda como un
   * error permanente — la primera apertura lo salda, que es lo que pasa en la realidad.
   */
  it('un adelanto tomado antes del aniversario lo salda la apertura siguiente', () => {
    const uno = periodosDe('2025-08-21', HOY)   // abre el 2026-08-21 con 10 días
    const s = calcularSaldo({ periodos: uno, tomas: [toma('2026-01-15', 4)] })

    expect(s.excedido).toBe(0)
    expect(s.disponible).toBe(6)
    expect(s.tomado).toBe(4)
    expect(s.detalle[0]!.tomado).toBe(4)
  })
})

/**
 * ── El ajuste de la carga inicial ──
 *
 * `dias_iniciales` puede ser NEGATIVO, y `cargarSaldoInicial` documenta que es el caso más común:
 * el Excel dice menos días que el artículo 346 porque la persona tomó vacaciones antes de que
 * existiera el sistema. No es un derecho más chico, son días usados — y por eso se cobran igual
 * que una toma.
 */
describe('el ajuste de la carga inicial', () => {
  const conAjuste = (ajuste: number, ingreso = '2025-08-21') =>
    periodosDe(ingreso, HOY).map((p, i, todos) => ({
      ...p, dias_iniciales: i === todos.length - 1 ? ajuste : 0,
    }))

  it('un ajuste positivo suma al derecho del período', () => {
    const s = calcularSaldo({ periodos: conAjuste(4), tomas: [] })
    expect(s.detalle[0]).toMatchObject({ derecho: 14, tomado: 0, disponible: 14 })
    expect(s.disponible).toBe(14)
  })

  it('un ajuste negativo se cuenta como días usados, no como un derecho más chico', () => {
    const s = calcularSaldo({ periodos: conAjuste(-4), tomas: [] })
    // "Te correspondían 10 y usaste 4", que es lo que de verdad pasó — no "te correspondían 6".
    expect(s.detalle[0]).toMatchObject({ derecho: 10, tomado: 4, disponible: 6 })
    expect(s.disponible).toBe(6)
    expect(s.tomado).toBe(4)
    expect(s.excedido).toBe(0)
  })

  it('un ajuste negativo mayor que el período deja el resto como tomado de más', () => {
    const s = calcularSaldo({ periodos: conAjuste(-15), tomas: [] })
    expect(s.detalle[0]).toMatchObject({ derecho: 10, tomado: 10, disponible: 0 })
    expect(s.disponible).toBe(0)
    expect(s.excedido).toBe(5)
  })

  /**
   * El ajuste se registra en el ÚLTIMO período por conveniencia de la carga, pero representa días
   * tomados antes del sistema. Se cobran del período abierto más viejo, igual que cualquier otra
   * toma: es lo favorable al colaborador, porque gasta primero lo que está por vencerse.
   */
  it('un ajuste negativo se derrama a los períodos abiertos más viejos', () => {
    const dos = conAjuste(-15, '2024-08-21')   // períodos 1 (10 días) y 2 (12 días)
    const s = calcularSaldo({ periodos: dos, tomas: [] })

    expect(s.detalle.find(d => d.numero === 1)).toMatchObject({ tomado: 10, disponible: 0 })
    expect(s.detalle.find(d => d.numero === 2)).toMatchObject({ tomado: 5, disponible: 7 })
    expect(s.disponible).toBe(7)
  })

  it('aparece en el libro como su propio renglón, separado del devengo', () => {
    const s = calcularSaldo({ periodos: conAjuste(-4), tomas: [] })
    expect(s.movimientos.map(m => [m.tipo, m.dias, m.saldo]))
      .toEqual([['apertura', 10, 10], ['carga_inicial', -4, 6]])
  })
})

/**
 * ── Los invariantes ──
 *
 * La pantalla muestra la tarjeta con el disponible Y la tabla período por período. Si los dos
 * números salieran de cálculos distintos, un día discreparían y nadie sabría cuál vale. Estos
 * tests son lo que ata las tres vistas —tarjetas, tabla y libro— al mismo recorrido.
 */
describe('los invariantes del saldo', () => {
  const seisAnios = periodosDe('2020-08-21', HOY)
  const conAjuste = seisAnios.map((p, i, t) => ({ ...p, dias_iniciales: i === t.length - 1 ? -7 : 0 }))

  const casos: { nombre: string; periodos: typeof seisAnios; tomas: ReturnType<typeof toma>[] }[] = [
    { nombre: 'sin nada', periodos: seisAnios, tomas: [] },
    { nombre: 'una toma reciente', periodos: seisAnios, tomas: [toma('2026-08-25', 3)] },
    { nombre: 'una toma vieja', periodos: seisAnios, tomas: [toma('2021-09-01', 10)] },
    { nombre: 'tomas repartidas', periodos: seisAnios, tomas: [toma('2021-09-01', 4), toma('2024-02-02', 6), toma('2026-08-25', 5)] },
    { nombre: 'más días de los que hay', periodos: seisAnios, tomas: [toma('2026-08-25', 9999)] },
    { nombre: 'un adelanto', periodos: periodosDe('2025-08-21', HOY), tomas: [toma('2026-01-15', 4)] },
    { nombre: 'con ajuste negativo', periodos: conAjuste, tomas: [toma('2026-08-25', 2)] },
    { nombre: 'una toma imputada', periodos: seisAnios, tomas: [toma('2026-08-25', 5, 6)] },
  ]

  for (const c of casos) {
    it(`la tarjeta y la tabla dicen lo mismo — ${c.nombre}`, () => {
      const s = calcularSaldo(c)
      expect(s.detalle.reduce((n, d) => n + d.disponible, 0)).toBe(s.disponible)
    })

    it(`cada día usado quedó imputado o reportado como exceso — ${c.nombre}`, () => {
      const s = calcularSaldo(c)
      expect(s.detalle.reduce((n, d) => n + d.tomado, 0) + s.excedido).toBe(s.tomado)
    })

    it(`ningún período muestra un disponible que no cuadre — ${c.nombre}`, () => {
      const s = calcularSaldo(c)
      for (const d of s.detalle.filter(x => !x.vencido_total)) {
        expect(d.disponible).toBe(d.derecho - d.tomado)
      }
      expect(s.detalle.every(d => d.disponible >= 0)).toBe(true)
    })

    it(`el último renglón del libro es el disponible — ${c.nombre}`, () => {
      const s = calcularSaldo(c)
      const suma = s.movimientos.reduce((n, m) => n + m.dias, 0)
      expect(suma).toBe(s.disponible - s.excedido)
    })
  }
})

/**
 * ── El libro mayor ──
 *
 * No se guarda en ninguna tabla: sale de los mismos períodos y ausencias de los que sale el saldo.
 * Y `disponible` ES el último renglón, no un segundo cálculo — que es lo que garantiza que la
 * cifra de arriba de la pantalla y el detalle de abajo no puedan discrepar nunca.
 */
describe('los movimientos del saldo', () => {
  const seisAnios = periodosDe('2020-08-21', HOY)

  it('cada período abre con un movimiento por su derecho, el día del aniversario', () => {
    const s = calcularSaldo({ periodos: seisAnios, tomas: [] })
    const aperturas = s.movimientos.filter(m => m.tipo === 'apertura')

    expect(aperturas).toHaveLength(seisAnios.length)
    expect(aperturas[0]!.fecha).toBe('2021-08-21')   // el período 1 cierra el 2021-08-20
    expect(aperturas[0]!.dias).toBe(seisAnios[0]!.dias_derecho)
    expect(aperturas[0]!.periodo).toBe(1)
    expect(aperturas[0]!.rango).toEqual({ desde: '2020-08-21', hasta: '2021-08-20' })
  })

  it('el vencimiento es un movimiento con fecha, no una resta silenciosa', () => {
    const s = calcularSaldo({ periodos: seisAnios, tomas: [] })
    const v = s.movimientos.filter(m => m.tipo === 'vencimiento')

    // Vencen los cuatro primeros: PERIODOS_ACUMULABLES quedan vivos.
    expect(v.map(m => m.periodo)).toEqual([1, 2, 3, 4])
    // El período 1 se cae el día en que ABRE el 3: el 3 cubre 2022-08-21 a 2023-08-20, así que
    // abre el 2023-08-21.
    expect(v[0]!.fecha).toBe('2023-08-21')
    expect(v[0]!.dias).toBe(-seisAnios[0]!.dias_derecho)
  })

  it('el saldo corriente del último movimiento es el disponible', () => {
    const s = calcularSaldo({ periodos: seisAnios, tomas: [toma('2026-08-25', 3)] })
    expect(s.movimientos[s.movimientos.length - 1]!.saldo).toBe(s.disponible)
  })

  it('van en orden cronológico', () => {
    const s = calcularSaldo({
      periodos: seisAnios,
      tomas: [toma('2026-08-25', 2), toma('2021-09-01', 3), toma('2024-01-10', 1)],
    })
    const fechas = s.movimientos.map(m => m.fecha)
    expect([...fechas].sort()).toEqual(fechas)
  })

  /** Un renglón que dice "se vencieron 0 días" es ruido que enseña a no leer el libro. */
  it('no hay movimientos de cero días', () => {
    const s = calcularSaldo({ periodos: seisAnios, tomas: [toma('2021-09-01', 10)] })
    // El período 1 quedó en cero antes de vencerse, así que su vencimiento no aparece.
    expect(s.movimientos.some(m => m.dias === 0)).toBe(false)
    expect(s.movimientos.filter(m => m.tipo === 'vencimiento').map(m => m.periodo)).toEqual([2, 3, 4])
  })

  it('la toma trae su rango y el motivo que escribió quien la pidió', () => {
    const s = calcularSaldo({
      periodos: seisAnios,
      tomas: [{ fecha: '2026-08-25', hasta: '2026-08-28', dias: 4, periodo: null, motivo: 'Viaje familiar' }],
    })
    const m = s.movimientos.find(x => x.tipo === 'toma')!
    expect(m).toMatchObject({ fecha: '2026-08-25', hasta: '2026-08-28', dias: -4, motivo: 'Viaje familiar' })
  })

  /**
   * El saldo declarado en la carga inicial va en su PROPIO renglón. Sumarlo al devengo daría un
   * número correcto y una explicación falsa: diría que el artículo 346 otorgó días que en realidad
   * declaró RRHH desde el Excel, que es justo la distinción que la conciliación existe para no
   * perder.
   */
  it('la carga inicial es un movimiento aparte del devengo', () => {
    const uno = periodosDe('2025-08-21', HOY).map(p => ({ ...p, dias_iniciales: 4 }))
    const s = calcularSaldo({ periodos: uno, tomas: [] })

    expect(s.movimientos.map(m => [m.tipo, m.dias])).toEqual([['apertura', 10], ['carga_inicial', 4]])
    expect(s.movimientos.map(m => m.saldo)).toEqual([10, 14])
  })

  it('un adelanto deja el saldo corriente en negativo hasta que la apertura lo salda', () => {
    const uno = periodosDe('2025-08-21', HOY)
    const s = calcularSaldo({ periodos: uno, tomas: [toma('2026-01-15', 4)] })

    expect(s.movimientos.map(m => [m.tipo, m.saldo])).toEqual([['toma', -4], ['apertura', 6]])
  })
})

describe('agruparTomas', () => {
  it('junta los días de una misma solicitud en un solo renglón', () => {
    const t = agruparTomas([
      { fecha: '2026-02-19', periodo: null, solicitud_id: 's1', motivo: 'Viaje' },
      { fecha: '2026-02-20', periodo: null, solicitud_id: 's1', motivo: 'Viaje' },
      { fecha: '2026-02-23', periodo: null, solicitud_id: 's1', motivo: 'Viaje' },
    ])
    // El fin de semana del medio no parte la ausencia: la solicitud dice que fue una sola.
    expect(t).toEqual([
      { fecha: '2026-02-19', hasta: '2026-02-23', dias: 3, periodo: null, motivo: 'Viaje' },
    ])
  })

  it('los días registrados sin solicitud quedan uno por renglón', () => {
    const t = agruparTomas([
      { fecha: '2026-02-19', periodo: null, solicitud_id: null },
      { fecha: '2026-02-20', periodo: null, solicitud_id: null },
    ])
    expect(t).toHaveLength(2)
    expect(t.every(x => x.dias === 1)).toBe(true)
  })

  /**
   * Las filas llegan en el orden que decida PostgREST, no en el de la ausencia. La toma tiene que
   * quedar fechada en el PRIMER día igual: es la fecha con la que entra al libro mayor, y una toma
   * fechada en su último día se leería después de movimientos que en realidad ocurrieron antes.
   */
  it('la punta inicial es el primer día aunque las filas lleguen al revés', () => {
    const t = agruparTomas([
      { fecha: '2026-02-23', periodo: null, solicitud_id: 's1' },
      { fecha: '2026-02-19', periodo: null, solicitud_id: 's1' },
      { fecha: '2026-02-20', periodo: null, solicitud_id: 's1' },
    ])
    expect(t).toEqual([{ fecha: '2026-02-19', hasta: '2026-02-23', dias: 3, periodo: null }])
  })

  it('dos solicitudes distintas no se mezclan', () => {
    const t = agruparTomas([
      { fecha: '2026-02-19', periodo: null, solicitud_id: 's1' },
      { fecha: '2026-05-04', periodo: null, solicitud_id: 's2' },
      { fecha: '2026-02-20', periodo: null, solicitud_id: 's1' },
    ])
    expect(t.map(x => [x.fecha, x.dias])).toEqual([['2026-02-19', 2], ['2026-05-04', 1]])
  })

  it('devuelve las tomas en orden de fecha aunque las filas lleguen desordenadas', () => {
    const t = agruparTomas([
      { fecha: '2026-05-04', periodo: null, solicitud_id: null },
      { fecha: '2026-02-19', periodo: null, solicitud_id: 's1' },
      { fecha: '2026-03-10', periodo: null, solicitud_id: null },
    ])
    expect(t.map(x => x.fecha)).toEqual(['2026-02-19', '2026-03-10', '2026-05-04'])
  })

  it('no pierde ningún día: la suma de las tomas es la cantidad de filas', () => {
    const filas = [
      { fecha: '2026-02-19', periodo: null, solicitud_id: 's1' },
      { fecha: '2026-02-20', periodo: null, solicitud_id: 's1' },
      { fecha: '2026-03-10', periodo: null, solicitud_id: null },
      { fecha: '2026-05-04', periodo: 3, solicitud_id: 's2' },
    ]
    expect(agruparTomas(filas).reduce((n, t) => n + t.dias, 0)).toBe(filas.length)
  })

  it('conserva el período imputado de la fila', () => {
    const t = agruparTomas([{ fecha: '2026-05-04', periodo: 3, solicitud_id: 's2' }])
    expect(t[0]!.periodo).toBe(3)
  })
})

describe('proximoVencimiento', () => {
  /** Un ingreso el 15 de marzo de 2023: al 2026-06-01 tiene tres períodos cumplidos. */
  const tres = periodosDe('2023-03-15', '2026-06-01')

  it('con un solo período no hay nada por vencerse', () => {
    const saldo = calcularSaldo({ periodos: periodosDe('2025-03-15', '2026-06-01'), tomas: [] })
    expect(saldo.detalle).toHaveLength(1)
    expect(proximoVencimiento(saldo)).toBeNull()
  })

  /**
   * Con dos períodos vivos, el más viejo se cae al abrirse el siguiente — y el siguiente se abre
   * el día después de que cierra el último. La fecha se deriva de eso, no se inventa.
   */
  it('avisa del período más viejo y de la fecha en que se cae', () => {
    const saldo = calcularSaldo({ periodos: tres, tomas: [] })
    const v = proximoVencimiento(saldo)
    expect(v).not.toBeNull()
    // Los vivos son el 2 y el 3 (PERIODOS_ACUMULABLES = 2), así que el que se cae es el 2.
    expect(v!.numero).toBe(2)
    expect(v!.dias).toBe(saldo.detalle.find(d => d.numero === 2)!.disponible)
    // El período 2 se abrió el 2025-03-15 y se cae cuando abre el 4, dos aniversarios después: el
    // 2027-03-15. (Antes salía el 2026-03-15, una fecha que ya había pasado, y por eso los avisos de
    // 60, 30 y 15 días nunca se disparaban.)
    expect(v!.fecha).toBe('2027-03-15')
  })

  it('la fecha de vencimiento siempre queda en el futuro', () => {
    for (const hoy of ['2026-06-01', '2026-03-14', '2026-03-15', '2026-12-31']) {
      const v = proximoVencimiento(calcularSaldo({ periodos: periodosDe('2023-03-15', hoy), tomas: [] }))
      if (v) expect(v.fecha > hoy, `hoy ${hoy}, vence ${v.fecha}`).toBe(true)
    }
  })

  /** Sin días disponibles no hay nada que perder: avisar enseñaría a ignorar el aviso. */
  it('no avisa si el período más viejo ya está consumido', () => {
    const saldo = calcularSaldo({ periodos: tres, tomas: [] })
    const delMasViejo = saldo.detalle.find(d => d.numero === 2)!.derecho
    const consumido = calcularSaldo({
      periodos: tres,
      // Después de que abrió el período 3, así que los dos vivos están abiertos y el FIFO empieza
      // por el 2.
      tomas: [toma('2026-04-01', delMasViejo)],
    })
    expect(consumido.detalle.find(d => d.numero === 2)!.disponible).toBe(0)
    expect(proximoVencimiento(consumido)).toBeNull()
  })

  it('sin períodos no hay vencimiento', () => {
    expect(proximoVencimiento(calcularSaldo({ periodos: [], tomas: [] }))).toBeNull()
  })

  /**
   * La fecha del aviso es SIEMPRE el próximo aniversario de ingreso (el día en que se abre el período
   * que releva al más viejo de los vivos), sin importar cuántos períodos vencidos haya atrás. Un
   * vencido no mueve el próximo aniversario.
   */
  it('los períodos ya vencidos no corren la fecha', () => {
    const cinco = periodosDe('2021-03-15', '2026-06-01')
    const saldo = calcularSaldo({ periodos: cinco, tomas: [] })
    expect(saldo.detalle.filter(d => d.vencido_total).length).toBe(cinco.length - PERIODOS_ACUMULABLES)
    expect(proximoVencimiento(saldo)!.fecha).toBe('2027-03-15')
  })
})

describe('periodosVigentes', () => {
  const cargado = (numero: number, dias_iniciales = 0) => {
    const p = periodosDe('2023-03-15', '2026-06-01').find(x => x.numero === numero)!
    return { ...p, dias_iniciales }
  }

  it('sin períodos guardados, todos los derivados', () => {
    expect(periodosVigentes([], '2023-03-15', '2026-06-01')).toEqual(periodosDe('2023-03-15', '2026-06-01'))
  })

  it('con períodos guardados, lo guardado manda y se agregan los que vinieron después', () => {
    // RRHH cargó los períodos 1 y 2 (con 4 días de ajuste en el 2) cuando era 2025-06-01.
    const guardados = [cargado(1), cargado(2, 4)]
    const r = periodosVigentes(guardados, '2023-03-15', '2026-06-01')
    expect(r.map(p => p.numero)).toEqual([1, 2, 3])
    // Lo guardado no se toca: el ajuste sigue donde RRHH lo puso.
    expect(r.find(p => p.numero === 2)!.dias_iniciales).toBe(4)
  })

  it('con todo guardado no inventa períodos', () => {
    const guardados = [cargado(1), cargado(2), cargado(3)]
    expect(periodosVigentes(guardados, '2023-03-15', '2026-06-01')).toHaveLength(3)
  })

  it('el saldo de quien tiene períodos cargados crece al cumplir un nuevo año', () => {
    const guardados = [cargado(1), cargado(2)]
    const antes = calcularSaldo({ periodos: periodosVigentes(guardados, '2023-03-15', '2026-03-14'), tomas: [] })
    const despues = calcularSaldo({ periodos: periodosVigentes(guardados, '2023-03-15', '2026-03-15'), tomas: [] })
    expect(despues.detalle).toHaveLength(antes.detalle.length + 1)
  })
})

describe('calcularSaldo: días por compensación', () => {
  const credito = (fecha: string, dias: number) => ({ fecha, dias, motivo: 'inventario' })
  const unAnio = periodosDe('2025-08-21', HOY) // un período de 10, abierto el 2026-08-21

  it('quien no cumple un año los tiene igual, y los puede gastar', () => {
    const s = calcularSaldo({ periodos: [], tomas: [toma('2026-05-04', 1)], creditos: [credito('2026-04-01', 2.5)] })
    expect(s).toMatchObject({ disponible: 1.5, tomado: 1, excedido: 0, detalle: [] })
    expect(s.creditos).toEqual({ otorgado: 2.5, tomado: 1, disponible: 1.5 })
    expect(s.movimientos.map(m => [m.tipo, m.saldo])).toEqual([['credito', 2.5], ['toma', 1.5]])
    expect(s.movimientos[0]!.motivo).toBe('inventario')
  })

  it('se gastan después de los días del período', () => {
    const base = { periodos: unAnio, creditos: [credito('2026-08-21', 2)] }
    expect(calcularSaldo({ ...base, tomas: [toma('2026-08-24', 10)] }).creditos.disponible).toBe(2)
    const s = calcularSaldo({ ...base, tomas: [toma('2026-08-24', 11)] })
    expect(s.creditos).toEqual({ otorgado: 2, tomado: 1, disponible: 1 })
    expect(s).toMatchObject({ disponible: 1, excedido: 0 })
  })

  it('un período que vence no se los lleva', () => {
    const periodos = periodosDe('2020-08-21', HOY)
    const sin = calcularSaldo({ periodos, tomas: [] })
    const con = calcularSaldo({ periodos, tomas: [], creditos: [credito('2020-10-01', 3)] })
    expect(sin.vencido).toBeGreaterThan(0)
    expect(con.vencido).toBe(sin.vencido)
    expect(con.disponible).toBe(sin.disponible + 3)
    expect(proximoVencimiento(con)).toEqual(proximoVencimiento(sin))
  })

  it('primero saldan lo que ya se tomó de más', () => {
    const s = calcularSaldo({ periodos: [], tomas: [toma('2026-03-02', 2)], creditos: [credito('2026-04-01', 3)] })
    expect(s).toMatchObject({ disponible: 1, excedido: 0 })
    expect(s.creditos).toEqual({ otorgado: 3, tomado: 2, disponible: 1 })
  })

  it('el disponible es la suma de los períodos y los créditos, y el último saldo del libro mayor', () => {
    const s = calcularSaldo({ periodos: unAnio, tomas: [toma('2026-08-24', 4)], creditos: [credito('2026-01-05', 0.5)] })
    expect(s.detalle.reduce((n, d) => n + d.disponible, 0) + s.creditos.disponible).toBe(s.disponible)
    expect(s.movimientos.at(-1)!.saldo).toBe(s.disponible)
  })
})
