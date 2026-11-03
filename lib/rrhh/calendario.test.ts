import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  agruparEnTramos, agruparPorFecha, construirMes, desplazarMes, diasDelRango, mesDe, mesValido,
  nombreMes, rangoDelMes, rangoVisible, resumenPorGrupo, resumirSolapamiento, velarAjenas,
  type AusenciaCalendario,
} from './calendario'
import {
  TIPO_AUSENCIA_VELADA, TIPOS_AUSENCIA, TIPOS_AUSENCIA_VELADOS,
} from './estados-solicitud'

/**
 * Calendario de referencia (verificado contra `getUTCDay`, no de memoria):
 *   septiembre de 2026 arranca martes y termina miércoles → rejilla de 5 semanas
 *   noviembre de 2026  arranca domingo y termina lunes    → rejilla de 6 semanas
 *   febrero de 2026 tiene 28 días; febrero de 2024, 29
 */
const SIN_FERIADOS = new Set<string>()

function ausencia(
  employee_id: string,
  fecha: string,
  extra: Partial<AusenciaCalendario> = {},
): AusenciaCalendario {
  return {
    employee_id,
    fecha,
    tipo: 'vacaciones',
    colaborador: employee_id.toUpperCase(),
    sede: 'TGU',
    departamento: 'Operaciones',
    departamentoId: 'dep-op',
    ...extra,
  }
}

describe('mesValido', () => {
  it('acepta un YYYY-MM real', () => {
    expect(mesValido('2026-09')).toBe(true)
    expect(mesValido('2026-01')).toBe(true)
    expect(mesValido('2026-12')).toBe(true)
  })

  /** El mes llega de la URL: un mes 13 produciría un Date inválido y una rejilla vacía sin causa. */
  it('rechaza lo que no lo es', () => {
    for (const m of ['2026-13', '2026-00', '2026-1', '2026-09-01', 'septiembre', '', '26-09']) {
      expect(mesValido(m)).toBe(false)
    }
  })
})

describe('mesDe / desplazarMes / nombreMes', () => {
  it('el mes de una fecha son sus primeros siete caracteres', () => {
    expect(mesDe('2026-09-15')).toBe('2026-09')
  })

  it('desplazar cruza el año en los dos sentidos', () => {
    expect(desplazarMes('2026-12', 1)).toBe('2027-01')
    expect(desplazarMes('2026-01', -1)).toBe('2025-12')
    expect(desplazarMes('2026-09', 0)).toBe('2026-09')
  })

  it('desplazar más de doce meses no se desalinea', () => {
    expect(desplazarMes('2026-09', 12)).toBe('2027-09')
    expect(desplazarMes('2026-09', -14)).toBe('2025-07')
    expect(desplazarMes('2026-03', -26)).toBe('2024-01')
  })

  /**
   * Ida y vuelta: desplazar n y volver -n devuelve el mismo mes. Es lo que rompería una
   * implementación que sumara 30 días en vez de contar meses.
   */
  it('desplazar y volver es la identidad', () => {
    for (let n = -18; n <= 18; n++) {
      expect(desplazarMes(desplazarMes('2026-06', n), -n)).toBe('2026-06')
    }
  })

  it('el nombre del mes no depende del locale del runtime', () => {
    expect(nombreMes('2026-09')).toBe('septiembre de 2026')
    expect(nombreMes('2026-01')).toBe('enero de 2026')
    expect(nombreMes('2026-12')).toBe('diciembre de 2026')
  })
})

describe('rangoDelMes', () => {
  it('cierra en el último día real del mes', () => {
    expect(rangoDelMes('2026-09')).toEqual({ desde: '2026-09-01', hasta: '2026-09-30' })
    expect(rangoDelMes('2026-08')).toEqual({ desde: '2026-08-01', hasta: '2026-08-31' })
    expect(rangoDelMes('2026-12')).toEqual({ desde: '2026-12-01', hasta: '2026-12-31' })
  })

  it('febrero cuenta 28 o 29 según el año', () => {
    expect(rangoDelMes('2026-02').hasta).toBe('2026-02-28')
    expect(rangoDelMes('2024-02').hasta).toBe('2024-02-29')
  })
})

