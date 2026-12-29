import { describe, it, expect } from 'vitest'
import {
  TOPE_DIAS_PARAMETRO, diaAnterior, esUnidadDeParametro, loQueFalta, planDeCarga,
} from './parametros'

const SIN_CARGAR = { valor: null, vigente_desde: '2026-01-01' }
const CARGADO = { valor: 3, vigente_desde: '2026-01-01' }

const BIEN = {
  valor: 3,
  unidad: 'dias_calendario',
  fuente: 'Reglamento del IHSS, art. 4',
  nota: '',
}

const ok = (r: ReturnType<typeof planDeCarga>) => {
  expect(r.ok, 'se esperaba que pasara').toBe(true)
  if (!r.ok) throw new Error(r.error)
  return r.plan
}

describe('la primera carga', () => {
  /**
   * La fila sembrada está en null: nunca rigió nada. Versionar acá crearía una vigencia cerrada
   * que no existió, y ésa es la clase de historia falsa que la tabla versionada existe para evitar.
   */
  it('completa la fila sembrada en su lugar, sin versionar', () => {
    expect(ok(planDeCarga(SIN_CARGAR, BIEN, 'corregir'))).toEqual({ modo: 'primera_carga' })
  })

  it('sigue siendo primera carga aunque se pida versionar', () => {
    const r = planDeCarga(SIN_CARGAR, { ...BIEN, vigenteDesde: '2026-06-01' }, 'versionar')
    expect(ok(r)).toEqual({ modo: 'primera_carga' })
  })
})

describe('corregir y versionar son dos cosas distintas', () => {
  /**
   * Se tecleó 3 donde la norma dice 30. El 3 nunca rigió, así que se arregla en su lugar: decir
   * que "del 1 de enero al 15 de marzo fueron 3 días" registraría como hecho algo que no pasó.
   */
  it('corregir no deja historia', () => {
    expect(ok(planDeCarga(CARGADO, { ...BIEN, valor: 30 }, 'corregir'))).toEqual({ modo: 'correccion' })
  })

  /** La norma cambió: el número viejo rigió de verdad hasta el día anterior al nuevo. */
  it('versionar cierra la vigencia anterior el día antes', () => {
    const plan = ok(planDeCarga(CARGADO, { ...BIEN, valor: 5, vigenteDesde: '2026-07-01' }, 'versionar'))
    expect(plan).toEqual({ modo: 'nueva_vigencia', cierraEl: '2026-06-30', desde: '2026-07-01' })
  })

  it('versionar sin fecha no se puede', () => {
    const r = planDeCarga(CARGADO, { ...BIEN, valor: 5 }, 'versionar')
    expect(r).toMatchObject({ ok: false })
    if (!r.ok) expect(r.error).toContain('desde qué fecha')
  })

  /** Una vigencia nueva que empieza antes que la actual sería historia al revés. */
  it('la vigencia nueva no puede empezar antes ni el mismo día que la actual', () => {
    for (const fecha of ['2025-12-31', '2026-01-01']) {
      const r = planDeCarga(CARGADO, { ...BIEN, valor: 5, vigenteDesde: fecha }, 'versionar')
      expect(r, fecha).toMatchObject({ ok: false })
      // Y el error dice cuál es la otra salida, en vez de dejar a alguien atascado.
      if (!r.ok) expect(r.error).toContain('corrección')
    }
  })

  /** Un decreto puede publicarse hoy y regir el mes que viene: eso no es un error. */
  it('una vigencia futura es válida', () => {
    expect(ok(planDeCarga(CARGADO, { ...BIEN, valor: 5, vigenteDesde: '2030-01-01' }, 'versionar')))
      .toMatchObject({ modo: 'nueva_vigencia', desde: '2030-01-01' })
  })

  it('una fecha que no es fecha se rechaza', () => {
    for (const mala of ['2026-13-01', 'mañana', '01/07/2026', '']) {
      expect(planDeCarga(CARGADO, { ...BIEN, vigenteDesde: mala }, 'versionar'), mala)
        .toMatchObject({ ok: false })
    }
  })
})

