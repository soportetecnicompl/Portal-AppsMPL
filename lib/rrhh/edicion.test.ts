import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  LIMITE_COMENTARIO, puedeAdjuntarBoleta, puedeEditarIncapacidad, puedeEditarSolicitud,
  validarComentario, type QuienEdita,
} from './edicion'
import { ESTADO_SOLICITUD_META } from './estados-solicitud'
import type { EstadoSolicitud } from './estados-solicitud'
import { ESTADOS_INCAPACIDAD } from './incapacidades'

/**
 * Quita los comentarios antes de buscar.
 *
 * Los bloques de `asignarPuesto`, `asignarDepartamento` y `bloqueMovimiento` recortan el fuente y
 * buscan cadenas dentro. Sin esto, una MENCIÓN de la escritura en un comentario —y estos archivos
 * las tienen a montones, explicando justo lo que el test mide— hace pasar la aserción sin que el
 * código haga nada. Es el mismo filtro que ya usaban `las acciones de la boleta` acá abajo y
 * `lib/rrhh/ambito-escrituras.test.ts` entero; estos tres bloques eran los que faltaban.
 */
const sinComentarios = (texto: string) => texto.split('\n')
  .filter(l => {
    const t = l.trimStart()
    return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
  })
  .join('\n')

/**
 * La escritura de la bitácora, tal como quedó en C-A5.
 *
 * Era `from('rrhh_movimientos')` sobre `getSupabase()`. Desde que `rrhh_movimientos` lleva
 * `empresa_id` (20261121000001) las tres acciones la escriben por el cliente con ámbito, y con la
 * empresa de la PERSONA —no la activa—, que es lo que el verificador de la migración exige y lo
 * que nada en la base sostiene. Buscar el verbo nuevo mantiene la MISMA garantía que estas
 * aserciones protegían (el orden de las dos escrituras) y además fija por dónde pasa.
 */
const BITACORA = "insertarEnEmpresa('rrhh_movimientos'"

const DUENO: QuienEdita = { esPropia: true, canEdit: false }
const AJENO: QuienEdita = { esPropia: false, canEdit: false }
const RRHH: QuienEdita = { esPropia: false, canEdit: true }
const RRHH_DUENO: QuienEdita = { esPropia: true, canEdit: true }

describe('puedeEditarSolicitud', () => {
  it('el dueño edita la suya mientras está pendiente, sin justificar', () => {
    expect(puedeEditarSolicitud('pendiente', DUENO)).toEqual({ ok: true, requiereJustificacion: false })
  })

  it('un borrador se trata como pendiente: tampoco comprometió nada', () => {
    expect(puedeEditarSolicitud('borrador', DUENO)).toEqual({ ok: true, requiereJustificacion: false })
  })

  it('nadie más edita la pendiente ajena', () => {
    const r = puedeEditarSolicitud('pendiente', AJENO)
    expect(r.ok).toBe(false)
    expect(r.ok === false && r.motivo).toBe('ajena')
  })

  it('RRHH sí edita la pendiente ajena, y tampoco justifica', () => {
    expect(puedeEditarSolicitud('pendiente', RRHH)).toEqual({ ok: true, requiereJustificacion: false })
  })

  it('una aprobada la corrige SÓLO RRHH, y con motivo', () => {
    expect(puedeEditarSolicitud('aprobada', RRHH)).toEqual({ ok: true, requiereJustificacion: true })
  })

  it('el dueño NO edita su propia aprobada: sus días ya están en la planilla', () => {
    // Es el caso que más se pide y el que hay que negar: aprobada significa que
    // `rrhh_ausencias` ya tiene los días y que el saldo ya se descontó.
    const r = puedeEditarSolicitud('aprobada', DUENO)
    expect(r.ok).toBe(false)
    expect(r.ok === false && r.motivo).toBe('requiere_rrhh')
  })

  it('alguien de RRHH que además es el dueño sigue teniendo que justificar', () => {
    // Ser el dueño no exime: lo que obliga a justificar es que los días ya se movieron, no
    // quién los mueve.
    expect(puedeEditarSolicitud('aprobada', RRHH_DUENO)).toEqual({ ok: true, requiereJustificacion: true })
  })

  it.each(['rechazada', 'cancelada'] as const)('una %s es terminal, ni para RRHH', estado => {
    for (const quien of [DUENO, AJENO, RRHH]) {
      const r = puedeEditarSolicitud(estado, quien)
      expect(r.ok).toBe(false)
      expect(r.ok === false && r.motivo).toBe('terminal')
    }
  })

  it('pendiente de RRHH y registrada no se editan por esta vía, ni RRHH ni el dueño', () => {
    for (const estado of ['pendiente_rrhh', 'registrada'] as const) {
      for (const quien of [DUENO, RRHH, RRHH_DUENO]) {
        const r = puedeEditarSolicitud(estado, quien)
        expect(r.ok === false && r.motivo).toBe('por_etapas')
      }
    }
  })

  it('cubre TODOS los estados de solicitud: ninguno cae por descarte', () => {
    // Si mañana se agrega un estado, el `switch` deja de compilar. Este test cuida lo otro: que
    // la lista de estados y este módulo no se hayan separado en silencio.
    for (const estado of Object.keys(ESTADO_SOLICITUD_META) as EstadoSolicitud[]) {
      expect(() => puedeEditarSolicitud(estado, RRHH)).not.toThrow()
      expect(puedeEditarSolicitud(estado, RRHH)).toHaveProperty('ok')
    }
  })

  it('todo rechazo trae una explicación en prosa, no sólo un código', () => {
    const r = puedeEditarSolicitud('aprobada', DUENO)
    expect(r.ok === false && r.explicacion.length).toBeGreaterThan(20)
  })
})