describe('rangoVisible', () => {
  it('arranca en lunes y cierra en domingo', () => {
    expect(rangoVisible('2026-09')).toEqual({ desde: '2026-08-31', hasta: '2026-10-04' })
  })

  it('un mes que ya arranca en lunes no se desplaza hacia atrás', () => {
    // 2026-06-01 es lunes.
    expect(rangoVisible('2026-06').desde).toBe('2026-06-01')
  })

  /**
   * El rango visible es MÁS ANCHO que el mes, y de eso depende que la última semana de agosto no
   * aparezca vacía al mirar septiembre. Si alguien lo achicara al mes, esto falla.
   */
  it('contiene al mes completo', () => {
    for (const mes of ['2026-01', '2026-02', '2026-09', '2026-11', '2027-03']) {
      const m = rangoDelMes(mes)
      const v = rangoVisible(mes)
      expect(v.desde <= m.desde).toBe(true)
      expect(v.hasta >= m.hasta).toBe(true)
    }
  })
})

describe('diasDelRango', () => {
  it('incluye los dos extremos', () => {
    expect(diasDelRango('2026-09-01', '2026-09-03')).toEqual(['2026-09-01', '2026-09-02', '2026-09-03'])
  })

  it('un solo día es una lista de uno', () => {
    expect(diasDelRango('2026-09-01', '2026-09-01')).toEqual(['2026-09-01'])
  })

  it('un rango invertido es vacío, no negativo', () => {
    expect(diasDelRango('2026-09-10', '2026-09-01')).toEqual([])
  })

  it('cruza el fin de mes y el año', () => {
    expect(diasDelRango('2026-12-31', '2027-01-01')).toEqual(['2026-12-31', '2027-01-01'])
    expect(diasDelRango('2026-02-27', '2026-03-01')).toHaveLength(3)
  })
})

