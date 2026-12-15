'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { empresaDelColaborador } from './empresa-del-colaborador'
import { alcanzaA } from './alcance'
import { alcanceDeEdicion, sanearContacto, sanearIdentidad } from './autoservicio'
import { miColaboradorId, requireRrhhPerms } from './guard'
import { validarCorreoPersonal } from './correo-personal'
import { crearíaCiclo } from './organigrama'
import { COLUMNAS_MANDO, type AristaMando } from './types'
import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'

const RUTA = '/portales/rrhh'
const revalidar = () => revalidatePath(RUTA, 'layout')

type Resultado = { error: string } | { ok: true }

/**
 * Escrituras del expediente.
 *
 * ── Cada acción llama al guard ANTES de tocar la base ──
 * Una server action de Next es un endpoint HTTP real: cualquiera con la sesión abierta puede
 * invocarla sin pasar por la pantalla. El guard del layout protege la navegación; esto protege la
 * escritura.
 *
 * ── Dos permisos para escribir compensación ──
 * Escribir un salario exige `canEdit` **y** `canSeeCompensation`. No es redundante: un analista
 * con canEdit y sin el segundo puede corregir una dirección y no puede tocar un sueldo. Y no
 * tendría sentido dejar escribir a ciegas algo que no se puede leer.
 */

/**
 * Permiso + alcance + ÁMBITO en un solo paso. Todas las acciones empiezan por aquí.
 *
 * ── El corte de empresa entra en el PR 2A, y por qué faltaba ──
 *
 * Hasta acá `exigir` comprobaba `alcanzaA` y nada más. Con alcance `'todos'` —el de `admin_rrhh`,
 * `analista_rrhh` y `auditor`— eso devuelve true para CUALQUIER id del grupo, así que estas cinco
 * acciones aceptaban el `employeeId` de la petición sin mirar de qué empresa era. Era la categoría
 * (c) del censo de `lib/rrhh/alcance-sin-ambito.ts`, y la única razón de que no fuera explotable
 * desde la pantalla es que la ficha valida el id antes — una garantía que vive en el llamador, que
 * es la forma exacta que tenía H2.
 *
 * Ahora la persona se lee POR EL ÁMBITO con `empresaDelColaborador`, el mismo helper que usan
 * solicitudes, incapacidades, trámites y los permisos guiados. Una de otra empresa no vuelve.
 *
 * Devuelve además su `empresaId`: es la empresa que llevan las filas que estas acciones crean, y
 * sale de una lectura acotada, nunca de la petición.
 */
async function exigir(
  employeeId: string,
  opciones: { compensacion?: boolean; borrado?: boolean } = {},
): Promise<{ error: string } | { ok: true; email: string; ambito: Ambito; empresaId: string }> {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()

  if (opciones.borrado ? !perms.canDelete : !perms.canEdit) {
    return { error: 'No tienes permiso para modificar expedientes' }
  }
  if (opciones.compensacion && !perms.canSeeCompensation) {
    return { error: 'No tienes permiso para ver ni modificar datos de compensación' }
  }
  // El alcance también se comprueba en la escritura, no solo en la lectura: una jefatura con
  // canCreate no puede escribir sobre alguien que no es de su equipo.
  if (!alcanzaA(alcance, employeeId)) {
    return { error: 'Ese colaborador está fuera de tu alcance' }
  }
  // Y el ámbito, que es el corte que `alcanzaA` NO hace. El mensaje es el mismo que el de alcance
  // a propósito: distinguir «no es de tu empresa» de «no es de tu equipo» confirma que existe.
  const empresa = await empresaDelColaborador(clienteConAmbito(ambito), employeeId)
  if (!empresa.ok) return { error: 'Ese colaborador está fuera de tu alcance' }

  return { ok: true, email, ambito, empresaId: empresa.empresaId }
}

// ── Expediente: identidad y contacto ────────────────────────────────────────────

