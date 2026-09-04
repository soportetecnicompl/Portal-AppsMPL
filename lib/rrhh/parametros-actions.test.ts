import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * Propiedades estructurales de la carga de parámetros legales.
 *
 * Lo que protegen no se puede probar con un test de comportamiento acá —no hay doble de Supabase—
 * y todo falla en silencio:
 *
 *   1. **Sólo se toca la vigencia ABIERTA.** Una cerrada ya rigió: escribirle encima recalcularía
 *      incapacidades que ya se pagaron con ese número.
 *   2. **La decisión vive en el módulo puro.** Si la acción eligiera por su cuenta entre corregir
 *      y versionar, la regla estaría en dos lados y la de la pantalla sería la que la gente lee.
 *   3. **Cerrar y abrir tiene compensación.** El índice de una sola vigencia abierta obliga a
 *      cerrar antes de insertar; sin reapertura, un insert fallido deja la clave sin vigencia y el
 *      motor diría "sin parámetro" para toda incapacidad nueva.
 */
describe('la acción de cargar un parámetro legal', () => {
  const fuente = readFileSync('lib/rrhh/parametros-actions.ts', 'utf8')

  const codigo = fuente.split('\n')
    .filter(l => {
      const t = l.trimStart()
      return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
    })
    .join('\n')

  it('exige canEdit y alcance total, como los demás catálogos', () => {
    expect(codigo).toMatch(/!perms\.canEdit \|\| alcance\.tipo !== 'todos'/)
  })

  it('el guard va antes de tocar la base', () => {
    const guard = codigo.indexOf('await requireRrhhPerms(')
    expect(guard).toBeGreaterThan(-1)
    expect(guard).toBeLessThan(codigo.indexOf('getSupabase()'))
  })

  /** Una vigencia cerrada ya rigió. Tocarla cambiaría el pasado. */
  it('sólo lee y escribe la vigencia abierta', () => {
    expect(codigo).toMatch(/\.is\('vigente_hasta',\s*null\)/)
  })

  /** Si la acción decidiera por su cuenta, la regla estaría en dos lados. */
  it('no elige entre corregir y versionar: ejecuta el plan del módulo puro', () => {
    expect(codigo).toMatch(/planDeCarga\(/)
    // La única comparación de modo es sobre el plan que devolvió el módulo, no sobre la intención.
    expect(codigo).toMatch(/plan\.plan\.modo === 'nueva_vigencia'/)
    expect(codigo, 'la acción no puede mirar la intención por su cuenta')
      .not.toMatch(/intencion === /)
  })

  /** PostgREST devuelve `numeric` como string: sin convertir, la decisión se toma sobre un texto. */
  it('convierte el valor a número antes de decidir', () => {
    const conversion = codigo.indexOf('Number(actual.valor)')
    expect(conversion).toBeGreaterThan(-1)
    expect(conversion).toBeLessThan(codigo.indexOf('planDeCarga('))
  })

  it('cierra la vigencia anterior ANTES de abrir la nueva', () => {
    const cierre = codigo.indexOf('vigente_hasta: cierraEl')
    const alta = codigo.indexOf('vigente_desde: desde')
    expect(cierre).toBeGreaterThan(-1)
    expect(alta).toBeGreaterThan(cierre)
  })

  /**
   * Sin esto, un insert fallido deja la clave sin ninguna vigencia abierta.
   *
   * Se mira DENTRO del bloque `if (errorAlta)` y se exige que la reapertura sea una escritura de
   * verdad —un `await sb` que hace el update—, no sólo que la palabra aparezca. La primera versión
   * de este test buscaba el texto suelto y sobrevivió a una mutación que dejaba los nombres en su
   * sitio y reemplazaba la llamada por una promesa vacía.
   */
  it('si el alta falla, reabre la anterior con una escritura real', () => {
    const i = codigo.indexOf('if (errorAlta) {')
    expect(i, 'no existe el bloque de compensación').toBeGreaterThan(-1)
    const bloque = codigo.slice(i, codigo.indexOf('\n    return', i))

    expect(bloque, 'la reapertura no llega a la base')
      .toMatch(/await sb[\s\S]{0,200}\.update\(\{ vigente_hasta: null \}\)/)
    expect(bloque).toMatch(/\.eq\('id', actual\.id\)/)
  })

  /** Si tampoco se puede reabrir, la clave queda rota y hay que decirlo, no devolver un error genérico. */
  it('avisa explícitamente cuando la clave queda sin vigencia abierta', () => {
    expect(fuente).toMatch(/SIN vigencia/)
  })
})
