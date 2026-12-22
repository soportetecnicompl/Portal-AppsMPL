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
      'guardarCorreoPersonal',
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

  /**
   * Los verbos de escritura, los crudos de PostgREST y los del cliente con ámbito.
   *
   * Los del cliente NO estaban, y eso casi convierte este test en un adorno: C-A5 migró los tres
   * `.insert(` de `rrhh_movimientos` a `insertarEnEmpresa`, y con la lista vieja el `continue` de
   * abajo dejaba a `abrirContrato`, `registrarMovimiento` y `asignarJefe` sin NINGUNA escritura
   * que mirar — tres aserciones en verde que ya no afirmaban nada. Un test que se afloja al
   * migrar es peor que no tenerlo: dice que la garantía sigue.
   *
   * `escribirExpediente(` cuenta: es el escritor privado de la tabla, y sin nombrarlo acá una
   * acción podría delegarle el upsert y saltarse esta comprobación.
   */
  const ESCRITURAS = [
    '.upsert(', '.insert(', '.update(', '.delete(',
    '.insertar(', '.insertarEnEmpresa(', '.upsertarEnEmpresa(',
    '.escribir(', '.borrar(', '.borrarDonde(', '.borrarConCodigo(', '.upsertarDeDerivacion(',
    'escribirExpediente(',
  ]

  /**
   * Y que la lista no se quede atrás en silencio: si alguien agrega un verbo de escritura a
   * `ClienteConAmbito` y no lo nombra acá, el `continue` de arriba lo deja pasar. El cliente
   * declara sus verbos en una interfaz; acá se comparan con los que esta lista cubre.
   */
  it('la lista de escrituras cubre todos los verbos del cliente con ámbito', () => {
    const cliente = readFileSync('lib/empresas/cliente.ts', 'utf8')
    const interfaz = cliente.slice(
      cliente.indexOf('export interface ClienteConAmbito'),
      cliente.indexOf('export type Condiciones'),
    )
    expect(interfaz.length, 'no se encontró la interfaz del cliente').toBeGreaterThan(0)
    const verbos = [...interfaz.matchAll(/^ {2}([a-zA-Z]+)\(/gm)].map(m => m[1])
    expect(verbos.length, 'no se encontró ningún verbo en la interfaz').toBeGreaterThan(4)
    const faltan = verbos
      .filter(v => v !== 'tabla')
      .filter(v => !ESCRITURAS.includes(`.${v}(`))
    expect(faltan, 'verbos de escritura del cliente que esta lista no mira').toEqual([])
  })

  it('toda acción llama a un guard antes de escribir', () => {
    for (const { nombre, cuerpo } of funciones) {
      const posGuard = posicionDelGuard(cuerpo)
      expect(posGuard, `${nombre} no llama a ningún guard`).toBeGreaterThanOrEqual(0)

      // Y que quede alguna: con cero escrituras encontradas el bucle de abajo no afirma nada.
      const escrituras = ESCRITURAS.filter(e => cuerpo.includes(e))
      expect(escrituras.length, `${nombre}: ninguna escritura reconocida`).toBeGreaterThan(0)

      // El guard va ANTES de la primera escritura: si no, el chequeo no protege nada.
      for (const escritura of escrituras) {
        const pos = cuerpo.indexOf(escritura)
        expect(posGuard, `${nombre}: ${escritura} aparece antes del guard`).toBeLessThan(pos)
      }
    }
  })

  /**
   * El guard es el único camino: nadie puede saltárselo abriendo un cliente antes.
   *
   * `clienteConAmbito(` cuenta igual que `getSupabase()`, y por dos razones: es el otro camino a
   * la base, y su argumento es el ámbito que el guard devuelve —abrirlo antes significaría
   * sacarlo de otro lado—. Sin él, C-A5 habría dejado a `registrarMovimiento` sin sujeto: su
   * `getSupabase()` desapareció al migrar y el `continue` la sacaba del test en silencio.
   */
  it('ninguna acción abre un cliente antes de haber llamado al guard', () => {
    for (const { nombre, cuerpo } of funciones) {
      const posiciones = ['getSupabase()', 'clienteConAmbito(']
        .map(c => cuerpo.indexOf(c))
        .filter(i => i !== -1)
      if (posiciones.length === 0) {
        // Que no abra cliente propio sólo vale si DELEGA en el escritor del expediente, que ya
        // tiene su propio guardián acá abajo. Sin esta rama, una acción que escribiera por un
        // camino nuevo saldría del test callada.
        expect(cuerpo, `${nombre}: no abre cliente y tampoco delega en escribirExpediente`)
          .toContain('escribirExpediente(')
        continue
      }
      expect(posicionDelGuard(cuerpo), `${nombre}: abre un cliente antes del guard`)
        .toBeLessThan(Math.min(...posiciones))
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
   * ── El ámbito, también en la excepción ──
   *
   * `alcanzaA` recorta de qué personas, no de qué empresas: con alcance 'todos' deja pasar el id de
   * alguien de otra empresa y `rrhh_expediente` no tiene `empresa_id` que lo frene. Por eso
   * `guardarContacto` resuelve a la persona por el ámbito antes de escribir, y solo se lo salta el
   * propio colaborador sobre su propio expediente.
   */
  it('guardarContacto resuelve a la persona por el ámbito antes de escribir, salvo el propio', () => {
    const { cuerpo } = funciones.find(f => f.nombre === 'guardarContacto')!
    const c = cuerpo.replace(/\r\n/g, '\n')
    expect(c).toMatch(/if \(!esPropio\) \{[\s\S]*empresaDelColaborador\(clienteConAmbito\(ambito\), employeeId\)/)
    expect(c.indexOf('empresaDelColaborador(')).toBeLessThan(c.indexOf('escribirExpediente('))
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
