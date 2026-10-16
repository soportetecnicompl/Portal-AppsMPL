import { describe, it, expect } from 'vitest'
import {
  asuntoDelPermiso, datosDelPermiso, esFechaReal, MAX_ANTICIPACION_PERMISO, MAX_DIAS_PERMISO, MAX_RETROACTIVO_PERMISO,
  motivoInicioInvalido,
  rangoDelPermiso, tiposPermisoEspecial,
} from './permiso-especial'

const P = (clave: string, valor: number | null, unidad = 'dias_habiles', etiqueta = '') => ({ clave, valor, unidad, etiqueta })
const SIN_FERIADOS = new Set<string>()

describe('tiposPermisoEspecial', () => {
  it('solo las políticas permiso_especial.<tipo>.dias con un entero de 1 a 60 y una unidad de días, ordenadas', () => {
    const tipos = tiposPermisoEspecial([
      P('permiso_especial.matrimonio.dias', null, 'dias_habiles', 'Matrimonio'),
      P('permiso_especial.duelo.dias', 3, 'dias_habiles', 'Duelo'),
      P('permiso_especial.nacimiento.dias', 2, 'dias_calendario', ''),
      P('permiso_especial.mudanza.dias', 1.5), P('permiso_especial.x.dias', 0), P('permiso_especial.y.dias', 61),
      P('permiso_especial.z.dias', -2), P('permiso_especial.raro.dias', 2, 'ninguna', 'Raro'),
      P('permiso_especial.Mayus.dias', 2), P('permiso_especial.dias', 2), P('otro.duelo.dias', 2),
      P('vacaciones.anticipacion_minima', 2),
    ])
    expect(tipos).toEqual([
      { clave: 'duelo', etiqueta: 'Duelo', dias: 3, unidad: 'dias_habiles' },
      { clave: 'nacimiento', etiqueta: 'nacimiento', dias: 2, unidad: 'dias_calendario' },
    ])
  })

  it('el tope es 60 días: 60 se ofrece, 61 no', () => {
    expect(MAX_DIAS_PERMISO).toBe(60)
    expect(tiposPermisoEspecial([P('permiso_especial.largo.dias', 60)])).toHaveLength(1)
  })

  it('sin políticas con valor no se ofrece ninguno (el portal no supone números de ley)', () => {
    expect(tiposPermisoEspecial([])).toEqual([])
    expect(tiposPermisoEspecial([
      P('permiso_especial.matrimonio.dias', null), P('permiso_especial.duelo.dias', null), P('permiso_especial.nacimiento.dias', null),
    ])).toEqual([])
  })
})

describe('rangoDelPermiso', () => {
  // 2026-10-16 es viernes.
  it('en días hábiles cuenta N hábiles, saltando fin de semana y feriados', () => {
    expect(rangoDelPermiso('2026-10-16', 3, 'dias_habiles', SIN_FERIADOS))
      .toEqual({ hasta: '2026-10-20', fechas: ['2026-10-16', '2026-10-19', '2026-10-20'] })
    expect(rangoDelPermiso('2026-10-16', 3, 'dias_habiles', new Set(['2026-10-19'])))
      .toEqual({ hasta: '2026-10-21', fechas: ['2026-10-16', '2026-10-20', '2026-10-21'] })
    // Si empieza un sábado, el primer día es el lunes.
    expect(rangoDelPermiso('2026-10-17', 2, 'dias_habiles', SIN_FERIADOS)!.fechas).toEqual(['2026-10-19', '2026-10-20'])
    // Cruza de año sin perder la cuenta.
    expect(rangoDelPermiso('2026-12-31', 2, 'dias_habiles', SIN_FERIADOS)).toEqual({ hasta: '2027-01-01', fechas: ['2026-12-31', '2027-01-01'] })
  })

  it('en días calendario dura N días seguidos y las ausencias son solo los hábiles', () => {
    expect(rangoDelPermiso('2026-10-16', 3, 'dias_calendario', SIN_FERIADOS)).toEqual({ hasta: '2026-10-18', fechas: ['2026-10-16'] })
    expect(rangoDelPermiso('2026-10-17', 2, 'dias_calendario', SIN_FERIADOS)).toEqual({ hasta: '2026-10-18', fechas: [] })
  })

  it('una fecha que no existe, cero días o más del tope no dan rango', () => {
    expect(rangoDelPermiso('2026-02-31', 3, 'dias_habiles', SIN_FERIADOS)).toBeNull()
    expect(rangoDelPermiso('2026-10-16', 0, 'dias_habiles', SIN_FERIADOS)).toBeNull()
    expect(rangoDelPermiso('2026-10-16', 61, 'dias_habiles', SIN_FERIADOS)).toBeNull()
    expect(rangoDelPermiso('2026-10-16', 2.5, 'dias_habiles', SIN_FERIADOS)).toBeNull()
  })
})

describe('esFechaReal', () => {
  it('reconoce los bisiestos y rechaza lo que no existe', () => {
    expect(esFechaReal('2028-02-29')).toBe(true)
    expect(esFechaReal('2000-02-29')).toBe(true)
    expect(esFechaReal('2026-02-29')).toBe(false)
    expect(esFechaReal('2100-02-29')).toBe(false)
    expect(esFechaReal('2026-13-01')).toBe(false)
    expect(esFechaReal('2026-04-31')).toBe(false)
    expect(esFechaReal('2026-10-00')).toBe(false)
    expect(esFechaReal('2026-1-01')).toBe(false)
    expect(esFechaReal('2026-10-16T00:00')).toBe(false)
  })
})

describe('motivoInicioInvalido', () => {
  const HOY = '2026-10-15'
  it('desde 30 días atrás (un duelo se avisa después) hasta el tope de anticipación vale; fuera de eso, no', () => {
    expect(MAX_ANTICIPACION_PERMISO).toBe(180)
    expect(MAX_RETROACTIVO_PERMISO).toBe(30)
    expect(motivoInicioInvalido(HOY, HOY)).toBeNull()
    expect(motivoInicioInvalido('2026-10-14', HOY)).toBeNull()
    expect(motivoInicioInvalido('2026-09-15', HOY)).toBeNull() // 30 días atrás
    expect(motivoInicioInvalido('2026-09-14', HOY)).toBe('El permiso no puede empezar más de 30 días antes de hoy')
    expect(motivoInicioInvalido('2027-04-13', HOY)).toBeNull() // 180 días
    expect(motivoInicioInvalido('2027-04-14', HOY)).toBe('El permiso se puede pedir con hasta 180 días de anticipación')
  })
})

describe('datos y asunto', () => {
  const DUELO = { clave: 'duelo', etiqueta: 'Duelo', dias: 3, unidad: 'dias_habiles' as const }
  it('los datos salen del tipo de la política y del rango del servidor', () => {
    expect(datosDelPermiso(DUELO, '2026-10-16', { hasta: '2026-10-20' }))
      .toEqual({ permiso: 'duelo', etiqueta: 'Duelo', desde: '2026-10-16', hasta: '2026-10-20', dias: 3, unidad: 'dias_habiles' })
  })

  it('el asunto no repite "Permiso especial" y respeta el tope de 150', () => {
    expect(asuntoDelPermiso(DUELO)).toBe('Permiso especial: Duelo')
    expect(asuntoDelPermiso({ ...DUELO, etiqueta: 'Permiso especial por matrimonio' })).toBe('Permiso especial por matrimonio')
    expect(asuntoDelPermiso({ ...DUELO, etiqueta: 'x'.repeat(300) })).toHaveLength(150)
  })
})
