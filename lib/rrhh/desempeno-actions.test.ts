import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  bloqueoEvaluacionesAnteriores, EVALUACIONES_ANTERIORES_SOLO_LECTURA, MENSAJE_EVALUACIONES_ANTERIORES,
} from './desempeno'

// Dobles para el test de comportamiento del bloqueo: cada dependencia que toca la base es un espía,
// y el test comprueba que ninguno se llamó.
const m = vi.hoisted(() => ({
  guard: vi.fn(),
  tocaBase: vi.fn(),
  revalidatePath: vi.fn(),
}))
vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }))
vi.mock('./guard', () => ({ requireRrhhPerms: m.guard }))
vi.mock('@/lib/empresas/cliente', () => ({ clienteConAmbito: (...a: unknown[]) => m.tocaBase('clienteConAmbito', ...a) }))
vi.mock('@/lib/empresas/guard', () => ({ empresaDelSolicitante: (...a: unknown[]) => m.tocaBase('empresaDelSolicitante', ...a) }))
vi.mock('./desempeno-server', () => ({
  getEvaluacion: (...a: unknown[]) => m.tocaBase('getEvaluacion', ...a),
  getAmonestacion: (...a: unknown[]) => m.tocaBase('getAmonestacion', ...a),
}))
vi.mock('./empresa-del-colaborador', () => ({ empresaDelColaborador: (...a: unknown[]) => m.tocaBase('empresaDelColaborador', ...a) }))
vi.mock('./respuestas-evaluacion', () => ({ guardarRespuestaDeEvaluacion: (...a: unknown[]) => m.tocaBase('guardarRespuestaDeEvaluacion', ...a) }))
vi.mock('./avisos-server', () => ({ avisarEvaluacionEnviada: (...a: unknown[]) => m.tocaBase('avisarEvaluacionEnviada', ...a) }))

describe('bloqueoEvaluacionesAnteriores', () => {
  it('devuelve el mensaje con la constante activa y null apagada', () => {
    expect(bloqueoEvaluacionesAnteriores(true)).toEqual({ ok: false, error: MENSAJE_EVALUACIONES_ANTERIORES })
    expect(bloqueoEvaluacionesAnteriores(false)).toBeNull()
    expect(MENSAJE_EVALUACIONES_ANTERIORES).toBe(
      'Esta evaluación pertenece al flujo anterior y ya no se puede modificar. Usa Mis evaluaciones.',
    )
    expect(EVALUACIONES_ANTERIORES_SOLO_LECTURA).toBe(true)
    expect(bloqueoEvaluacionesAnteriores()).toEqual({ ok: false, error: MENSAJE_EVALUACIONES_ANTERIORES })
  })
})

describe('el bloqueo de las acciones de evaluación vieja', () => {
  beforeEach(() => {
    m.tocaBase.mockReset()
    m.guard.mockReset()
    m.guard.mockResolvedValue({
      email: 'jefa@mpl.hn',
      perms: { canCreate: true, canEdit: true, canDelete: true },
      alcance: { tipo: 'todos' },
      ambito: { tipo: 'una', empresaId: 'emp-mpl' },
    })
  })

  it('cada acción de evaluación vieja devuelve el mensaje y no toca la base', async () => {
    const a = await import('./desempeno-actions')
    const llamadas: [string, () => Promise<unknown>][] = [
      ['crearEvaluacion', () => a.crearEvaluacion({ employeeId: 'e1', periodo: '2026-S1' })],
      ['guardarRespuesta', () => a.guardarRespuesta('ev1', { competenciaId: 'c1', calificacion: 3 })],
      ['enviarEvaluacion', () => a.enviarEvaluacion('ev1')],
      ['firmarEvaluacion', () => a.firmarEvaluacion('ev1')],
      ['eliminarEvaluacion', () => a.eliminarEvaluacion('ev1')],
    ]
    for (const [nombre, llamar] of llamadas) {
      expect(await llamar(), nombre).toEqual({ ok: false, error: MENSAJE_EVALUACIONES_ANTERIORES })
    }
    expect(m.guard).toHaveBeenCalledTimes(llamadas.length)
    expect(m.tocaBase).not.toHaveBeenCalled()
  })
})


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

  it('el bloqueo va después del guard y antes de leer la base', () => {
    for (const nombre of ['crearEvaluacion', 'guardarRespuesta', 'enviarEvaluacion', 'firmarEvaluacion', 'eliminarEvaluacion']) {
      const c = codigo(bloque(nombre))
      const guard = c.indexOf('await requireRrhhPerms()')
      const bloqueo = c.indexOf('const bloqueo = bloqueoEvaluacionesAnteriores()')
      expect(guard, `${nombre} no llama al guard`).toBeGreaterThan(-1)
      expect(bloqueo, `${nombre} no consulta el bloqueo`).toBeGreaterThan(guard)
      expect(c.slice(bloqueo), `${nombre}: el bloqueo no devuelve`).toMatch(/^const bloqueo = bloqueoEvaluacionesAnteriores\(\)\s*\n\s*if \(bloqueo\) return bloqueo/)
      for (const lectura of ['getEvaluacion(', 'clienteConAmbito(', 'correoDe(', 'empresaDelSolicitante(', 'getSupabase(']) {
        const pos = c.indexOf(lectura)
        if (pos === -1) continue
        expect(bloqueo, `${nombre}: ${lectura} antes del bloqueo`).toBeLessThan(pos)
      }
    }
  })

  it('las acciones de amonestaciones no consultan el bloqueo', () => {
    for (const nombre of ['registrarAmonestacion', 'registrarDescargo', 'eliminarAmonestacion']) {
      expect(bloque(nombre), `${nombre} no puede bloquearse`).not.toContain('bloqueoEvaluacionesAnteriores')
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
