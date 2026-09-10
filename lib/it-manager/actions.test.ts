import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * Propiedades ESTRUCTURALES de las acciones de IT Manager. Mismo enfoque que
 * `lib/rrhh/edicion-actions.test.ts`: estas acciones piden sesión y cliente de Supabase, así que
 * instanciarlas en una prueba costaría más de lo que mide. Se lee el fuente y se dice qué NO cubre.
 */

function bloque(archivo: string, nombre: string): string {
  const fuente = readFileSync(archivo, 'utf8')
  const i = fuente.indexOf(`export async function ${nombre}`)
  expect(i, `no existe la acción ${nombre} en ${archivo}`).toBeGreaterThan(-1)
  const j = fuente.indexOf('\nexport async function ', i + 1)
  return fuente.slice(i, j === -1 ? undefined : j)
}

/** Sólo el código: los comentarios explican las decisiones y no cuentan como implementación. */
function codigo(texto: string): string {
  return texto.split('\n')
    .filter(l => {
      const t = l.trimStart()
      return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
    })
    .join('\n')
}

const ACTIONS = 'lib/it-manager/actions.ts'

describe('updateEmployee', () => {
  const c = codigo(bloque(ACTIONS, 'updateEmployee'))

  /**
   * `empleadoEditarSchema` valida que `jefe_id` sea un uuid, pero NO puede saber de quién es la
   * fila: zod recibe el cuerpo, no el `id` de la ruta. La comparación sólo se puede hacer acá.
   *
   * Sin esto la fila llega al CHECK `employees_jefe_no_es_si_mismo` y Supabase devuelve un 23514
   * que `falla()` no traduce: al usuario le sale un error de base de datos en crudo.
   *
   * NO cubre el ciclo de dos (A jefe de B, B jefe de A): eso necesita consultar la base y lo
   * absorbe `lib/rrhh/alcance.ts`, que camina el organigrama con un conjunto de visitados.
   */
  it('rechaza que un empleado sea su propio jefe antes de llegar a la base', () => {
    expect(c).toContain('parsed.data.jefe_id === id')
  })

  /** Si la comprobación quedara después del update, la fila ya habría reventado contra el CHECK. */
  it('lo comprueba ANTES del update', () => {
    const comprobacion = c.indexOf('parsed.data.jefe_id === id')
    const update = c.indexOf(".from('employees').update(")
    expect(comprobacion).toBeGreaterThan(-1)
    expect(update).toBeGreaterThan(-1)
    expect(comprobacion).toBeLessThan(update)
  })
})
