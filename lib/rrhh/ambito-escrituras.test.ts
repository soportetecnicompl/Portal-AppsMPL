import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * Las escrituras acotadas por ámbito, verificadas como PROPIEDAD ESTRUCTURAL del fuente.
 *
 * ── Por qué así y no con un test de comportamiento ──
 * Estas son server actions: para ejercitarlas de verdad hace falta sesión, cookie y Postgres, y en
 * este repo no hay doble de prueba de supabase (ningún test mockea `@/lib/supabase/server`). Lo
 * que sí se puede fijar es la FORMA, y es donde vive el bug: un `update` acotado por ámbito que no
 * encuentra su fila devuelve `error: null`, o sea que quien solo mira `error` devuelve `{ ok: true }`
 * sobre una escritura que nunca ocurrió —y en las acciones que además dejan un renglón en
 * `rrhh_movimientos`, con una bitácora que miente—. La decisión pura de qué cuenta como escritura
 * fallida vive en `lib/empresas/escritura.ts` y tiene sus propios tests de comportamiento.
 *
 * Los COMENTARIOS se descartan antes de buscar. Un archivo que solo AFIRMA estar acotado en su
 * encabezado es precisamente el hallazgo que abrió esta ronda (la exención falsa de
 * `avisos-server.ts`), así que un test que se conforme con la afirmación no protege nada.
 */

const codigo = (texto: string) => texto.split('\n')
  .filter(l => {
    const t = l.trimStart()
    return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
  })
  .join('\n')

const FUENTES = {
  acciones: codigo(readFileSync('lib/rrhh/actions.ts', 'utf8')),
  expediente: codigo(readFileSync('lib/rrhh/expediente-actions.ts', 'utf8')),
  procesos: codigo(readFileSync('lib/rrhh/procesos-actions.ts', 'utf8')),
  avisosServidor: codigo(readFileSync('lib/rrhh/avisos-server.ts', 'utf8')),
  avisosAccion: codigo(readFileSync('lib/rrhh/avisos-actions.ts', 'utf8')),
  saldo: codigo(readFileSync('lib/rrhh/saldo-server.ts', 'utf8')),
  detalle: codigo(readFileSync('lib/rrhh/detalle-actions.ts', 'utf8')),
  cron: codigo(readFileSync('app/api/rrhh/avisos-diarios/route.ts', 'utf8')),
  vistaCatalogos: codigo(readFileSync('components/rrhh/catalogos-view.tsx', 'utf8')),
}

/**
 * El cuerpo de una función, de su declaración a la siguiente.
 *
 * Corta por declaraciones y NUNCA por líneas en blanco: partir el fuente con `\n\n` ya hizo fallar
 * tests de este repo solo en Windows, donde los saltos son `\r\n`.
 */
function cuerpoDe(fuente: string, nombre: string): string {
  const i = fuente.indexOf(`async function ${nombre}(`)
  expect(i, `no se encontró ${nombre}`).toBeGreaterThan(-1)
  const siguientes = ['\nexport async function ', '\nasync function ', '\nexport function ']
    .map(m => fuente.indexOf(m, i + 1))
    .filter(k => k > -1)
  return fuente.slice(i, siguientes.length > 0 ? Math.min(...siguientes) : undefined)
}

/** Que `a` esté y esté ANTES que `b`. */
function antesQue(cuerpo: string, a: string, b: string, quien: string) {
  const ia = cuerpo.indexOf(a)
  const ib = cuerpo.indexOf(b)
  expect(ia, `${quien}: falta ${a}`).toBeGreaterThan(-1)
  expect(ib, `${quien}: falta ${b}`).toBeGreaterThan(-1)
  expect(ia, `${quien}: ${a} tiene que ir antes que ${b}`).toBeLessThan(ib)
}

// ── El éxito silencioso ────────────────────────────────────────────────────────

