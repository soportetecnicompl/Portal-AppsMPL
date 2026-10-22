import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * Propiedades estructurales de las acciones de solicitudes.
 *
 * La más importante es el ORDEN de las dos escrituras al aprobar. Es una decisión razonada que un
 * refactor bienintencionado podría invertir —"primero marco aprobada, después materializo"— y esa
 * inversión no rompe ningún test de comportamiento: produce el fallo silencioso de una solicitud
 * aprobada que la planilla no ve.
 */
describe('las acciones de solicitudes', () => {
  const fuente = readFileSync('lib/rrhh/solicitudes-actions.ts', 'utf8')

  function bloque(nombre: string): string {
    const i = fuente.indexOf(`export async function ${nombre}`)
    expect(i, `no existe la acción ${nombre}`).toBeGreaterThan(-1)
    const j = fuente.indexOf('\nexport async function ', i + 1)
    return fuente.slice(i, j === -1 ? undefined : j)
  }

  /** Solo el código: los comentarios explican el orden y no cuentan como implementación. */
  function codigo(texto: string): string {
    return texto.split('\n')
      .filter(l => {
        const t = l.trimStart()
        return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
      })
      .join('\n')
  }

  /**
   * La lista explícita obliga a que agregar una acción sea un acto consciente: cuando este test
   * falla por una acción nueva, la pregunta a responder es si llama al guard antes de escribir.
   */
  it('encuentra las cuatro acciones', () => {
    for (const n of ['crearSolicitud', 'resolverSolicitud', 'registrarAusenciaDirecta', 'cargarSaldoInicial']) {
      expect(fuente).toContain(`export async function ${n}`)
    }
  })

  it('toda acción llama al guard antes de escribir', () => {
    for (const n of ['crearSolicitud', 'resolverSolicitud', 'registrarAusenciaDirecta', 'cargarSaldoInicial']) {
      const c = codigo(bloque(n))
      const guard = c.indexOf('await requireRrhhPerms()')
      expect(guard, `${n} no llama al guard`).toBeGreaterThan(-1)
      for (const efecto of ['.insert(', '.upsert(', '.update(', '.delete(']) {
        const pos = c.indexOf(efecto)
        if (pos === -1) continue
        expect(guard, `${n}: ${efecto} aparece antes del guard`).toBeLessThan(pos)
      }
    }
  })

  /**
   * EL ORDEN. Las ausencias van ANTES del cambio de estado.
   *
   * Al revés, un fallo en medio deja una solicitud aprobada sin ausencias: la planilla no ve la
   * falta y el saldo no la descuenta, sin ningún error. Así, un fallo deja ausencias con la
   * solicitud pendiente, que el saldo ya cuenta y que reintentar completa.
   */
  it('resolverSolicitud materializa las ausencias ANTES de cambiar el estado', () => {
    const c = codigo(bloque('resolverSolicitud'))

    // Se busca el `.upsert(` y no `.from('rrhh_ausencias')`: la tabla se menciona DOS veces en
    // esta acción —el upsert que materializa y el delete que revierte al cancelar— y un
    // `indexOf` de la tabla encontraría el delete, que va antes del update de la solicitud.
    // Con eso, el test pasaba incluso con el orden invertido. Se comprobó rompiéndolo.
    const materializa = c.indexOf('.upsert(')
    const cambiaEstado = c.indexOf('.update(')

    expect(c.split('.upsert(').length - 1, 'se esperaba un solo upsert en esta acción').toBe(1)
    expect(materializa, 'no materializa ausencias').toBeGreaterThan(-1)
    expect(cambiaEstado, 'no actualiza la solicitud').toBeGreaterThan(-1)
    expect(materializa, 'el estado se cambia antes de materializar').toBeLessThan(cambiaEstado)
  })

  /**
   * El upsert con ignoreDuplicates es lo que hace idempotente el reintento. Sin él, reintentar una
   * aprobación que falló a mitad de camino daría error de unique y quedaría trabada.
   */
  it('la materialización es idempotente', () => {
    const c = codigo(bloque('resolverSolicitud'))
    expect(c).toContain('ignoreDuplicates: true')
    expect(c).toContain("onConflict: 'employee_id,fecha,tipo,hora_desde'")
  })

  it('cancelar una aprobada revierte sus ausencias', () => {
    const c = codigo(bloque('resolverSolicitud'))
    expect(c).toContain(".delete()")
    expect(c).toContain("eq('solicitud_id'")
  })

  /**
   * Revalidar al aprobar y no solo al solicitar: entre las dos cosas puede haberse aprobado otra
   * solicitud de la misma persona, y la aprobación es el momento en que el saldo se compromete.
   */
  it('la aprobación revalida el saldo', () => {
    const c = codigo(bloque('resolverSolicitud'))
    expect(c).toContain('getDisponible(')
  })

  it('crear y aprobar rechazan el rango si faltan feriados del año', () => {
    for (const n of ['crearSolicitud', 'resolverSolicitud', 'registrarAusenciaDirecta']) {
      expect(codigo(bloque(n)), `${n} no valida el rango`).toContain('diasDelRango(')
    }
  })

  /** La decisión de derivar: no se guarda la atribución a período, se calcula al leer. */
  it('no guarda periodo_id: el motor lo atribuye FIFO al leer', () => {
    expect(codigo(bloque('resolverSolicitud'))).toContain('periodo_id: null')
  })

  /**
   * ESTRUCTURAL: el saldo se lee en UN solo lugar.
   *
   * La consulta del saldo vivía acá como helper privado y la pantalla de autoservicio necesitaba la
   * misma. Dos lecturas paralelas del mismo número es la forma de que un día devuelvan cosas
   * distintas y nadie sepa cuál vale — el mismo motivo por el que el saldo no es una columna.
   * Ahora las dos pasan por `lib/rrhh/saldo-server.ts`.
   */
  /**
   * ── Los DOS caminos que fijan una fecha ──
   *
   * Un mínimo de anticipación que sólo cuida la creación no es un mínimo: bastaría pedir para
   * dentro de un mes y después editar la solicitud moviéndola a mañana. La regla tiene que estar
   * en los dos lugares, y este test es lo que impide que el segundo se pierda en un refactor.
   */
  it('la anticipación mínima se comprueba al crear Y al editar', () => {
    for (const accion of ['crearSolicitud', 'editarSolicitud']) {
      expect(codigo(bloque(accion)), `${accion} no revisa la anticipación`)
        .toMatch(/await revisarAnticipacion\(/)
    }
  })

  /**
   * La excepción se GUARDA en la solicitud, en los dos caminos. Validar y no guardar dejaría
   * pasar la solicitud sin que quede rastro de que llegó tarde con permiso — que es justo lo que
   * quien aprueba necesita ver.
   */
  it('las dos escriben la excepción que devolvió la validación', () => {
    for (const accion of ['crearSolicitud', 'editarSolicitud']) {
      expect(codigo(bloque(accion)), `${accion} no guarda la excepción`)
        .toMatch(/excepcion_anticipacion: anticipacion\.excepcion/)
    }
  })

  /** El helper privado que aplica la política, acotado para no arrastrar la acción siguiente. */
  const revisor = () => codigo(fuente.slice(
    fuente.indexOf('async function revisarAnticipacion'),
    fuente.indexOf('export async function crearSolicitud'),
  ))

  /**
   * `hoy` del navegador dejaría que cambiar el reloj de la máquina saltease la regla, así que lo
   * pone el servidor. Y lo pone en hora de HONDURAS: con el día de UTC, una solicitud cargada
   * después de las 18:00 se medía contra el día siguiente y la anticipación daba un día de más.
   */
  it('la fecha de referencia de la anticipación sale del servidor, en hora de Honduras', () => {
    expect(revisor()).toMatch(/hoy: fechaEnHonduras\(\)/)
  })

  /** Quien aprueba es quien puede autorizar el retraso. Nunca el propio solicitante por serlo. */
  it('la excepción se ata a canApprove y no a otro permiso', () => {
    expect(revisor()).toMatch(/puedeExceptuar: canApprove/)
    for (const accion of ['crearSolicitud', 'editarSolicitud']) {
      expect(codigo(bloque(accion)), `${accion} no pasa canApprove`)
        .toMatch(/revisarAnticipacion\([^)]*perms\.canApprove\)/)
    }
  })

  it('las acciones no vuelven a consultar los períodos por su cuenta al validar', () => {
    for (const nombre of ['crearSolicitud', 'resolverSolicitud']) {
      const c = codigo(bloque(nombre))
      expect(c, `${nombre} vuelve a leer los períodos`).not.toContain('rrhh_periodos_vacaciones')
      expect(c, `${nombre} recalcula el saldo por su cuenta`).not.toContain('calcularSaldo')
      expect(c).toContain('getDisponible(')
    }
    // `cargarSaldoInicial` SÍ escribe períodos: es la única que puede, y por eso no está arriba.
    expect(codigo(bloque('cargarSaldoInicial'))).toContain('rrhh_periodos_vacaciones')
  })
})

