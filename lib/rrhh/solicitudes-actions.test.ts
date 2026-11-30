import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { ambitoUna, ambitoVarias, type Ambito } from '@/lib/empresas/ambito'
import { doble } from './pulse/doble-supabase'
import { ANA, EMP, EMP_AISA, T1 } from './tramites/fixtures'

// Los mocks son de la parte de COMPORTAMIENTO (al final del archivo); las propiedades estructurales
// de arriba solo leen el fuente y no importan el módulo.
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
const m = vi.hoisted(() => ({
  ambito: undefined as unknown as Ambito,
  getSolicitud: vi.fn(),
  notificar: vi.fn(),
}))
vi.mock('next/server', () => ({ after: () => undefined }))
vi.mock('./notificaciones-server', () => ({ notificar: m.notificar }))
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('@/lib/fechas', () => ({ fechaEnHonduras: () => '2026-10-17' }))
vi.mock('./guard', async () => {
  const { buildPerms } = await import('./permissions')
  const { alcanceTodos } = await import('./alcance')
  return {
    requireRrhhPerms: async () => ({
      email: 'rrhh@mpl.hn', perms: buildPerms('admin_rrhh'), alcance: alcanceTodos(), ambito: m.ambito,
    }),
    miColaboradorId: async () => null,
  }
})
vi.mock('./solicitudes', () => ({
  getFeriados: async () => ({ fechas: new Set<string>(), aniosConMoviles: new Set([2026]) }),
  getSolicitud: (...a: unknown[]) => m.getSolicitud(...a),
}))
vi.mock('./saldo-server', () => ({ getDisponible: async () => 30 }))
vi.mock('./politicas', () => ({ getPoliticaAnticipacion: async () => null }))
vi.mock('./anticipacion', () => ({ validarAnticipacion: () => ({ ok: true, excepcion: '' }) }))