describe('toda escritura acotada comprueba que tocó su fila', () => {
  /**
   * La lista es explícita a propósito: agregar una escritura acotada tiene que ser un acto
   * consciente. Cuando este test falle por una acción nueva, la pregunta a responder es si esa
   * acción devuelve error cuando el ámbito no alcanza a la fila, o si devuelve un éxito que no
   * ocurrió.
   */
  /**
   * `asignarEmpresa` y `cerrarProceso` migraron a `clienteConAmbito` en el Incremento 2 (Task 2),
   * y las CINCO escrituras de los tres catálogos en el Incremento 3 (B3): ya no arman
   * `.update(...).select('id')` + `aplicarAmbito` + `errorDeEscrituraAcotada` a mano, delegan las
   * tres cosas en `db.escribir(...)` o `db.borrar(...)`.
   *
   * La propiedad no cambió, cambió dónde se verifica. «Cero filas no es éxito» y «el WHERE lleva
   * el ámbito» los garantiza el envoltorio, y los prueba lib/empresas/cliente.test.ts una sola vez
   * para todas. Acá se comprueba lo que sigue siendo de ESTAS funciones: que la escritura pasa por
   * el cliente y sobre la tabla que corresponde, y no volvió a ser un `.update()` suelto.
   *
   * Que no quede duda de qué se perdería si alguien «simplifica» esto a un `.update()`: un update
   * acotado que no encuentra la fila devuelve `error: null`, así que la acción contestaría
   * `{ ok: true }` sobre una escritura que nunca ocurrió.
   */
  const CASOS_CLIENTE = [
    ['acciones', 'asignarEmpresa', 'db.escribir(', "'employees'"],
    ['procesos', 'cerrarProceso', 'db.escribir(', "'employees'"],
    ['acciones', 'actualizarDepartamento', 'db.escribir(', "'rrhh_departamentos'"],
    ['acciones', 'fusionarDepartamentos', 'db.escribir(', "'rrhh_departamentos'"],
    ['acciones', 'actualizarPuesto', '.escribir(', "'rrhh_puestos'"],
    ['acciones', 'eliminarPuesto', '.borrar(', "'rrhh_puestos'"],
    ['acciones', 'actualizarCentroCosto', '.escribir(', "'rrhh_centros_costo'"],
  ] as const

  it.each(CASOS_CLIENTE)('%s · %s escribe por el cliente con ámbito', (archivo, nombre, verbo, tabla) => {
    // Dos checks separados y no uno cruzando el salto de línea: el archivo es CRLF y el verbo y la
    // tabla caen en líneas distintas en cerrarProceso y en actualizarCentroCosto.
    const cuerpo = cuerpoDe(FUENTES[archivo], nombre)
    expect(cuerpo, `${nombre} no usa ${verbo}`).toContain(verbo)
    expect(cuerpo, `${nombre} no escribe sobre ${tabla}`).toContain(tabla)
  })

  it.each(CASOS_CLIENTE)('%s · %s no volvió a un update suelto', (archivo, nombre) => {
    // El `.update(` y el `.delete(` sueltos son justo lo que el cliente reemplazó. Dos de estas
    // funciones SÍ tienen un `.update()` directo —los UPDATE masivos por `departamento_id`, que
    // es una FK y no la PK, y que ningún verbo del cliente cubre—, así que lo que se prohíbe es
    // el update sobre la tabla del CATÁLOGO, no cualquier update.
    const cuerpo = cuerpoDe(FUENTES[archivo], nombre)
    for (const tabla of ['rrhh_departamentos', 'rrhh_puestos', 'rrhh_centros_costo']) {
      expect(cuerpo, `${nombre} volvió a tocar ${tabla} sin el cliente`).not.toContain(`from('${tabla}')`)
    }
  })

  it('las dos hermanas que ya lo hacían por lectura previa siguen haciéndolo', () => {
    // `asignarDepartamento` y `asignarPuesto` cortan con el `!antes` en vez de contar filas: leen
    // el valor anterior igual porque lo necesitan para la bitácora. Las dos formas valen; lo que
    // no vale es ninguna.
    for (const nombre of ['asignarDepartamento', 'asignarPuesto']) {
      const cuerpo = cuerpoDe(FUENTES.acciones, nombre)
      // Desde C-A5 la bitácora se escribe por el cliente con ámbito. La garantía es la misma —el
      // corte por `!antes` va ANTES del renglón—; lo que cambia es por dónde pasa el renglón.
      antesQue(cuerpo, 'if (!antes) return', "insertarEnEmpresa('rrhh_movimientos'", nombre)
    }
  })

  it('cerrarProceso no marca completado si la baja no se aplicó', () => {
    // Es el estado que el propio comentario de la función dice que hay que evitar: un offboarding
    // "completado" de alguien que el sistema sigue considerando activo.
    const cuerpo = cuerpoDe(FUENTES.procesos, 'cerrarProceso')
    // La comprobación de filas afectadas vive en `db.escribir` desde el Incremento 2 (Task 2);
    // acá lo que importa sigue siendo real: que el `if (errorBaja) return` corte ANTES de marcar
    // completado.
    antesQue(cuerpo, 'db.escribir(', "estado: 'completado'", 'cerrarProceso')
    antesQue(cuerpo, 'if (errorBaja) return', "estado: 'completado'", 'cerrarProceso')
  })
})