describe('puedeEditarIncapacidad', () => {
  it('quien la reportó la edita mientras no esté confirmada, sin justificar', () => {
    expect(puedeEditarIncapacidad('reportada', DUENO)).toEqual({ ok: true, requiereJustificacion: false })
  })

  it('un tercero no toca la reportada ajena', () => {
    expect(puedeEditarIncapacidad('reportada', AJENO).ok).toBe(false)
  })

  it('una registrada la corrige SÓLO RRHH, y con motivo', () => {
    expect(puedeEditarIncapacidad('registrada', RRHH)).toEqual({ ok: true, requiereJustificacion: true })
    expect(puedeEditarIncapacidad('registrada', DUENO).ok).toBe(false)
  })

  it('una anulada es terminal', () => {
    const r = puedeEditarIncapacidad('anulada', RRHH)
    expect(r.ok === false && r.motivo).toBe('terminal')
  })

  it('cubre TODOS los estados de incapacidad', () => {
    for (const estado of ESTADOS_INCAPACIDAD) {
      expect(puedeEditarIncapacidad(estado, RRHH)).toHaveProperty('ok')
    }
  })
})

describe('el corte es el mismo en las dos', () => {
  it('el estado que ya materializó días exige justificación en ambas', () => {
    // 'aprobada' y 'registrada' son el mismo momento en dos ciclos distintos: es cuando la fila
    // deja de ser un pedido y pasa a ser un hecho de planilla.
    const s = puedeEditarSolicitud('aprobada', RRHH)
    const i = puedeEditarIncapacidad('registrada', RRHH)
    expect(s).toEqual(i)
  })

  it('el estado previo NO exige justificación en ninguna', () => {
    expect(puedeEditarSolicitud('pendiente', DUENO))
      .toEqual(puedeEditarIncapacidad('reportada', DUENO))
  })
})

describe('validarComentario', () => {
  it('acepta un comentario normal y lo devuelve recortado', () => {
    expect(validarComentario('  ¿Podés mover al lunes?  '))
      .toEqual({ ok: true, texto: '¿Podés mover al lunes?' })
  })

  it('rechaza el vacío', () => {
    expect(validarComentario('').ok).toBe(false)
  })

  it('rechaza el que sólo tiene espacios', () => {
    expect(validarComentario('   \n\t ').ok).toBe(false)
  })

  it('acepta exactamente el límite y rechaza uno más', () => {
    expect(validarComentario('a'.repeat(LIMITE_COMENTARIO)).ok).toBe(true)
    expect(validarComentario('a'.repeat(LIMITE_COMENTARIO + 1)).ok).toBe(false)
  })

  it('mide DESPUÉS de recortar: los espacios de los bordes no gastan el límite', () => {
    const justo = `  ${'a'.repeat(LIMITE_COMENTARIO)}  `
    expect(validarComentario(justo).ok).toBe(true)
  })

  it('el error del límite dice cuánto se pasó y a dónde va lo largo', () => {
    const r = validarComentario('a'.repeat(LIMITE_COMENTARIO + 50))
    expect(r.ok === false && r.error).toContain(String(LIMITE_COMENTARIO))
    expect(r.ok === false && r.error).toContain('documento')
  })

  it('devuelve el texto ya normalizado, para que se guarde lo mismo que se validó', () => {
    const r = validarComentario(' hola ')
    expect(r.ok === true && r.texto).toBe('hola')
  })
})

