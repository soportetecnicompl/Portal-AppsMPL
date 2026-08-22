import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { CAMPOS_COMPENSACION } from './compensacion'

/**
 * Este test no prueba comportamiento: prueba una PROPIEDAD ESTRUCTURAL del archivo de acciones
 * que el compilador no puede ver.
 *
 * La regla es: toda acción que escriba una columna de compensación tiene que pedir el permiso
 * `compensacion: true` al guard. Es fácil de cumplir y fácil de olvidar — se olvida el día que
 * alguien agrega un campo de salario a una acción que ya existía y no se acuerda de subir el
 * permiso. Ese olvido no rompe nada visible: simplemente deja a un analista sin
 * canSeeCompensation escribiendo sueldos.
 *
 * Es el mismo tipo de red que lib/portal-admin/permisos.test.ts, y existe por la misma razón:
 * la regresión de can_approve pasó desapercibida porque nadie estaba mirando.
 */
describe('las acciones que tocan compensación piden el permiso', () => {
  const fuente = readFileSync('lib/rrhh/expediente-actions.ts', 'utf8')

  /** Parte el archivo en bloques por función exportada. */
  function funcionesExportadas(): { nombre: string; cuerpo: string }[] {
    const partes = fuente.split(/\nexport async function /).slice(1)
    return partes.map(p => ({
      nombre: p.slice(0, p.indexOf('(')),
      cuerpo: p,
    }))
  }

  const funciones = funcionesExportadas()

  /**
   * La lista explícita es a propósito: obliga a que agregar una acción sea un acto consciente y
   * no algo que pasa desapercibido. Cuando este test falla por una acción nueva, la pregunta que
   * hay que responder es si esa acción necesita `compensacion: true`.
   */
  it('encuentra las acciones del archivo', () => {
    expect(funciones.map(f => f.nombre)).toEqual([
      'guardarDatosPersonales',
      'guardarDatosBancarios',
      'abrirContrato',
      'registrarMovimiento',
      'asignarJefe',
    ])
  })

  it('toda acción que escribe una columna de compensación exige el permiso', () => {
    for (const { nombre, cuerpo } of funciones) {
      // Solo el código: los comentarios mencionan "salario" para explicar, y no cuentan.
      const codigo = cuerpo
        .split('\n')
        .filter(l => !l.trimStart().startsWith('*') && !l.trimStart().startsWith('//') && !l.trimStart().startsWith('/*'))
        .join('\n')

      const tocaCompensacion = CAMPOS_COMPENSACION.some(campo =>
        new RegExp(`\\b${campo}\\b`).test(codigo),
      )
      if (!tocaCompensacion) continue

      expect(codigo, `${nombre} toca compensación y no pide compensacion: true`)
        .toMatch(/compensacion:\s*true/)
    }
  })

  it('toda acción llama al guard antes de escribir', () => {
    for (const { nombre, cuerpo } of funciones) {
      expect(cuerpo, `${nombre} no llama a exigir()`).toMatch(/await exigir\(/)
      // El guard va ANTES de la primera escritura: si no, el chequeo no protege nada.
      const posGuard = cuerpo.indexOf('await exigir(')
      for (const escritura of ['.upsert(', '.insert(', '.update(', '.delete(']) {
        const pos = cuerpo.indexOf(escritura)
        if (pos === -1) continue
        expect(posGuard, `${nombre}: ${escritura} aparece antes del guard`).toBeLessThan(pos)
      }
    }
  })

  /** El guard es el único camino: nadie puede saltarse `exigir` llamando directo a Supabase. */
  it('ninguna acción usa getSupabase antes de haber llamado al guard', () => {
    for (const { nombre, cuerpo } of funciones) {
      const posGuard = cuerpo.indexOf('await exigir(')
      const posCliente = cuerpo.indexOf('getSupabase()')
      if (posCliente === -1) continue
      expect(posGuard, `${nombre}: getSupabase() antes del guard`).toBeLessThan(posCliente)
    }
  })
})
