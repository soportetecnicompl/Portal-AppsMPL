import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * Propiedades estructurales de las acciones del contrato.
 *
 * ── Qué quedó acá y qué se fue (PR 2A) ──
 *
 * Este archivo decía «ninguna se puede probar con un test de comportamiento en este repo —no hay
 * doble de Supabase—». Eso dejó de ser cierto: `lib/rrhh/contratos-documento-ambito.test.ts`
 * ejercita las tres acciones contra el doble compartido y comprueba lo que ESCRIBEN. Todo lo que
 * se pueda probar así se prueba allá, porque un test estructural pasa en verde sobre código que
 * nunca se ejecutó.
 *
 * Lo que se queda acá son las propiedades que no tienen forma de comportamiento observable: reglas
 * sobre CÓMO está escrita la acción —qué decide antes de qué, con qué se decide— que fallan en
 * silencio si se rompen porque el resultado sigue siendo el mismo hasta el día que no lo es:
 *
 *   1. **Sólo el titular firma.** Si `firmarContrato` pasara a apoyarse en el alcance, firmar
 *      seguiría funcionando y RRHH —que alcanza a todos— podría firmar por cualquiera. "Firmado"
 *      dejaría de probar nada, que es lo único para lo que existe.
 *   2. **Un contrato con datos sin resolver no se emite.** Si se perdiera la comprobación, se
 *      generaría un contrato que dice "con identidad número «FALTA: identidad»" y alguien lo
 *      firmaría.
 *   3. **El cuerpo y su huella se escriben juntos.** Una huella calculada sobre otra cosa no sirve
 *      para comparar nada, y nadie lo notaría hasta que hiciera falta.
 */
describe('las acciones del contrato como documento', () => {
  const fuente = readFileSync('lib/rrhh/contratos-documento-actions.ts', 'utf8')

  function bloque(nombre: string): string {
    const i = fuente.indexOf(`export async function ${nombre}`)
    expect(i, `no existe la acción ${nombre}`).toBeGreaterThan(-1)
    const j = fuente.indexOf('\nexport async function ', i + 1)
    return fuente.slice(i, j === -1 ? undefined : j)
  }

  /** Sólo el código: los comentarios explican las reglas y no cuentan como implementación. */
  function codigo(texto: string): string {
    return texto.split('\n')
      .filter(l => {
        const t = l.trimStart()
        return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
      })
      .join('\n')
  }

  const ACCIONES = ['generarContratoDocumento', 'firmarContrato', 'guardarPlantillaContrato']

  it('encuentra las acciones del archivo', () => {
    const nombres = [...fuente.matchAll(/\nexport async function (\w+)/g)].map(m => m[1])
    expect(nombres).toEqual(ACCIONES)
  })

  it('toda acción llama al guard antes de tocar la base', () => {
    for (const nombre of ACCIONES) {
      const c = codigo(bloque(nombre))
      const guard = c.indexOf('await requireRrhhPerms(')
      expect(guard, `${nombre} no llama al guard`).toBeGreaterThan(-1)
      const cliente = c.indexOf('getSupabase()')
      if (cliente !== -1) {
        expect(guard, `${nombre}: getSupabase() antes del guard`).toBeLessThan(cliente)
      }
    }
  })

  /** El texto lleva el salario adentro: emitirlo sin el permiso sería la puerta de atrás al sueldo. */
  it('generar exige canEdit Y compensación', () => {
    const c = codigo(bloque('generarContratoDocumento'))
    expect(c).toMatch(/!perms\.canEdit/)
    expect(c).toMatch(/!perms\.canSeeCompensation/)
  })

  it('generar no emite un contrato con marcadores sin resolver', () => {
    const c = codigo(bloque('generarContratoDocumento'))
    expect(c).toMatch(/listoParaEnviar\(/)
    // La comprobación va ANTES de escribir: si no, no protege nada.
    const check = c.indexOf('listoParaEnviar(')
    for (const escritura of ['.insert(', '.update(']) {
      const pos = c.indexOf(escritura)
      if (pos === -1) continue
      expect(check, `la escritura ${escritura} ocurre antes de comprobar`).toBeLessThan(pos)
    }
  })

  /** Una huella calculada sobre otro texto no sirve para comparar nada. */
  it('el cuerpo que se guarda es el mismo que se hashea', () => {
    const c = codigo(bloque('generarContratoDocumento'))
    expect(c).toMatch(/cuerpo:\s*resolucion\.cuerpo/)
    expect(c).toMatch(/hash:\s*hashDeContrato\(resolucion\.cuerpo\)/)
  })

  /** Regenerar un firmado cambiaría lo que alguien ya firmó. La base también lo impide. */
  it('generar se niega sobre un contrato ya firmado', () => {
    expect(codigo(bloque('generarContratoDocumento'))).toMatch(/estado === 'firmado'/)
  })

  /**
   * ── La que más importa ──
   * Firmar NO mira ningún permiso: mira la identidad. Un administrador alcanza a todos, así que
   * apoyarse en el alcance dejaría que firmara por cualquiera.
   */
  it('firmar decide por identidad y no por permiso', () => {
    const c = codigo(bloque('firmarContrato'))
    expect(c).toMatch(/miColaboradorId\(/)
    expect(c).toMatch(/esElTitular:\s*mio !== null && mio === dueno/)
    expect(c, 'firmar no puede apoyarse en el alcance').not.toMatch(/alcanzaA\(/)
    expect(c, 'firmar no puede apoyarse en un permiso').not.toMatch(/perms\./)
  })

  /** La misma función pura que usa la pantalla: si la pantalla tuviera la suya, sería la que manda. */
  it('firmar usa puedeFirmar y no una regla propia', () => {
    expect(codigo(bloque('firmarContrato'))).toMatch(/puedeFirmar\(/)
  })

  /**
   * Entre leer y escribir alguien pudo firmarlo: sin esto la segunda firma pisa la primera.
   *
   * La propiedad no cambió con el PR 2A, cambió cómo se escribe la consulta: la condición dejó de
   * ser un `.eq('estado', 'enviado')` encadenado a mano y pasa a ser la condición extra de
   * `db.escribir`, que la pone en el WHERE Y cuenta las filas tocadas. Lo que garantizaba el
   * `.select('id')` suelto —que cero filas no se reporte como éxito— ahora lo garantiza el
   * envoltorio, y lo prueba `lib/empresas/cliente.test.ts` una vez para todas.
   */
  it('firmar escribe condicionado al estado enviado, por el cliente con ámbito', () => {
    const cuerpo = codigo(bloque('firmarContrato'))
    expect(cuerpo, 'la escritura volvió a un .update() suelto').toContain('db.escribir(')
    expect(cuerpo, 'se perdió la condición de carrera').toMatch(/\{\s*estado:\s*'enviado'\s*\}/)
    expect(cuerpo).toContain("'rrhh_contratos_documento'")
  })

  /** La plantilla es el contrato que va a firmar todo el mundo: no la edita quien ve un equipo. */
  it('guardar la plantilla exige canEdit y alcance total', () => {
    const c = codigo(bloque('guardarPlantillaContrato'))
    expect(c).toMatch(/!perms\.canEdit/)
    expect(c).toMatch(/alcance\.tipo !== 'todos'/)
  })
})