describe('construirMes', () => {
  const hoy = '2026-09-15'

  it('devuelve semanas completas de siete días', () => {
    const semanas = construirMes('2026-09', [], { feriados: SIN_FERIADOS, hoy })
    expect(semanas).toHaveLength(5)
    for (const s of semanas) expect(s).toHaveLength(7)
  })

  it('un mes que arranca domingo y termina lunes ocupa seis semanas', () => {
    const semanas = construirMes('2026-11', [], { feriados: SIN_FERIADOS, hoy })
    expect(semanas).toHaveLength(6)
    for (const s of semanas) expect(s).toHaveLength(7)
  })

  it('marca los días de relleno como ajenos al mes', () => {
    const semanas = construirMes('2026-09', [], { feriados: SIN_FERIADOS, hoy })
    const primera = semanas[0]!
    expect(primera[0]!.fecha).toBe('2026-08-31')
    expect(primera[0]!.delMes).toBe(false)
    expect(primera[1]!.fecha).toBe('2026-09-01')
    expect(primera[1]!.delMes).toBe(true)
    expect(primera[1]!.dia).toBe(1)
  })

  it('los días del mes son exactamente los del mes', () => {
    const delMes = construirMes('2026-09', [], { feriados: SIN_FERIADOS, hoy })
      .flat().filter(d => d.delMes)
    expect(delMes).toHaveLength(30)
    expect(delMes.every(d => d.fecha.startsWith('2026-09'))).toBe(true)
    expect(delMes.map(d => d.dia)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1))
  })

  it('marca hoy, el fin de semana y el feriado por separado', () => {
    const semanas = construirMes('2026-09', [], {
      feriados: new Set(['2026-09-15']),
      hoy,
    })
    const dias = new Map(semanas.flat().map(d => [d.fecha, d]))
    expect(dias.get('2026-09-15')!.esHoy).toBe(true)
    expect(dias.get('2026-09-15')!.feriado).toBe(true)
    expect(dias.get('2026-09-15')!.finDeSemana).toBe(false) // martes
    expect(dias.get('2026-09-12')!.finDeSemana).toBe(true)  // sábado
    expect(dias.get('2026-09-12')!.feriado).toBe(false)
    expect(dias.get('2026-09-12')!.esHoy).toBe(false)
  })

  it('la rejilla arranca siempre en lunes', () => {
    for (const mes of ['2026-01', '2026-02', '2026-06', '2026-09', '2026-11']) {
      const primera = construirMes(mes, [], { feriados: SIN_FERIADOS, hoy })[0]!
      expect(new Date(`${primera[0]!.fecha}T00:00:00Z`).getUTCDay()).toBe(1)
      expect(new Date(`${primera[6]!.fecha}T00:00:00Z`).getUTCDay()).toBe(0)
    }
  })

  it('un mes inválido devuelve una rejilla vacía en vez de fechas absurdas', () => {
    expect(construirMes('2026-13', [], { feriados: SIN_FERIADOS, hoy })).toEqual([])
  })

  /**
   * LA INVARIANTE: toda ausencia del rango visible aparece EXACTAMENTE una vez en la rejilla.
   *
   * Es la que protege contra el error que nadie nota: una ausencia que se cae de la rejilla se ve
   * igual que un día en que no falta nadie, y la jefatura aprueba creyendo que hay cobertura.
   */
  it('no pierde ni duplica ninguna ausencia del rango visible', () => {
    const ausencias = [
      ausencia('ana', '2026-08-31'),   // relleno del mes anterior
      ausencia('ana', '2026-09-01'),
      ausencia('beto', '2026-09-01'),
      ausencia('ana', '2026-09-30'),
      ausencia('cuca', '2026-10-02'),  // relleno del mes siguiente
    ]
    const semanas = construirMes('2026-09', ausencias, { feriados: SIN_FERIADOS, hoy })
    const enRejilla = semanas.flat().flatMap(d => d.ausencias)
    expect(enRejilla).toHaveLength(ausencias.length)
    for (const a of ausencias) expect(enRejilla.filter(x => x === a)).toHaveLength(1)
  })

  it('cada ausencia cae en su propia fecha', () => {
    const semanas = construirMes('2026-09', [ausencia('ana', '2026-09-10')], {
      feriados: SIN_FERIADOS, hoy,
    })
    for (const d of semanas.flat()) {
      for (const a of d.ausencias) expect(a.fecha).toBe(d.fecha)
    }
  })

  /** Dos ausencias de la MISMA persona el mismo día son dos filas y una sola persona fuera. */
  it('cuenta personas distintas, no filas', () => {
    const semanas = construirMes('2026-09', [
      ausencia('ana', '2026-09-10'),
      ausencia('ana', '2026-09-10', { tipo: 'permiso_con_sueldo' }),
      ausencia('beto', '2026-09-10'),
    ], { feriados: SIN_FERIADOS, hoy })
    const dia = semanas.flat().find(d => d.fecha === '2026-09-10')!
    expect(dia.ausencias).toHaveLength(3)
    expect(dia.personas).toBe(2)
  })
})

describe('agruparPorFecha', () => {
  it('indexa sin perder filas', () => {
    const grupos = agruparPorFecha([
      ausencia('ana', '2026-09-01'),
      ausencia('beto', '2026-09-01'),
      ausencia('ana', '2026-09-02'),
    ])
    expect(grupos.get('2026-09-01')).toHaveLength(2)
    expect(grupos.get('2026-09-02')).toHaveLength(1)
    expect(grupos.get('2026-09-03')).toBeUndefined()
  })
})

