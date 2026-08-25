import { describe, it, expect } from 'vitest'
import { aniosIncompletos, contarDiasHabiles, esHabil, expandirDias, resumirFeriados } from './habiles'

/**
 * Calendario de referencia. Agosto de 2026: el 21 es viernes, el 22 sábado, el 23 domingo.
 * Se elige un mes con un fin de semana en medio para que los casos no sean todos triviales.
 */
const SIN_FERIADOS = new Set<string>()
const CON_FERIADOS = new Set(['2026-08-25', '2026-09-15', '2026-01-01', '2026-12-25'])

describe('esHabil', () => {
  it('los días de semana son hábiles', () => {
    expect(esHabil('2026-08-21', SIN_FERIADOS)).toBe(true) // viernes
    expect(esHabil('2026-08-24', SIN_FERIADOS)).toBe(true) // lunes
  })

  it('sábado y domingo no', () => {
    expect(esHabil('2026-08-22', SIN_FERIADOS)).toBe(false)
    expect(esHabil('2026-08-23', SIN_FERIADOS)).toBe(false)
  })

  it('un feriado en día de semana no es hábil', () => {
    expect(esHabil('2026-08-25', CON_FERIADOS)).toBe(false) // martes feriado
  })
})

describe('contarDiasHabiles', () => {
  it('un solo día hábil cuenta 1', () => {
    expect(contarDiasHabiles('2026-08-21', '2026-08-21', SIN_FERIADOS)).toBe(1)
  })

  it('un solo día no hábil cuenta 0', () => {
    expect(contarDiasHabiles('2026-08-22', '2026-08-22', SIN_FERIADOS)).toBe(0)
  })

  /**
   * El caso del demo de Legadmi: "yo solicité 3 días a partir de mañana, jueves, viernes, pero
   * sábado y domingo no son hábiles, entonces me los brinco y agarro lunes también".
   */
  it('un rango que cruza el fin de semana no cuenta sábado ni domingo', () => {
    // jueves 20 a lunes 24 = jueves, viernes, lunes = 3
    expect(contarDiasHabiles('2026-08-20', '2026-08-24', SIN_FERIADOS)).toBe(3)
  })

  it('un fin de semana completo cuenta 0', () => {
    expect(contarDiasHabiles('2026-08-22', '2026-08-23', SIN_FERIADOS)).toBe(0)
  })

  it('descuenta un feriado que cae en día de semana', () => {
    // lunes 24 a miércoles 26, con el martes 25 feriado = 2
    expect(contarDiasHabiles('2026-08-24', '2026-08-26', CON_FERIADOS)).toBe(2)
  })

  /**
   * Un feriado en sábado NO puede descontar dos veces: el sábado ya no era hábil. Es el error
   * clásico de contar exclusiones por separado en vez de evaluar cada día una sola vez.
   */
  it('un feriado en sábado no descuenta dos veces', () => {
    const feriadoEnSabado = new Set(['2026-08-22'])
    expect(contarDiasHabiles('2026-08-21', '2026-08-24', feriadoEnSabado)).toBe(2) // viernes y lunes
    expect(contarDiasHabiles('2026-08-21', '2026-08-24', SIN_FERIADOS)).toBe(2)    // igual
  })

  it('una semana completa de lunes a viernes son 5', () => {
    expect(contarDiasHabiles('2026-08-24', '2026-08-28', SIN_FERIADOS)).toBe(5)
  })

  it('cruza fin de mes sin corrimientos', () => {
    // lunes 31 de agosto a martes 1 de septiembre = 2
    expect(contarDiasHabiles('2026-08-31', '2026-09-01', SIN_FERIADOS)).toBe(2)
  })

  it('cruza fin de año sin corrimientos', () => {
    // jueves 31 de diciembre de 2026 a viernes 1 de enero de 2027, con el 1 feriado = 1
    expect(contarDiasHabiles('2026-12-31', '2027-01-01', new Set(['2027-01-01']))).toBe(1)
  })

  it('cuenta bien en febrero de un año bisiesto', () => {
    // 2028 es bisiesto: lunes 28 y martes 29 de febrero = 2
    expect(contarDiasHabiles('2028-02-28', '2028-02-29', SIN_FERIADOS)).toBe(2)
  })

  it('un rango invertido da 0, no negativo', () => {
    expect(contarDiasHabiles('2026-08-25', '2026-08-20', SIN_FERIADOS)).toBe(0)
  })

  it('un rango largo no se cuelga ni se desvía', () => {
    // todo 2026: 261 días de semana según el calendario
    expect(contarDiasHabiles('2026-01-01', '2026-12-31', SIN_FERIADOS)).toBe(261)
  })
})