/**
 * Los identificadores con los que se le paga a alguien. **Sólo RRHH.**
 *
 * Identidad, RTN, IHSS, RAP y fecha de nacimiento son datos personalísimos y aun así no los edita
 * la persona: son con lo que se cotiza y se liquida, y un dígito cambiado sin que RRHH se entere
 * manda una planilla al lugar equivocado. De la fecha de nacimiento, además, no sale nada de la
 * planilla pero sí la edad que piden los formularios del IHSS.
 *
 * No pide `canSeeCompensation` y es deliberado: son datos personales, y los protege el ALCANCE.
 * Meterlos detrás de ese permiso impediría que una jefatura vea el contacto de emergencia de
 * alguien de su equipo, que es justo cuando se necesita. (Ver la migración del expediente.)
 *
 * Antes se llamaba `guardarDatosPersonales` y escribía TAMBIÉN el contacto. Se partió en dos
 * porque ahora hay dos permisos distintos: el contacto lo escribe el propio colaborador y esto no.
 * Una sola acción con dos reglas adentro es la forma de que un día se aplique la equivocada.
 */
export async function guardarIdentidad(
  employeeId: string,
  datos: {
    identidad?: string
    rtn?: string
    num_ihss?: string
    num_rap?: string
    fecha_nacimiento?: string
    genero?: string
    estado_civil?: string
  },
): Promise<Resultado> {
  const permitido = await exigir(employeeId)
  if ('error' in permitido) return permitido

  const saneado = sanearIdentidad(datos)
  if ('error' in saneado) return saneado

  return escribirExpediente(employeeId, saneado.datos, permitido.email)
}

/**
 * El teléfono, la dirección y a quién llamar en una emergencia. **El propio colaborador o RRHH.**
 *
 * ── Por qué éstos y no otros ──
 * Es lo que sólo la persona sabe y no cambia ningún hecho legal ni de planilla. Nadie más conoce
 * su nueva dirección, cambia sin avisar a nadie, y tenerla vieja no rompe más que un envío. La
 * lista exacta vive en `CAMPOS_PROPIOS` (lib/rrhh/autoservicio.ts), con la explicación al lado.
 *
 * ── Quién es "el propio" lo decide el SERVIDOR ──
 * `esPropio` sale de resolver el correo de la sesión contra el padrón, no del `employeeId` que
 * llega en la llamada. Confiar en el argumento sería dejar que cualquiera con la sesión abierta se
 * declare dueño de un expediente ajeno — y una server action es un endpoint HTTP real, así que
 * ese argumento se puede poner a mano.
 *
 * ── Una jefatura no entra por acá ──
 * Tiene alcance de equipo y no tiene `canEdit`, así que `alcanceDeEdicion` la deja en 'nada'. Ve
 * la dirección de su gente y no la cambia: ese dato es de la persona, y quien lo corrige es ella
 * o RRHH.
 */
export async function guardarContacto(
  employeeId: string,
  datos: {
    telefono_personal?: string
    direccion?: string
    contacto_emergencia_nombre?: string
    contacto_emergencia_telefono?: string
    contacto_emergencia_parentesco?: string
  },
): Promise<Resultado> {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()

  // El alcance PRIMERO, y para todos: sin esto, "es mi expediente" sería la única barrera y un
  // employeeId ajeno pasaría a la comprobación de permisos con la puerta ya abierta.
  if (!alcanzaA(alcance, employeeId)) {
    return { error: 'Ese colaborador está fuera de tu alcance' }
  }

  const mio = await miColaboradorId(email)
  const esPropio = mio !== null && mio === employeeId

  if (alcanceDeEdicion({ esPropio, canEdit: perms.canEdit }) === 'nada') {
    return {
      error: 'Sólo el propio colaborador o Recursos Humanos pueden cambiar estos datos de contacto',
    }
  }

  // Y el ÁMBITO, que `alcanzaA` no corta: con alcance 'todos' pasa el id de cualquiera, también el de
  // alguien de otra empresa, y `rrhh_expediente` no tiene `empresa_id` que lo frene. Sin esta lectura
  // un admin de RRHH de una empresa escribía el teléfono y la dirección de personas de otra. El
  // propio colaborador no pasa por aquí: su expediente es suyo sin importar qué empresa mire.
  if (!esPropio) {
    const empresa = await empresaDelColaborador(clienteConAmbito(ambito), employeeId)
    if (!empresa.ok) return { error: 'Ese colaborador está fuera de tu alcance' }
  }

  const saneado = sanearContacto(datos)
  if ('error' in saneado) return saneado

  return escribirExpediente(employeeId, saneado.datos, email)
}