/**
 * ESTRUCTURAL: en el formulario de la bandeja, quién elige lo decide el ALCANCE y no el permiso.
 *
 * Este test existe por un bug real. El formulario miraba `puedeEditar` para decidir si mostraba el
 * selector de colaborador, y una jefatura tiene `canCreate: true` con `canEdit: false` y alcance
 * 'equipo': caía en la rama del campo fijo, así que registrar la solicitud de cualquiera de su
 * equipo la creaba a nombre de `colaboradores[0]` —el primero por orden alfabético— sin ningún
 * error. Fallo silencioso con fechas correctas y la persona equivocada.
 *
 * La distinción es la misma que sostiene todo el módulo: el ALCANCE decide qué filas, el PERMISO
 * decide qué columnas y qué escrituras. Cuántas personas hay para elegir es una pregunta de
 * alcance.
 */
describe('la bandeja distingue alcance de permiso', () => {
  const vista = readFileSync('components/rrhh/solicitudes-view.tsx', 'utf8')

  it('el selector de colaborador depende de cuántas personas alcanza, no de canEdit', () => {
    expect(vista).toContain('colaboradores.length > 1 ?')
    expect(vista).not.toContain('puedeEditar ? (')
  })

  it('el id que se envía sale del mismo criterio', () => {
    expect(vista).toContain('colaboradores.length > 1 ? nueva.employeeId : colaboradores[0]?.id')
    expect(vista).not.toContain('puedeEditar ? nueva.employeeId')
  })
})
