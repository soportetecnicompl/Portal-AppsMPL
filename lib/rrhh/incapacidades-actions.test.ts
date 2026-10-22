import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { columnas } from './incapacidades-server'
import { alcanceEquipo, alcancePropio, alcanceTodos } from './alcance'

/**
 * Propiedades ESTRUCTURALES de las acciones de incapacidades.
 *
 * Lo que se comprueba acá son decisiones que un refactor bienintencionado podría invertir sin que
 * ningún test de comportamiento se queje, porque el resultado seguiría "funcionando" — sólo que
 * mintiendo o filtrando. Las tres que más importan:
 *
 *   1. El ORDEN de las dos escrituras al anular. Invertirlo deja un caso anulado cuyos días la
 *      planilla sigue contando como ausencia: un error que no se ve y que cuesta dinero.
 *   2. Que `registrarIncapacidad` compruebe el solapamiento ANTES de insertar. Sin eso, el segundo
 *      caso queda con menos días para siempre, porque repararlo sería robarle el día al primero.
 *   3. Que NINGUNA acción escriba en `activity_log`. Es el feed de IT Manager, y una línea con un
 *      diagnóstico pondría un dato de salud delante de una audiencia que no tiene por qué verlo.
 *
 * Estas pruebas leen el archivo fuente. Lo que NO cubren está anotado en cada una.
 */