describe('resumirSolapamiento', () => {
  const RANGO = { desde: '2026-09-07', hasta: '2026-09-11' } // lunes a viernes

  it('sin nadie más fuera no hay solapamiento', () => {
    expect(resumirSolapamiento([], RANGO)).toEqual({ dias: 0, personas: [], pico: null })
  })

  it('cuenta los días con coincidencia y nombra a quiénes', () => {
    const r = resumirSolapamiento([
      ausencia('beto', '2026-09-07'),
      ausencia('cuca', '2026-09-07'),
      ausencia('beto', '2026-09-08'),
    ], RANGO)
    expect(r.dias).toBe(2)
    expect(r.personas).toEqual(['BETO', 'CUCA'])
    expect(r.pico).toEqual({ fecha: '2026-09-07', cantidad: 2 })
  })

  it('ignora las ausencias fuera del rango', () => {
    const r = resumirSolapamiento([
      ausencia('beto', '2026-09-04'), // viernes anterior
      ausencia('beto', '2026-09-14'), // lunes siguiente
    ], RANGO)
    expect(r).toEqual({ dias: 0, personas: [], pico: null })
  })

  /**
   * La persona de la propia solicitud no se solapa consigo misma. Si tiene una incapacidad en esas
   * fechas eso es un problema distinto, y contarla como coincidencia haría que TODA solicitud
   * pareciera solapada en cuanto alguien registre algo suyo.
   */
  it('excluye a la persona de la solicitud', () => {
    const ausencias = [ausencia('ana', '2026-09-07'), ausencia('beto', '2026-09-07')]
    expect(resumirSolapamiento(ausencias, RANGO, { excluir: 'ana' }).personas).toEqual(['BETO'])
    expect(resumirSolapamiento(ausencias, RANGO, { excluir: 'ana' }).pico).toEqual({
      fecha: '2026-09-07', cantidad: 1,
    })
  })

  it('acota al departamento cuando se le pide', () => {
    const ausencias = [
      ausencia('beto', '2026-09-07'),
      ausencia('cuca', '2026-09-07', { departamentoId: 'dep-fin', departamento: 'Finanzas' }),
    ]
    const r = resumirSolapamiento(ausencias, RANGO, { departamentoId: 'dep-op' })
    expect(r.personas).toEqual(['BETO'])
    expect(r.pico).toEqual({ fecha: '2026-09-07', cantidad: 1 })
  })

  /** Sin departamento asignado se resume TODO el alcance: el silencio sería peor que el ruido. */
  it('sin departamento no filtra', () => {
    const ausencias = [
      ausencia('beto', '2026-09-07'),
      ausencia('cuca', '2026-09-07', { departamentoId: 'dep-fin', departamento: 'Finanzas' }),
    ]
    expect(resumirSolapamiento(ausencias, RANGO, { departamentoId: null }).personas)
      .toEqual(['BETO', 'CUCA'])
    expect(resumirSolapamiento(ausencias, RANGO, {}).personas).toEqual(['BETO', 'CUCA'])
  })

  it('el pico empatado se reporta en la fecha más temprana', () => {
    const r = resumirSolapamiento([
      ausencia('beto', '2026-09-08'),
      ausencia('cuca', '2026-09-08'),
      ausencia('beto', '2026-09-10'),
      ausencia('cuca', '2026-09-10'),
    ], RANGO)
    expect(r.pico).toEqual({ fecha: '2026-09-08', cantidad: 2 })
    expect(r.dias).toBe(2)
  })

  it('un rango de un solo día funciona', () => {
    const r = resumirSolapamiento(
      [ausencia('beto', '2026-09-07')],
      { desde: '2026-09-07', hasta: '2026-09-07' },
    )
    expect(r.dias).toBe(1)
  })

  it('una persona con dos ausencias el mismo día no infla el pico', () => {
    const r = resumirSolapamiento([
      ausencia('beto', '2026-09-07'),
      ausencia('beto', '2026-09-07', { tipo: 'home_office' }),
    ], RANGO)
    expect(r.pico).toEqual({ fecha: '2026-09-07', cantidad: 1 })
    expect(r.personas).toEqual(['BETO'])
  })
})

