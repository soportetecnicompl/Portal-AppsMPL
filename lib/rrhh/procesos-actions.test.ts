import { describe, it, expect, vi, beforeEach } from 'vitest'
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

  /** Una función NO exportada (`crearTicketsPendientes`): llega hasta la siguiente declaración de nivel superior. */
  function bloqueInterno(nombre: string): string {
    const i = fuente.indexOf(`\nasync function ${nombre}`)
    expect(i, `no existe la función ${nombre}`).toBeGreaterThan(-1)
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
    const c = codigo(bloqueInterno('crearTicketsPendientes'))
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
    const c = codigo(bloqueInterno('crearTicketsPendientes'))
    expect(c).toContain("t.ticket_type || 'acceso'")
    expect(c).not.toMatch(/type:\s*'onboarding'/)
    expect(c).not.toMatch(/type:\s*'offboarding'/)
  })

  it('el título del ticket lleva la persona y la descripción la fecha objetivo', () => {
    const c = codigo(bloqueInterno('crearTicketsPendientes'))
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

  /**
   * Un proceso con la checklist a medias no tiene las tareas que bloquean, y `bloqueos` solo recorre las
   * que existen: una baja con equipos sin devolver se cerraba. Se completa ANTES de calcular.
   */
  it('cerrar completa la checklist antes de calcular los bloqueos', () => {
    const c = codigo(bloque('cerrarProceso')).replace(/\r\n/g, '\n')
    expect(c).toContain('asegurarChecklist(')
    expect(c.indexOf('asegurarChecklist(')).toBeLessThan(c.indexOf('getTareas('))
    expect(c.indexOf('asegurarChecklist(')).toBeLessThan(c.indexOf('bloqueos('))
  })

  /**
   * La baja cierra el acceso al portal: sin `portal_users.active = false` el guard seguía dejando entrar
   * a quien ya no trabaja ahí. Se comprueba el último super admin ANTES de escribir nada.
   */
  it('la baja desactiva el acceso al portal y protege al último super admin', () => {
    const c = codigo(bloque('cerrarProceso')).replace(/\r\n/g, '\n')
    expect(c).toContain("from('portal_users')")
    expect(c).toMatch(/update\(\{ active: false/)
    expect(c).toContain('quitariaElUltimoSuperAdmin(')
    // La comprobación va antes de tocar el padrón (el UPDATE, no la lectura del correo); la
    // desactivación, antes de marcar el proceso.
    expect(c.indexOf('quitariaElUltimoSuperAdmin(')).toBeLessThan(c.indexOf("'employees',\n"))
    expect(c.indexOf("from('portal_users')")).toBeLessThan(c.indexOf("'rrhh_procesos',"))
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
    for (const nombre of ['cerrarProceso', 'cancelarProceso']) {
      const c = codigo(bloque(nombre))
      expect(c, `${nombre} no resuelve el proceso con alcance`).toContain('getProceso(alcance,')
    }
    // materializarTickets delega en crearTicketsPendientes, que es quien resuelve el proceso.
    expect(codigo(bloque('materializarTickets'))).toContain('crearTicketsPendientes(procesoId)')
    expect(codigo(bloqueInterno('crearTicketsPendientes'))).toContain('getProceso(alcance,')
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

/**
 * Comportamiento de la tarea con documento (subida) y de la que se firma (firma).
 *
 * Las pruebas de arriba leen el código fuente; estas ejecutan las acciones contra el doble de
 * Supabase del Pulse, que anota cada consulta y cada escritura. El doble ignora los filtros, así que
 * los filtros se afirman sobre lo anotado y el contenido de las filas lo decide el test.
 */

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('./guard', async () => {
  const { buildPerms } = await import('./permissions')
  const { alcanceTodos } = await import('./alcance')
  const { ambitoUna } = await import('@/lib/empresas/ambito')
  return {
    requireRrhhPerms: async () => ({
      email: 'rrhh@mpl.hn', perms: buildPerms('admin_rrhh'), alcance: alcanceTodos(), ambito: ambitoUna('emp-mpl'),
    }),
    miColaboradorId: async () => null,
  }
})
const copiaRrhh = vi.hoisted(() => ({ resultado: { ok: true } as { ok: true } | { error: string } }))
vi.mock('./avisos-server', () => ({
  avisarOnboardingARrhh: async () => copiaRrhh.resultado,
  avisarFechaDeProcesoAIt: async () => ({ enviados: 0 }),
}))
// La solicitud de firma la crea `crearSolicitudFirma` (probada en lib/firma/actions.test.ts): acá se
// afirma CÓMO la llama `iniciarProceso` y qué hace con su respuesta.
const firma = vi.hoisted(() => ({ crear: vi.fn() }))
vi.mock('@/lib/firma/actions', () => ({ crearSolicitudFirma: (...a: unknown[]) => firma.crear(...a) }))

describe('subida y firma no se marcan a mano', async () => {
  const { doble } = await import('./pulse/doble-supabase')
  const { completarTarea, iniciarProceso, materializarTickets } = await import('./procesos-actions')
  const { getRealidad, getProcesosAbiertosParaIt } = await import('./procesos-server')
  const { ambitoUna } = await import('@/lib/empresas/ambito')

  const TAREA = 'tarea-1'
  const CORPORATIVO = 'ana.perez@mpl.hn'
  const PERSONA = '11111111-1111-4111-8111-111111111111'
  const PROCESO = {
    id: 'proc-1', empresa_id: 'emp-mpl', employee_id: PERSONA, tipo: 'onboarding', estado: 'abierto',
    fecha_objetivo: null, iniciado_por_email: 'x', cerrado_el: null, notas: '', created_at: '2026-12-01',
    empleado: { first_name: 'Ana', last_name: 'Pérez', sede: 'SPS' },
  }

  beforeEach(() => doble.reiniciar())

  function tareaDeClase(clase: string) {
    doble.lecturas.set('rrhh_proceso_tareas', {
      data: [{ id: TAREA, clase, titulo: 'Contrato firmado', proceso_id: PROCESO.id }], error: null,
    })
    doble.lecturas.set('rrhh_procesos', { data: [PROCESO], error: null })
  }

  it('completarTarea sobre una de subida falla con el motivo y no escribe', async () => {
    tareaDeClase('subida')
    const r = await completarTarea(TAREA)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toContain('se cierra subiendo el documento')
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('completarTarea sobre una de firma falla con el motivo y no escribe', async () => {
    tareaDeClase('firma')
    const r = await completarTarea(TAREA)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toContain('se cierra cuando la persona firma')
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('iniciarProceso copia el tipo_documento y la clase desde la plantilla', async () => {
    doble.lecturas.set('employees', { data: [{ empresa_id: 'emp-mpl', email: CORPORATIVO }], error: null })
    doble.lecturas.set('rrhh_plantilla_tareas', {
      data: [
        {
          carril: 'rrhh', clase: 'subida', clave: 'contrato', titulo: 'Contrato', orden: 1,
          obligatoria: true, bloquea_cierre: false, ticket_type: '', tipo_documento: 'contrato',
        },
        {
          carril: 'rrhh', clase: 'declarativa', clave: 'bienvenida', titulo: 'Bienvenida', orden: 2,
          obligatoria: false, bloquea_cierre: false, ticket_type: '', tipo_documento: null,
        },
      ],
      error: null,
    })
    const r = await iniciarProceso(PERSONA, 'onboarding', null, 'ana@gmail.com')
    expect(r.ok).toBe(true)

    const [alta] = doble.de('rrhh_proceso_tareas', 'upsert')
    const filas = alta!.payload as { clave: string; clase: string; tipo_documento: string | null }[]
    expect(filas.find(f => f.clave === 'contrato')).toMatchObject({ clase: 'subida', tipo_documento: 'contrato' })
    expect(filas.find(f => f.clave === 'bienvenida')).toMatchObject({ clase: 'declarativa', tipo_documento: null })
  })

  it('iniciarProceso copia dato_requerido desde la plantilla y deja cadena vacía si no hay', async () => {
    doble.lecturas.set('employees', { data: [{ empresa_id: 'emp-mpl', email: CORPORATIVO }], error: null })
    doble.lecturas.set('rrhh_plantilla_tareas', {
      data: [
        {
          carril: 'rrhh', clase: 'subida', clave: 'alta_ihss', titulo: 'IHSS', orden: 1, obligatoria: true,
          bloquea_cierre: false, ticket_type: '', tipo_documento: 'carnet_ihss', dato_requerido: 'num_ihss',
        },
        {
          carril: 'rrhh', clase: 'declarativa', clave: 'bienvenida', titulo: 'Bienvenida', orden: 2,
          obligatoria: false, bloquea_cierre: false, ticket_type: '', tipo_documento: null,
        },
      ],
      error: null,
    })
    expect((await iniciarProceso(PERSONA, 'onboarding', null, 'ana@gmail.com')).ok).toBe(true)
    const [alta] = doble.de('rrhh_proceso_tareas', 'upsert')
    const filas = alta!.payload as { clave: string; dato_requerido: string }[]
    expect(filas.find(f => f.clave === 'alta_ihss')?.dato_requerido).toBe('num_ihss')
    expect(filas.find(f => f.clave === 'bienvenida')?.dato_requerido).toBe('')
  })

  describe('iniciarProceso y el correo personal', () => {
    beforeEach(() => {
      doble.lecturas.set('employees', { data: [{ empresa_id: 'emp-mpl', email: CORPORATIVO }], error: null })
    })

    it('un onboarding sin correo falla y no crea nada', async () => {
      const r = await iniciarProceso(PERSONA, 'onboarding', null)
      expect(r.ok).toBe(false)
      expect(!r.ok && r.error).toContain('correo personal')
      expect(doble.escriturasHechas()).toEqual([])
    })

    it('un onboarding con el correo corporativo falla y no crea nada', async () => {
      const r = await iniciarProceso(PERSONA, 'onboarding', null, 'Ana.Perez@MPL.hn')
      expect(r.ok).toBe(false)
      expect(doble.escriturasHechas()).toEqual([])
    })

    it('un offboarding no exige el correo personal', async () => {
      const r = await iniciarProceso(PERSONA, 'offboarding', '2026-12-31')
      expect(r.ok).toBe(true)
      expect(doble.de('employees', 'update')).toEqual([])
    })

    it('repetir con un onboarding ya abierto no pisa el correo guardado', async () => {
      doble.lecturas.set('rrhh_procesos', { data: [PROCESO], error: null })
      const r = await iniciarProceso(PERSONA, 'onboarding', null, 'otro@gmail.com')
      expect(r.ok && r.yaExistia).toBe(true)
      expect(doble.de('employees', 'update')).toEqual([])
    })

    it('un onboarding con correo válido lo guarda recortado y en minúsculas', async () => {
      const r = await iniciarProceso(PERSONA, 'onboarding', null, '  Ana@Gmail.com ')
      expect(r.ok).toBe(true)
      const [upd] = doble.de('employees', 'update')
      expect(upd!.payload).toEqual({ correo_personal: 'ana@gmail.com' })
      expect(doble.de('rrhh_procesos', 'insert')).toHaveLength(1)
    })
  })

  describe('getRealidad.tareasConDocumento', () => {
    it('trae las tareas que tienen al menos un documento, sin repetirlas', async () => {
      doble.lecturas.set('rrhh_documentos', {
        data: [{ proceso_tarea_id: 'con-doc' }, { proceso_tarea_id: 'con-doc' }, { proceso_tarea_id: 'otra' }],
        error: null,
      })
      const r = await getRealidad(ambitoUna('emp-mpl'), PERSONA)
      expect(r.tareasConDocumento).toEqual(['con-doc', 'otra'])
      expect(r.tareasConDocumento).not.toContain('sin-doc')
      expect(r.tareasFirmadas).toEqual([])
    })

    it('sin documentos vinculados no marca ninguna', async () => {
      const r = await getRealidad(ambitoUna('emp-mpl'), PERSONA)
      expect(r.tareasConDocumento).toEqual([])
    })

    it('lee solo documentos de la persona que cumplen una tarea', async () => {
      await getRealidad(ambitoUna('emp-mpl'), PERSONA)
      const [lectura] = doble.de('rrhh_documentos', 'select')
      expect(lectura!.columnas).toBe('proceso_tarea_id')
      expect(lectura!.filtros).toEqual(expect.arrayContaining([
        `eq:employee_id=${PERSONA}`, 'not:proceso_tarea_id.is=null',
      ]))
    })

    it('un error de la base lanza en vez de devolver "sin documentos"', async () => {
      doble.lecturas.set('rrhh_documentos', { data: null, error: { message: 'boom' } })
      await expect(getRealidad(ambitoUna('emp-mpl'), PERSONA)).rejects.toThrow('boom')
    })
  })

  describe('getRealidad.expedienteCompleto', () => {
    const FICHA = {
      identidad: '0801-1990-00001', rtn: '08011990000012', banco: 'Banpais', cuenta_bancaria: '21-000-123',
      contacto_emergencia_nombre: 'Luisa Pérez', contacto_emergencia_telefono: '9999-0000',
    }
    const CAMPOS = Object.keys(FICHA) as (keyof typeof FICHA)[]

    function conFicha(ficha: Record<string, unknown> | null) {
      doble.lecturas.set('employees', { data: [{ id: PERSONA }], error: null })
      doble.lecturas.set('rrhh_expediente', { data: ficha ? [ficha] : [], error: null })
    }

    it('es true cuando están los cinco campos', async () => {
      conFicha(FICHA)
      expect((await getRealidad(ambitoUna('emp-mpl'), PERSONA)).expedienteCompleto).toBe(true)
    })

    it.each(CAMPOS)('es false si falta %s (vacío)', async campo => {
      conFicha({ ...FICHA, [campo]: '' })
      expect((await getRealidad(ambitoUna('emp-mpl'), PERSONA)).expedienteCompleto).toBe(false)
    })

    it.each(CAMPOS)('es false si %s es null o solo espacios', async campo => {
      conFicha({ ...FICHA, [campo]: null })
      expect((await getRealidad(ambitoUna('emp-mpl'), PERSONA)).expedienteCompleto).toBe(false)
      conFicha({ ...FICHA, [campo]: '   ' })
      expect((await getRealidad(ambitoUna('emp-mpl'), PERSONA)).expedienteCompleto).toBe(false)
    })

    it('sin fila de expediente es false', async () => {
      conFicha(null)
      expect((await getRealidad(ambitoUna('emp-mpl'), PERSONA)).expedienteCompleto).toBe(false)
    })

    it('una persona fuera del ámbito es false aunque la ficha esté completa', async () => {
      doble.lecturas.set('employees', { data: [], error: null })
      doble.lecturas.set('rrhh_expediente', { data: [FICHA], error: null })
      expect((await getRealidad(ambitoUna('emp-mpl'), PERSONA)).expedienteCompleto).toBe(false)
    })

    it('lee solo esas seis columnas de la persona (nunca *) y acota la persona por el ámbito', async () => {
      conFicha(FICHA)
      await getRealidad(ambitoUna('emp-mpl'), PERSONA)
      const [lectura] = doble.de('rrhh_expediente', 'select')
      expect(lectura!.columnas.split(',').sort()).toEqual([...CAMPOS].sort())
      expect(lectura!.columnas).not.toContain('*')
      expect(lectura!.filtros).toContain(`eq:employee_id=${PERSONA}`)
      const [emp] = doble.de('employees', 'select')
      expect(emp!.filtros).toEqual(expect.arrayContaining([`eq:id=${PERSONA}`]))
    })

    it('un error de la base lanza en vez de devolver "ficha incompleta"', async () => {
      doble.lecturas.set('employees', { data: [{ id: PERSONA }], error: null })
      doble.lecturas.set('rrhh_expediente', { data: null, error: { message: 'boom' } })
      await expect(getRealidad(ambitoUna('emp-mpl'), PERSONA)).rejects.toThrow('boom')
    })
  })

  describe('getRealidad.contrato', () => {
    const CONTRATO = 'c-1'
    const contrato = async () => (await getRealidad(ambitoUna('emp-mpl'), PERSONA)).contrato

    function conContrato(contratos: { id: string; vigente: boolean }[], documento: { estado: string } | null) {
      doble.lecturas.set('employees', { data: [{ id: PERSONA }], error: null })
      doble.lecturas.set('rrhh_contratos', { data: contratos, error: null })
      doble.lecturas.set('rrhh_contratos_documento', { data: documento ? [documento] : [], error: null })
    }

    it('vigente con documento firmado es "firmado"', async () => {
      conContrato([{ id: CONTRATO, vigente: true }], { estado: 'firmado' })
      expect(await contrato()).toBe('firmado')
    })

    it('vigente con documento enviado es "sin_firmar"', async () => {
      conContrato([{ id: CONTRATO, vigente: true }], { estado: 'enviado' })
      expect(await contrato()).toBe('sin_firmar')
    })

    it('vigente sin documento es "sin_documento"', async () => {
      conContrato([{ id: CONTRATO, vigente: true }], null)
      expect(await contrato()).toBe('sin_documento')
    })

    it('sin contratos es "sin_contrato" y no lee el documento', async () => {
      conContrato([], null)
      expect(await contrato()).toBe('sin_contrato')
      expect(doble.de('rrhh_contratos_documento', 'select')).toEqual([])
    })

    it('solo contratos no vigentes es "sin_contrato"', async () => {
      conContrato([{ id: CONTRATO, vigente: false }], { estado: 'firmado' })
      expect(await contrato()).toBe('sin_contrato')
    })

    it('una persona fuera del ámbito es "sin_contrato" y no lee rrhh_contratos', async () => {
      conContrato([{ id: CONTRATO, vigente: true }], { estado: 'firmado' })
      doble.lecturas.set('employees', { data: [], error: null })
      expect(await contrato()).toBe('sin_contrato')
      expect(doble.de('rrhh_contratos', 'select')).toEqual([])
    })

    it('lee columnas explícitas, acota por persona y vigente, y el documento por contrato', async () => {
      conContrato([{ id: CONTRATO, vigente: true }], { estado: 'firmado' })
      await contrato()
      const [c] = doble.de('rrhh_contratos', 'select')
      expect(c!.columnas).not.toContain('*')
      expect(c!.filtros).toEqual(expect.arrayContaining([`eq:employee_id=${PERSONA}`, 'eq:vigente=true']))
      const [d] = doble.de('rrhh_contratos_documento', 'select')
      expect(d!.columnas).toBe('estado')
      expect(d!.filtros).toContain(`eq:contrato_id=${CONTRATO}`)
    })

    it('un error en rrhh_contratos lanza', async () => {
      conContrato([], null)
      doble.lecturas.set('rrhh_contratos', { data: null, error: { message: 'boom' } })
      await expect(contrato()).rejects.toThrow('boom')
    })

    it('un error en rrhh_contratos_documento lanza', async () => {
      conContrato([{ id: CONTRATO, vigente: true }], null)
      doble.lecturas.set('rrhh_contratos_documento', { data: null, error: { message: 'boom' } })
      await expect(contrato()).rejects.toThrow('boom')
    })
  })

  describe('getProcesosAbiertosParaIt y el carril de RRHH', () => {
    const tarea = (id: string, carril: 'rrhh' | 'it', clave: string, clase: string) => ({
      id, carril, clase, clave, titulo: clave, orden: 1, obligatoria: true, bloquea_cierre: false,
      completada: false, completada_el: null, completada_por_email: '', ticket_id: null,
      ticket_type: '', tipo_documento: null, plantilla_firma_id: null, ticket: null,
    })

    it('no expone ninguna tarea de RRHH ni valores de la ficha', async () => {
      doble.lecturas.set('rrhh_procesos', {
        data: [{
          id: 'proc-1', employee_id: PERSONA, tipo: 'onboarding', fecha_objetivo: null,
          empleado: { first_name: 'Ana', last_name: 'Pérez', sede: 'SPS' },
        }],
        error: null,
      })
      doble.lecturas.set('rrhh_proceso_tareas', {
        data: [
          tarea('t-exp', 'rrhh', 'expediente_completo', 'derivada'),
          tarea('t-ihss', 'rrhh', 'alta_ihss', 'subida'),
          tarea('t-eq', 'it', 'equipo_asignado', 'derivada'),
        ],
        error: null,
      })
      doble.lecturas.set('employees', { data: [{ id: PERSONA }], error: null })
      doble.lecturas.set('rrhh_expediente', {
        data: [{
          identidad: '0801-1990-00001', rtn: '08011990000012', banco: 'Banpais', cuenta_bancaria: '21-000-123',
          contacto_emergencia_nombre: 'Luisa Pérez', contacto_emergencia_telefono: '9999-0000',
        }],
        error: null,
      })
      const r = await getProcesosAbiertosParaIt(ambitoUna('emp-mpl'), '2026-12-15')
      expect(r).toHaveLength(1)
      // Solo cuenta la tarea de IT: la de RRHH (aunque su ficha esté completa) no entra en el total.
      expect(r[0]!.totalIt).toBe(1)
      expect(r[0]!.pendientesIt).toBe(1)
      const texto = JSON.stringify(r)
      for (const dato of ['0801-1990-00001', '08011990000012', 'Banpais', '21-000-123', 'Luisa', '9999-0000']) {
        expect(texto).not.toContain(dato)
      }
      for (const nombre of ['expediente_completo', 'alta_ihss', 'expedienteCompleto', '"tareas"', 'realidad']) {
        expect(texto).not.toContain(nombre)
      }
      // La tarjeta de IT lleva solo la tarea de IT, con su forma exacta.
      expect(r[0]!.tareasIt).toEqual([{
        id: 't-eq', clave: 'equipo_asignado', titulo: 'equipo_asignado', clase: 'derivada',
        estado: 'pendiente', comprobacion: expect.any(String), ticket_numero: null, valor: '',
      }])
    })

    it('tareasIt trae número de ticket y el valor solo si la tarea está completada', async () => {
      doble.lecturas.set('rrhh_procesos', {
        data: [{
          id: 'proc-1', employee_id: PERSONA, tipo: 'onboarding', fecha_objetivo: null,
          empleado: { first_name: 'Ana', last_name: 'Pérez', sede: 'SPS' },
        }],
        error: null,
      })
      doble.lecturas.set('rrhh_proceso_tareas', {
        data: [
          { ...tarea('t-co', 'it', 'correo_creado', 'ticket'), orden: 1, ticket_id: 'tk-1', valor: 'ana@mpl.hn',
            ticket: { status: 'resuelto', number: 41 } },
          { ...tarea('t-ac', 'it', 'accesos_sistemas', 'ticket'), orden: 2, ticket_id: 'tk-2', valor: 'borrador',
            ticket: { status: 'abierto', number: 42 } },
        ],
        error: null,
      })
      doble.lecturas.set('employees', { data: [{ id: PERSONA }], error: null })
      doble.lecturas.set('rrhh_expediente', { data: [{}], error: null })
      const [r] = await getProcesosAbiertosParaIt(ambitoUna('emp-mpl'), '2026-12-15')
      expect(r!.tareasIt.map(t => [t.clave, t.estado, t.ticket_numero, t.valor])).toEqual([
        ['correo_creado', 'completada', 41, 'ana@mpl.hn'],
        ['accesos_sistemas', 'pendiente', 42, ''],
      ])
      const [lectura] = doble.de('rrhh_proceso_tareas', 'select')
      expect(lectura!.columnas).toContain('valor')
      expect(lectura!.columnas).not.toContain('*')
    })
  })

  describe('iniciarProceso y las tareas de firma', () => {
    const FIRMA_TAREA = { id: 't-firma', clave: 'reglamento', titulo: 'Firmar el reglamento', plantilla_firma_id: 'pl-1' }

    beforeEach(() => {
      firma.crear.mockReset()
      firma.crear.mockResolvedValue({ ok: true, id: 's-1', enviadoA: 'ana@gmail.com' })
      doble.lecturas.set('employees', { data: [{ empresa_id: 'emp-mpl', email: CORPORATIVO }], error: null })
      doble.lecturas.set('rrhh_plantilla_tareas', {
        data: [{
          carril: 'rrhh', clase: 'firma', clave: 'reglamento', titulo: 'Firmar el reglamento', orden: 1,
          obligatoria: true, bloquea_cierre: false, ticket_type: '', tipo_documento: null, plantilla_firma_id: 'pl-1', plantilla_firma_nombre: 'Reglamento',
        }],
        error: null,
      })
      // Primero la lectura de las tareas que ya estaban (ninguna); después, las de firma recién copiadas.
      doble.colas.set('rrhh_proceso_tareas', [{ data: [], error: null }, { data: [FIRMA_TAREA], error: null }])
    })

    it('copia plantilla_firma_id a la tarea del proceso', async () => {
      await iniciarProceso(PERSONA, 'offboarding', '2026-12-31')
      const [alta] = doble.de('rrhh_proceso_tareas', 'upsert')
      const filas = alta!.payload as { clave: string; plantilla_firma_id: string | null }[]
      expect(filas[0]).toMatchObject({ clave: 'reglamento', plantilla_firma_id: 'pl-1' })
    })

    it('copia plantilla_firma_nombre a la tarea del proceso', async () => {
      await iniciarProceso(PERSONA, 'offboarding', '2026-12-31')
      const [alta] = doble.de('rrhh_proceso_tareas', 'upsert')
      const filas = alta!.payload as { plantilla_firma_nombre: string | null }[]
      expect(filas[0]).toMatchObject({ plantilla_firma_nombre: 'Reglamento' })
    })

    it('copia el tipo y el código del documento de texto a la tarea del proceso', async () => {
      doble.lecturas.set('rrhh_plantilla_tareas', {
        data: [{
          carril: 'rrhh', clase: 'firma', clave: 'politica_ti', titulo: 'Firmar política TI', orden: 1,
          obligatoria: true, bloquea_cierre: false, ticket_type: '', tipo_documento: null,
          plantilla_firma_id: null, plantilla_firma_nombre: null,
          plantilla_firma_tipo: 'texto', plantilla_firma_codigo: 'libre_politica_ti',
        }],
        error: null,
      })
      await iniciarProceso(PERSONA, 'offboarding', '2026-12-31')
      const [alta] = doble.de('rrhh_proceso_tareas', 'upsert')
      const filas = alta!.payload as { plantilla_firma_tipo: string | null; plantilla_firma_codigo: string | null }[]
      expect(filas[0]).toMatchObject({ plantilla_firma_tipo: 'texto', plantilla_firma_codigo: 'libre_politica_ti' })
    })

    it('una tarea de texto con código sí pide la firma', async () => {
      doble.colas.set('rrhh_proceso_tareas', [
        { data: [], error: null },
        { data: [{
          ...FIRMA_TAREA, plantilla_firma_id: null, plantilla_firma_nombre: null,
          plantilla_firma_tipo: 'texto', plantilla_firma_codigo: 'libre_politica_ti',
        }], error: null },
      ])
      const r = await iniciarProceso(PERSONA, 'offboarding', '2026-12-31')
      expect(firma.crear).toHaveBeenCalledWith(PERSONA, '', 't-firma')
      expect(r.ok && r.avisos).toEqual([])
    })

    it('una tarea de texto sin código se avisa y no se pide', async () => {
      doble.colas.set('rrhh_proceso_tareas', [
        { data: [], error: null },
        { data: [{
          ...FIRMA_TAREA, plantilla_firma_id: null, plantilla_firma_nombre: null,
          plantilla_firma_tipo: 'texto', plantilla_firma_codigo: null,
        }], error: null },
      ])
      const r = await iniciarProceso(PERSONA, 'offboarding', '2026-12-31')
      expect(r.ok && r.avisos[0]).toContain('no tiene un documento')
      expect(firma.crear).not.toHaveBeenCalled()
    })

    it('una tarea con nombre y sin id sí pide la firma', async () => {
      doble.colas.set('rrhh_proceso_tareas', [
        { data: [], error: null },
        { data: [{ ...FIRMA_TAREA, plantilla_firma_id: null, plantilla_firma_nombre: 'Reglamento' }], error: null },
      ])
      const r = await iniciarProceso(PERSONA, 'offboarding', '2026-12-31')
      expect(firma.crear).toHaveBeenCalledWith(PERSONA, '', 't-firma')
      expect(r.ok && r.avisos).toEqual([])
    })

    it('crea la solicitud de cada tarea de firma, ligada a su tarea', async () => {
      // Sin tareas de ticket: el proceso recién creado se relee para los tickets y no hay nada que crear.
      doble.colas.set('rrhh_procesos', [{ data: [], error: null }, { data: [PROCESO], error: null }])
      const r = await iniciarProceso(PERSONA, 'onboarding', null, 'ana@gmail.com')
      expect(r.ok).toBe(true)
      expect(firma.crear).toHaveBeenCalledTimes(1)
      expect(firma.crear).toHaveBeenCalledWith(PERSONA, 'pl-1', 't-firma')
      expect(r.ok && r.avisos).toEqual([])
    })

    it('si falta el correo personal el proceso se crea igual y se avisa', async () => {
      firma.crear.mockResolvedValue({ ok: false, error: 'Falta el correo personal del colaborador' })
      const r = await iniciarProceso(PERSONA, 'offboarding', '2026-12-31')
      expect(r.ok).toBe(true)
      expect(doble.de('rrhh_procesos', 'insert')).toHaveLength(1)
      const avisos = r.ok ? r.avisos : []
      expect(avisos).toHaveLength(1)
      expect(avisos[0]).toContain('Firmar el reglamento')
      expect(avisos[0]).toContain('Falta el correo personal')
    })

    it('si el correo no sale, también avisa sin tumbar el proceso', async () => {
      firma.crear.mockResolvedValue({ ok: false, error: 'La solicitud se creó, pero no se pudo enviar el correo: SMTP' })
      const r = await iniciarProceso(PERSONA, 'onboarding', null, 'ana@gmail.com')
      expect(r.ok && r.avisos[0]).toContain('no se pudo enviar el correo')
    })

    it('una excepción al pedir la firma se convierte en aviso', async () => {
      firma.crear.mockRejectedValue(new Error('caída'))
      const r = await iniciarProceso(PERSONA, 'offboarding', '2026-12-31')
      expect(r.ok).toBe(true)
      expect(r.ok && r.avisos[0]).toContain('Firmar el reglamento')
    })

    it('una tarea que ya tiene solicitud no se vuelve a pedir', async () => {
      doble.lecturas.set('rrhh_solicitudes_firma', { data: [{ proceso_tarea_id: 't-firma' }], error: null })
      const r = await iniciarProceso(PERSONA, 'offboarding', '2026-12-31')
      expect(r.ok).toBe(true)
      expect(firma.crear).not.toHaveBeenCalled()
    })

    it('una tarea sin plantilla de firma se avisa y no se pide', async () => {
      doble.colas.set('rrhh_proceso_tareas', [
        { data: [], error: null }, { data: [{ ...FIRMA_TAREA, plantilla_firma_id: null, plantilla_firma_nombre: null }], error: null },
      ])
      const r = await iniciarProceso(PERSONA, 'offboarding', '2026-12-31')
      expect(r.ok && r.avisos[0]).toContain('no tiene un documento')
      expect(firma.crear).not.toHaveBeenCalled()
    })

    it('un proceso sin tareas de firma no pide nada', async () => {
      doble.lecturas.set('rrhh_plantilla_tareas', { data: [], error: null })
      doble.colas.set('rrhh_proceso_tareas', [])
      const r = await iniciarProceso(PERSONA, 'offboarding', '2026-12-31')
      expect(r.ok && r.avisos).toEqual([])
      expect(firma.crear).not.toHaveBeenCalled()
    })
  })

  describe('iniciarProceso y los tickets automáticos', () => {
    const tareaTicket = (id: string, ticketId: string | null) => ({
      id, carril: 'it', clase: 'ticket', clave: `k-${id}`, titulo: `Tarea ${id}`, orden: 1, obligatoria: true,
      bloquea_cierre: false, completada: false, completada_el: null, completada_por_email: '',
      ticket_id: ticketId, ticket_type: 'acceso', tipo_documento: null, plantilla_firma_id: null, ticket: null,
    })

    /** Lecturas en el orden de `iniciarProceso` (nuevo): sin proceso abierto, después el proceso recién creado. */
    function preparar(tareas: unknown[], fecha: string | null = null) {
      copiaRrhh.resultado = { ok: true }
      doble.lecturas.set('employees', { data: [{ empresa_id: 'emp-mpl', email: CORPORATIVO }], error: null })
      doble.colas.set('rrhh_procesos', [
        { data: [], error: null },
        { data: [{ ...PROCESO, fecha_objetivo: fecha }], error: null },
      ])
      // asegurarChecklist y pedirFirmasDelProceso leen las tareas antes de los tickets: sin ninguna.
      doble.colas.set('rrhh_proceso_tareas', [{ data: [], error: null }, { data: [], error: null }])
      doble.lecturas.set('rrhh_proceso_tareas', { data: tareas, error: null })
    }

    it('crea un ticket por cada tarea de ticket sin ticket y las vincula', async () => {
      preparar([tareaTicket('t1', null), tareaTicket('t2', null)])
      const r = await iniciarProceso(PERSONA, 'onboarding', null, 'ana@gmail.com')
      expect(r.ok).toBe(true)
      expect(r.ok && r.avisos).toEqual([])
      const tickets = doble.de('tickets', 'insert')
      expect(tickets).toHaveLength(2)
      expect(tickets[0]!.payload).toMatchObject({ employee_id: PERSONA, status: 'abierto', type: 'acceso' })
      // La cola de IT queda sin asignar.
      expect(tickets[0]!.payload).not.toHaveProperty('assigned_to')
      expect(doble.de('rrhh_proceso_tareas', 'update').map(u => u.payload))
        .toEqual([{ ticket_id: 'nuevo' }, { ticket_id: 'nuevo' }])
    })

    it('sin fecha_objetivo también crea y el ticket dice «Sin fecha de ingreso definida»', async () => {
      preparar([tareaTicket('t1', null)], null)
      await iniciarProceso(PERSONA, 'onboarding', null, 'ana@gmail.com')
      const [t] = doble.de('tickets', 'insert')
      expect((t!.payload as { description: string }).description).toContain('Sin fecha de ingreso definida')
    })

    it('con fecha_objetivo el ticket la lleva escrita', async () => {
      preparar([tareaTicket('t1', null)], '2027-01-10')
      await iniciarProceso(PERSONA, 'onboarding', '2027-01-10', 'ana@gmail.com')
      const [t] = doble.de('tickets', 'insert')
      expect((t!.payload as { description: string }).description).toContain('Ingreso: 2027-01-10')
    })

    it('repetir la llamada no duplica: las tareas que ya tienen ticket no se tocan', async () => {
      preparar([tareaTicket('t1', 'tk-1'), tareaTicket('t2', 'tk-manual')])
      const r = await iniciarProceso(PERSONA, 'onboarding', null, 'ana@gmail.com')
      expect(r.ok).toBe(true)
      expect(doble.de('tickets', 'insert')).toEqual([])
      expect(doble.de('rrhh_proceso_tareas', 'update')).toEqual([])
    })

    it('una tarea con ticket manual no se toca y las demás sí se crean', async () => {
      preparar([tareaTicket('t1', 'tk-manual'), tareaTicket('t2', null)])
      await iniciarProceso(PERSONA, 'onboarding', null, 'ana@gmail.com')
      expect(doble.de('tickets', 'insert')).toHaveLength(1)
      expect(doble.de('rrhh_proceso_tareas', 'update')).toHaveLength(1)
      expect(doble.de('rrhh_proceso_tareas', 'update')[0]!.filtros).toContain('eq:id=t2')
    })

    it('si los tickets fallan el proceso queda creado y avisos lo dice', async () => {
      preparar([tareaTicket('t1', null)])
      doble.escrituras.set('tickets', { data: null, error: { message: 'boom' } })
      const r = await iniciarProceso(PERSONA, 'onboarding', null, 'ana@gmail.com')
      expect(r.ok).toBe(true)
      expect(doble.de('rrhh_procesos', 'insert')).toHaveLength(1)
      expect(r.ok && r.avisos.join(' ')).toContain('Los tickets de IT no se crearon')
    })

    it('el vínculo se escribe condicionado a ticket_id vacío', async () => {
      preparar([tareaTicket('t1', null)])
      await iniciarProceso(PERSONA, 'onboarding', null, 'ana@gmail.com')
      const [vinculo] = doble.de('rrhh_proceso_tareas', 'update')
      expect(vinculo!.filtros).toEqual(expect.arrayContaining(['eq:id=t1', 'is:ticket_id=null']))
    })

    it('si pierde la carrera (cero filas) cancela su ticket sobrante y no toca el vínculo del ganador', async () => {
      preparar([tareaTicket('t1', null), tareaTicket('t2', null)])
      // Otra ejecución vinculó las tareas primero: el update condicionado no afecta ninguna fila.
      doble.escrituras.set('rrhh_proceso_tareas', { data: [], error: null })
      const r = await iniciarProceso(PERSONA, 'onboarding', null, 'ana@gmail.com')
      expect(r.ok).toBe(true)
      expect(r.ok && r.avisos).toEqual([])
      // Cada tarea intentó vincular una sola vez y solo con la condición: nunca pisó el ticket_id.
      const vinculos = doble.de('rrhh_proceso_tareas', 'update')
      expect(vinculos).toHaveLength(2)
      for (const v of vinculos) expect(v.filtros).toContain('is:ticket_id=null')
      // Los dos tickets creados se cancelan (el bucle sigue tras el primero) y ninguno se borra.
      const cancelaciones = doble.de('tickets', 'update')
      expect(cancelaciones.map(c => c.payload)).toEqual([{ status: 'cancelado' }, { status: 'cancelado' }])
      expect(doble.de('tickets', 'delete')).toEqual([])
    })

    it('el fallo de la copia a RRHH no se muestra en avisos en el camino automático', async () => {
      preparar([tareaTicket('t1', null)])
      copiaRrhh.resultado = { error: 'dominio sin verificar' }
      const r = await iniciarProceso(PERSONA, 'onboarding', null, 'ana@gmail.com')
      expect(r.ok).toBe(true)
      expect(r.ok && r.avisos).toEqual([])
      expect(doble.de('tickets', 'insert')).toHaveLength(1)
    })

    it('el botón manual sí devuelve el aviso de la copia a RRHH', async () => {
      preparar([tareaTicket('t1', null)])
      copiaRrhh.resultado = { error: 'dominio sin verificar' }
      doble.colas.delete('rrhh_proceso_tareas')
      doble.colas.set('rrhh_procesos', [{ data: [PROCESO], error: null }])
      const r = await materializarTickets(PROCESO.id)
      expect(r.ok && r.avisoRrhh).toBe('dominio sin verificar')
    })

    it('un offboarding no crea tickets al iniciarse', async () => {
      preparar([tareaTicket('t1', null)])
      await iniciarProceso(PERSONA, 'offboarding', '2026-12-31')
      expect(doble.de('tickets', 'insert')).toEqual([])
    })
  })

  describe('getRealidad.tareasFirmadas', () => {
    const fila = (tarea: string, estado: string, creada: string) => (
      { id: `${tarea}-${creada}`, proceso_tarea_id: tarea, estado, caduca_el: '2026-12-30T00:00:00Z', created_at: creada, firma: null }
    )

    it('la tarea sigue a la solicitud MÁS RECIENTE: un reenvío firmado cumple, uno vencido después no', async () => {
      doble.lecturas.set('rrhh_solicitudes_firma', {
        data: [
          fila('t1', 'anulada', '2026-12-02T10:00:00Z'),
          fila('t1', 'firmada', '2026-12-03T10:00:00Z'),
          fila('t2', 'firmada', '2026-12-01T10:00:00Z'),
          fila('t2', 'vencida', '2026-12-04T10:00:00Z'),
          fila('t3', 'pendiente', '2026-12-04T10:00:00Z'),
        ],
        error: null,
      })
      const r = await getRealidad(ambitoUna('emp-mpl'), PERSONA)
      expect(r.tareasFirmadas).toEqual(['t1'])
    })

    it('una vencida o anulada como última deja la tarea pendiente (no está en la lista)', async () => {
      doble.lecturas.set('rrhh_solicitudes_firma', {
        data: [fila('t1', 'vencida', '2026-12-04T10:00:00Z'), fila('t2', 'anulada', '2026-12-04T10:00:00Z')],
        error: null,
      })
      const r = await getRealidad(ambitoUna('emp-mpl'), PERSONA)
      expect(r.tareasFirmadas).toEqual([])
    })

    it('lee las solicitudes de la persona que cuelgan de una tarea', async () => {
      await getRealidad(ambitoUna('emp-mpl'), PERSONA)
      const [lectura] = doble.de('rrhh_solicitudes_firma', 'select')
      expect(lectura!.filtros).toEqual(expect.arrayContaining([
        `eq:employee_id=${PERSONA}`, 'not:proceso_tarea_id.is=null',
      ]))
    })

    it('un error de la base lanza en vez de devolver "sin firmas"', async () => {
      doble.lecturas.set('rrhh_solicitudes_firma', { data: null, error: { message: 'boom' } })
      await expect(getRealidad(ambitoUna('emp-mpl'), PERSONA)).rejects.toThrow('boom')
    })
  })
})
