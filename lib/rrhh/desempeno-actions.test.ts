import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * Propiedades ESTRUCTURALES de las acciones de desempeño y disciplina.
 *
 * Las dos que más importan son compuertas que ningún permiso salta, y las dos se pueden desarmar sin
 * que nada deje de "funcionar":
 *
 *   1. **Nadie se evalúa a sí mismo.** Si alguien cambiara `puedeEvaluar` por un `canCreate` a secas,
 *      crear evaluaciones seguiría funcionando — y un colaborador podría evaluarse y firmarse solo,
 *      porque tiene `canCreate` desde el Incremento 2 para pedir sus vacaciones.
 *   2. **Sólo el evaluado firma.** Si `firmarEvaluacion` pasara a exigir `canEdit` en vez de comparar
 *      correos, firmar seguiría funcionando y la firma dejaría de probar nada.
 *
 * Y una tercera, más silenciosa: que `enviarEvaluacion` recalcule si está completa DESDE LA BASE en
 * vez de creerle a la pantalla.
 */
describe('las acciones de desempeño', () => {
  const fuente = readFileSync('lib/rrhh/desempeno-actions.ts', 'utf8')

  function bloque(nombre: string): string {
    const i = fuente.indexOf(`export async function ${nombre}`)
    expect(i, `no existe la acción ${nombre}`).toBeGreaterThan(-1)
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

  const ACCIONES = [
    'crearEvaluacion', 'guardarRespuesta', 'enviarEvaluacion', 'firmarEvaluacion',
    'eliminarEvaluacion', 'registrarAmonestacion', 'registrarDescargo', 'eliminarAmonestacion',
  ]

  it('todas las acciones pasan por el guard antes de tocar la base', () => {
    for (const nombre of ACCIONES) {
      const c = codigo(bloque(nombre))
      const guard = c.indexOf('requireRrhhPerms')
      expect(guard, `${nombre} no llama al guard`).toBeGreaterThan(-1)

      const primerAcceso = c.indexOf('getSupabase()')
      if (primerAcceso > -1) {
        expect(guard, `${nombre} toca la base antes del guard`).toBeLessThan(primerAcceso)
      }
    }
  })

  it('todas comprueban el alcance sobre el colaborador', () => {
    // `firmarEvaluacion` es la excepción y por eso va aparte: no se apoya en el alcance sino en la
    // identidad, que es MÁS estricto — comparar el correo de la sesión con el del padrón.
    for (const nombre of ACCIONES.filter(n => n !== 'firmarEvaluacion')) {
      expect(codigo(bloque(nombre)), `${nombre} no comprueba el alcance`).toContain('alcanzaA(alcance')
    }
  })

  // ── Compuerta 1: nadie se evalúa a sí mismo ──
  it('crearEvaluacion llama a puedeEvaluar ANTES de insertar', () => {
    const c = codigo(bloque('crearEvaluacion'))
    const compuerta = c.indexOf('puedeEvaluar(')
    const insert = c.indexOf("db.insertar('rrhh_evaluaciones'")

    expect(compuerta, 'no pasa por puedeEvaluar').toBeGreaterThan(-1)
    expect(insert, 'no inserta').toBeGreaterThan(-1)
    expect(compuerta, 'inserta antes de comprobar quién evalúa a quién').toBeLessThan(insert)
  })

  it('la comparación usa el correo del PADRÓN, no uno que venga de la pantalla', () => {
    const c = codigo(bloque('crearEvaluacion'))
    // `correoDe` lee de `employees`. Recibir el correo por parámetro dejaría que el cliente eligiera
    // con quién se compara, que es la forma más simple de saltarse la compuerta. El primer
    // argumento es el ámbito (Incremento 1 del multiempresa): sigue siendo el mismo `employeeId`
    // de `datos`, resuelto por el servidor, el que decide de quién es el correo.
    expect(c).toContain('correoDe(ambito, datos.employeeId)')
    expect(c).toContain('puedeEvaluar(email, correo)')
  })

  it("el helper que lee el correo consulta 'employees' y una sola columna", () => {
    const i = fuente.indexOf('async function correoDe')
    expect(i, 'no existe correoDe').toBeGreaterThan(-1)
    const c = codigo(fuente.slice(i, fuente.indexOf('\nexport async function ', i)))
    // Desde el Incremento 2 (Task 2) la lectura pasa por `db.tabla(...)`, que ya viene acotada por
    // ámbito, en vez de `getSupabase().from('employees')` + `aplicarAmbito` aparte.
    expect(c).toContain("db.tabla('employees', 'email')")
    expect(c).not.toContain("select('*')")
  })

  // ── Compuerta 2: sólo el evaluado firma ──
  it('firmarEvaluacion decide por identidad y no por permiso', () => {
    const c = codigo(bloque('firmarEvaluacion'))

    expect(c).toContain('puedeFirmar(')
    expect(c).toContain('normalizarEmail')
    // Lo que NO puede aparecer: un permiso que sustituya la comparación de correos. Si algún día
    // hace falta un permiso ADEMÁS, este test hay que revisarlo a conciencia — no relajarlo.
    expect(c).not.toContain('perms.canEdit')
    expect(c).not.toContain('perms.canApprove')
  })

  it('la firma se compara contra el correo del padrón que trajo la evaluación', () => {
    const c = codigo(bloque('firmarEvaluacion'))
    expect(c).toContain('evaluacion.colaborador_email')
  })

  // ── Compuerta 3: lo completo se recalcula desde la base ──
  it('enviarEvaluacion recalcula desde la base y no desde parámetros', () => {
    const c = codigo(bloque('enviarEvaluacion'))
    const lectura = c.indexOf('await getEvaluacion(ambito, id)')
    const decision = c.indexOf('puedeEnviar(')

    expect(lectura, 'no relee la evaluación de la base').toBeGreaterThan(-1)
    expect(decision, 'no llama a puedeEnviar').toBeGreaterThan(lectura)
    // Las dos cosas que decide `puedeEnviar` salen del objeto releído, no de argumentos.
    expect(c).toContain('puedeEnviar(evaluacion.respuestas, evaluacion.catalogo)')
  })

  it('una evaluación enviada o firmada ya no se puede modificar', () => {
    // Sin esto, el colaborador firmaría una cosa y el expediente guardaría otra.
    expect(codigo(bloque('guardarRespuesta'))).toContain("evaluacion.estado !== 'borrador'")
  })

  it('sólo se borra un borrador', () => {
    expect(codigo(bloque('eliminarEvaluacion'))).toContain("evaluacion.estado !== 'borrador'")
  })

  // ── Amonestaciones ──
  it('registrarAmonestacion valida ANTES de insertar', () => {
    const c = codigo(bloque('registrarAmonestacion'))
    const validacion = c.indexOf('validarAmonestacion(')
    const insert = c.indexOf("db.insertar('rrhh_amonestaciones'")

    expect(validacion, 'no valida').toBeGreaterThan(-1)
    expect(validacion, 'inserta antes de validar').toBeLessThan(insert)
  })

  it('registrar una amonestación exige canEdit; evaluar sólo canCreate', () => {
    // Es la respuesta a la pregunta abierta 4: una jefatura evalúa a su equipo (canCreate) y NO
    // amonesta (canEdit, que no tiene). Invertirlo cambia quién puede hacer qué sin que nada falle.
    expect(codigo(bloque('registrarAmonestacion'))).toContain('perms.canEdit')
    expect(codigo(bloque('crearEvaluacion'))).toContain('perms.canCreate')
    expect(codigo(bloque('crearEvaluacion'))).not.toContain('perms.canEdit')
  })

  it('el descargo lo puede escribir RRHH o la propia persona, y nadie más', () => {
    const c = codigo(bloque('registrarDescargo'))
    expect(c).toContain('esLaPersona')
    expect(c).toContain('!perms.canEdit && !esLaPersona')
  })

  it('borrar una amonestación exige el permiso más alto', () => {
    expect(codigo(bloque('eliminarAmonestacion'))).toContain('perms.canDelete')
  })
})