describe('resumenPorGrupo', () => {
  const AUSENCIAS = [
    ausencia('ana', '2026-09-07'),
    ausencia('beto', '2026-09-07'),
    ausencia('beto', '2026-09-08'),
    ausencia('cuca', '2026-09-09', { sede: 'SPS', departamentoId: 'dep-fin', departamento: 'Finanzas' }),
  ]

  it('agrupa por sede', () => {
    const filas = resumenPorGrupo(AUSENCIAS, 'sede')
    expect(filas.map(f => f.etiqueta)).toEqual(['TGU', 'SPS'])
    expect(filas[0]).toMatchObject({ diasPersona: 3, personas: 2, pico: { fecha: '2026-09-07', cantidad: 2 } })
    expect(filas[1]).toMatchObject({ diasPersona: 1, personas: 1 })
  })

  it('agrupa por departamento', () => {
    const filas = resumenPorGrupo(AUSENCIAS, 'departamento')
    expect(filas.map(f => f.etiqueta)).toEqual(['Operaciones', 'Finanzas'])
    expect(filas[0]!.clave).toBe('dep-op')
  })

  /**
   * Dos departamentos con el mismo nombre en sedes distintas son equipos distintos. Agrupar por
   * nombre los juntaría y reportaría un pico de dos personas donde hay una en cada sede.
   */
  it('no junta departamentos homónimos de sedes distintas', () => {
    const filas = resumenPorGrupo([
      ausencia('ana', '2026-09-07', { sede: 'TGU', departamentoId: 'dep-op-tgu', departamento: 'Operaciones' }),
      ausencia('beto', '2026-09-07', { sede: 'SPS', departamentoId: 'dep-op-sps', departamento: 'Operaciones' }),
    ], 'departamento')
    expect(filas).toHaveLength(2)
    expect(filas.every(f => f.pico?.cantidad === 1)).toBe(true)
  })

  it('ordena por días-persona descendente', () => {
    const filas = resumenPorGrupo(AUSENCIAS, 'sede')
    for (let i = 1; i < filas.length; i++) {
      expect(filas[i - 1]!.diasPersona >= filas[i]!.diasPersona).toBe(true)
    }
  })

  it('la sede vacía se etiqueta en vez de desaparecer', () => {
    const filas = resumenPorGrupo([ausencia('ana', '2026-09-07', { sede: '' })], 'sede')
    expect(filas[0]!.etiqueta).toBe('Sin sede')
  })

  it('sin ausencias no hay filas', () => {
    expect(resumenPorGrupo([], 'sede')).toEqual([])
    expect(resumenPorGrupo([], 'departamento')).toEqual([])
  })

  /** Los días-persona del desglose suman el total: ninguna ausencia se cae del resumen. */
  it('los días-persona suman el total de ausencias', () => {
    for (const clave of ['sede', 'departamento'] as const) {
      const suma = resumenPorGrupo(AUSENCIAS, clave).reduce((t, f) => t + f.diasPersona, 0)
      expect(suma).toBe(AUSENCIAS.length)
    }
  })
})

/**
 * ESTRUCTURAL: el solapamiento no puede volverse una prohibición.
 *
 * Los dos tests de arriba prueban que el número está bien calculado. Estos dos protegen la
 * DECISIÓN de diseño: que ese número informe y no decida. Es la clase de regla que se erosiona
 * sola —"ya que lo tenemos calculado, aprovechemos y bloqueemos"— y cuando se erosiona no rompe
 * ningún test de comportamiento: simplemente aparece un límite que nadie acordó y que después hay
 * que saltarse con un permiso especial.
 */
describe('el solapamiento es dato, no regla', () => {
  it('las acciones de solicitudes no consultan el calendario', () => {
    const fuente = readFileSync('lib/rrhh/solicitudes-actions.ts', 'utf8')
    expect(fuente).not.toContain('./calendario')
    expect(fuente).not.toContain('resumirSolapamiento')
  })

  /** Ninguna función de este módulo aborta: todas devuelven un número o una lista. */
  it('el módulo del calendario no lanza', () => {
    const fuente = readFileSync('lib/rrhh/calendario.ts', 'utf8')
    expect(fuente).not.toMatch(/^\s*throw /m)
  })
})

