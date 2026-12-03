import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * Propiedades estructurales de la autoevaluación.
 *
 * Las tres que importan, y ninguna se puede probar con un test de comportamiento acá:
 *
 *   1. **Ningún permiso escribe una autoevaluación.** La habilita SER la persona evaluada. Si
 *      pasara a apoyarse en el alcance, RRHH —que alcanza a todos— podría autoevaluar por
 *      cualquiera, y la columna dejaría de ser la opinión de nadie.
 *   2. **Las respuestas del colaborador no viajan cuando la política las esconde.** Filtrarlas en
 *      la pantalla las dejaría en el HTML, donde se leen con "ver código fuente".
 *   3. **El promedio es sólo del evaluador.** Desde que hay dos columnas, promediar todo daría un
 *      número que no es ninguno de los dos — y saldría plausible, que es lo peor.
 */
describe('las acciones de autoevaluación', () => {
  const fuente = readFileSync('lib/rrhh/autoevaluacion-actions.ts', 'utf8')

  const codigo = (texto: string) => texto.split('\n')
    .filter(l => {
      const t = l.trimStart()
      return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
    })
    .join('\n')

  function bloque(nombre: string): string {
    const i = fuente.indexOf(`export async function ${nombre}`)
    expect(i, `no existe la acción ${nombre}`).toBeGreaterThan(-1)
    const j = fuente.indexOf('\nexport async function ', i + 1)
    return codigo(fuente.slice(i, j === -1 ? undefined : j))
  }

  it('encuentra las acciones del archivo', () => {
    const nombres = [...fuente.matchAll(/\nexport async function (\w+)/g)].map(m => m[1])
    expect(nombres).toEqual(['guardarAutoevaluacion', 'enviarAutoevaluacion'])
  })

  /** La regla que hace que la columna signifique algo. */
  it('la titularidad decide, y no un permiso ni el alcance', () => {
    const guard = codigo(fuente.slice(
      fuente.indexOf('async function exigirAutoevaluacion'),
      fuente.indexOf('export async function guardarAutoevaluacion'),
    ))
    expect(guard).toMatch(/esElEvaluado\(ambito, evaluacionId, email\)/)
    expect(guard).toMatch(/puedeAutoevaluarse\(/)
    expect(guard, 'no puede apoyarse en el alcance').not.toMatch(/alcanzaA\(/)
    expect(guard, 'no puede apoyarse en un permiso').not.toMatch(/perms\.can/)
  })

  it('las dos acciones pasan por ese guard antes de escribir', () => {
    for (const nombre of ['guardarAutoevaluacion', 'enviarAutoevaluacion']) {
      const c = bloque(nombre)
      const guard = c.indexOf('await exigirAutoevaluacion(')
      expect(guard, `${nombre} no llama al guard`).toBeGreaterThan(-1)
      for (const escritura of ['.upsert(', '.update(', '.insert(']) {
        const pos = c.indexOf(escritura)
        if (pos === -1) continue
        expect(guard, `${nombre}: ${escritura} antes del guard`).toBeLessThan(pos)
      }
    }
  })

  /** Sin el origen en el conflicto, la autoevaluación pisaría la respuesta del evaluador. */
  it('escribe con origen colaborador y desambigua la respuesta con él', () => {
    const c = bloque('guardarAutoevaluacion')
    expect(c).toMatch(/origen: 'colaborador'/)
    expect(c).toMatch(/guardarRespuestaDeEvaluacion\(/)
    // Ya no es un `upsert` con `onConflict`: la respuesta se busca por (evaluación, competencia,
    // ORIGEN) antes de actualizarla o crearla. Sin el origen en esa búsqueda, la autoevaluación
    // pisaría la respuesta del evaluador sobre la misma competencia.
    const ayudante = readFileSync('lib/rrhh/respuestas-evaluacion.ts', 'utf8')
    expect(ayudante).toMatch(/\.eq\('evaluacion_id', r\.evaluacionId\)/)
    expect(ayudante).toMatch(/\.eq\('competencia_nombre', r\.competenciaNombre\)/)
    expect(ayudante).toMatch(/\.eq\('origen', r\.origen\)/)
  })

  /** Enviar cierra la ventana: enviar a medias deja competencias en blanco para siempre. */
  it('enviar exige que esté completa, recalculado desde la base', () => {
    const c = bloque('enviarAutoevaluacion')
    expect(c).toMatch(/progresoAutoevaluacion\(/)
    expect(c).toMatch(/tabla\('rrhh_evaluacion_respuestas'/)
    expect(c).toMatch(/faltan\.length > 0/)
  })

  /** Entre leer y escribir pudo enviarse: sin esto la segunda pasada pisa la fecha de la primera. */
  it('enviar condiciona la escritura a que siga sin enviar', () => {
    // Con el cliente por empresa la condición va como `{ columna: null }` y se traduce a `IS NULL`.
    expect(bloque('enviarAutoevaluacion')).toMatch(/\{ autoevaluacion_enviada_el: null \}/)
  })
})

describe('la lectura de evaluaciones', () => {
  const fuente = readFileSync('lib/rrhh/desempeno-server.ts', 'utf8')
  const codigo = fuente.split('\n')
    .filter(l => {
      const t = l.trimStart()
      return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
    })
    .join('\n')

  /**
   * Filtrarlas en la pantalla las dejaría en el HTML que llega al navegador. El velo va donde va
   * el de `velarAjenas` en el calendario: en el servidor.
   */
  it('vela las respuestas del colaborador en el SERVIDOR', () => {
    expect(codigo).toMatch(/function velarAutoevaluaciones\(/)
    expect(codigo).toMatch(/filter\(r => r\.origen !== 'colaborador'\)/)
    // Y lo decide la misma función pura que dibuja la pantalla, no una condición escrita a mano.
    expect(codigo).toMatch(/veLaAutoevaluacion\(/)
  })

  it('getEvaluaciones exige el correo de quien consulta', () => {
    const firma = codigo.slice(
      codigo.indexOf('export async function getEvaluaciones('),
      codigo.indexOf('): Promise<EvaluacionResuelta[]>'),
    )
    expect(firma).toMatch(/miEmail: string/)
    expect(firma, 'el correo no puede ser opcional').not.toMatch(/miEmail\?:/)
  })

  /**
   * Promediar las dos columnas daría un número que no es el de la jefatura ni el de la persona, y
   * saldría plausible: nadie lo notaría.
   */
  it('el promedio y el progreso se calculan sólo con las del evaluador', () => {
    expect(codigo).toMatch(/const delEvaluador = rs\.filter\(r => r\.origen === 'evaluador'\)/)
    expect(codigo).toMatch(/global: calificacionGlobal\(delEvaluador\)/)
    expect(codigo).toMatch(/progreso: progresoEvaluacion\(delEvaluador, catalogo\)/)
  })
})