/**
 * El correo personal del colaborador (`employees.correo_personal`). **Sólo RRHH.**
 *
 * Es a donde se mandan sus accesos, así que NO se deja al autoservicio: quien cambiara ese correo
 * redirigiría las credenciales de su propia cuenta a un buzón que RRHH no verificó. Por eso pasa por
 * `exigir` (canEdit + alcance + ámbito) y no por la vía de `guardarContacto`. Se valida contra el
 * corporativo: no puede ser el mismo buzón. Vive en `employees` y no en el expediente, por eso no
 * pasa por `escribirExpediente`.
 */
export async function guardarCorreoPersonal(employeeId: string, correo: string): Promise<Resultado> {
  const permitido = await exigir(employeeId)
  if ('error' in permitido) return permitido

  const db = clienteConAmbito(permitido.ambito)
  const { data, error: errorLectura } = await db.tabla('employees', 'email').eq('id', employeeId).maybeSingle()
  if (errorLectura) return { error: errorLectura.message }
  if (!data) return { error: 'Ese colaborador está fuera de tu alcance' }

  const valido = validarCorreoPersonal(correo, (data as { email: string | null }).email ?? '')
  if (!valido.ok) return { error: valido.error }

  const errorGuardado = await db.escribir('employees', employeeId, { correo_personal: valido.correo }, 'Ese colaborador')
  if (errorGuardado) return { error: errorGuardado }
  revalidar()
  return { ok: true }
}

/**
 * La única escritura del expediente, para que la fila de "quién lo tocó" no dependa de que cada
 * acción se acuerde de ponerla.
 *
 * upsert y no update: el expediente puede no existir todavía. La PK es employee_id, así que el
 * upsert crea la fila la primera vez y la actualiza después, sin un `if` previo.
 */
async function escribirExpediente(
  employeeId: string,
  datos: Record<string, string | null>,
  email: string,
): Promise<Resultado> {
  const { error } = await getSupabase()
    .from('rrhh_expediente')
    .upsert(
      { employee_id: employeeId, ...datos, actualizado_por_email: email },
      { onConflict: 'employee_id' },
    )
  if (error) {
    // `identidad` es el único UNIQUE de la tabla, así que un 23505 acá sólo puede ser eso.
    return {
      error: error.code === '23505'
        ? 'Esa identidad ya está registrada en otro colaborador'
        : error.message,
    }
  }
  revalidar()
  return { ok: true }
}

/** Banco y cuenta. Van aparte porque son compensación: el archivo bancario del Incremento 5 los usa. */
export async function guardarDatosBancarios(
  employeeId: string,
  datos: { banco: string; cuenta_bancaria: string },
): Promise<Resultado> {
  const permitido = await exigir(employeeId, { compensacion: true })
  if ('error' in permitido) return permitido

  // Pasa por el mismo escritor que las otras dos: si tuviera su propio upsert, sería el camino que
  // se olvida de anotar quién tocó el expediente.
  return escribirExpediente(
    employeeId,
    { banco: datos.banco.trim(), cuenta_bancaria: datos.cuenta_bancaria.trim() },
    permitido.email,
  )
}

// ── Contratos: donde cambiar un salario deja rastro obligatoriamente ────────────