describe('agruparEnTramos', () => {
  /** 2026-09-11 es viernes; el 12 y 13 son fin de semana; el 14 es lunes. */
  const d = (fecha: string, tipo = 'vacaciones') => ({ fecha, tipo })

  it('sin ausencias no hay tramos', () => {
    expect(agruparEnTramos([], SIN_FERIADOS)).toEqual([])
  })

  it('un día suelto es un tramo de un día', () => {
    expect(agruparEnTramos([d('2026-09-10')], SIN_FERIADOS)).toEqual([
      { tipo: 'vacaciones', desde: '2026-09-10', hasta: '2026-09-10', dias: 1 },
    ])
  })

  it('días corridos se juntan', () => {
    expect(agruparEnTramos([d('2026-09-08'), d('2026-09-09'), d('2026-09-10')], SIN_FERIADOS))
      .toEqual([{ tipo: 'vacaciones', desde: '2026-09-08', hasta: '2026-09-10', dias: 3 }])
  })

  /**
   * El viernes y el lunes siguiente son el MISMO permiso: la persona lo vivió como una sola
   * ausencia. Partirlo en dos porque hay un fin de semana en medio sería un artefacto del
   * almacenamiento día por día, no un hecho.
   */
  it('el fin de semana no parte el tramo', () => {
    expect(agruparEnTramos([d('2026-09-11'), d('2026-09-14')], SIN_FERIADOS)).toEqual([
      { tipo: 'vacaciones', desde: '2026-09-11', hasta: '2026-09-14', dias: 2 },
    ])
  })

  it('un feriado en medio tampoco lo parte', () => {
    // 2026-09-15 es martes (Independencia). Lunes 14 y miércoles 16 son el mismo tramo.
    expect(agruparEnTramos([d('2026-09-14'), d('2026-09-16')], new Set(['2026-09-15'])))
      .toEqual([{ tipo: 'vacaciones', desde: '2026-09-14', hasta: '2026-09-16', dias: 2 }])
  })

  /** `dias` cuenta las ausencias reales, no los días corridos entre las puntas. */
  it('dias cuenta filas, no el largo del rango', () => {
    const t = agruparEnTramos([d('2026-09-11'), d('2026-09-14')], SIN_FERIADOS)[0]!
    expect(t.dias).toBe(2)
    expect(diasDelRango(t.desde, t.hasta)).toHaveLength(4) // 11, 12, 13, 14
  })

  it('un día hábil en medio SÍ parte el tramo', () => {
    const tramos = agruparEnTramos([d('2026-09-08'), d('2026-09-10')], SIN_FERIADOS)
    expect(tramos).toHaveLength(2)
    expect(tramos.map(t => t.desde)).toEqual(['2026-09-10', '2026-09-08']) // más reciente primero
  })

  it('dos tipos el mismo día no se mezclan', () => {
    const tramos = agruparEnTramos(
      [d('2026-09-10'), d('2026-09-10', 'incapacidad'), d('2026-09-11', 'incapacidad')],
      SIN_FERIADOS,
    )
    expect(tramos).toHaveLength(2)
    expect(tramos.find(t => t.tipo === 'incapacidad')).toMatchObject({ dias: 2, hasta: '2026-09-11' })
    expect(tramos.find(t => t.tipo === 'vacaciones')).toMatchObject({ dias: 1 })
  })

  it('la entrada desordenada da el mismo resultado', () => {
    const desordenada = [d('2026-09-10'), d('2026-09-08'), d('2026-09-09')]
    expect(agruparEnTramos(desordenada, SIN_FERIADOS))
      .toEqual([{ tipo: 'vacaciones', desde: '2026-09-08', hasta: '2026-09-10', dias: 3 }])
  })

  it('ordena los tramos del más reciente al más viejo', () => {
    const tramos = agruparEnTramos(
      [d('2026-01-05'), d('2026-06-10'), d('2026-03-03')],
      SIN_FERIADOS,
    )
    expect(tramos.map(t => t.desde)).toEqual(['2026-06-10', '2026-03-03', '2026-01-05'])
  })

  /** INVARIANTE: los tramos suman exactamente las ausencias que entraron. */
  it('no pierde ni duplica días', () => {
    const entrada = [
      d('2026-09-08'), d('2026-09-09'), d('2026-09-11'), d('2026-09-14'),
      d('2026-10-01', 'incapacidad'), d('2026-10-02', 'incapacidad'),
    ]
    const total = agruparEnTramos(entrada, SIN_FERIADOS).reduce((n, t) => n + t.dias, 0)
    expect(total).toBe(entrada.length)
  })
})