// ── El CHECK de la base respalda lo mismo que la validación ────────────────────

describe('la migración de comentarios', () => {
  const sql = readFileSync('supabase/migrations/20260903000003_rrhh_comentarios.sql', 'utf8')
  // Sin los comentarios: el encabezado EXPLICA por qué no se usó el patrón (entidad, entidad_id),
  // así que buscar esa palabra en el archivo entero da un falso positivo. Es el mismo tropiezo que
  // ya tuvo el test de `is_super_admin`, y la misma corrección: medir el SQL, no la prosa.
  const soloSql = sql.replace(/^\s*--.*$/gm, '')

  it('obliga a exactamente un dueño: ni huérfano ni doble', () => {
    expect(sql).toContain('rrhh_comentarios_un_solo_dueno')
    expect(sql).toMatch(/\(solicitud_id is not null\)::int \+ \(incapacidad_id is not null\)::int = 1/)
  })

  it('usa DOS claves foráneas reales, no una pareja (entidad, entidad_id)', () => {
    // El patrón polimórfico no se puede verificar: Postgres no sabe a qué tabla apunta el id, así
    // que un comentario puede quedar apuntando a una fila borrada sin que nada se queje.
    expect(soloSql).toContain('references rrhh_solicitudes(id)')
    expect(soloSql).toContain('references rrhh_incapacidades(id)')
    expect(soloSql).not.toMatch(/entidad_id/)
  })

  it('arrastra el hilo cuando se borra el dueño', () => {
    const cuerpo = soloSql.slice(soloSql.indexOf('create table if not exists rrhh_comentarios'))
    expect(cuerpo.match(/on delete cascade/g)?.length).toBe(2)
  })

  it('rechaza el comentario vacío también en la base', () => {
    expect(sql).toContain('rrhh_comentarios_texto_no_vacio')
  })

  it('el rastro de modificación es todo o nada: motivo, autor y fecha juntos', () => {
    // Dos de tres es un dato a medias que después nadie puede interpretar.
    for (const tabla of ['rrhh_solicitudes', 'rrhh_incapacidades']) {
      expect(sql).toContain(`${tabla}_modificacion_completa`)
    }
  })
})


// ── Adjuntar la boleta ─────────────────────────────────────────────────────────