/**
 * Abre un contrato nuevo y cierra el anterior, registrando el movimiento.
 *
 * ── Por qué las tres cosas van en UNA acción ──
 * Porque si fueran tres, existiría un camino que cambia un salario sin dejar rastro — y ese
 * camino se usaría el día que alguien tenga prisa. Es el mismo criterio de `logActivity` en
 * lib/it-manager/actions.ts: la bitácora no es un paso aparte, es parte de la operación.
 *
 * ── La atomicidad, dicha en voz alta ──
 * Son tres escrituras y supabase-js no hace transacciones multi-sentencia, así que NO son
 * atómicas. El orden elegido y la compensación acotan el daño:
 *
 *   1. Cerrar el anterior (vigente = false, fecha_fin).
 *   2. Insertar el nuevo (vigente = true).
 *   3. Registrar el movimiento.
 *
 * Si falla el paso 2, el colaborador se queda SIN contrato vigente, y la planilla del Incremento
 * 5 leería eso como "sin salario". Por eso el paso 2 tiene compensación explícita: si falla, se
 * reabre el anterior y se devuelve el error. Si falla el paso 3, el contrato queda bien y lo que
 * falta es la bitácora: se avisa, porque un cambio de sueldo sin registro es un problema de
 * auditoría, no un detalle.
 *
 * El orden inverso (insertar antes de cerrar) no sirve: el índice unique parcial
 * `rrhh_contratos_uno_vigente` rechazaría el segundo vigente. La versión realmente atómica
 * necesita una función de Postgres, y el repo no tiene ni un `.rpc()`: queda anotado como
 * decisión pendiente, no como olvido.
 */
export async function abrirContrato(
  employeeId: string,
  datos: {
    tipo: string
    jornada: string
    salario_base: number
    moneda: string
    fecha_inicio: string
    fecha_fin?: string | null
    notas?: string
    motivo?: string
  },
): Promise<Resultado> {
  const permitido = await exigir(employeeId, { compensacion: true })
  if ('error' in permitido) return permitido
  if (!(datos.salario_base >= 0)) return { error: 'El salario base no puede ser negativo' }
  if (!datos.fecha_inicio) return { error: 'La fecha de inicio es requerida' }

  const db = clienteConAmbito(permitido.ambito)

  // El anterior, para el movimiento y para poder reabrirlo si algo falla.
  const { data: anterior, error: errorLectura } = await db
    .tabla('rrhh_contratos', 'id,salario_base,fecha_fin')
    .eq('employee_id', employeeId)
    .eq('vigente', true)
    .maybeSingle()
  if (errorLectura) return { error: `No se pudo leer el contrato vigente: ${errorLectura.message}` }

  const previo = anterior as { id: string; salario_base: number; fecha_fin: string | null } | null

  // 1. Cerrar el anterior.
  if (previo) {
    const error = await db.escribir(
      'rrhh_contratos', previo.id,
      { vigente: false, fecha_fin: previo.fecha_fin ?? datos.fecha_inicio },
      'El contrato anterior',
    )
    if (error) return { error: `No se pudo cerrar el contrato anterior: ${error}` }
  }

  // 2. Abrir el nuevo. Con compensación si falla: sin esto el colaborador quedaría sin vigente.
  // La empresa es la de la PERSONA, que `exigir` resolvió con una lectura acotada.
  const alta = await db.insertarEnEmpresa('rrhh_contratos', permitido.empresaId, {
    employee_id: employeeId,
    tipo: datos.tipo,
    jornada: datos.jornada,
    salario_base: datos.salario_base,
    moneda: datos.moneda,
    fecha_inicio: datos.fecha_inicio,
    fecha_fin: datos.fecha_fin ?? null,
    vigente: true,
    notas: datos.notas ?? '',
  })
  const nuevo = alta.data[0] as { id: string } | undefined

  if (alta.error || !nuevo) {
    if (previo) {
      const errorReapertura = await db.escribir(
        'rrhh_contratos', previo.id,
        { vigente: true, fecha_fin: previo.fecha_fin },
        'El contrato anterior',
      )
      if (errorReapertura) {
        return {
          error: `No se pudo crear el contrato nuevo (${alta.error ?? 'sin datos'}) y ` +
            `tampoco reabrir el anterior (${errorReapertura}). ` +
            `El colaborador quedó SIN contrato vigente: hay que corregirlo a mano.`,
        }
      }
    }
    return { error: `No se pudo crear el contrato: ${alta.error ?? 'sin datos'}` }
  }

  // 3. La bitácora. El contrato ya está bien; si esto falla, se avisa en vez de callarlo.
  const esAumento = previo && previo.salario_base !== datos.salario_base
  // La empresa es la de la PERSONA —`exigir` la resolvió con una lectura acotada—, no la activa
  // del ámbito. El verificador de 20261121000001 exige que `rrhh_movimientos.empresa_id` coincida
  // con la de su `employee_id`, y en la base no hay FK compuesta ni trigger que lo sostenga: lo
  // sostiene esta línea. Además `db.insertar` lanzaría en el consolidado, donde esto funciona.
  const { error: errorMovimiento } = await db.insertarEnEmpresa(
    'rrhh_movimientos',
    permitido.empresaId,
    {
      employee_id: employeeId,
      tipo: esAumento ? 'aumento' : previo ? 'cambio_contrato' : 'ingreso',
      fecha: datos.fecha_inicio,
      motivo: datos.motivo ?? '',
      salario_anterior: previo?.salario_base ?? null,
      salario_nuevo: datos.salario_base,
      registrado_por_email: permitido.email,
    },
  )

  revalidar()
  if (errorMovimiento) {
    return {
      error: `El contrato se guardó, pero no se pudo registrar el movimiento en la bitácora ` +
        `(${errorMovimiento}). Un cambio de salario sin registro es un problema de ` +
        `auditoría: avisá a soporte.`,
    }
  }
  return { ok: true }
}