// ── asignarJefe: el guard que le faltaba y el ciclo entre empresas ─────────────

describe('asignarJefe', () => {
  const cuerpo = cuerpoDe(FUENTES.expediente, 'asignarJefe')

  it('corta con un colaborador fuera del ámbito ANTES de escribir', () => {
    // Con un employeeId ajeno el update afectaba 0 filas, `error` era null, devolvía { ok: true }
    // y encima escribía un renglón en rrhh_movimientos para alguien que nunca se tocó. Desde el
    // Incremento 2 (Task 2) la escritura es `db.escribir(...)`, no un `.update({ jefe_id })` suelto.
    antesQue(cuerpo, 'if (!colaborador) return', 'db.escribir(', 'asignarJefe')
    antesQue(cuerpo, 'if (!colaborador) return', "insertarEnEmpresa('rrhh_movimientos'", 'asignarJefe')
    expect(cuerpo).toContain('Ese colaborador no existe o está fuera de tu ámbito')
  })

  it('valida la JEFATURA contra el ámbito, no solo al colaborador', () => {
    // `jefeId` llega del navegador: sin esto alcanzaba con conocer un uuid para poner como jefe a
    // alguien de otra empresa.
    expect(cuerpo).toContain('if (!jefe) return')
    expect(cuerpo).toContain('Esa jefatura no existe o está fuera de tu ámbito')
  })

  it('exige que jefe y colaborador sean de la MISMA empresa', () => {
    // En el consolidado los dos pueden estar dentro del ámbito y el cruce ser real igual.
    expect(cuerpo).toContain('jefe.empresa_id !== colaborador.empresa_id')
  })

  it('la lectura de las dos personas SÍ va acotada', () => {
    // Desde el Incremento 2 (Task 2) la lectura pasa por `db.tabla(...)`, que ya viene filtrada
    // por ámbito: no hay un `aplicarAmbito` aparte que buscar.
    // `status` se lee en la misma consulta: una persona dada de baja no puede ser jefatura.
    expect(cuerpo).toContain(".tabla('employees', 'id,empresa_id,jefe_id,status')")
  })

  it('el organigrama para detectar ciclos se lee COMPLETO', () => {
    // Un ciclo puede pasar por alguien de otra empresa: nada impidió hasta ahora una jefatura
    // cruzada, así que acotar esta lectura escondería exactamente los ciclos que ya existen. Son
    // dos columnas de ids y no revelan dato de nadie — mismo argumento que lib/rrhh/guard.ts.
    const lectura = cuerpo.slice(
      cuerpo.indexOf('select(COLUMNAS_MANDO)'),
      cuerpo.indexOf('crearíaCiclo('),
    )
    expect(lectura.length, 'no se encontró la lectura del organigrama').toBeGreaterThan(0)
    expect(lectura, 'la lectura de ciclos volvió a acotarse por ámbito').not.toContain('aplicarAmbito')
  })
})

// ── Los tres crear* de los catálogos: la empresa la decide el servidor ─────────