const { crearSolicitud, resolverSolicitud, editarSolicitud, registrarAusenciaDirecta, cargarSaldoInicial } =
  await import('./solicitudes-actions')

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

  /**
   * En consolidado no se escribe, y eso no depende de la memoria de quien agregue una acción: las
   * cinco que escriben piden `motivoSinEmpresaActiva` después del guard y las validaciones puras, y antes de cualquier
   * lectura o escritura. El comportamiento (mensaje, cero escrituras) lo fijan los tests del final.
   */
  it('toda acción que escribe rechaza el consolidado antes de tocar nada', () => {
    const boleta = readFileSync('lib/rrhh/boleta-actions.ts', 'utf8')
    const bloqueDe = (texto: string, nombre: string) => {
      const i = texto.indexOf(`export async function ${nombre}`)
      expect(i, `no existe la acción ${nombre}`).toBeGreaterThan(-1)
      const j = texto.indexOf('\nexport async function ', i + 1)
      return codigo(texto.slice(i, j === -1 ? undefined : j))
    }
    const ACCIONES: { nombre: string; codigo: string; ambito: string; permitidas?: string[] }[] = [
      { nombre: 'crearSolicitud', codigo: bloqueDe(fuente, 'crearSolicitud'), ambito: 'motivoSinEmpresaActiva(ambito)',
        // Lectura inocua (¿es una solicitud propia?) que decide un permiso y no escribe nada.
        permitidas: ['miColaboradorId('] },
      { nombre: 'resolverSolicitud', codigo: bloqueDe(fuente, 'resolverSolicitud'), ambito: 'motivoSinEmpresaActiva(ambito)' },
      { nombre: 'editarSolicitud', codigo: bloqueDe(fuente, 'editarSolicitud'), ambito: 'motivoSinEmpresaActiva(ambito)' },
      { nombre: 'registrarAusenciaDirecta', codigo: bloqueDe(fuente, 'registrarAusenciaDirecta'), ambito: 'motivoSinEmpresaActiva(ambito)' },
      { nombre: 'cargarSaldoInicial', codigo: bloqueDe(fuente, 'cargarSaldoInicial'), ambito: 'motivoSinEmpresaActiva(ambito)' },
      // `exigirBoleta` (guard + lectura de la incapacidad, que de paso entrega el ámbito) va antes
      // porque no escribe nada y el rechazo necesita el ámbito que devuelve.
      { nombre: 'crearUrlSubidaBoleta', codigo: bloqueDe(boleta, 'crearUrlSubidaBoleta'),
        ambito: 'motivoSinEmpresaActiva(permitido.ambito)', permitidas: ['exigirBoleta('] },
      { nombre: 'adjuntarBoleta', codigo: bloqueDe(boleta, 'adjuntarBoleta'),
        ambito: 'motivoSinEmpresaActiva(permitido.ambito)', permitidas: ['exigirBoleta('] },
    ]
    // Todo lo que lee o escribe. Una que no aparece en la acción se salta; una que aparece ANTES del
    // rechazo y no está en `permitidas` rompe el test: mover el rechazo después de cualquiera de
    // estas ya no pasa en verde.
    const EFECTOS = [
      'getSolicitud(', 'disponibleParaValidar(', 'revisarAnticipacion(', 'diasDelRango(',
      'empresaDelColaborador(', 'miColaboradorId(', 'exigirBoleta(', 'db.tabla(', 'clienteConAmbito(',
      'verificarObjetoSubido(', 'createSignedUploadUrl(', "insertar('rrhh_documentos'",
      '.insertar(', '.insertarEnEmpresa(', '.escribir(', '.borrarDonde(', '.upsertarEnEmpresa(',
    ]
    const vistos = new Set<string>()
    for (const a of ACCIONES) {
      const rechazo = a.codigo.indexOf(a.ambito)
      expect(rechazo, `${a.nombre} no rechaza el consolidado`).toBeGreaterThan(-1)
      for (const efecto of EFECTOS) {
        const pos = a.codigo.indexOf(efecto)
        if (pos > -1) vistos.add(efecto)
        if ((a.permitidas ?? []).includes(efecto)) continue
        if (pos === -1) continue
        expect(rechazo, `${a.nombre}: ${efecto} aparece antes del rechazo del consolidado`).toBeLessThan(pos)
      }
    }

    // NINGUNA entrada de EFECTOS puede estar muerta, y esto no es higiene: el bucle de arriba se
    // SALTA lo que no encuentra (`if (pos === -1) continue`), así que una entrada que ya no existe
    // en ningún lado no falla — deja de mirar, en silencio. Pasó: `".from('rrhh_documentos')"`
    // sobrevivió a C-A3/C-A4, que cambiaron esa escritura por `.insertar('rrhh_documentos', {`, y
    // el paso del plan que mandaba reponerla quedó marcado como hecho sin hacerse. Mientras estuvo
    // muerta, mover el rechazo del consolidado detrás de esa escritura volvía a pasar en verde.
    // Al escribir esta línea aparecieron otras dos igual de muertas: `getDisponible(`, que las
    // acciones ya no llaman directo sino por `disponibleParaValidar(`, y `getIncapacidad`, cuya
    // llamada se mudó dentro de `exigirBoleta(` —que sí está listado—. Tres de diecisiete.
    expect([...EFECTOS].filter(e => !vistos.has(e)), 'entradas de EFECTOS que ya no aparecen en ninguna acción: o se renombró el verbo, o sobran').toEqual([])
  })

  it('toda acción llama al guard antes de escribir', () => {
    for (const n of ['crearSolicitud', 'resolverSolicitud', 'registrarAusenciaDirecta', 'cargarSaldoInicial']) {
      const c = codigo(bloque(n))
      const guard = c.indexOf('await requireRrhhPerms()')
      expect(guard, `${n} no llama al guard`).toBeGreaterThan(-1)
      const efectos = [
        '.insert(', '.upsert(', '.update(', '.delete(',
        '.insertar(', '.upsertarEnEmpresa(', '.escribir(', '.borrarDonde(',
      ]
      for (const efecto of efectos) {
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

    // Se busca el verbo del upsert y no el nombre de la tabla: `rrhh_ausencias` se menciona DOS
    // veces en esta acción —el upsert que materializa y el borrado que revierte al cancelar— y un
    // `indexOf` de la tabla encontraría el borrado, que va antes del cambio de estado de la
    // solicitud. Con eso, el test pasaba incluso con el orden invertido. Se comprobó rompiéndolo.
    const materializa = c.indexOf('.upsertarEnEmpresa(')
    const cambiaEstado = c.indexOf('.escribir(')

    expect(c.split('.upsertarEnEmpresa(').length - 1, 'se esperaba un solo upsert en esta acción').toBe(1)
    expect(materializa, 'no materializa ausencias').toBeGreaterThan(-1)
    expect(cambiaEstado, 'no actualiza la solicitud').toBeGreaterThan(-1)
    expect(materializa, 'el estado se cambia antes de materializar').toBeLessThan(cambiaEstado)
  })

  /**
   * El upsert con ignoreDuplicates es lo que hace idempotente el reintento. Sin él, reintentar una
   * aprobación que falló a mitad de camino daría error de unique y quedaría trabada.
   */
  it('la materialización es idempotente', () => {
    // La clave y la opción viven en una constante del módulo que comparten las tres escrituras de
    // ausencias; esta acción tiene que usarla.
    expect(codigo(bloque('resolverSolicitud'))).toContain('AUSENCIA_CONFLICTO')
    const c = codigo(fuente)
    expect(c).toContain('ignoreDuplicates: true')
    expect(c).toContain("onConflict: 'employee_id,fecha,tipo,hora_desde'")
  })

  it('cancelar una aprobada revierte sus ausencias', () => {
    const c = codigo(bloque('resolverSolicitud'))
    expect(c).toContain(".borrarDonde('rrhh_ausencias', { solicitud_id: solicitud.id })")
  })

  /**
   * Revalidar al aprobar y no solo al solicitar: entre las dos cosas puede haberse aprobado otra
   * solicitud de la misma persona, y la aprobación es el momento en que el saldo se compromete.
   */
  it('la aprobación revalida el saldo', () => {
    const c = codigo(bloque('resolverSolicitud'))
    expect(c).toContain('disponibleParaValidar(')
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
      expect(c).toContain('disponibleParaValidar(')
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

/**
 * COMPORTAMIENTO de las escrituras con ámbito (Incremento 3, Task 4).
 *
 * El doble de Supabase IGNORA los filtros y anota cada consulta, así que lo que se afirma es lo que
 * el código pidió: el payload con la empresa resuelta y los filtros de ámbito que acotan. El fallo
 * que importa acá es el silencioso —un update acotado que toca cero filas contesta `error: null`—,
 * y se simula devolviendo `data: []` en la escritura.
 */
describe('las escrituras de solicitudes llevan el ámbito', () => {
  const solicitud = (extra: Record<string, unknown> = {}) => ({
    id: T1, empresa_id: EMP, employee_id: ANA, tipo: 'vacaciones', estado: 'pendiente', desde: '2026-11-02',
    hasta: '2026-11-06', dias_habiles: 5, motivo: '', solicitante_email: 'ana@mpl.hn',
    aprobador_email: '', resolucion: '', resuelto_el: null, modificado_por_email: '',
    modificado_en: null, motivo_modificacion: '', excepcion_anticipacion: '',
    created_at: '2026-10-10T15:00:00Z', flujo: 1, ...extra,
  })
  const datos = {
    employeeId: ANA, tipo: 'permiso_con_sueldo' as const, desde: '2026-11-02', hasta: '2026-11-06', motivo: '',
  }
  const CONSOLIDADO = 'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar'

  beforeEach(() => {
    doble.reiniciar()
    m.ambito = ambitoUna(EMP)
    m.getSolicitud.mockReset().mockResolvedValue(solicitud())
    m.notificar.mockReset()
    doble.escrituras.set('rrhh_solicitudes', { data: [{ id: T1 }], error: null })
    doble.lecturas.set('employees', { data: [{ empresa_id: EMP, start_date: '2020-01-15' }], error: null })
  })

  describe('crear', () => {
    it('la solicitud nueva se crea en la empresa del ámbito, aunque el llamador mande otra', async () => {
      const r = await crearSolicitud({ ...datos, empresa_id: EMP_AISA } as typeof datos)
      expect(r).toEqual({ ok: true, id: T1 })
      const altas = doble.de('rrhh_solicitudes', 'insert')
      expect(altas).toHaveLength(1)
      expect(altas[0]!.payload).toMatchObject({ empresa_id: EMP, employee_id: ANA, estado: 'pendiente' })
      expect(JSON.stringify(altas[0]!.payload)).not.toContain(EMP_AISA)
    })

    it('en consolidado no escribe y explica por qué', async () => {
      m.ambito = ambitoVarias([EMP, EMP_AISA])
      const r = await crearSolicitud(datos)
      expect(r).toEqual({ ok: false, error: CONSOLIDADO })
      expect(doble.escriturasHechas()).toEqual([])
    })

    it('un colaborador de otra empresa (fuera del ámbito) no recibe solicitud', async () => {
      // La lectura del colaborador va acotada por empresa: de otra, no devuelve fila.
      doble.lecturas.set('employees', { data: [], error: null })
      const r = await crearSolicitud(datos)
      expect(r).toEqual({ ok: false, error: 'Ese colaborador no existe o está fuera de tu ámbito' })
      expect(doble.escriturasHechas()).toEqual([])
      expect(doble.de('employees', 'select')[0]!.filtros).toContain(`eq:empresa_id=${EMP}`)
    })
  })

  describe('resolver', () => {
    it('aprobar una solicitud fuera del ámbito no reporta éxito', async () => {
      // La lectura la dejó pasar pero el update acotado no toca ninguna fila: PostgREST diría
      // `error: null`, y sin contar filas esto contestaría { ok: true } sin haber hecho nada.
      doble.escrituras.set('rrhh_solicitudes', { data: [], error: null })
      const r = await resolverSolicitud(T1, 'aprobada')
      expect(r.ok).toBe(false)
      expect(!r.ok && r.error).toContain('Esa solicitud no existe o está fuera de tu ámbito')
      expect(m.notificar).not.toHaveBeenCalled()
    })

    it('el cambio de estado va acotado por id y por la empresa del ámbito', async () => {
      expect(await resolverSolicitud(T1, 'rechazada')).toEqual({ ok: true })
      const [u] = doble.de('rrhh_solicitudes', 'update')
      expect(u!.filtros).toEqual(expect.arrayContaining([`eq:id=${T1}`, `eq:empresa_id=${EMP}`]))
    })

    it('las ausencias de una aprobación llevan la empresa de la SOLICITUD', async () => {
      expect(await resolverSolicitud(T1, 'aprobada')).toEqual({ ok: true })
      const [u] = doble.de('rrhh_ausencias', 'upsert')
      const filas = u!.payload as { empresa_id: string; solicitud_id: string }[]
      expect(filas.length).toBeGreaterThan(0)
      expect(filas.every(f => f.empresa_id === EMP && f.solicitud_id === T1)).toBe(true)
      expect(u!.filtros).toEqual(
        expect.arrayContaining(['onConflict:employee_id,fecha,tipo,hora_desde', 'ignoreDuplicates']),
      )
    })

    // Aprobar, rechazar y cancelar modifican una fila que YA existe, y aun así en consolidado no
    // escriben: la franja dice «solo lectura» y es la misma en todos los módulos. Se rechaza antes
    // de leer la solicitud, así que ni siquiera se consulta.
    it.each(['aprobada', 'rechazada', 'cancelada'] as const)(
      'en consolidado no resuelve (%s): no escribe y explica por qué',
      async siguiente => {
        m.ambito = ambitoVarias([EMP, EMP_AISA])
        m.getSolicitud.mockResolvedValue(solicitud({ estado: siguiente === 'cancelada' ? 'aprobada' : 'pendiente' }))
        expect(await resolverSolicitud(T1, siguiente)).toEqual({ ok: false, error: CONSOLIDADO })
        expect(doble.escriturasHechas()).toEqual([])
        expect(m.getSolicitud).not.toHaveBeenCalled()
        expect(m.notificar).not.toHaveBeenCalled()
      },
    )

    it('una solicitud de otra empresa que se cuela en memoria no materializa ausencias', async () => {
      // `getSolicitud` va acotada, así que esto no debería pasar; si pasara, el ámbito lo frena.
      m.getSolicitud.mockResolvedValue(solicitud({ empresa_id: EMP_AISA }))
      const r = await resolverSolicitud(T1, 'aprobada')
      expect(r.ok).toBe(false)
      expect(!r.ok && r.error).toContain('fuera de tu ámbito')
      expect(doble.escriturasHechas()).toEqual([])
    })

    it('sin empresa en la solicitud no se escribe nada', async () => {
      m.getSolicitud.mockResolvedValue(solicitud({ empresa_id: undefined }))
      const r = await resolverSolicitud(T1, 'aprobada')
      expect(r.ok).toBe(false)
      expect(doble.escriturasHechas()).toEqual([])
    })

    it('cancelar una aprobada borra SUS ausencias, acotadas por solicitud y por empresa', async () => {
      m.getSolicitud.mockResolvedValue(solicitud({ estado: 'aprobada' }))
      expect(await resolverSolicitud(T1, 'cancelada')).toEqual({ ok: true })
      const [d] = doble.de('rrhh_ausencias', 'delete')
      expect(d!.filtros).toEqual([`eq:solicitud_id=${T1}`, `eq:empresa_id=${EMP}`])
      // y el borrado va antes que el cambio de estado
      const orden = doble.peticiones.filter(p => p.startsWith('DELETE') || p.startsWith('PATCH'))
      expect(orden[0]).toMatch(/^DELETE rrhh_ausencias/)
      expect(orden[1]).toMatch(/^PATCH rrhh_solicitudes/)
    })
  })

  describe('editar', () => {
    const edicion = { tipo: 'permiso_con_sueldo' as const, desde: '2026-11-09', hasta: '2026-11-10', motivo: '' }

    it('modificar una pendiente fuera del ámbito no reporta éxito', async () => {
      doble.escrituras.set('rrhh_solicitudes', { data: [], error: null })
      m.getSolicitud.mockResolvedValue(solicitud({ solicitante_email: 'rrhh@mpl.hn' }))
      const r = await editarSolicitud(T1, edicion)
      expect(r.ok).toBe(false)
      expect(!r.ok && r.error).toContain('Esa solicitud no existe o está fuera de tu ámbito')
    })

    it('en consolidado no edita, ni una pendiente ni una aprobada: no escribe y explica por qué', async () => {
      m.ambito = ambitoVarias([EMP, EMP_AISA])
      for (const estado of ['pendiente', 'aprobada']) {
        m.getSolicitud.mockResolvedValue(solicitud({ estado }))
        const r = await editarSolicitud(T1, { ...edicion, justificacion: 'Corrección' })
        expect(r).toEqual({ ok: false, error: CONSOLIDADO })
      }
      expect(doble.escriturasHechas()).toEqual([])
      expect(m.getSolicitud).not.toHaveBeenCalled()
    })

    it('una aprobada revierte y vuelve a poner los días en la empresa de la solicitud', async () => {
      m.getSolicitud.mockResolvedValue(solicitud({ estado: 'aprobada' }))
      expect(await editarSolicitud(T1, { ...edicion, justificacion: 'Corrección' })).toEqual({ ok: true, dias: 2 })
      expect(doble.de('rrhh_ausencias', 'delete')[0]!.filtros).toEqual([`eq:solicitud_id=${T1}`, `eq:empresa_id=${EMP}`])
      const filas = doble.de('rrhh_ausencias', 'upsert')[0]!.payload as { empresa_id: string }[]
      expect(filas.every(f => f.empresa_id === EMP)).toBe(true)
    })
  })

  describe('registrar ausencia directa y cargar saldo', () => {
    const ausencia = { employeeId: ANA, desde: '2026-11-02', hasta: '2026-11-03', tipo: 'falta_injustificada' as const }

    it('la ausencia directa lleva la empresa del colaborador', async () => {
      expect(await registrarAusenciaDirecta(ausencia)).toEqual({ ok: true, dias: 2 })
      const filas = doble.de('rrhh_ausencias', 'upsert')[0]!.payload as { empresa_id: string }[]
      expect(filas).toHaveLength(2)
      expect(filas.every(f => f.empresa_id === EMP)).toBe(true)
    })

    it('en consolidado no registra ausencias y explica por qué', async () => {
      m.ambito = ambitoVarias([EMP, EMP_AISA])
      expect(await registrarAusenciaDirecta(ausencia)).toEqual({ ok: false, error: CONSOLIDADO })
      expect(doble.escriturasHechas()).toEqual([])
    })

    it('un colaborador fuera del ámbito no recibe ausencias', async () => {
      doble.lecturas.set('employees', { data: [], error: null })
      const r = await registrarAusenciaDirecta(ausencia)
      expect(r).toEqual({ ok: false, error: 'Ese colaborador no existe o está fuera de tu ámbito' })
      expect(doble.escriturasHechas()).toEqual([])
    })

    it('cargar el saldo inicial inserta los períodos que faltan con la empresa del colaborador', async () => {
      const r = await cargarSaldoInicial(ANA, -3)
      expect(r.ok).toBe(true)
      const altas = doble.de('rrhh_periodos_vacaciones', 'insert')
      expect(altas.length).toBeGreaterThan(0)
      expect(altas.every(a => (a.payload as { empresa_id: string }).empresa_id === EMP)).toBe(true)
      // El ajuste va en el último período y en ningún otro.
      const ajustes = altas.map(a => (a.payload as { dias_iniciales: number }).dias_iniciales)
      expect(ajustes.filter(x => x === -3)).toHaveLength(1)
      expect(ajustes[ajustes.length - 1]).toBe(-3)
    })

    // La clave (employee_id, numero) no lleva empresa_id: un upsert con DO UPDATE reescribiría una
    // fila de otra empresa. Los existentes se corrigen con un update acotado por id y empresa.
    it('cargar el saldo NO usa upsert: corrige los existentes con update acotado e inserta el resto', async () => {
      doble.lecturas.set('rrhh_periodos_vacaciones', { data: [{ id: 'p-1', numero: 1 }, { id: 'p-2', numero: 2 }], error: null })
      expect((await cargarSaldoInicial(ANA, -3)).ok).toBe(true)
      expect(doble.de('rrhh_periodos_vacaciones', 'upsert')).toEqual([])
      const cambios = doble.de('rrhh_periodos_vacaciones', 'update')
      expect(cambios).toHaveLength(2)
      expect(cambios[0]!.filtros).toEqual(expect.arrayContaining(['eq:id=p-1', `eq:empresa_id=${EMP}`]))
      expect(cambios[1]!.filtros).toEqual(expect.arrayContaining(['eq:id=p-2', `eq:empresa_id=${EMP}`]))
      const numeros = doble.de('rrhh_periodos_vacaciones', 'insert').map(a => (a.payload as { numero: number }).numero)
      expect(numeros).not.toContain(1)
      expect(numeros).not.toContain(2)
      // La lectura de los existentes también va acotada por empresa.
      expect(doble.de('rrhh_periodos_vacaciones', 'select')[0]!.filtros).toContain(`eq:empresa_id=${EMP}`)
    })

    it('un período existente que el update acotado no toca no se da por cargado', async () => {
      doble.lecturas.set('rrhh_periodos_vacaciones', { data: [{ id: 'p-1', numero: 1 }], error: null })
      doble.escrituras.set('rrhh_periodos_vacaciones', { data: [], error: null })
      const r = await cargarSaldoInicial(ANA, -3)
      expect(r.ok).toBe(false)
      expect(!r.ok && r.error).toContain('no existe o está fuera de tu ámbito')
    })

    it('en consolidado no carga saldos y explica por qué', async () => {
      m.ambito = ambitoVarias([EMP, EMP_AISA])
      expect(await cargarSaldoInicial(ANA, -3)).toEqual({ ok: false, error: CONSOLIDADO })
      expect(doble.escriturasHechas()).toEqual([])
    })

    it('un colaborador fuera del ámbito no recibe períodos', async () => {
      doble.lecturas.set('employees', { data: [], error: null })
      const r = await cargarSaldoInicial(ANA, -3)
      expect(r.ok).toBe(false)
      expect(doble.escriturasHechas()).toEqual([])
    })
  })
})