// ── Movimientos que no son salariales ───────────────────────────────────────────

/**
 * Registra un movimiento que no toca el salario: un traslado, un cambio de jefatura, un ascenso
 * sin aumento. No exige `canSeeCompensation` porque no escribe ninguna columna de compensación.
 */
export async function registrarMovimiento(
  employeeId: string,
  datos: {
    tipo: 'ascenso' | 'traslado' | 'cambio_jefatura' | 'salida'
    fecha: string
    motivo: string
    valor_anterior?: string
    valor_nuevo?: string
  },
): Promise<Resultado> {
  const permitido = await exigir(employeeId)
  if ('error' in permitido) return permitido

  // La empresa de la persona, resuelta por `exigir`. Ver la nota de `abrirContrato`.
  const db = clienteConAmbito(permitido.ambito)
  const { error } = await db.insertarEnEmpresa('rrhh_movimientos', permitido.empresaId, {
    employee_id: employeeId,
    tipo: datos.tipo,
    fecha: datos.fecha,
    motivo: datos.motivo.trim(),
    valor_anterior: datos.valor_anterior ?? '',
    valor_nuevo: datos.valor_nuevo ?? '',
    registrado_por_email: permitido.email,
  })
  // `insertarEnEmpresa` devuelve el mensaje ya armado, no el error crudo de Postgres.
  if (error) return { error }
  revalidar()
  return { ok: true }
}

// ── Organigrama ─────────────────────────────────────────────────────────────────