describe('las acciones de incapacidades', () => {
  const fuente = readFileSync('lib/rrhh/incapacidades-actions.ts', 'utf8')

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

  const ACCIONES = ['registrarIncapacidad', 'repararDias', 'anularIncapacidad']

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

  it('todas comprueban canEdit: leer no alcanza para escribir', () => {
    for (const nombre of ACCIONES) {
      expect(codigo(bloque(nombre)), `${nombre} no comprueba canEdit`).toContain('perms.canEdit')
    }
  })

  it('todas comprueban el alcance sobre el colaborador', () => {
    for (const nombre of ACCIONES) {
      expect(codigo(bloque(nombre)), `${nombre} no comprueba el alcance`).toContain('alcanzaA(alcance')
    }
  })

  /**
   * El orden de las dos escrituras de la anulación.
   *
   * Los días primero: si se corta en medio queda un caso REGISTRADA sin sus días, que la lista marca
   * como incompleto y que reintentar la anulación termina. Al revés quedaría un caso ANULADA cuyos
   * días siguen contados — y eso nadie lo ve.
   *
   * Lo que este test NO cubre: que el `delete` acierte con la fila. Sólo mide el orden.
   */
  it('al anular, los días se revierten ANTES de marcar el estado', () => {
    const c = codigo(bloque('anularIncapacidad'))
    const borrado = c.indexOf(".from('rrhh_ausencias')")
    const marcado = c.indexOf(".from('rrhh_incapacidades')")

    expect(borrado, 'no borra los días').toBeGreaterThan(-1)
    expect(marcado, 'no marca el estado').toBeGreaterThan(-1)
    expect(borrado, 'marca la anulación antes de revertir los días').toBeLessThan(marcado)
  })

  it('el borrado de los días va por incapacidad_id, no por rango de fechas', () => {
    const c = codigo(bloque('anularIncapacidad'))
    // Por rango borraría también los días de otra incapacidad que comparta una fecha. La columna
    // `incapacidad_id` existe exactamente para que esto no pase.
    expect(c).toContain(".eq('incapacidad_id', id)")
    expect(c).not.toMatch(/\.gte\('fecha'|\.lte\('fecha'/)
  })

  /**
   * El caso se inserta antes que los días porque la clave foránea lo obliga: los días llevan
   * `incapacidad_id`. Lo que el test cuida es que el solapamiento se compruebe antes del insert —
   * después ya es tarde, el caso existe y sus días chocan con los del otro.
   */
  it.each(['registrarIncapacidad', 'reportarIncapacidad'])(
    '%s comprueba el solapamiento ANTES de insertar el caso',
    nombre => {
      const c = codigo(bloque(nombre))
      const consulta = c.indexOf('choqueDeFechas(')
      const insert = c.indexOf('.insert({')

      expect(consulta, 'no comprueba el solapamiento').toBeGreaterThan(-1)
      expect(insert, 'no inserta el caso').toBeGreaterThan(-1)
      expect(consulta, 'inserta antes de comprobar el solapamiento').toBeLessThan(insert)
    },
  )

  it('confirmar vuelve a comprobar el solapamiento antes de materializar los días', () => {
    // Entre el reporte y la confirmación pueden pasar días, y en el medio alguien pudo registrarle
    // otra incapacidad que pise las mismas fechas. `asegurarDias` hace upsert, así que sin esta
    // comprobación le robaría los días al otro caso EN SILENCIO y lo dejaría incompleto para
    // siempre. Se excluye el propio id: si no, el caso chocaría consigo mismo.
    const c = codigo(bloque('confirmarIncapacidad'))
    const consulta = c.indexOf('choqueDeFechas(')
    const dias = c.indexOf('asegurarDias(')

    expect(consulta, 'no vuelve a comprobar el solapamiento').toBeGreaterThan(-1)
    expect(dias, 'no materializa los días').toBeGreaterThan(-1)
    expect(consulta).toBeLessThan(dias)
    expect(c).toContain('choqueDeFechas(caso.employee_id, caso.desde, caso.hasta, id)')
  })

  it('el solapamiento mira las reportadas Y las registradas, pero NO las anuladas', () => {
    // Las reportadas cuentan desde que existe el reporte del colaborador: dos reportes del mismo
    // período se convertirían, al confirmarse, en dos casos peleándose las mismas filas de
    // `rrhh_ausencias` (que tiene unique (employee_id, fecha, tipo)).
    //
    // Una anulada NO cuenta: ya devolvió sus días, y bloquear por ella impediría corregir una
    // captura mala — que es justo para lo que existe la anulación.
    const c = codigo(fuente)
    const decl = c.slice(c.indexOf('const OCUPAN_DIAS'), c.indexOf('const OCUPAN_DIAS') + 120)
    expect(decl).toContain("'reportada'")
    expect(decl).toContain("'registrada'")
    expect(decl).not.toContain("'anulada'")
    expect(codigo(fuente)).toContain(".in('estado', OCUPAN_DIAS)")
  })

  /**
   * El estado se escribe ANTES que los días al confirmar, y es al revés de lo que parece natural.
   *
   * Si los días fueran primero y el update fallara, quedarían días materializados colgando de un
   * caso todavía 'reportada': la planilla los contaría como ausencia de algo que nadie confirmó, y
   * nada en la pantalla lo diría. En este orden, una interrupción deja una 'registrada' sin días —
   * que la lista marca como incompleta y `repararDias` termina.
   */
  it('confirmar escribe el estado antes que los días', () => {
    const c = codigo(bloque('confirmarIncapacidad'))
    expect(c.indexOf("estado: 'registrada'")).toBeLessThan(c.indexOf('asegurarDias('))
  })

  /**
   * `reportarIncapacidad` NO recibe un employeeId. Si lo recibiera sería un endpoint HTTP donde
   * reportar la incapacidad de OTRA persona: que la interfaz mande el propio no es una barrera,
   * porque una server action se puede llamar sin pasar por la interfaz.
   */
  it('reportar resuelve la persona del correo de la sesión, no de un parámetro', () => {
    const c = codigo(bloque('reportarIncapacidad'))
    const firma = c.slice(0, c.indexOf('): Promise'))
    expect(firma).not.toContain('employeeId')
    expect(c).toContain('await miColaboradorId(email)')
  })

  /** Reportar no materializa días: eso es lo que separa un aviso de un hecho de planilla. */
  it('reportar NO escribe en rrhh_ausencias', () => {
    const c = codigo(bloque('reportarIncapacidad'))
    expect(c).not.toContain('asegurarDias')
    expect(c).not.toContain('rrhh_ausencias')
    expect(c).toContain("estado: 'reportada'")
  })

  /** Y no escribe diagnóstico: el dato de salud entra con la boleta, al confirmar. */
  it('reportar guarda el diagnóstico vacío y no lo acepta como parámetro', () => {
    const c = codigo(bloque('reportarIncapacidad'))
    const firma = c.slice(0, c.indexOf('): Promise'))
    expect(firma).not.toContain('diagnostico')
    expect(c).toContain("diagnostico: ''")
  })

  /** Confirmar es de RRHH. Sin este permiso, el camino del colaborador movería la planilla solo. */
  it('confirmar exige canEdit', () => {
    expect(codigo(bloque('confirmarIncapacidad'))).toContain('perms.canEdit')
  })

  /**
   * El update de confirmación filtra por `estado = 'reportada'`. Sin ese filtro, dos pestañas
   * confirmando a la vez pasarían las dos y `asegurarDias` correría dos veces sobre el mismo caso.
   */
  it('confirmar sólo pisa una fila que siga reportada', () => {
    expect(codigo(bloque('confirmarIncapacidad'))).toContain(".eq('estado', 'reportada')")
  })

  /**
   * Ninguna acción escribe en `activity_log`. Es el feed que se muestra en IT Manager
   * (components/it-manager/activity-feed.tsx, que rotula por `type` con un fallback al texto crudo),
   * así que una línea con el tipo de incapacidad o el diagnóstico llegaría a la audiencia equivocada.
   *
   * Los procesos de onboarding y offboarding SÍ escriben ahí, y está bien: IT trabaja en ellos.
   */
  it('ninguna acción escribe en el feed de actividad de IT Manager', () => {
    expect(codigo(fuente)).not.toContain('activity_log')
  })

  /**
   * `asegurarDias` actualiza en conflicto en vez de ignorar. Con `ignoreDuplicates` un día que la
   * persona ya tuviera registrado como incapacidad suelta —sin caso— dejaría al caso con menos días
   * PARA SIEMPRE, marcado como incompleto sin forma de arreglarlo.
   *
   * Lo que este test NO cubre: que el upsert adopte de verdad la fila vieja. Eso necesita una base.
   */
  it('la materialización de los días no ignora los duplicados: los adopta', () => {
    const i = fuente.indexOf('async function asegurarDias')
    expect(i, 'no existe asegurarDias').toBeGreaterThan(-1)
    const c = codigo(fuente.slice(i, fuente.indexOf('\nexport async function ', i)))

    expect(c).toContain("onConflict: 'employee_id,fecha,tipo,hora_desde'")
    expect(c).not.toContain('ignoreDuplicates')
    expect(c).toContain('incapacidad_id')
  })

  /**
   * Los feriados NO bloquean registrar una incapacidad, a diferencia de crear vacaciones. Unas
   * vacaciones consumen un saldo, así que un conteo inflado le roba días a alguien; una incapacidad
   * es un hecho médico que ya ocurrió, y negarse a registrarlo porque falta cargar la Semana
   * Morazánica sería peor que registrarlo con un aviso.
   */
  it('registrar no se apoya en el bloqueo por feriados de las solicitudes', () => {
    expect(codigo(fuente)).not.toContain('diasDelRango')
    expect(codigo(fuente)).not.toContain('aniosIncompletos')
  })

  it('anular exige un motivo antes de tocar la base', () => {
    const c = codigo(bloque('anularIncapacidad'))
    const motivo = c.indexOf('motivo.trim()')
    const base = c.indexOf('getSupabase()')
    expect(motivo).toBeGreaterThan(-1)
    expect(motivo, 'toca la base antes de exigir el motivo').toBeLessThan(base)
  })

  it('anular dos veces no es un error: la segunda no hace nada', () => {
    // Sin esta salida, un doble clic devolvería un error sobre algo que ya está como se quería.
    expect(codigo(bloque('anularIncapacidad'))).toContain("caso.estado === 'anulada'")
  })
})

/**
 * El cortafuegos del diagnóstico, comprobado sobre `incapacidades-server.ts`.
 *
 * El alcance decide QUÉ FILAS se ven; el diagnóstico decide QUÉ COLUMNAS. Es el mismo cortafuegos
 * que protege el salario en el expediente, aplicado al otro dato sensible de este incremento: una
 * jefatura necesita saber que alguien está incapacitado y hasta cuándo, y no de qué.
 *
 * Lo que se comprueba es que la protección esté en la LISTA DE COLUMNAS y no en un `if` de la
 * pantalla. Un filtro en el componente lo desarma cualquiera que agregue otro componente después;
 * lo que no se pide no puede filtrarse.
 */
describe('el diagnóstico se protege por columna', () => {
  const fuente = readFileSync('lib/rrhh/incapacidades-server.ts', 'utf8')

  const codigo = fuente.split('\n')
    .filter(l => {
      const t = l.trimStart()
      return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
    })
    .join('\n')

  /**
   * El cortafuegos, comprobado sobre lo que `columnas()` DEVUELVE.
   *
   * Antes esto leía la declaración de `COL_BASE` como texto y afirmaba que no nombraba el
   * diagnóstico. El recorte terminaba en la primera línea vacía posterior a la constante, y esa
   * marca no aparece cuando el archivo está con finales de línea de Windows: el corte se llevaba
   * medio archivo, incluida `columnas()`, que nombra la columna con todo derecho. El test fallaba
   * con la producción intacta, y sólo en las máquinas que trabajan sobre el checkout de Windows.
   *
   * Lo que hay que proteger no es el texto de una constante sino la lista de columnas que sale
   * hacia el `select`, así que se le pregunta a ella.
   */
  it('un alcance de equipo no recibe la columna del diagnóstico', () => {
    const { select, verDiagnostico } = columnas(alcanceEquipo(['emp-1', 'emp-2']))

    expect(verDiagnostico).toBe(false)
    expect(select).not.toContain('diagnostico')
    // Y no por haber vaciado el select: quitar el diagnóstico no puede apagar la pantalla.
    expect(select.split(',')).toContain('desde')
    expect(select.split(',')).toContain('hasta')
  })

  it('los otros dos alcances la piden como una columna más', () => {
    for (const alcance of [alcanceTodos(), alcancePropio('emp-1')]) {
      const { select, verDiagnostico } = columnas(alcance)

      expect(verDiagnostico, alcance.tipo).toBe(true)
      expect(select.split(','), alcance.tipo).toContain('diagnostico')
    }
  })

  it('la decisión se toma por el tipo de alcance, en una sola función', () => {
    const i = codigo.indexOf('function columnas(')
    expect(i, 'no existe la función que elige columnas').toBeGreaterThan(-1)
    const bloque = codigo.slice(i, codigo.indexOf('\n}', i))
    expect(bloque).toContain("alcance.tipo !== 'equipo'")
    expect(bloque).toContain('diagnostico')
  })

  /**
   * `select('*')` está prohibido en todo `lib/rrhh/`, y acá el motivo es directo: traería el
   * diagnóstico sin que nadie lo haya decidido.
   */
  it("ninguna consulta usa select('*')", () => {
    expect(codigo).not.toContain("select('*')")
    expect(codigo).not.toContain('select(`*')
  })

  /**
   * Las lecturas de PANTALLA pasan por `columnas(alcance)`. `getIncapacidad` no: es la relectura
   * que hacen las acciones antes de escribir, y esa necesita la fila entera.
   */
  it('las dos lecturas de lista eligen las columnas por alcance', () => {
    for (const nombre of ['getIncapacidades', 'getIncapacidadesDe']) {
      const i = codigo.indexOf(`export async function ${nombre}`)
      expect(i, `no existe ${nombre}`).toBeGreaterThan(-1)
      const bloque = codigo.slice(i, codigo.indexOf('\nexport async function ', i + 1))
      expect(bloque, `${nombre} no pasa por columnas(alcance)`).toContain('columnas(alcance)')
    }
  })

  it('el resultado dice si el diagnóstico se pidió, para no confundirlo con un campo vacío', () => {
    expect(codigo).toContain('verDiagnostico')
    const vista = readFileSync('components/rrhh/incapacidades-view.tsx', 'utf8')
    expect(vista).toContain('i.verDiagnostico')
  })
})
