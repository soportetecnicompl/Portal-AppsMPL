import { describe, it, expect } from 'vitest'
import { alcanzaUmbral, clavesVisibles, type CorteContado } from './privacidad'
import { UMBRAL_PULSE } from './tipos'

const visibles = (cortes: CorteContado[]) => [...clavesVisibles(cortes)].sort()
const c = (clave: string, n: number): CorteContado => ({ clave, n })

/** Park-Miller: determinista, y sin pasar de 2^53 en la multiplicación. */
function generador(semilla: number) {
  let s = semilla
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

describe('alcanzaUmbral', () => {
  it('el umbral del Pulse es 5', () => {
    expect(UMBRAL_PULSE).toBe(5)
  })
  it('5 alcanza y 4 no', () => {
    expect(alcanzaUmbral(5)).toBe(true)
    expect(alcanzaUmbral(4)).toBe(false)
    expect(alcanzaUmbral(0)).toBe(false)
  })
})

describe('clavesVisibles', () => {
  it('sin cortes no hay nada que mostrar', () => {
    expect(visibles([])).toEqual([])
  })

  it('todos con 5 o más: se ven todos', () => {
    expect(visibles([c('a', 5), c('b', 12)])).toEqual(['a', 'b'])
  })

  it('un único corte chico queda oculto', () => {
    expect(visibles([c('a', 3)])).toEqual([])
  })

  it('supresión complementaria: ocultar uno solo obliga a ocultar el siguiente más chico', () => {
    // El total (21) se muestra. Si se vieran A (10) y B (8), C = 21 − 10 − 8 = 3 quedaría a la vista.
    expect(visibles([c('A', 10), c('B', 8), c('C', 3)])).toEqual(['A'])
  })

  it('con dos cortes y uno chico, se ocultan los dos', () => {
    expect(visibles([c('A', 6), c('B', 3)])).toEqual([])
  })

  it('dos ocultos que juntos no llegan a 5 obligan a ocultar un tercero', () => {
    // B + C = 4: mostrar A y D dejaría deducir la suma de B y C, que es un grupo de 4.
    expect(visibles([c('A', 10), c('B', 2), c('C', 2), c('D', 7)])).toEqual(['A'])
  })

  it('dos ocultos que juntos llegan a 5 ya no se pueden despejar uno por uno', () => {
    expect(visibles([c('A', 10), c('B', 2), c('C', 4)])).toEqual(['A'])
  })

  it('a igual tamaño desempata por clave: el resultado no depende del orden de entrada', () => {
    expect(visibles([c('A', 10), c('C', 7), c('B', 7), c('D', 1)])).toEqual(['A', 'C'])
    expect(visibles([c('D', 1), c('B', 7), c('A', 10), c('C', 7)])).toEqual(['A', 'C'])
  })

  it('propiedad: lo visible nunca baja de 5, y lo oculto (si algo se ve) son dos o más que suman 5 o más', () => {
    const azar = generador(7)
    for (let caso = 0; caso < 500; caso++) {
      const k = 1 + Math.floor(azar() * 6)
      const cortes = Array.from({ length: k }, (_, i) => c(`c${i}`, 1 + Math.floor(azar() * 12)))
      const v = clavesVisibles(cortes)
      const ocultos = cortes.filter(x => !v.has(x.clave))
      for (const x of cortes) if (v.has(x.clave)) expect(x.n).toBeGreaterThanOrEqual(5)
      if (ocultos.length > 0 && v.size > 0) {
        expect(ocultos.length).toBeGreaterThanOrEqual(2)
        expect(ocultos.reduce((s, x) => s + x.n, 0)).toBeGreaterThanOrEqual(5)
      }
    }
  })
})