/**
 * Asigna la jefatura de un colaborador.
 *
 * Es la acción que hace que el organigrama exista como dato: hoy los ~60 colaboradores tienen
 * `jefe_id` en NULL, así que el rol `jefatura` existe y no ve a nadie.
 *
 * ── La validación que la base NO puede dar ──
 * El CHECK `employees_jefe_no_es_si_mismo` corta el auto-ciclo, pero un CHECK no puede mirar
 * otras filas: A→B→A es perfectamente insertable en Postgres. Y un ciclo no es un error
 * cosmético — deja a esas personas fuera del árbol y, sobre todo, rompería el alcance 'equipo' si
 * la caminata no fuera a prueba de ciclos.
 *
 * ── La jefatura se valida contra el ÁMBITO, y eso es lo que impide el cruce ──
 * `jefeId` llega del navegador: sin esta validación alcanzaba con conocer un uuid para poner como
 * jefe a alguien de otra empresa, que es justo lo que el §8.2 del diseño trata como algo a
 * impedir —"si es jefe de alguien, reasignar a su equipo, o quedarían reportando a otra empresa"—.
 * Se exige además que jefe y colaborador sean de la MISMA empresa: en el consolidado las dos
 * pueden estar dentro del ámbito y aun así el cruce sería real.
 *
 * Las dos personas se leen en UNA consulta acotada, que de paso responde la otra pregunta que
 * esta acción necesita —cuál es la jefatura actual, para la bitácora— y da el "no existe o está
 * fuera de tu ámbito" que sus hermanas `asignarDepartamento` y `asignarPuesto` ya daban. Sin ese
 * corte, un `employeeId` ajeno terminaba en un `update` de cero filas con `error: null`: éxito
 * silencioso, y encima un renglón en `rrhh_movimientos` para alguien a quien nunca se tocó.
 *
 * ── El organigrama para los ciclos se lee COMPLETO, sin ámbito y sin alcance ──
 * Y es deliberado: un ciclo puede pasar por alguien que quien asigna no ve. La ronda anterior lo
 * acotó por ámbito razonando que "el organigrama no cruza de empresa"; con la validación de acá
 * arriba eso pasa a ser cierto de las aristas NUEVAS, pero no de las que ya están: nada lo
 * impedía hasta hoy, y una arista vieja A(AISA)→X(MPL)→A es invisible para una lectura acotada,
 * que es exactamente el ciclo que no se puede detectar de otra forma. La lectura son dos columnas
 * de ids de ~60 filas y no revela dato de nadie —mismo argumento por el que `lib/rrhh/guard.ts`
 * está exento—, así que el costo de leerla entera es cero y el de acotarla es un ciclo que pasa.
 */
