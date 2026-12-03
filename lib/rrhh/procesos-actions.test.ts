import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * Propiedades ESTRUCTURALES de las acciones de procesos.
 *
 * Lo que se comprueba acá son decisiones que un refactor bienintencionado podría invertir sin que
 * ningún test de comportamiento se queje, porque el resultado sigue "funcionando" — solo que miente.
 * Las dos más importantes:
 *
 *   1. `cerrarProceso` recalcula los bloqueos desde la BASE. Si alguien lo cambiara por confiar en
 *      lo que trajo la pantalla, cerrar seguiría funcionando y una licencia reasignada entre el
 *      render y el clic pasaría inadvertida.
 *   2. El orden de las dos escrituras al cerrar un offboarding. Invertirlo produce un offboarding
 *      "completado" de alguien que el sistema sigue considerando activo.
 */
describe('las acciones de procesos', () => {
  const fuente = readFileSync('lib/rrhh/procesos-actions.ts', 'utf8')

  function bloque(nombre: string): string {
    const i = fuente.indexOf(`export async function ${nombre}`)
    expect(i, `no existe la acción ${nombre}`).toBeGreaterThan(-1)
    const j = fuente.indexOf('\nexport async function ', i + 1)
    return fuente.slice(i, j === -1 ? undefined : j)
  }

  /** Solo el código: los comentarios explican las decisiones y no cuentan como implementación. */
  function codigo(texto: string): string {
    return texto.split('\n')
      .filter(l => {
        const t = l.trimStart()
        return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
      })
      .join('\n')
  }

  const ACCIONES = [
    'iniciarProceso', 'materializarTickets', 'completarTarea', 'desmarcarTarea',
    'cerrarProceso', 'cancelarProceso',
  ]

  /**
   * `completarTarea` y `desmarcarTarea` delegan el guard y el permiso en `tareaDelAlcance`, igual
   * que las acciones del expediente delegan en `exigir`. Delegar está bien; lo que no puede pasar
   * es que una acción no pase por ninguna de las dos vías. Así que el test acepta la delegación
   * pero exige que el helper delegado esté él mismo guardado — si no, la propiedad se cumpliría
   * "por definición" y el test no mediría nada.
   */
  const HELPER_GUARDADO = 'tareaDelAlcance'

  it('el helper delegado está guardado y comprueba permiso', () => {
    const i = fuente.indexOf(`async function ${HELPER_GUARDADO}`)
    expect(i, 'no existe el helper delegado').toBeGreaterThan(-1)
    const c = codigo(fuente.slice(i, fuente.indexOf('\nexport async function ', i)))
    expect(c).toContain('requireRrhhPerms')
    expect(c).toMatch(/perms\.can(Create|Edit|Ticket|Delete)/)
  })

  it('todas las acciones pasan por el guard antes de tocar la base', () => {
    for (const nombre of ACCIONES) {
      const c = codigo(bloque(nombre))
      const posGuard = Math.min(
        ...['requireRrhhPerms', HELPER_GUARDADO].map(m => {
          const i = c.indexOf(m)
          return i === -1 ? Number.MAX_SAFE_INTEGER : i
        }),
      )
      expect(posGuard, `${nombre} no pasa por el guard ni por ${HELPER_GUARDADO}`)
        .toBeLessThan(Number.MAX_SAFE_INTEGER)

      const posEscritura = Math.min(
        ...['.insert(', '.update(', '.delete('].map(m => {
          const i = c.indexOf(m)
          return i === -1 ? Number.MAX_SAFE_INTEGER : i
        }),
      )
      if (posEscritura !== Number.MAX_SAFE_INTEGER) {
        expect(posGuard, `${nombre} escribe antes de pasar por el guard`).toBeLessThan(posEscritura)
      }
    }
  })

  it('todas comprueban un permiso, directo o por el helper', () => {
    for (const nombre of ACCIONES) {
      const c = codigo(bloque(nombre))
      expect(
        /perms\.can(Create|Edit|Ticket|Delete)/.test(c) || c.includes(HELPER_GUARDADO),
        `${nombre} no comprueba ningún permiso`,
      ).toBe(true)
    }
  })

  /** `canTicket` es el permiso que la matriz reserva para el carril de IT desde el Incremento 0. */
  it('materializar tickets exige canTicket y no otro permiso', () => {
    const c = codigo(bloque('materializarTickets'))
    expect(c).toContain('perms.canTicket')
  })

  /**
   * LA propiedad del incremento. Si esto se cambiara por confiar en lo que trajo la pantalla,
   * cerrar seguiría "funcionando": una licencia reasignada entre el render y el clic pasaría
   * inadvertida y la baja se cerraría igual.
   */
  it('cerrarProceso recalcula los bloqueos desde la base', () => {
    const c = codigo(bloque('cerrarProceso'))
    expect(c).toContain('getRealidad(')
    expect(c).toContain('getTareas(')
    expect(c).toContain('bloqueos(')
    expect(c).toContain('puedeCerrar(')
    // Y no se queda con los que ya venían calculados en el detalle.
    expect(c).not.toContain('proceso.bloqueos')
  })

  /**
   * El ORDEN de las dos escrituras. Primero la persona, después el proceso:
   *   persona → proceso: si falla en medio queda alguien inactivo con su baja aún abierta. Se ve,
   *     se reintenta, y nada miente.
   *   proceso → persona: si falla en medio queda un offboarding COMPLETADO de alguien que el
   *     sistema sigue considerando activo. Es la respuesta equivocada, en silencio, y justo la que
   *     la planilla leería.
   */
  it('al cerrar un offboarding, la persona se da de baja ANTES de cerrar el proceso', () => {
    const c = codigo(bloque('cerrarProceso'))
    // Desde el cliente con ámbito (Incremento 2, Task 2) la baja es `db.escribir('employees', …)`,
    // no un `.from('employees')` suelto.
    const baja = c.indexOf('db.escribir(')
    // Y el cierre del proceso es `db.escribir('rrhh_procesos', …)`, ya no un `.from('rrhh_procesos')`.
    const cierre = c.indexOf("'rrhh_procesos'")
    expect(baja, 'no da de baja al colaborador').toBeGreaterThan(-1)
    expect(cierre, 'no cierra el proceso').toBeGreaterThan(-1)
    expect(baja).toBeLessThan(cierre)
  })

  /** Cierra el hallazgo §4-ter del Incremento 2: dos columnas que decían cosas distintas. */
  it('la baja escribe estado_laboral junto con status', () => {
    const c = codigo(bloque('cerrarProceso'))
    expect(c).toContain("status: 'inactive'")
    // El literal salió del `update` y quedó en una constante que `satisfies EstadoLaboral` valida
    // contra el vocabulario de lib/rrhh/types.ts. Se comprueban las dos mitades: que el update la
    // use, y que la constante siga siendo la baja — si alguien la cambiara a 'suspendido' el
    // compilador no diría nada y un offboarding dejaría a la persona suspendida, no dada de baja.
    expect(c).toContain('estado_laboral: ESTADO_DE_BAJA')
    expect(fuente).toContain("const ESTADO_DE_BAJA = 'inactivo' satisfies EstadoLaboral")
  })

  /**
   * `end_date` es la fecha REAL de salida, no la de hoy. `confirmOffboarding` de IT Manager escribe
   * hoy, y la liquidación se calcula sobre la fecha real.
   */
  it('end_date toma la fecha objetivo del proceso', () => {
    expect(codigo(bloque('cerrarProceso'))).toContain('proceso.fecha_objetivo ?? hoy')
  })

  /**
   * La materialización es idempotente por el ORDEN, no por un unique: `tickets` no tiene ninguna
   * restricción que impida crear dos iguales. Se crea el ticket y se escribe `ticket_id`
   * inmediatamente después, tarea por tarea, dentro del mismo bucle.
   */
  it('materializar escribe ticket_id dentro del bucle, no al final', () => {
    const c = codigo(bloque('materializarTickets'))
    const bucle = c.indexOf('for (const t of pendientes)')
    expect(bucle).toBeGreaterThan(-1)
    const cuerpo = c.slice(bucle)
    // Desde el cliente con ámbito (Incremento 2, Task 5) la creación es
    // `db.insertarEnEmpresa('tickets', …)`, no un `.from('tickets')` suelto — mismo cambio que
    // `cerrarProceso` ya tuvo con `db.escribir('employees', …)` más arriba en este archivo.
    const creacion = cuerpo.indexOf("insertarEnEmpresa('tickets'")
    const vinculo = cuerpo.indexOf('ticket_id:')
    expect(creacion).toBeGreaterThan(-1)
    expect(vinculo, 'el ticket_id no se escribe dentro del bucle').toBeGreaterThan(creacion)
    // Y solo se materializan las que NO tienen ticket todavía.
    expect(c).toContain('t.ticket_id === null')
  })

  /** Un `type` nuevo dejaría estos tickets fuera de los filtros y tableros que IT usa hoy. */
  it('los tickets usan los type que ya existen, sin inventar uno nuevo', () => {
    const c = codigo(bloque('materializarTickets'))
    expect(c).toContain("t.ticket_type || 'acceso'")
    expect(c).not.toMatch(/type:\s*'onboarding'/)
    expect(c).not.toMatch(/type:\s*'offboarding'/)
  })

  it('el título del ticket lleva la persona y la descripción la fecha objetivo', () => {
    const c = codigo(bloque('materializarTickets'))
    expect(c).toContain('proceso.colaborador')
    expect(c).toContain('cuando')
  })

  /**
   * Las tres clases de tarea no se cierran igual, y `completarTarea` solo acepta la declarativa.
   * La base además lo impide para las derivadas: esto es la puerta y el CHECK es la red.
   */
  it('completarTarea rechaza las derivadas y las de ticket, con el motivo', () => {
    const c = codigo(bloque('completarTarea'))
    expect(c).toContain("ctx.clase === 'derivada'")
    expect(c).toContain("ctx.clase === 'ticket'")
    // El update solo se alcanza después de los dos rechazos.
    const rechazoDerivada = c.indexOf("ctx.clase === 'derivada'")
    const rechazoTicket = c.indexOf("ctx.clase === 'ticket'")
    const update = c.indexOf('escribir(')
    expect(update, 'no escribe la tarea').toBeGreaterThan(-1)
    expect(rechazoDerivada).toBeLessThan(update)
    expect(rechazoTicket).toBeLessThan(update)
  })

  it('iniciarProceso no crea un segundo proceso abierto', () => {
    const c = codigo(bloque('iniciarProceso'))
    expect(c).toContain('getProcesoAbierto(')
    const consulta = c.indexOf('getProcesoAbierto(')
    const insert = c.indexOf("insertarEnEmpresa('rrhh_procesos'")
    expect(insert, 'no crea el proceso').toBeGreaterThan(-1)
    expect(consulta).toBeLessThan(insert)
    expect(c).toContain('yaExistia: true')
  })

  /**
   * La copia de la checklist se reintenta también cuando el proceso ya existía: si se cortó a
   * medio camino la primera vez, el segundo intento la completa en vez de dejar un proceso con
   * media checklist para siempre.
   */
  it('la checklist se asegura tanto al crear como al reencontrar el proceso', () => {
    const c = codigo(bloque('iniciarProceso'))
    expect([...c.matchAll(/asegurarChecklist\(/g)]).toHaveLength(2)
  })

  it('cancelar exige un motivo', () => {
    const c = codigo(bloque('cancelarProceso'))
    expect(c).toContain('motivo.trim()')
    const guardaMotivo = c.indexOf('!motivo.trim()')
    const update = c.indexOf('escribir(')
    expect(update, 'no escribe la cancelación').toBeGreaterThan(-1)
    expect(guardaMotivo).toBeLessThan(update)
  })

  /** El alcance también se comprueba al escribir, no solo al leer. */
  it('las acciones sobre un proceso existente lo resuelven con alcance', () => {
    for (const nombre of ['materializarTickets', 'cerrarProceso', 'cancelarProceso']) {
      const c = codigo(bloque(nombre))
      expect(c, `${nombre} no resuelve el proceso con alcance`).toContain('getProceso(alcance,')
    }
    expect(codigo(bloque('iniciarProceso'))).toContain('alcanzaA(alcance, employeeId)')
  })
})

describe('las consultas de procesos', () => {
  const fuente = readFileSync('lib/rrhh/procesos-server.ts', 'utf8')

  it('no usa select(*) ni sobre las tablas de IT Manager', () => {
    expect(fuente).not.toContain(".select('*')")
  })

  /**
   * La condición que hace del retiro del activo la salida honesta al equipo extraviado: deja de
   * bloquear porque dejó de existir en el inventario, no porque alguien lo desmarcó.
   */
  it('la realidad excluye los equipos retirados, no los desasignados a mano', () => {
    expect(fuente).toContain("neq('status', 'retired')")
    expect(fuente).toContain("eq('assigned_to_id', employeeId)")
  })

  /**
   * Un fallo de la consulta del inventario NO puede devolver una realidad vacía: "sin equipos
   * asignados" es exactamente lo que desbloquea una baja, así que un error de red se leería como
   * "ya devolvió todo".
   */
  it('getRealidad lanza si el inventario no se pudo leer', () => {
    const i = fuente.indexOf('export async function getRealidad')
    const j = fuente.indexOf('export async function getTareas')
    const c = fuente.slice(i, j)
    expect(c).toContain('if (equipos.error) throw')
    expect(c).toContain('if (licencias.error) throw')
  })

  /** El estado del ticket viene del join. No hay copia que sincronizar. */
  it('las tareas traen el estado del ticket por join', () => {
    expect(fuente).toContain('ticket:tickets(status,number)')
  })

  /**
   * IT no recibe el carril de RRHH. Que el contrato esté firmado o el alta del IHSS haya salido no
   * es asunto de IT, y lo que no se necesita no se manda — misma disciplina que el cortafuegos de
   * compensación.
   */
  it('la vista para IT filtra solo el carril de IT', () => {
    const i = fuente.indexOf('export async function getProcesosAbiertosParaIt')
    const c = fuente.slice(i)
    expect(c).toContain("t.carril === 'it'")
  })

  it('todas las lecturas de procesos aplican el alcance', () => {
    for (const nombre of ['getProcesos', 'getProceso', 'getProcesoAbierto']) {
      const i = fuente.indexOf(`export async function ${nombre}`)
      expect(i, `no existe ${nombre}`).toBeGreaterThan(-1)
      const resto = fuente.slice(i, i + 2000)
      expect(resto, `${nombre} no aplica alcance`).toContain('aplicarAlcance(q, alcance,')
    }
  })
})

/**
 * ESTRUCTURAL: la pantalla no ofrece lo que la acción va a rechazar.
 *
 * Es la misma disciplina que la bandeja de vacaciones, que consulta `puedeAccionar` para decidir si
 * dibuja el botón: un botón que existe y falla enseña a desconfiar de la pantalla, y un botón
 * apagado sin explicación se lee como que el sistema está roto.
 */
describe('el detalle del proceso', () => {
  const vista = readFileSync('components/rrhh/proceso-detalle-view.tsx', 'utf8')

  /** Solo las declarativas se marcan a mano. Las otras dos clases no tienen botón. */
  it('el botón de marcar solo existe para las tareas declarativas', () => {
    expect(vista).toContain("tarea.clase === 'declarativa'")
    const i = vista.indexOf("tarea.clase === 'declarativa'")
    const j = vista.indexOf('</li>', i)
    const rama = vista.slice(i, j)
    expect(rama).toContain('onMarcar')
    expect(rama).toContain('onDesmarcar')
  })

  /**
   * El botón de cerrar se apaga con el resultado de `puedeCerrar` que ya calculó el servidor —no
   * con un booleano local que pudiera decir otra cosa— y el motivo viaja hasta la vista para poder
   * mostrarlo.
   *
   * LO QUE ESTE TEST NO CUBRE: que el motivo esté efectivamente RENDERIZADO junto al botón. Lo
   * comprobé rompiéndolo —cambiando la condición del bloque del mensaje por `false`— y el test
   * seguía pasando, porque `!proceso.cierre.ok` sigue apareciendo en el `disabled`. Un grep puede
   * confirmar que las piezas existen, no que estén cableadas a la condición correcta; eso se
   * verifica mirando la pantalla, y está en el recorrido manual de PENDIENTES.
   */
  it('el cierre se decide con el resultado del servidor, no con un booleano local', () => {
    expect(vista).toContain('disabled={isPending || !proceso.cierre.ok}')
    expect(vista).toContain('proceso.cierre.error')
  })

  /** El panel de bloqueos lleva el monto: es lo que hace que alguien actúe. */
  it('el panel de bloqueos muestra el monto y el detalle', () => {
    expect(vista).toContain('proceso.montoBloqueado')
    expect(vista).toContain('b.detalle')
  })

  /**
   * Y dice cuál es la salida al equipo que no va a volver. Sin esa frase, el bloqueo parece un
   * callejón sin salida y alguien va a pedir que se le quite.
   */
  it('el panel explica que la salida es retirar el activo del inventario', () => {
    expect(vista).toContain('retira del inventario')
  })

  /** `comprobacion` es lo que distingue esto de una checklist: dice contra qué se midió. */
  it('cada tarea muestra cómo se comprobó', () => {
    expect(vista).toContain('tarea.comprobacion')
  })
})

describe('la lista de procesos', () => {
  const vista = readFileSync('components/rrhh/procesos-view.tsx', 'utf8')

  /**
   * El estado que se pinta es el DERIVADO, no la columna `estado` de la base. Si alguien reasignó
   * una licencia después de cerrar una baja, la lista tiene que decirlo.
   */
  it('pinta el estado derivado y no la columna de la base', () => {
    expect(vista).toContain('p.estadoReal')
    expect(vista).not.toMatch(/ESTADO_META\[p\.estado\]/)
  })

  it('el monto retenido aparece en la lista, no solo en el detalle', () => {
    expect(vista).toContain('p.montoBloqueado')
  })
})