// ── Velar el motivo de la ausencia ajena ────────────────────────────────────────

describe('velarAjenas', () => {
  const fila = (employee_id: string, tipo: string) => ({ employee_id, tipo, fecha: '2026-09-10' })

  it('deja intacto el tipo de las ausencias propias', () => {
    const r = velarAjenas([fila('yo', 'incapacidad'), fila('yo', 'falta_injustificada')], 'yo')
    expect(r.map(a => a.tipo)).toEqual(['incapacidad', 'falta_injustificada'])
  })

  it('vela SÓLO los dos tipos sensibles de las ajenas', () => {
    const r = velarAjenas(TIPOS_AUSENCIA.map(t => fila('otro', t)), 'yo')
    const velados = r.filter(a => a.tipo === TIPO_AUSENCIA_VELADA)
    expect(velados).toHaveLength(TIPOS_AUSENCIA_VELADOS.length)
  })

  it('las ausencias de coordinación se muestran ajenas con su nombre real', () => {
    // Vacaciones, los dos permisos, home office y los dos por horas de los permisos guiados
    // (diligencia y salida por trabajo: el calendario compartido muestra persona y tipo, spec §8).
    // Velarlas también —que fue el primer intento—
    // dejaba un calendario donde todo dice "Ausente" y no se distingue la semana en que medio
    // equipo se va de vacaciones, que es justo para lo que la pantalla existe.
    const visibles = TIPOS_AUSENCIA.filter(t => !(TIPOS_AUSENCIA_VELADOS as readonly string[]).includes(t))
    expect(visibles).toEqual([
      'vacaciones', 'permiso_con_sueldo', 'permiso_sin_sueldo', 'home_office',
      'diligencia_personal', 'salida_trabajo',
    ])
    const r = velarAjenas(visibles.map(t => fila('otro', t)), 'yo')
    expect(r.map(a => a.tipo)).toEqual(visibles)
  })

  it('los dos velados son exactamente incapacidad y falta injustificada', () => {
    // La línea entre unos y otros: si el motivo es asunto del equipo o de la persona. Cambiarla
    // es una decisión de negocio, no un refactor — por eso está fijada acá.
    expect([...TIPOS_AUSENCIA_VELADOS]).toEqual(['incapacidad', 'falta_injustificada'])
  })

  it('todo tipo velado es un tipo real de la base', () => {
    for (const t of TIPOS_AUSENCIA_VELADOS) expect(TIPOS_AUSENCIA).toContain(t)
  })

  it('los dos tipos sensibles no sobreviven en NINGÚN campo de la fila ajena', () => {
    // La razón de existir de la función: 'incapacidad' y 'falta_injustificada' son lo que no puede
    // publicarse entre compañeros. Se comprueba sobre el JSON entero, no sobre `tipo`, porque
    // agregar mañana otra columna con el motivo la haría fallar acá y no en producción.
    const r = velarAjenas([fila('otro', 'incapacidad'), fila('otro', 'falta_injustificada')], 'yo')
    expect(JSON.stringify(r)).not.toContain('incapacidad')
    expect(JSON.stringify(r)).not.toContain('falta_injustificada')
  })

  it('conserva el resto de los campos de la fila ajena: el día sí se ve', () => {
    const [a] = velarAjenas([{ ...fila('otro', 'incapacidad'), colaborador: 'Ana' }], 'yo')
    expect(a!.fecha).toBe('2026-09-10')
    expect(a!.colaborador).toBe('Ana')
    expect(a!.employee_id).toBe('otro')
  })

  it('no muta la lista de entrada', () => {
    const entrada = [fila('otro', 'incapacidad')]
    velarAjenas(entrada, 'yo')
    expect(entrada[0]!.tipo).toBe('incapacidad')
  })

  it('con la lista vacía devuelve vacío', () => {
    expect(velarAjenas([], 'yo')).toEqual([])
  })

  it('un id propio que no aparece en la lista trata TODO como ajeno, no falla abierto', () => {
    // Nada queda exento por no reconocer al dueño: lo sensible se vela igual.
    const r = velarAjenas([fila('a', 'vacaciones'), fila('b', 'incapacidad')], 'nadie')
    expect(r.map(a => a.tipo)).toEqual(['vacaciones', TIPO_AUSENCIA_VELADA])
  })

  it('un tipo desconocido de la base NO se vela: se muestra tal cual', () => {
    // El CHECK de la tabla puede crecer antes que este archivo. Velar por descarte convertiría
    // cada tipo nuevo en "Ausente" sin que nadie lo decida; mostrarlo hace visible que falta
    // clasificarlo. Es el mismo criterio que `metaTipoAusencia`.
    const [a] = velarAjenas([fila('otro', 'licencia_sindical')], 'yo')
    expect(a!.tipo).toBe('licencia_sindical')
  })
})