describe('puedeAdjuntarBoleta', () => {
  const sinBoleta = { yaTieneBoleta: false }
  const conBoleta = { yaTieneBoleta: true }

  it('quien la tiene puede adjuntarla mientras está reportada', () => {
    expect(puedeAdjuntarBoleta('reportada', { ...DUENO, ...sinBoleta }))
      .toEqual({ ok: true, requiereJustificacion: false })
  })

  it('y TAMBIÉN después de que RRHH la confirme', () => {
    // Es la diferencia con editar, y es el caso real: la persona avisa el lunes desde el teléfono
    // y el papel escaneado llega dos días después, cuando la incapacidad ya está registrada.
    // Adjuntar no mueve un solo día — agrega la evidencia de algo ya registrado.
    expect(puedeAdjuntarBoleta('registrada', { ...DUENO, ...sinBoleta }))
      .toEqual({ ok: true, requiereJustificacion: false })
    expect(puedeEditarIncapacidad('registrada', DUENO).ok).toBe(false)
  })

  it('nunca pide justificación', () => {
    // Nadie tiene que explicar por qué está adjuntando el papel que respalda su incapacidad.
    for (const estado of ['reportada', 'registrada'] as const) {
      for (const quien of [DUENO, RRHH]) {
        const r = puedeAdjuntarBoleta(estado, { ...quien, ...sinBoleta })
        expect(r.ok === true && r.requiereJustificacion).toBe(false)
      }
    }
  })

  it('un tercero no adjunta a la incapacidad ajena', () => {
    const r = puedeAdjuntarBoleta('reportada', { ...AJENO, ...sinBoleta })
    expect(r.ok).toBe(false)
    expect(r.ok === false && r.motivo).toBe('ajena')
  })

  it('quien la tiene NO reemplaza una boleta ya adjunta', () => {
    // Subir otra dejaría la primera colgando sin que nadie la vea.
    const r = puedeAdjuntarBoleta('reportada', { ...DUENO, ...conBoleta })
    expect(r.ok).toBe(false)
    expect(r.ok === false && r.motivo).toBe('boleta_ya_adjunta')
  })

  it('RRHH sí reemplaza: puede borrar la vieja', () => {
    expect(puedeAdjuntarBoleta('registrada', { ...RRHH, ...conBoleta }).ok).toBe(true)
  })

  it('a una anulada no se le adjunta nada, ni siquiera RRHH', () => {
    for (const quien of [DUENO, RRHH]) {
      const r = puedeAdjuntarBoleta('anulada', { ...quien, ...sinBoleta })
      expect(r.ok).toBe(false)
      expect(r.ok === false && r.motivo).toBe('terminal')
    }
  })

  it('el rechazo por boleta ya adjunta dice qué hacer en su lugar', () => {
    const r = puedeAdjuntarBoleta('reportada', { ...DUENO, ...conBoleta })
    expect(r.ok === false && r.explicacion).toContain('comentarios')
  })
})

// ── Las acciones de la boleta ──────────────────────────────────────────────────

describe('las acciones de la boleta', () => {
  const fuente = readFileSync('lib/rrhh/boleta-actions.ts', 'utf8')
  const codigo = fuente.split('\n')
    .filter(l => {
      const t = l.trimStart()
      return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
    })
    .join('\n')

  it('el tipo de documento está ESCRITO, no es un parámetro', () => {
    // Es lo que impide que este camino —el único que un colaborador puede usar— sirva para subir
    // un contrato o una amonestación al expediente.
    expect(codigo).toContain("tipo: 'boleta_incapacidad'")
    expect(codigo).not.toMatch(/tipo:\s*datos\.tipo/)
  })

  it('el employee_id sale de la FILA, no de un parámetro', () => {
    // Si se recibiera, sería un endpoint para escribir en el expediente de otra persona.
    expect(codigo).toContain('employeeId: caso.employee_id')
    expect(codigo).toContain('employee_id: permitido.employeeId')
    const firmas = codigo.slice(codigo.indexOf('export async function crearUrlSubidaBoleta'))
    expect(firmas).not.toMatch(/employeeId: string,/)
  })

  it('conserva las dos defensas del flujo de documentos', () => {
    // (a) la forma del path y su pertenencia, (b) el objeto real del bucket. Sin (a) se podría
    // registrar bajo alguien el documento de otro; sin (b), declarar 10 KB para un archivo de 2 GB.
    expect(codigo).toContain('formaValidaDePath(')
    expect(codigo).toContain('perteneceAlColaborador(')
    expect(codigo).toContain('verificarObjetoSubido(')
  })

  it('vuelve a comprobar el permiso en el paso 2', () => {
    // Son dos llamadas HTTP distintas y nada garantiza que la primera haya ocurrido.
    const paso2 = codigo.slice(codigo.indexOf('export async function adjuntarBoleta'))
    expect(paso2).toContain('await exigirBoleta(incapacidadId)')
  })

  it('registra el documento ANTES de ligarlo a la incapacidad', () => {
    // Al revés es imposible —la clave foránea exige que el documento exista— y si lo fuera dejaría
    // la incapacidad apuntando a la nada.
    const paso2 = codigo.slice(codigo.indexOf('export async function adjuntarBoleta'))
    // Desde el PR 2A el alta va por el cliente con ámbito, así que el literal que la delata es el
    // nombre de la tabla dentro de `insertar(...)`, no un `.from(...)`.
    const documento = paso2.indexOf("insertar('rrhh_documentos'")
    const vinculo = paso2.indexOf("'rrhh_incapacidades'")
    expect(documento).toBeGreaterThan(-1)
    expect(vinculo).toBeGreaterThan(-1)
    expect(documento).toBeLessThan(vinculo)
  })

  it('"propia" es de la PERSONA de la incapacidad, no de quien la reportó', () => {
    // Si RRHH la registró por ella, la boleta sigue siendo suya para adjuntar. Es la diferencia
    // con editarIncapacidad, donde lo que importa es quién escribió la fila.
    expect(codigo).toContain('mio === caso.employee_id')
  })
})