describe('expandirDias', () => {
  it('devuelve las fechas hábiles del rango, en orden', () => {
    expect(expandirDias('2026-08-20', '2026-08-24', SIN_FERIADOS))
      .toEqual(['2026-08-20', '2026-08-21', '2026-08-24'])
  })

  it('excluye los feriados', () => {
    expect(expandirDias('2026-08-24', '2026-08-26', CON_FERIADOS))
      .toEqual(['2026-08-24', '2026-08-26'])
  })

  /**
   * La lista y el conteo tienen que coincidir siempre: son la misma verdad. Si no coincidieran,
   * el número que ve el colaborador y las filas que consume la planilla dirían cosas distintas.
   */
  it('su longitud coincide con contarDiasHabiles', () => {
    const casos: [string, string][] = [
      ['2026-08-20', '2026-08-24'],
      ['2026-08-22', '2026-08-23'],
      ['2026-01-01', '2026-01-31'],
      ['2026-12-28', '2027-01-05'],
    ]
    for (const [d, h] of casos) {
      expect(expandirDias(d, h, CON_FERIADOS)).toHaveLength(contarDiasHabiles(d, h, CON_FERIADOS))
    }
  })

  it('un rango sin días hábiles devuelve lista vacía', () => {
    expect(expandirDias('2026-08-22', '2026-08-23', SIN_FERIADOS)).toEqual([])
  })
})

/**
 * Sin esto, una solicitud de un año cuyos feriados no se cargaron contaría MÁS días hábiles de
 * los reales, y nadie se enteraría: el número saldría plausible.
 */
describe('aniosIncompletos', () => {
  it('detecta el año sin feriados cargados', () => {
    expect(aniosIncompletos('2027-01-05', '2027-01-10', new Set([2026]))).toEqual([2027])
  })

  it('no reclama cuando el año está cargado', () => {
    expect(aniosIncompletos('2026-08-20', '2026-08-24', new Set([2026]))).toEqual([])
  })

  it('detecta los dos años de un rango que cruza el fin de año', () => {
    expect(aniosIncompletos('2026-12-28', '2027-01-05', new Set([]))).toEqual([2026, 2027])
  })

  it('reclama solo el año faltante de un rango que cruza', () => {
    expect(aniosIncompletos('2026-12-28', '2027-01-05', new Set([2026]))).toEqual([2027])
  })
})

/**
 * El punto ciego que esto cierra.
 *
 * Los feriados FIJOS se siembran de corrido para varios años; los MÓVILES se cargan año por año,
 * porque dependen de la Pascua y de un decreto. Un año con los fijos y sin los móviles tiene
 * feriados —así que la comprobación vieja, que sólo miraba si el año aparecía, lo daba por bueno—
 * pero le faltan cinco días, y el conteo de hábiles sale de más en silencio. Pasó de verdad: 2028
 * a 2030 estuvieron así hasta que se cargaron.
 *
 * Por eso el conjunto que alimenta a `aniosIncompletos` se arma sólo con los años que tienen al
 * menos un MÓVIL.
 */
describe('resumirFeriados', () => {
  it('un año con sólo feriados fijos NO cuenta como cargado', () => {
    const { aniosConMoviles } = resumirFeriados([
      { fecha: '2031-01-01', tipo: 'fijo' },
      { fecha: '2031-05-01', tipo: 'fijo' },
    ])
    expect(aniosConMoviles.has(2031)).toBe(false)
  })

  it('basta un móvil para dar el año por cargado', () => {
    // No puede ser un conteo: lo normal son 5 móviles, pero un año en que el Viernes Santo cae
    // sobre un feriado fijo tiene 4, y esa fila se conserva como fija.
    const { aniosConMoviles } = resumirFeriados([
      { fecha: '2026-01-01', tipo: 'fijo' },
      { fecha: '2026-04-02', tipo: 'movil' },
    ])
    expect(aniosConMoviles.has(2026)).toBe(true)
  })

  it('las fechas salen todas, fijas y móviles: para el conteo valen igual', () => {
    const { fechas } = resumirFeriados([
      { fecha: '2026-01-01', tipo: 'fijo' },
      { fecha: '2026-04-02', tipo: 'movil' },
    ])
    expect([...fechas].sort()).toEqual(['2026-01-01', '2026-04-02'])
  })

  it('separa los años: uno completo no cubre al de al lado', () => {
    const { aniosConMoviles } = resumirFeriados([
      { fecha: '2026-04-02', tipo: 'movil' },
      { fecha: '2027-01-01', tipo: 'fijo' },
    ])
    expect([...aniosConMoviles]).toEqual([2026])
  })

  it('sin filas no hay ningún año cargado', () => {
    const { fechas, aniosConMoviles } = resumirFeriados([])
    expect(fechas.size).toBe(0)
    expect(aniosConMoviles.size).toBe(0)
  })
})
