import { describe, it, expect } from 'vitest'
import {
  ETIQUETA_UNIDAD, TIPOS_CON_ANTICIPACION, diasDeAnticipacion, exigeAnticipacion,
  primeraFechaValida, validarAnticipacion, type PoliticaAnticipacion,
} from './anticipacion'

const SIN_FERIADOS: ReadonlySet<string> = new Set()

/** 2026-09-07 es LUNES. Toda la semana de referencia sale de ahí. */
const LUNES = '2026-09-07'
const MARTES = '2026-09-08'
const MIERCOLES = '2026-09-09'
const JUEVES = '2026-09-10'
const VIERNES = '2026-09-11'
const LUNES_SIGUIENTE = '2026-09-14'

const HABILES: PoliticaAnticipacion = { dias: 2, unidad: 'dias_habiles' }
const CORRIDOS: PoliticaAnticipacion = { dias: 2, unidad: 'dias_calendario' }

it('el lunes de referencia es de verdad lunes', () => {
  expect(new Date(`${LUNES}T00:00:00Z`).getUTCDay()).toBe(1)
})

describe('a qué tipos se les exige', () => {
  /**
   * Un permiso por un velorio es inherentemente de hoy para hoy. La lista es BLANCA para que un
   * tipo nuevo no nazca con el mínimo puesto sin que nadie lo decidiera.
   */
  it('sólo a las vacaciones', () => {
    expect(TIPOS_CON_ANTICIPACION).toEqual(['vacaciones'])
    expect(exigeAnticipacion('vacaciones')).toBe(true)
    for (const t of ['permiso_con_sueldo', 'permiso_sin_sueldo', 'home_office']) {
      expect(exigeAnticipacion(t)).toBe(false)
    }
  })
})

describe('diasDeAnticipacion', () => {
  /** Hoy incluido, el primer día de ausencia excluido: "hoy y mañana los tengo para organizar". */
  it('cuenta desde hoy incluido hasta el primer día excluido', () => {
    expect(diasDeAnticipacion(LUNES, MIERCOLES, 'dias_habiles', SIN_FERIADOS)).toBe(2)
    expect(diasDeAnticipacion(LUNES, MARTES, 'dias_habiles', SIN_FERIADOS)).toBe(1)
  })

  it('pedir para hoy da cero', () => {
    expect(diasDeAnticipacion(LUNES, LUNES, 'dias_habiles', SIN_FERIADOS)).toBe(0)
    expect(diasDeAnticipacion(LUNES, LUNES, 'dias_calendario', SIN_FERIADOS)).toBe(0)
  })

  /**
   * Registrar una ausencia después de que ocurrió es legítimo. Un negativo se leería como una
   * anticipación peor que la de hoy para hoy, cuando en realidad es el mismo caso.
   */
  it('una fecha ya pasada da cero, no un negativo', () => {
    expect(diasDeAnticipacion(MIERCOLES, LUNES, 'dias_habiles', SIN_FERIADOS)).toBe(0)
    expect(diasDeAnticipacion(MIERCOLES, LUNES, 'dias_calendario', SIN_FERIADOS)).toBe(0)
  })

  it('el fin de semana no cuenta como anticipación hábil, pero sí como corrida', () => {
    // Viernes a lunes: sólo el viernes es hábil, pero son tres días corridos.
    expect(diasDeAnticipacion(VIERNES, LUNES_SIGUIENTE, 'dias_habiles', SIN_FERIADOS)).toBe(1)
    expect(diasDeAnticipacion(VIERNES, LUNES_SIGUIENTE, 'dias_calendario', SIN_FERIADOS)).toBe(3)
  })

  it('un feriado en el medio tampoco cuenta como día hábil', () => {
    expect(diasDeAnticipacion(LUNES, JUEVES, 'dias_habiles', new Set([MARTES]))).toBe(2)
    // La cuenta corrida no mira feriados: son días de calendario.
    expect(diasDeAnticipacion(LUNES, JUEVES, 'dias_calendario', new Set([MARTES]))).toBe(3)
  })

  it('una fecha inválida no produce NaN', () => {
    expect(diasDeAnticipacion('no-es-fecha', MIERCOLES, 'dias_calendario', SIN_FERIADOS)).toBe(0)
    expect(diasDeAnticipacion(LUNES, 'no-es-fecha', 'dias_habiles', SIN_FERIADOS)).toBe(0)
  })
})

describe('primeraFechaValida', () => {
  /** Se dice en el error: "faltan días" obliga a adivinar cuántos; una fecha es accionable. */
  it('con dos días hábiles desde el lunes, el primer día pedible es el miércoles', () => {
    expect(primeraFechaValida(LUNES, HABILES, SIN_FERIADOS)).toBe(MIERCOLES)
  })

  it('salta el fin de semana', () => {
    // Desde el viernes: el viernes es el primer hábil, el segundo es el lunes, así que el primer
    // día pedible es el martes siguiente.
    expect(primeraFechaValida(VIERNES, HABILES, SIN_FERIADOS)).toBe('2026-09-15')
  })

  it('en días corridos no salta nada', () => {
    // Viernes 11 + 2 días corridos = domingo 13, aunque no sea hábil.
    expect(primeraFechaValida(VIERNES, CORRIDOS, SIN_FERIADOS)).toBe('2026-09-13')
  })

  it('sin política configurada, el primer día pedible es hoy', () => {
    expect(primeraFechaValida(LUNES, { dias: null, unidad: 'dias_habiles' }, SIN_FERIADOS)).toBe(LUNES)
    expect(primeraFechaValida(LUNES, { dias: 0, unidad: 'dias_habiles' }, SIN_FERIADOS)).toBe(LUNES)
  })

  /**
   * Con los feriados mal cargados —un año entero marcado— el bucle no terminaría nunca. Una
   * pantalla colgada es peor que una fecha aproximada.
   */
  it('no se cuelga si NINGÚN día es hábil', () => {
    const todoFeriado: ReadonlySet<string> = { has: () => true, size: 0 } as unknown as Set<string>
    const r = primeraFechaValida(LUNES, HABILES, todoFeriado, 10)
    expect(r).toBe('2026-09-17')
  })
})

