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
      'guardarIdentidad',
      'guardarContacto',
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

  /**
   * Las acciones que NO pasan por `exigir()`, con el motivo escrito.
   *
   * `exigir` exige `canEdit`, y hay exactamente una escritura del expediente que un colaborador
   * sin ese permiso tiene que poder hacer: la de sus propios datos de contacto. Esa excepción vive
   * acá, enumerada, para que agregar una segunda sea imposible por descuido — el test de abajo
   * falla si aparece otra.
   */
  const SIN_EXIGIR = ['guardarContacto']

  /** Dónde empieza a estar protegida una función: el guard que efectivamente usa. */
  function posicionDelGuard(cuerpo: string): number {
    const conExigir = cuerpo.indexOf('await exigir(')
    return conExigir !== -1 ? conExigir : cuerpo.indexOf('await requireRrhhPerms(')
  }

  it('toda acción llama a un guard antes de escribir', () => {
    for (const { nombre, cuerpo } of funciones) {
      const posGuard = posicionDelGuard(cuerpo)
      expect(posGuard, `${nombre} no llama a ningún guard`).toBeGreaterThanOrEqual(0)

      // El guard va ANTES de la primera escritura: si no, el chequeo no protege nada.
      // `escribirExpediente(` cuenta como escritura: es el escritor privado de la tabla, y sin
      // nombrarlo acá una acción podría delegarle el upsert y saltarse esta comprobación.
      for (const escritura of ['.upsert(', '.insert(', '.update(', '.delete(', 'escribirExpediente(']) {
        const pos = cuerpo.indexOf(escritura)
        if (pos === -1) continue
        expect(posGuard, `${nombre}: ${escritura} aparece antes del guard`).toBeLessThan(pos)
      }
    }
  })

  /** El guard es el único camino: nadie puede saltárselo llamando directo a Supabase. */
  it('ninguna acción usa getSupabase antes de haber llamado al guard', () => {
    for (const { nombre, cuerpo } of funciones) {
      const posCliente = cuerpo.indexOf('getSupabase()')
      if (posCliente === -1) continue
      expect(posicionDelGuard(cuerpo), `${nombre}: getSupabase() antes del guard`)
        .toBeLessThan(posCliente)
    }
  })

  /**
   * ── La excepción del autoservicio, acotada ──
   *
   * Sólo `guardarContacto` puede correr sin `canEdit`, y a cambio tiene que hacer las dos cosas
   * que `exigir()` haría por ella: comprobar el ALCANCE y resolver quién es la persona de la
   * sesión contra el padrón. Si resolviera "es mío" mirando el `employeeId` que le llega,
   * cualquiera con la sesión abierta se declararía dueño de un expediente ajeno.
   */
  it('sólo las acciones enumeradas se saltan exigir(), y comprueban alcance y titularidad', () => {
    for (const { nombre, cuerpo } of funciones) {
      if (cuerpo.includes('await exigir(')) {
        expect(SIN_EXIGIR, `${nombre} usa exigir(): no debería estar en la lista`).not.toContain(nombre)
        continue
      }
      expect(SIN_EXIGIR, `${nombre} se salta exigir() sin estar enumerada`).toContain(nombre)
      expect(cuerpo, `${nombre} no comprueba el alcance`).toMatch(/alcanzaA\(/)
      expect(cuerpo, `${nombre} decide la titularidad sin resolver el correo de la sesión`)
        .toMatch(/miColaboradorId\(/)
      // Y el resultado de esa resolución tiene que COMPARARSE con el expediente que se está
      // escribiendo. Llamar a `miColaboradorId` y no usar su respuesta pasaría la línea de arriba
      // dejando la puerta abierta.
      expect(cuerpo, `${nombre} no compara la persona de la sesión con el expediente`)
        .toMatch(/miColaboradorId\([^)]*\)[\s\S]{0,200}===\s*employeeId/)
    }
  })

  /**
   * ── Un solo escritor del expediente ──
   *
   * `actualizado_por_email` sólo sirve si NINGUNA escritura se olvida de ponerlo, y la forma de
   * garantizarlo no es acordarse: es que haya un único lugar que escriba la tabla. Este test es lo
   * que impide que la próxima acción abra su propio upsert.
   */
  it('rrhh_expediente se escribe en un solo lugar, y es privado', () => {
    const escritores = [...fuente.matchAll(/from\('rrhh_expediente'\)/g)]
    expect(escritores).toHaveLength(1)
    expect(fuente).toMatch(/\nasync function escribirExpediente\(/)
    expect(fuente, 'escribirExpediente no puede ser una server action pública')
      .not.toMatch(/export async function escribirExpediente\(/)
    expect(fuente).toMatch(/actualizado_por_email: email/)
  })
})