describe('lo que se valida antes de escribir', () => {
  /**
   * Un parámetro legal sin la norma de la que sale no se puede revisar después. Si no se sabe de
   * dónde viene, lo correcto es dejarlo sin confirmar — que es lo que el valor nulo representa.
   */
  it('un valor sin fuente no se guarda', () => {
    const r = planDeCarga(SIN_CARGAR, { ...BIEN, fuente: '   ' }, 'corregir')
    expect(r).toMatchObject({ ok: false })
    if (!r.ok) expect(r.error).toContain('norma')
  })

  /** Volver a null es "todavía no confirmado", no un borrado: no necesita citar ninguna norma. */
  it('dejarlo sin confirmar no exige fuente', () => {
    expect(ok(planDeCarga(CARGADO, { ...BIEN, valor: null, fuente: '' }, 'corregir')))
      .toEqual({ modo: 'correccion' })
  })

  it('rechaza días negativos y no enteros', () => {
    for (const valor of [-1, 2.5]) {
      expect(planDeCarga(SIN_CARGAR, { ...BIEN, valor }, 'corregir'), String(valor))
        .toMatchObject({ ok: false })
    }
  })

  it('el cero es un valor legítimo: significa que el patrono no paga días', () => {
    expect(ok(planDeCarga(SIN_CARGAR, { ...BIEN, valor: 0 }, 'corregir')))
      .toEqual({ modo: 'primera_carga' })
  })

  /** El tope no es una regla legal: es el filtro de un cero de más. */
  it('un número absurdo se rechaza y el error sugiere el dígito de más', () => {
    expect(ok(planDeCarga(SIN_CARGAR, { ...BIEN, valor: TOPE_DIAS_PARAMETRO }, 'corregir')))
      .toEqual({ modo: 'primera_carga' })
    const r = planDeCarga(SIN_CARGAR, { ...BIEN, valor: TOPE_DIAS_PARAMETRO + 1 }, 'corregir')
    expect(r).toMatchObject({ ok: false })
    if (!r.ok) expect(r.error).toContain('dígito')
  })

  it('rechaza una unidad que el motor de reparto no sabría interpretar', () => {
    for (const unidad of ['porcentaje', 'lempiras', 'semanas', '']) {
      expect(planDeCarga(SIN_CARGAR, { ...BIEN, unidad }, 'corregir'), unidad)
        .toMatchObject({ ok: false })
      expect(esUnidadDeParametro(unidad)).toBe(false)
    }
    expect(esUnidadDeParametro('dias_habiles')).toBe(true)
    expect(esUnidadDeParametro('dias_calendario')).toBe(true)
  })
})

describe('diaAnterior', () => {
  it('resta un día', () => {
    expect(diaAnterior('2026-07-01')).toBe('2026-06-30')
  })

  it('cruza el año y el bisiesto sin correrse', () => {
    expect(diaAnterior('2026-01-01')).toBe('2025-12-31')
    expect(diaAnterior('2028-03-01')).toBe('2028-02-29')
  })
})

describe('loQueFalta', () => {
  it('sin valor, falta confirmarlo', () => {
    expect(loQueFalta({ valor: null, fuente: 'x' })).toContain('Recursos Humanos')
  })

  /** Un valor cargado sin fuente no bloquea el cálculo, pero sí es un dato que no se puede defender. */
  it('con valor y sin fuente, lo dice', () => {
    expect(loQueFalta({ valor: 3, fuente: '  ' })).toContain('norma')
  })

  it('completo no devuelve nada', () => {
    expect(loQueFalta({ valor: 3, fuente: 'art. 4' })).toBeNull()
  })

  it('el cero está completo: no se confunde con la ausencia', () => {
    expect(loQueFalta({ valor: 0, fuente: 'art. 4' })).toBeNull()
  })
})