// ── Cambiar de puesto ──────────────────────────────────────────────────────────

describe('asignarPuesto', () => {
  const fuente = readFileSync('lib/rrhh/actions.ts', 'utf8')
  const bloque = sinComentarios(fuente.slice(
    fuente.indexOf('export async function asignarPuesto'),
    fuente.indexOf('async function nombresDeCatalogo'),
  ))

  it('lee a la persona por el ámbito, y de ahí saca la empresa del movimiento', () => {
    // La hermana de abajo (`asignarDepartamento`) tenía esta aserción desde el Incremento 2 y
    // ésta no, así que el día que alguien cambiara ESTE select nada se enteraba. Desde C-A5 la
    // lectura trae además `empresa_id`: es la empresa que lleva el renglón de la bitácora, y sale
    // de una fila que el ámbito ya filtró, nunca de la petición. Una segunda consulta para lo
    // mismo sería un viaje de más — la fila ya está acá.
    expect(bloque).toContain("db.tabla('employees', 'puesto_id,empresa_id')")
    expect(bloque).toContain('persona.empresa_id')
  })

  it('escribe el puesto ANTES del movimiento', () => {
    // Si falla el movimiento queda un hueco en la bitácora: visible. Al revés quedaría un
    // movimiento diciendo que alguien cambió de puesto cuando no cambió — una bitácora que miente
    // no sirve para nada.
    //
    // Desde el cliente con ámbito (Incremento 2, Task 2) la escritura es `db.escribir('employees',
    // …)`, no un `.update(...)` suelto. Se busca el argumento en su propia línea (el archivo es
    // CRLF: una cadena que cruce el salto de línea con \n nunca matchea, ver
    // docs sobre "Tests que leen el fuente + CRLF").
    const i = bloque.indexOf("{ puesto_id: puestoId }, 'Ese colaborador'")
    expect(i, 'no encuentra el db.escribir del puesto').toBeGreaterThan(-1)
    const j = bloque.indexOf(BITACORA)
    expect(j, 'no encuentra la escritura de la bitácora').toBeGreaterThan(-1)
    expect(i).toBeLessThan(j)
  })

  it('no escribe nada cuando el puesto no cambió', () => {
    // Un movimiento por guardar el mismo valor llenaría la bitácora de renglones que no dicen nada
    // y taparía los que sí.
    expect(bloque).toContain('if (anterior === puestoId) return { ok: true }')
  })

  it('guarda NOMBRES en la bitácora, no uuids', () => {
    // Se lee años después, cuando el puesto pudo renombrarse o desactivarse.
    expect(bloque).toContain('nombresDeCatalogo(')
    expect(bloque).toContain("tipo: 'cambio_puesto'")
  })

  it("el tipo 'cambio_puesto' existe en el CHECK de la migración", () => {
    const sql = readFileSync(
      'supabase/migrations/20260903000004_rrhh_movimiento_cambio_puesto.sql', 'utf8')
    const soloSql = sql.replace(/^\s*--.*$/gm, '')
    expect(soloSql).toContain("'cambio_puesto'")
    // Y los siete viejos siguen: un CHECK reescrito que se olvide uno haría fallar inserciones
    // que hoy funcionan.
    for (const t of ['ascenso', 'aumento', 'traslado', 'cambio_jefatura', 'cambio_contrato',
                     'ingreso', 'salida']) {
      expect(soloSql).toContain(`'${t}'`)
    }
  })
})