export async function asignarJefe(
  employeeId: string,
  jefeId: string | null,
): Promise<Resultado> {
  const permitido = await exigir(employeeId)
  if ('error' in permitido) return permitido

  const sb = getSupabase()
  const db = clienteConAmbito(permitido.ambito)

  if (jefeId === employeeId) {
    return { error: 'Un colaborador no puede ser su propia jefatura' }
  }

  // Las dos personas de la operación, en una sola lectura acotada por ámbito.
  const { data: personas, error: errorPersonas } = await db
    .tabla('employees', 'id,empresa_id,jefe_id,status')
    .in('id', jefeId ? [employeeId, jefeId] : [employeeId])
  if (errorPersonas) return { error: `No se pudo leer el padrón: ${errorPersonas.message}` }

  type FilaPersona = { id: string; empresa_id: string | null; jefe_id: string | null; status?: string }
  const filas = (personas ?? []) as unknown as FilaPersona[]
  const colaborador = filas.find(f => f.id === employeeId)
  if (!colaborador) return { error: 'Ese colaborador no existe o está fuera de tu ámbito' }

  if (jefeId) {
    const jefe = filas.find(f => f.id === jefeId)
    if (!jefe) return { error: 'Esa jefatura no existe o está fuera de tu ámbito' }
    // Una persona dada de baja no puede quedar al mando de nadie: su equipo se vería huérfano.
    if (jefe.status !== undefined && jefe.status !== 'active') {
      return { error: 'Esa persona está dada de baja: no puede ser jefatura' }
    }
    if (jefe.empresa_id !== colaborador.empresa_id) {
      return {
        error: 'Una jefatura tiene que ser de la misma empresa que su equipo. Si la persona se ' +
          'mudó de empresa, el camino es el traslado, no el cambio de jefatura.',
      }
    }

    // Sigue con `.from()` directo a propósito: es la lectura COMPLETA sin ámbito que explica el
    // encabezado de la función ("El organigrama para los ciclos se lee completo, sin ámbito y sin
    // alcance"). `clienteConAmbito` no tiene un modo sin filtro para una tabla de tenant.
    const { data, error } = await sb.from('employees').select(COLUMNAS_MANDO)
    if (error) return { error: `No se pudo leer el organigrama: ${error.message}` }

    const aristas = (data ?? []) as unknown as AristaMando[]
    if (crearíaCiclo(aristas, employeeId, jefeId)) {
      return {
        error: 'Esa asignación crearía un ciclo en el organigrama: la persona que elegiste ya ' +
          'reporta, directa o indirectamente, a este colaborador.',
      }
    }
  }

  const errorUpdate = await db.escribir('employees', employeeId, { jefe_id: jefeId }, 'Ese colaborador')
  if (errorUpdate) return { error: errorUpdate }

  // El cambio de jefatura queda en la bitácora: es un movimiento del expediente, igual que un
  // traslado. Sin esto, "¿quién cambió esto y cuándo?" no tendría respuesta.
  //
  // ── Se guardan NOMBRES, no ids ──
  // Esta función guardaba el uuid, y en la trayectoria del expediente se leía así:
  //
  //     sin jefatura → 69681c5b-5e91-4c1a-acd1-cd9883666011
  //
  // Un uuid no es una respuesta a "¿quién es su jefe desde septiembre?". La bitácora se lee años
  // después y por gente que no tiene forma de resolver ese id — y resolverlo AL LEER tampoco
  // sirve: daría el nombre de hoy para un movimiento de hace tres años, y no daría nada si esa
  // persona ya no está en el padrón. Es la misma decisión que en `asignarPuesto` y
  // `asignarDepartamento`; acá faltaba. La migración 20260903000005 repara las filas viejas.
  const anterior = colaborador.jefe_id
  if (anterior !== jefeId) {
    const nombres = await nombresDeEmpleados(permitido.ambito, [anterior, jefeId])
    // La empresa de la persona, resuelta por `exigir`. Ver la nota de `abrirContrato`.
    await db.insertarEnEmpresa('rrhh_movimientos', permitido.empresaId, {
      employee_id: employeeId,
      tipo: 'cambio_jefatura',
      valor_anterior: anterior ? nombres.get(anterior) ?? 'jefatura anterior' : 'sin jefatura',
      valor_nuevo: jefeId ? nombres.get(jefeId) ?? 'jefatura no encontrada' : 'sin jefatura',
      registrado_por_email: permitido.email,
    })
  }

  revalidar()
  return { ok: true }
}


/**
 * Los nombres de un puñado de colaboradores, para la bitácora. Ignora los nulos.
 *
 * No recibe alcance y no lo necesita: devuelve nombres de gente que YA está referenciada en una
 * fila que quien llama pudo escribir, y sólo se usa para rotular ese renglón. No abre ninguna
 * lectura nueva — el `employees` completo ya se lee unas líneas más arriba para detectar ciclos,
 * por el mismo motivo: una jefatura puede estar fuera del alcance de quien asigna.
 *
 * SÍ recibe ámbito, como segunda barrera: `asignarJefe` ya rechaza una jefatura de otra empresa,
 * pero el `valor_anterior` puede ser una jefatura VIEJA que sí era de otra empresa (nada lo
 * impedía antes de esa validación). Filtrar acá evita que ese nombre viaje a la bitácora de quien
 * no debería verlo: sin el nombre cae al genérico "jefatura anterior" — degradación segura.
 */
async function nombresDeEmpleados(
  ambito: Ambito,
  ids: (string | null)[],
): Promise<Map<string, string>> {
  const reales = ids.filter((x): x is string => x !== null)
  if (reales.length === 0) return new Map()

  const db = clienteConAmbito(ambito)
  const { data } = await db.tabla('employees', 'id,first_name,last_name').in('id', reales)

  type Fila = { id: string; first_name: string; last_name: string }
  return new Map(((data ?? []) as unknown as Fila[])
    .map(e => [e.id, `${e.first_name} ${e.last_name}`.trim()]))
}