describe('crear un catálogo lo crea en la empresa del ÁMBITO, no en la principal', () => {
  const CREAR = ['crearDepartamento', 'crearPuesto', 'crearCentroCosto'] as const

  it.each(CREAR)('%s resuelve la empresa antes de insertar', nombre => {
    // El bug: la pantalla mandaba `empresas.find(es_principal)`, así que un admin de AISA creaba
    // el departamento en MPL Asesores —en silencio— y después no lo veía, porque `getDepartamentos`
    // filtra por ámbito.
    const cuerpo = cuerpoDe(FUENTES.acciones, nombre)
    antesQue(cuerpo, 'empresaDelAmbito(permitido.ambito)', 'insertarEnEmpresa(', nombre)
    expect(cuerpo, `${nombre} no le pasa al verbo la empresa que resolvió`)
      .toContain('empresa.empresaId')
    // Desde B3 el alta va por `insertarEnEmpresa`, que PONE la empresa y vuelve a comprobarla
    // contra el ámbito. Por eso el cuerpo ya no escribe `empresa_id:` a mano: la línea que antes
    // era la garantía ahora sería una que el envoltorio pisa igual.
    expect(cuerpo, `${nombre} volvió a escribir empresa_id a mano`).not.toContain('empresa_id:')
    expect(cuerpo, `${nombre} volvió a un .insert() suelto`).not.toContain('.insert({')
  })

  it.each(CREAR)('%s usa insertarEnEmpresa y NO insertar, que lanzaría en consolidado', nombre => {
    // `insertar` llama a `empresaParaEscribir`, que LANZA con un ámbito de varias empresas. Acá el
    // consolidado ya se resolvió arriba con `empresaDelAmbito`, que lo convierte en el cartel rojo
    // de la pantalla (ver el caso de abajo). Usar `insertar` devolvería esa explosión cruda y
    // desharía justamente lo que ese helper existe para evitar.
    const cuerpo = cuerpoDe(FUENTES.acciones, nombre)
    expect(cuerpo).toContain('insertarEnEmpresa(')
    expect(cuerpo, `${nombre} usa el verbo que lanza en consolidado`).not.toMatch(/\.insertar\(/)
  })

  it.each(CREAR)('%s ya no recibe empresa_id del cliente', nombre => {
    // Sacarlo de la firma y no simplemente ignorarlo: un campo que se acepta y se pisa invita a
    // que alguien lo vuelva a usar.
    const firma = cuerpoDe(FUENTES.acciones, nombre).split('): Promise<')[0]
    expect(firma, `${nombre} sigue aceptando empresa_id del cliente`).not.toContain('empresa_id')
  })

  it('el consolidado llega a la pantalla como mensaje, no como excepción', () => {
    // `empresaParaEscribir` LANZA cuando el ámbito es `varias`, y eso está bien: en el consolidado
    // no se crea nada. Lo que no puede pasar es que esa excepción salga cruda de la server action.
    // `empresaDelAmbito` no es async, así que `cuerpoDe` no la encuentra: se corta a mano, igual
    // de a declaración y nunca por líneas en blanco.
    const i = FUENTES.acciones.indexOf('function empresaDelAmbito(')
    expect(i, 'no se encontró empresaDelAmbito').toBeGreaterThan(-1)
    const cuerpo = FUENTES.acciones.slice(
      i, FUENTES.acciones.indexOf('async function nombreYaUsado(', i),
    )
    expect(cuerpo, 'empresaDelAmbito ya no atrapa la excepción').toContain('catch')
    expect(cuerpo).toContain('empresaParaEscribir(ambito)')
    expect(cuerpo, 'la excepción tiene que volverse un { error } como cualquier validación')
      .toContain('error:')
  })

  it('la pantalla de catálogos ya no elige la empresa', () => {
    expect(FUENTES.vistaCatalogos, 'catalogos-view volvió a elegir la empresa principal')
      .not.toContain('es_principal')
  })
})

// ── asignarEmpresa y fusionarDepartamentos: el destino también se valida ───────

describe('las escrituras que tienen DOS lados', () => {
  it('asignarEmpresa valida la empresa de DESTINO, no solo la de origen', () => {
    const cuerpo = cuerpoDe(FUENTES.acciones, 'asignarEmpresa')
    // Desde el Incremento 2 (Task 2) la escritura es `db.escribir(...)`, no un `.update({
    // empresa_id` suelto.
    antesQue(cuerpo, 'alcanzaAEmpresa(permitido.ambito, empresaId)', 'db.escribir(',
      'asignarEmpresa')
  })

  it('fusionarDepartamentos valida origen, destino y que sean de la misma empresa', () => {
    const cuerpo = cuerpoDe(FUENTES.acciones, 'fusionarDepartamentos')
    expect(cuerpo).toContain('if (!origen) return')
    expect(cuerpo).toContain('if (!destino) return')
    expect(cuerpo).toContain('origen.empresa_id !== destino.empresa_id')
    // Y todo eso ANTES de mover a nadie: mover primero y validar después deja gente con el
    // departamento de otra empresa si la validación falla.
    antesQue(cuerpo, 'if (!destino) return', 'update({ departamento_id: destinoId })',
      'fusionarDepartamentos')
  })
})

// ── Los avisos: el ámbito obligatorio, y el cron como única excepción ──────────

describe('los procesos de aviso reciben ámbito', () => {
  it('los dos lo llevan en la firma, y nulo es un valor explícito', () => {
    // Obligatorio-pero-anulable y no opcional: así el único camino sin filtro es un `null`
    // ESCRITO en el llamador, visible en la revisión, en vez de un argumento olvidado.
    // Los dos procesos, los avisos de plazo de los onboardings y `ambitoDeLaCorrida`, que resuelve el
    // `null` del cron.
    expect(FUENTES.avisosServidor.match(/ambito: Ambito \| null/g) ?? []).toHaveLength(4)
    // `getSaldosDelPadron` ya no admite `null`: su ámbito es obligatorio.
    expect(FUENTES.saldo).not.toContain('ambito: Ambito | null')
  })

  it('el aviso de vencimiento acota el padrón y el saldo', () => {
    const cuerpo = cuerpoDe(FUENTES.avisosServidor, 'correrAvisosDeVencimiento')
    // Siempre con el ámbito de la corrida (el del botón o el del grupo), nunca condicional, y por `db`.
    expect(cuerpo).toContain("db.tabla('employees'")
    expect(cuerpo).not.toContain('if (ambito) qPadron')
    expect(cuerpo).not.toContain(".from('employees')")
    expect(cuerpo).toContain('getSaldosDelPadron(hoy, delaCorrida)')
  })

  it('getSaldosDelPadron acota el padrón con el ámbito obligatorio, por el cliente', () => {
    // Antes recibía `Ambito | null` y leía el padrón con `.from()` directo para el cron. Ya no hay
    // camino sin filtro: el padrón, los períodos y las ausencias van por `db.tabla`.
    const cuerpo = cuerpoDe(FUENTES.saldo, 'getSaldosDelPadron')
    expect(cuerpo).toContain('ambito: Ambito,')
    expect(cuerpo).toContain("db.tabla('employees'")
    expect(cuerpo).not.toContain(".from('employees')")
    expect(cuerpo).not.toContain('aplicarAmbito')
  })

  it('el recordatorio de firma acota por el padrón, que es quien tiene la empresa', () => {
    // `rrhh_evaluaciones` recibió `empresa_id` en C-B1, pero ESTA consulta todavía no lo usa (la
    // migra C-B2): hasta entonces lo que la acota es el padrón, que sí tiene la empresa.
    const cuerpo = cuerpoDe(FUENTES.avisosServidor, 'correrRecordatoriosDeFirma')
    expect(cuerpo).toContain('empresasDelPadron(db)')
    expect(cuerpo).toContain(".in('employee_id', ids)")
  })

  it('el BOTÓN de RRHH pasa su ámbito, nunca null', () => {
    // El resultado de este camino vuelve al navegador con nombres de fallidos y omitidos, y la
    // pantalla los renderiza: con ámbito nulo, un admin de AISA veía nombres de MPL Asesores.
    expect(FUENTES.avisosAccion).toContain('correrAvisosDeVencimiento(hoy, ambito)')
    expect(FUENTES.avisosAccion).toContain('correrRecordatoriosDeFirma(hoy, ambito)')
    expect(FUENTES.avisosAccion, 'el botón no puede correr sin filtro').not.toContain('(hoy, null)')
  })

  it('el CRON es el único que puede pasar null', () => {
    expect(FUENTES.cron).toContain('correrAvisosDeVencimiento(hoy, null)')
    expect(FUENTES.cron).toContain('correrRecordatoriosDeFirma(hoy, null)')
  })
})

// ── El saldo fuera del ámbito ──────────────────────────────────────────────────

describe('getSaldo', () => {
  const cuerpo = cuerpoDe(FUENTES.saldo, 'getSaldo')

  it('devuelve null fuera del ámbito, no un saldo en cero', () => {
    // Cero se leería como "no le quedan días", que es una afirmación sobre sus vacaciones y no
    // sobre los permisos de quien consulta — lo que el docstring de la función ya rechazaba para
    // el alcance. Sin este corte, el empleado nulo caía a start_date null y el motor devolvía 0.
    antesQue(cuerpo, 'if (!emp) return null', 'calcularSaldo(', 'getSaldo')
  })

  it('el corte por alcance sigue estando, y va primero', () => {
    antesQue(cuerpo, 'if (!alcanzaA(alcance, employeeId)) return null', 'if (!emp) return null',
      'getSaldo')
  })
})

// ── El detalle: dependientes, educación e historial laboral ───────────────────
//
// Las tres tablas viajan con la PERSONA y no llevan `empresa_id` (decisión D2, fijada en
// `lib/empresas/tablas.ts`), así que acá no hay consulta acotada que mirar: el único corte de
// empresa posible es resolver a la persona por el ámbito ANTES de escribir. Hasta C-A5 no estaba,
// y `alcanzaA(alcance, …)` con alcance 'todos' no lo reemplaza: devuelve true para cualquier id
// del grupo. Este bloque es el único test que tiene el archivo.

describe('el detalle del expediente corta por ámbito aunque sus tablas no lo lleven', () => {
  const guard = cuerpoDe(FUENTES.detalle, 'exigir')

  it('`exigir` resuelve la persona por el ámbito, no sólo por el alcance', () => {
    expect(guard, 'exigir no mira el ámbito').toContain('empresaDelColaborador(')
    expect(guard, 'exigir resuelve la persona sin el cliente con ámbito')
      .toContain('clienteConAmbito(ambito)')
    // El alcance SIGUE: recorta de qué personas, que es otra pregunta. Quitarlo sería creer que
    // el ámbito lo reemplaza.
    expect(guard, 'exigir dejó de comprobar el alcance').toContain('alcanzaA(alcance, employeeId)')
  })

  it('el ámbito se comprueba ANTES de devolver ok', () => {
    antesQue(guard, 'empresaDelColaborador(', 'return { ok: true }', 'exigir')
    expect(guard, 'exigir no corta cuando la persona no es del ámbito')
      .toContain('if (!empresa.ok) return')
  })

  it('las siete acciones pasan por ese guard antes de tocar la base', () => {
    const ACCIONES = [
      'agregarDependiente', 'actualizarDependiente', 'eliminarDependiente',
      'agregarEducacion', 'eliminarEducacion',
      'agregarEmpleoAnterior', 'eliminarEmpleoAnterior',
    ]
    for (const nombre of ACCIONES) {
      const cuerpo = cuerpoDe(FUENTES.detalle, nombre)
      for (const escritura of ['.insert(', '.update(', '.delete(']) {
        if (!cuerpo.includes(escritura)) continue
        antesQue(cuerpo, 'await exigir(', escritura, nombre)
      }
    }
  })

  it('el borrado pide canDelete y no canEdit', () => {
    // El segundo parámetro de `exigir` es el que lo distingue; las tres acciones de borrado lo
    // pasan y ninguna otra. Sin esto, `canEdit` alcanzaría para borrar la ficha de los hijos.
    for (const nombre of ['eliminarDependiente', 'eliminarEducacion', 'eliminarEmpleoAnterior']) {
      expect(cuerpoDe(FUENTES.detalle, nombre), `${nombre} no pide canDelete`)
        .toContain('await exigir(employeeId, true)')
    }
    for (const nombre of ['agregarDependiente', 'agregarEducacion', 'agregarEmpleoAnterior']) {
      expect(cuerpoDe(FUENTES.detalle, nombre), `${nombre} pide permiso de borrado`)
        .toContain('await exigir(employeeId)')
    }
  })
})