describe('asignarDepartamento', () => {
  const fuente = readFileSync('lib/rrhh/actions.ts', 'utf8')
  const bloque = sinComentarios(fuente.slice(
    fuente.indexOf('export async function asignarDepartamento'),
    fuente.indexOf('export async function asignarPuesto'),
  ))

  it('ahora también CAMBIA, no sólo asigna: lee el valor anterior', () => {
    // La sección "Sin departamento" de Catálogos sólo lista a quien no tiene ninguno, así que a
    // quien ya tenía uno no había forma de moverlo.
    //
    // Desde que `employees` pasa por `clienteConAmbito` (Incremento 2, Task 2), la lectura ya no
    // es un `.select('departamento_id')` suelto: es `db.tabla('employees', 'departamento_id')`,
    // que el cliente ya filtra por ámbito.
    // Desde C-A5 la misma lectura trae `empresa_id`: es la empresa que lleva el renglón de la
    // bitácora, y sale de una fila que el ámbito ya filtró. Ver la aserción gemela de
    // `asignarPuesto`.
    expect(bloque).toContain("db.tabla('employees', 'departamento_id,empresa_id')")
    expect(bloque).toContain('persona.empresa_id')
  })

  it('no escribe nada cuando el departamento no cambió', () => {
    expect(bloque).toContain('if (anterior === departamentoId) return { ok: true }')
  })

  it('escribe el departamento ANTES del movimiento', () => {
    // Desde el cliente con ámbito (Incremento 2, Task 2) la escritura es
    // `db.escribir('employees', …)`. Ver la nota de CRLF en el test análogo de asignarPuesto.
    const i = bloque.indexOf("{ departamento_id: departamentoId }, 'Ese colaborador'")
    expect(i, 'no encuentra el db.escribir del departamento').toBeGreaterThan(-1)
    const j = bloque.indexOf(BITACORA)
    expect(j, 'no encuentra la escritura de la bitácora').toBeGreaterThan(-1)
    expect(i).toBeLessThan(j)
  })

  it('NO registra movimiento cuando antes no había departamento', () => {
    // El backfill dejó 31 de 44 personas sin departamento. Registrar esas asignaciones como
    // 'traslado' llenaría 31 expedientes con un movimiento que dice que esa gente se movió de área
    // cuando lo único que pasó es que alguien terminó de cargar la migración. De la nada a un
    // lugar no es un traslado, es una corrección.
    expect(bloque).toContain('if (anterior !== null) {')
    const movimiento = bloque.indexOf(BITACORA)
    expect(movimiento, 'no encuentra la escritura de la bitácora').toBeGreaterThan(-1)
    const guarda = bloque.indexOf('if (anterior !== null) {')
    expect(guarda).toBeGreaterThan(-1)
    expect(guarda).toBeLessThan(movimiento)
  })

  it("usa 'traslado', que es el único tipo del CHECK que significa moverse de área", () => {
    expect(bloque).toContain("tipo: 'traslado'")
  })

  it('guarda NOMBRES en la bitácora, no uuids', () => {
    expect(bloque).toContain("nombresDeCatalogo('rrhh_departamentos'")
  })
})

describe('los dos campos de catálogo de la ficha', () => {
  const fuente = readFileSync('components/rrhh/ficha-view.tsx', 'utf8')

  it('se editan desde la ficha de la persona, no desde Catálogos', () => {
    // Catálogos administra la LISTA; quién ocupa cuál es un dato de la persona.
    expect(fuente).toContain('onGuardar={id => asignarDepartamento(c.id, id)}')
    expect(fuente).toContain('onGuardar={id => asignarPuesto(c.id, id)}')
  })

  it('el mismo componente sirve para los dos: son el mismo gesto', () => {
    expect(fuente.match(/<CampoCatalogoFicha/g)).toHaveLength(2)
  })
})


// ── La bitácora no guarda uuids ────────────────────────────────────────────────
//
// Salió de un reporte real: la trayectoria de un expediente mostraba
//
//     cambio jefatura · sin jefatura → 69681c5b-5e91-4c1a-acd1-cd9883666011
//
// `asignarJefe` guardaba el id. Es la regla que `asignarPuesto` y `asignarDepartamento` ya
// cumplían y que a ésta le faltaba, así que se comprueba sobre LAS TRES: una escritura nueva que
// vuelva a guardar un id no debería poder pasar sin que alguien lo note.

