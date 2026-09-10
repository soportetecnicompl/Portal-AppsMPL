import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const FUENTE = readFileSync('components/it-manager/employees-view.tsx', 'utf8')

/**
 * Las líneas donde `clave` aparece como propiedad que se ESCRIBE (`clave:`), no como lectura
 * (`e.clave`). El `(^|[^a-z_])` delante es lo que impide que `dept` cace a `departamento_id`.
 */
function escrituras(clave: string): string[] {
  const re = new RegExp('(^|[^a-z_])' + clave + ':')
  return FUENTE.split('\n').map(l => l.trim()).filter(l => re.test(l))
}

/**
 * `handleSave` manda `form` ENTERO a `updateEmployee`, así que toda clave que viva en `form` es una
 * columna que este formulario escribe en cada guardado, la edite o no.
 *
 * Mientras `empleadoCampos` de lib/it-manager/schemas.ts no declaraba la capa organizacional, esas
 * claves viajaban y zod las descartaba: eran inofensivas. Al declararlas pasan a escribirse de
 * verdad — y las que el formulario no edita se escribirían con el valor que tenían cuando se ABRIÓ
 * el modal. Si RRHH cambia el jefe o el puesto de alguien mientras un técnico de IT tiene la ficha
 * abierta, al guardar IT repondría el valor viejo sin que nadie lo pida.
 *
 * Por eso la regla es: el formulario sólo lleva en `form` lo que de verdad edita.
 */
describe('employees-view sólo escribe las columnas que edita', () => {
  /**
   * `dept` tiene UN SOLO autor: el trigger `b_rrhh_sincronizar_dept`
   * (supabase/migrations/20260821000003_rrhh_sync_dept.sql), que desnormaliza el nombre del
   * catálogo cuando `departamento_id` no es nulo. El <input> de texto libre ya se había
   * reemplazado por el <select> del catálogo, pero `dept` se quedó viajando en `form` con el valor
   * viejo: al elegir «Sin departamento» el trigger no lo toca —sólo escribe cuando hay
   * `departamento_id`— y el update reponía el nombre del departamento anterior sobre una fila que
   * acababa de desligarse.
   */
  it('no escribe dept: lo desnormaliza el trigger desde departamento_id', () => {
    expect(escrituras('dept')).toEqual([])
  })

  /**
   * Estas cuatro se administran en /portales/rrhh y este formulario no tiene un solo control para
   * ellas. `empresa_id` además la resuelve el trigger `a_rrhh_empresa_por_defecto` en el alta.
   *
   * `estado_laboral` es la sexta de la capa organizacional y NO está en esta lista a propósito: el
   * PR #67 le agrega un <select> propio. En cuanto el formulario lo edite, escribirlo es correcto
   * y la regla de arriba se cumple igual. La regla es "sólo lo que edita", no "nada de RRHH".
   */
  it.each(['empresa_id', 'puesto_id', 'jefe_id', 'tipo_contrato'])(
    'no escribe %s: no tiene control y RRHH es quien la administra',
    clave => { expect(escrituras(clave)).toEqual([]) },
  )

  /** El contraste: `departamento_id` SÍ se escribe, porque el <select> del catálogo sí lo edita. */
  it('escribe departamento_id, que es lo único organizacional que edita', () => {
    expect(FUENTE).toContain("setField('departamento_id'")
    expect(escrituras('departamento_id').length).toBeGreaterThan(0)
  })

  /** Las lecturas de `dept` siguen: seis lugares lo muestran y ninguno debe romperse. */
  it('sigue leyendo dept para mostrarlo', () => {
    expect(FUENTE).toContain('.dept')
  })
})
