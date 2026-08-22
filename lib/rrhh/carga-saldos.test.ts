import { describe, it, expect } from 'vitest'
import { conciliar, resumirConciliacion } from './carga-saldos'

const HOY = '2026-08-21'

const emp = (id: string, start_date: string | null) => ({ id, nombre: `E${id}`, start_date })

describe('conciliar', () => {
  it('marca coincide cuando el Excel dice lo mismo que el sistema', () => {
    // 6 años de servicio: períodos 5 y 6 vivos = 20 + 20 = 40
    const f = conciliar([{ ...emp('a', '2020-08-21'), declarado: 40 }], HOY)
    expect(f[0]).toMatchObject({ calculado: 40, declarado: 40, diferencia: 0, estado: 'coincide' })
  })

  it('marca difiere y calcula el ajuste cuando el Excel dice más', () => {
    const f = conciliar([{ ...emp('a', '2020-08-21'), declarado: 45 }], HOY)
    expect(f[0]).toMatchObject({ diferencia: 5, estado: 'difiere' })
  })

  /**
   * El caso más común: el Excel dice MENOS que el artículo 346, casi siempre porque se tomaron
   * días antes de que existiera el sistema y no hay ausencias que los registren. El ajuste es
   * negativo y eso es correcto — no es un error, es la historia que el sistema no vio.
   */
  it('un ajuste negativo es válido: el Excel dice menos porque ya se tomaron días', () => {
    const f = conciliar([{ ...emp('a', '2020-08-21'), declarado: 32 }], HOY)
    expect(f[0]).toMatchObject({ diferencia: -8, estado: 'difiere' })
  })

  it('sin declarar queda pendiente, no se asume que coincide', () => {
    const f = conciliar([{ ...emp('a', '2020-08-21'), declarado: null }], HOY)
    expect(f[0]).toMatchObject({ estado: 'sin_declarar', declarado: null })
  })

  /**
   * Alguien sin fecha de ingreso NO puede tener saldo calculado, y eso es un problema de datos
   * que hay que resolver antes de cargar nada. Devolver 0 lo esconderia y la carga quedaria
   * hecha sobre una base falsa.
   */
  it('sin fecha de ingreso se señala como dato faltante, no como cero', () => {
    const f = conciliar([{ ...emp('a', null), declarado: 10 }], HOY)
    expect(f[0]).toMatchObject({ estado: 'sin_ingreso', calculado: null })
  })

  it('quien no llega al año calcula cero y eso sí es cero', () => {
    const f = conciliar([{ ...emp('a', '2026-03-01'), declarado: 0 }], HOY)
    expect(f[0]).toMatchObject({ calculado: 0, estado: 'coincide' })
  })

  it('conserva el orden de entrada para que la pantalla sea estable', () => {
    const f = conciliar([
      { ...emp('c', '2020-08-21'), declarado: null },
      { ...emp('a', '2020-08-21'), declarado: null },
    ], HOY)
    expect(f.map(x => x.id)).toEqual(['c', 'a'])
  })
})

describe('resumirConciliacion', () => {
  it('cuenta cada estado', () => {
    const f = conciliar([
      { ...emp('a', '2020-08-21'), declarado: 40 },  // coincide
      { ...emp('b', '2020-08-21'), declarado: 45 },  // difiere
      { ...emp('c', '2020-08-21'), declarado: null }, // sin declarar
      { ...emp('d', null), declarado: 5 },            // sin ingreso
    ], HOY)
    const r = resumirConciliacion(f)
    expect(r).toMatchObject({ coinciden: 1, difieren: 1, sinDeclarar: 1, sinIngreso: 1, total: 4 })
  })

  /**
   * La señal que habría cachado el problema de días hábiles contra corridos: si TODAS las
   * diferencias son el mismo número, no son 44 errores individuales — es un desajuste de criterio
   * y hay que resolverlo antes de cargar, no fila por fila.
   */
  it('detecta un desajuste sistemático cuando todas las diferencias son iguales', () => {
    const f = conciliar([
      { ...emp('a', '2020-08-21'), declarado: 48 },
      { ...emp('b', '2020-08-21'), declarado: 48 },
      { ...emp('c', '2020-08-21'), declarado: 48 },
    ], HOY)
    const r = resumirConciliacion(f)
    expect(r.desajusteSistematico).toBe(8)
  })

  it('no reclama sistemático cuando las diferencias son distintas', () => {
    const f = conciliar([
      { ...emp('a', '2020-08-21'), declarado: 42 },
      { ...emp('b', '2020-08-21'), declarado: 47 },
    ], HOY)
    expect(resumirConciliacion(f).desajusteSistematico).toBeNull()
  })

  it('una sola diferencia no es un patrón', () => {
    const f = conciliar([
      { ...emp('a', '2020-08-21'), declarado: 45 },
      { ...emp('b', '2020-08-21'), declarado: 40 },
    ], HOY)
    expect(resumirConciliacion(f).desajusteSistematico).toBeNull()
  })

  it('sin diferencias no hay patrón', () => {
    const f = conciliar([{ ...emp('a', '2020-08-21'), declarado: 40 }], HOY)
    expect(resumirConciliacion(f).desajusteSistematico).toBeNull()
  })

  it('está listo para cargar solo cuando no queda nada sin resolver', () => {
    const ok = conciliar([{ ...emp('a', '2020-08-21'), declarado: 40 }], HOY)
    expect(resumirConciliacion(ok).listoParaCargar).toBe(true)

    const conPendientes = conciliar([{ ...emp('a', '2020-08-21'), declarado: null }], HOY)
    expect(resumirConciliacion(conPendientes).listoParaCargar).toBe(false)

    const sinIngreso = conciliar([{ ...emp('a', null), declarado: 5 }], HOY)
    expect(resumirConciliacion(sinIngreso).listoParaCargar).toBe(false)
  })
})