describe('los tres movimientos que escribe el módulo', () => {
  const acciones = readFileSync('lib/rrhh/actions.ts', 'utf8')
  const expediente = readFileSync('lib/rrhh/expediente-actions.ts', 'utf8')

  /**
   * El ancla NO se «adapta», se repone: si deja de encontrarse, `bloqueMovimiento` no devuelve el
   * bloque y los tres casos fallan de golpe con un mensaje que miente sobre la causa («no escribe
   * en la bitácora») y manda a la próxima persona a buscar el bug en el código de producción.
   */
  function bloqueMovimiento(fuente: string, nombre: string): string {
    const i = fuente.indexOf(`export async function ${nombre}`)
    expect(i, `no existe ${nombre}`).toBeGreaterThan(-1)
    const j = fuente.indexOf('\nexport async function ', i + 1)
    const cuerpo = sinComentarios(fuente.slice(i, j === -1 ? undefined : j))
    const k = cuerpo.indexOf(BITACORA)
    expect(k, `${nombre} no escribe en la bitácora`).toBeGreaterThan(-1)
    return cuerpo.slice(k, k + 600)
  }

  const CASOS = [
    ['asignarPuesto', acciones],
    ['asignarDepartamento', acciones],
    ['asignarJefe', expediente],
  ] as const

  it.each(CASOS)('%s resuelve un NOMBRE antes de escribir el movimiento', (nombre, fuente) => {
    const bloque = bloqueMovimiento(fuente, nombre)
    expect(bloque).toMatch(/nombres\.get\(/)
  })

  /*
    Se mide que CADA UNO de los dos campos pase por el diccionario de nombres.

    El primer intento fue al revés —buscar el id crudo como valor— y daba falso positivo en los
    tres: `valor_anterior: anterior ? nombres.get(anterior) : 'sin puesto'` usa `anterior` como
    CONDICIÓN del ternario, no como valor, y la expresión regular no sabe distinguirlos. Un test
    que falla con el código correcto no protege nada; lo que sí es comprobable es que el valor
    escrito salga de la búsqueda.

    Lo que NO cubre: que el diccionario se haya construido con los ids correctos. Eso necesita una
    base, y lo cubre la prueba manual contra Postgres que acompaña a la migración.
  */
  it.each(CASOS)('%s resuelve los DOS campos por nombre, no sólo uno', (nombre, fuente) => {
    const bloque = bloqueMovimiento(fuente, nombre)
    for (const campo of ['valor_anterior', 'valor_nuevo']) {
      const i = bloque.indexOf(`${campo}:`)
      expect(i, `${nombre} no escribe ${campo}`).toBeGreaterThan(-1)
      // Hasta el final de esa entrada del objeto: la coma que la cierra a nivel de línea.
      const expresion = bloque.slice(i, bloque.indexOf('\n', bloque.indexOf(',\n', i)))
      expect(expresion, `${nombre} escribe ${campo} sin resolver el nombre`)
        .toContain('nombres.get(')
    }
  })

  it('asignarJefe guarda el nombre completo, no sólo el primero', () => {
    expect(expediente).toContain('`${e.first_name} ${e.last_name}`')
  })
})

describe('la migración que repara la bitácora', () => {
  const sql = readFileSync(
    'supabase/migrations/20260903000005_rrhh_bitacora_nombres_jefatura.sql', 'utf8')
  const soloSql = sql.replace(/^\s*--.*$/gm, '')

  it('sólo toca los movimientos de cambio de jefatura', () => {
    // Acotarlo evita pisar un `valor_nuevo` escrito a mano que casualmente parezca un uuid.
    const updates = soloSql.match(/update rrhh_movimientos/g) ?? []
    expect(updates).toHaveLength(2)
    expect(soloSql.match(/tipo = 'cambio_jefatura'/g)).toHaveLength(2)
  })

  it('sólo reemplaza lo que TIENE forma de uuid', () => {
    expect(soloSql.match(/\[0-9a-f\]\{8\}-/g)?.length).toBe(2)
  })

  it('deja intacta la fila cuyo uuid no resuelve contra employees', () => {
    // El join es lo que la protege: si esa persona ya fue borrada, el id es lo único que queda de
    // ella y reemplazarlo por "desconocido" perdería información.
    expect(soloSql.match(/from employees e/g)).toHaveLength(2)
    expect(soloSql.match(/e\.id = m\.valor_(anterior|nuevo)::uuid/g)).toHaveLength(2)
  })

  it('no borra ni inserta nada: sólo actualiza', () => {
    expect(soloSql).not.toMatch(/\bdelete\b/i)
    expect(soloSql).not.toMatch(/\binsert\b/i)
  })
})