describe('validarAnticipacion', () => {
  const base = {
    tipo: 'vacaciones',
    hoy: LUNES,
    politica: HABILES,
    feriados: SIN_FERIADOS,
    puedeExceptuar: false,
  }

  it('deja pasar lo que cumple el mínimo', () => {
    expect(validarAnticipacion({ ...base, desde: MIERCOLES })).toEqual({ ok: true, excepcion: '' })
    expect(validarAnticipacion({ ...base, desde: VIERNES })).toEqual({ ok: true, excepcion: '' })
  })

  it('rechaza el hoy para hoy, que es lo que se quiso evitar', () => {
    const r = validarAnticipacion({ ...base, desde: LUNES })
    expect(r.ok).toBe(false)
    expect(r).toHaveProperty('error', expect.stringContaining('para hoy'))
  })

  it('el error dice la regla y el primer día que sí se puede pedir', () => {
    const r = validarAnticipacion({ ...base, desde: MARTES })
    expect(r).toHaveProperty('error', expect.stringContaining('2 días hábiles'))
    expect(r).toHaveProperty('error', expect.stringContaining(MIERCOLES))
  })

  it('no exige nada a los permisos', () => {
    for (const tipo of ['permiso_con_sueldo', 'permiso_sin_sueldo', 'home_office']) {
      expect(validarAnticipacion({ ...base, tipo, desde: LUNES })).toEqual({ ok: true, excepcion: '' })
    }
  })

  it('sin política configurada no valida nada', () => {
    const sinConfigurar = { dias: null, unidad: 'dias_habiles' as const }
    expect(validarAnticipacion({ ...base, politica: sinConfigurar, desde: LUNES }))
      .toEqual({ ok: true, excepcion: '' })
  })

  it('en cero tampoco, y es la forma de apagarla sin borrarla', () => {
    expect(validarAnticipacion({ ...base, politica: { dias: 0, unidad: 'dias_habiles' }, desde: LUNES }))
      .toEqual({ ok: true, excepcion: '' })
  })

  it('la unidad cambia el resultado: lo que no alcanza en hábiles sí alcanza en corridos', () => {
    // Viernes pidiendo para el lunes: 1 día hábil, 3 corridos.
    const entrada = { ...base, hoy: VIERNES, desde: LUNES_SIGUIENTE }
    expect(validarAnticipacion({ ...entrada, politica: HABILES }).ok).toBe(false)
    expect(validarAnticipacion({ ...entrada, politica: CORRIDOS }).ok).toBe(true)
  })

  describe('la excepción', () => {
    /** Si un colaborador pudiera exceptuarse a sí mismo, el mínimo sería una sugerencia. */
    it('quien no aprueba no puede saltarse el mínimo ni escribiendo un motivo', () => {
      const r = validarAnticipacion({
        ...base, desde: LUNES, justificacion: 'Se me murió un tío',
      })
      expect(r.ok).toBe(false)
      expect(r).toHaveProperty('error', expect.not.stringContaining('escribí el motivo'))
    })

    it('quien aprueba tiene que escribir el motivo: no alcanza con poder', () => {
      const r = validarAnticipacion({ ...base, desde: LUNES, puedeExceptuar: true })
      expect(r.ok).toBe(false)
      expect(r).toHaveProperty('error', expect.stringContaining('escribí el motivo'))
    })

    /**
     * El resultado LLEVA el texto a guardar. Que no lo componga quien llama es lo que impide que
     * una solicitud quede autorizada por excepción sin que la excepción figure en ningún lado.
     */
    it('con el motivo escrito, pasa y devuelve el texto a guardar', () => {
      expect(validarAnticipacion({
        ...base, desde: LUNES, puedeExceptuar: true, justificacion: '  Urgencia familiar  ',
      })).toEqual({ ok: true, excepcion: 'Urgencia familiar' })
    })

    it('un motivo en blanco no cuenta como motivo', () => {
      const r = validarAnticipacion({
        ...base, desde: LUNES, puedeExceptuar: true, justificacion: '   ',
      })
      expect(r.ok).toBe(false)
    })

    /** Cumplir la política NO deja excepción escrita: sólo se guarda cuando de verdad se saltó. */
    it('una solicitud que cumple no guarda excepción aunque venga con texto', () => {
      expect(validarAnticipacion({
        ...base, desde: VIERNES, puedeExceptuar: true, justificacion: 'Por si acaso',
      })).toEqual({ ok: true, excepcion: '' })
    })
  })
})

describe('las etiquetas de unidad', () => {
  it('dicen en palabras lo que la columna guarda en clave', () => {
    expect(ETIQUETA_UNIDAD.dias_habiles).toBe('días hábiles')
    expect(ETIQUETA_UNIDAD.dias_calendario).toBe('días corridos')
  })
})