// ── El velo se aplica en el SERVIDOR ───────────────────────────────────────────
//
// Velar en el componente dejaría el tipo real dentro del HTML, donde se lee con "ver código
// fuente". Estas pruebas fijan dónde ocurre.

const sinComentarios = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('el calendario del colaborador', () => {
  it('la consulta del departamento vela antes de devolver', () => {
    const s = sinComentarios(readFileSync('lib/rrhh/solicitudes.ts', 'utf8'))
    const cuerpo = s.slice(s.indexOf('export async function getAusenciasDelDepartamento'))
    expect(cuerpo).toContain('return velarAjenas(')
  })

  it('la consulta del departamento NO trae solicitud_id ni notas de la ausencia ajena', () => {
    const s = sinComentarios(readFileSync('lib/rrhh/solicitudes.ts', 'utf8'))
    const cuerpo = s.slice(s.indexOf('export async function getAusenciasDelDepartamento'))
    const select = cuerpo.slice(cuerpo.indexOf("'rrhh_ausencias'"))
    const hasta = select.indexOf('.not(')
    expect(select.slice(0, hasta)).not.toContain('solicitud_id')
    expect(select.slice(0, hasta)).not.toContain('notas')
  })

  it('la página usa la consulta del departamento SÓLO con alcance propio', () => {
    const s = sinComentarios(
      readFileSync('app/portales/rrhh/vacaciones/calendario/page.tsx', 'utf8'))
    expect(s).toMatch(/const velado = alcance\.tipo === 'propio'/)
    expect(s).toMatch(/velado\s*\?\s*getAusenciasDelDepartamento/)
    expect(s).toContain('getAusenciasDelRango(ambito, alcance,')
  })

  it('la consulta del departamento no recibe un Alcance: su conjunto de personas es explícito', () => {
    // Si tomara un Alcance, alguien podría pasarle uno de tipo "todos" y abrir el padrón entero
    // por esta puerta. Toma un employeeId y resuelve los compañeros ella misma.
    const s = sinComentarios(readFileSync('lib/rrhh/solicitudes.ts', 'utf8'))
    const firma = s.slice(
      s.indexOf('export async function getAusenciasDelDepartamento'),
      s.indexOf('export async function getAusenciasDelDepartamento') + 260,
    )
    expect(firma).not.toContain('Alcance')
    expect(firma).toContain('employeeId: string')
  })
})
