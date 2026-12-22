'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireRrhhPerms } from './guard'
import { normalizarCodigo, normalizarNombre } from './normalizar'
import { getCentrosCosto, getDepartamentos } from './catalogos'
import {
  alcanzaAEmpresa, aplicarAmbito, empresaParaEscribir, type Ambito,
} from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import type { CentroCosto } from './types'

const RUTA = '/portales/rrhh'
const revalidar = () => revalidatePath(RUTA, 'layout')

type Resultado = { error: string } | { ok: true }

/**
 * Toda server action de RRHH llama a `requireRrhhPerms()` ANTES de tocar la base.
 *
 * No es ceremonia: una server action de Next es un endpoint HTTP real: cualquiera con la sesión
 * abierta puede invocarla directamente, sin pasar por la pantalla ni por el layout. El guard del
 * layout protege la navegación; esto protege la escritura. Es la misma razón por la que este
 * módulo no expone nada bajo app/api/rrhh: el matcher de middleware.ts excluye `api`, así que
 * un route handler quedaría con la service role key y sin ningún chequeo.
 */
// Devuelve el correo además del visto bueno: las acciones que escriben en la bitácora necesitan
// saber QUIÉN lo hizo, y volver a llamar al guard para averiguarlo sería consultar dos veces lo
// mismo. Las que no lo usan simplemente lo ignoran.
//
// `compensacion` pide además `canSeeCompensation`, igual que en el expediente: no se escribe a
// ciegas lo que no se puede leer (la banda salarial de un puesto es compensación).
async function exigirEdicion(
  opciones: { compensacion?: boolean } = {},
): Promise<{ error: string } | { ok: true; email: string; ambito: Ambito }> {
  const { email, perms, ambito } = await requireRrhhPerms()
  if (!perms.canEdit) return { error: 'No tienes permiso para editar los catálogos' }
  if (opciones.compensacion && !perms.canSeeCompensation) {
    return { error: 'No tienes permiso para ver ni modificar datos de compensación' }
  }
  return { ok: true, email, ambito }
}

// Devuelve el ámbito por la misma razón que `exigirEdicion`: un borrado también tiene que estar
// acotado a la empresa, y volver a llamar al guard para conseguirlo sería resolverlo dos veces.
async function exigirBorrado(): Promise<{ error: string } | { ok: true; ambito: Ambito }> {
  const { perms, ambito } = await requireRrhhPerms()
  if (!perms.canDelete) return { error: 'No tienes permiso para eliminar registros' }
  return { ok: true, ambito }
}

/**
 * La empresa en la que se crea, resuelta del ÁMBITO y nunca del formulario.
 *
 * Los tres `crear*` de los catálogos recibían `empresa_id` del cliente, y la pantalla mandaba
 * siempre `empresas.find(es_principal)`: un admin de AISA que creaba un departamento lo creaba en
 * MPL Asesores, en silencio, y después no lo veía porque `getDepartamentos` filtra por ámbito. Es
 * el mismo agujero que cerró `crearColaborador`, y se cierra igual: la empresa la decide el
 * servidor, el cliente ni la manda.
 *
 * `empresaParaEscribir` LANZA en el consolidado, que es el comportamiento correcto —en consolidado
 * no se crea nada, no hay forma de adivinar en cuál de las empresas nace el departamento—. Esta
 * función convierte esa excepción en el `{ error }` que las acciones ya saben devolver, para que
 * llegue a la pantalla como el mismo cartel rojo que cualquier otra validación y no como una
 * explosión de server action.
 */
function empresaDelAmbito(ambito: Ambito): { error: string } | { empresaId: string } {
  try {
    return { empresaId: empresaParaEscribir(ambito) }
  } catch (e) {
    return {
      error: e instanceof Error
        ? e.message
        : 'Elegí una empresa en la franja de arriba antes de crear',
    }
  }
}

/**
 * Avisa si el nombre colisiona con un departamento existente de la misma empresa.
 *
 * El unique de la base ya lo impide, pero un error de constraint en pantalla dice
 * "duplicate key value violates unique constraint" y no ayuda a nadie. Y sobre todo: el backfill
 * dejó nombres derivados de texto libre, así que la colisión es el caso ESPERADO, no la
 * excepción — 'Producción' y 'Produccion ' son la misma cosa escrita distinto.
 */
async function nombreYaUsado(
  ambito: Ambito,
  empresaId: string | null,
  nombre: string,
  excluirId?: string,
): Promise<boolean> {
  const norma = normalizarNombre(nombre)
  const existentes = await getDepartamentos(ambito, { incluirInactivos: true })
  return existentes.some(
    d =>
      d.id !== excluirId &&
      d.empresa_id === empresaId &&
      normalizarNombre(d.nombre) === norma,
  )
}

// Sin `empresa_id` en la firma: lo decide `empresaDelAmbito`. Sacarlo del parámetro y no
// ignorarlo es a propósito — un campo que se recibe y se pisa invita a que alguien lo vuelva a
// usar.
export async function crearDepartamento(datos: {
  nombre: string
  sede: string
  /** Referencia al catálogo. Cadena vacía y null significan lo mismo: sin centro asignado. */
  centro_costo_id: string | null
}): Promise<Resultado> {
  const permitido = await exigirEdicion()
  if ('error' in permitido) return permitido
  const empresa = empresaDelAmbito(permitido.ambito)
  if ('error' in empresa) return empresa

  const nombre = datos.nombre.trim()
  if (!nombre) return { error: 'El nombre del departamento es requerido' }
  if (await nombreYaUsado(permitido.ambito, empresa.empresaId, nombre)) {
    return { error: `Ya existe un departamento equivalente a "${nombre}" en esa empresa` }
  }

  // `insertarEnEmpresa` y no `insertar`: los dos ponen la empresa, pero `insertar` llama a
  // `empresaParaEscribir`, que LANZA en consolidado — y acá el consolidado ya se resolvió arriba
  // con `empresaDelAmbito`, que lo convierte en el cartel rojo de la pantalla. Una explosión de
  // server action en su lugar sería un paso atrás. La empresa que se pasa vuelve a comprobarse
  // contra el ámbito dentro del verbo.
  const { error } = await clienteConAmbito(permitido.ambito).insertarEnEmpresa(
    'rrhh_departamentos',
    empresa.empresaId,
    {
      nombre,
      sede: datos.sede,
      // Cadena vacía a null: un uuid vacío rompe la clave foránea con un mensaje que no ayuda.
      centro_costo_id: datos.centro_costo_id?.trim() || null,
    },
  )
  if (error) return { error }
  revalidar()
  return { ok: true }
}

export async function actualizarDepartamento(
  id: string,
  datos: {
    nombre?: string
    sede?: string
    centro_costo_id?: string | null
    jefe_id?: string | null
    activo?: boolean
  },
): Promise<Resultado> {
  const permitido = await exigirEdicion()
  if ('error' in permitido) return permitido

  const parche: Record<string, unknown> = {}
  if (datos.nombre !== undefined) {
    const nombre = datos.nombre.trim()
    if (!nombre) return { error: 'El nombre del departamento es requerido' }
    const actuales = await getDepartamentos(permitido.ambito, { incluirInactivos: true })
    const propio = actuales.find(d => d.id === id)
    if (propio && (await nombreYaUsado(permitido.ambito, propio.empresa_id, nombre, id))) {
      return { error: `Ya existe un departamento equivalente a "${nombre}" en esa empresa` }
    }
    parche.nombre = nombre
  }
  if (datos.sede !== undefined) parche.sede = datos.sede
  if (datos.centro_costo_id !== undefined) {
    parche.centro_costo_id = datos.centro_costo_id?.trim() || null
  }
  if (datos.jefe_id !== undefined) {
    // La jefatura de un departamento tiene que existir, estar activa y ser de la misma empresa. Sin
    // esto se guardaba cualquier id, también el de alguien de otra empresa o dado de baja.
    if (datos.jefe_id !== null) {
      const dbJefe = clienteConAmbito(permitido.ambito)
      const [{ data: depto }, { data: jefe }] = await Promise.all([
        dbJefe.tabla('rrhh_departamentos', 'empresa_id').eq('id', id).maybeSingle(),
        dbJefe.tabla('employees', 'empresa_id,status').eq('id', datos.jefe_id).maybeSingle(),
      ])
      if (!depto) return { error: 'Ese departamento no existe o está fuera de tu ámbito' }
      if (!jefe) return { error: 'Esa jefatura no existe o está fuera de tu ámbito' }
      const j = jefe as { empresa_id: string | null; status: string }
      if (j.empresa_id !== (depto as { empresa_id: string | null }).empresa_id) {
        return { error: 'La jefatura del departamento tiene que ser de la misma empresa' }
      }
      if (j.status !== 'active') return { error: 'Esa persona está dada de baja: no puede ser jefatura' }
    }
    parche.jefe_id = datos.jefe_id
  }
  if (datos.activo !== undefined) parche.activo = datos.activo

  const sb = getSupabase()
  const db = clienteConAmbito(permitido.ambito)

  // ── El catálogo se acota igual que la gente ──
  // Acá el filtro estaba SOLO en la propagación a `employees` de abajo: se podía renombrar o
  // desactivar el departamento de otra empresa con solo conocer su id, y como la propagación sí
  // estaba acotada, su gente se quedaba con la columna desnormalizada `dept` vieja —que es la que
  // IT Manager muestra— mientras el catálogo decía otra cosa.
  //
  // Por `db.escribir`, que acota por id Y por empresa y además CUENTA las filas tocadas: un
  // `update` acotado que no encuentra la fila devuelve `error: null`, así que sin ese conteo esto
  // devolvería `{ ok: true }` sobre una escritura que nunca ocurrió. Ver lib/empresas/escritura.ts.
  const errorDepto = await db.escribir('rrhh_departamentos', id, parche, 'Ese departamento')
  if (errorDepto) return { error: errorDepto }

  // Al renombrar hay que propagar el nombre a la columna desnormalizada `dept` de su gente.
  // El trigger de la base solo se dispara cuando se toca la fila del EMPLEADO, no cuando cambia
  // el nombre del departamento: sin esto, IT Manager seguiría mostrando el nombre viejo en la
  // tabla, el reporte de costos y el selector de tickets hasta que alguien editara a cada
  // persona una por una.
  // Sigue con `.from()` directo a propósito: es un UPDATE masivo filtrado por `departamento_id`
  // (una FK, no la PK), y los cuatro verbos de `clienteConAmbito` no cubren ese caso —`escribir`
  // acota siempre por `id`—. `aplicarAmbito` es el filtro real y sigue aplicándose.
  if (parche.nombre !== undefined) {
    let qDept = sb.from('employees').update({ dept: parche.nombre as string }).eq('departamento_id', id)
    qDept = aplicarAmbito(qDept, permitido.ambito)
    const { error: errorDept } = await qDept
    if (errorDept) return { error: errorDept.message }
  }

  revalidar()
  return { ok: true }
}

/**
 * Fusiona dos departamentos: mueve a todos los colaboradores del origen al destino y desactiva
 * el origen.
 *
 * Es la operación que hace usable el resultado del backfill. Sin ella, RRHH tendría que reasignar
 * empleado por empleado desde IT Manager para deshacer los duplicados que el texto libre dejó.
 *
 * El origen se DESACTIVA en vez de borrarse: cuando el Incremento 1 empiece a colgar historial
 * de movimientos del departamento, borrarlo dejaría referencias huérfanas.
 *
 * ── Los DOS departamentos se validan, y además tienen que ser de la misma empresa ──
 * Sólo la mudanza de la gente estaba acotada. El origen sin validar dejaba desactivar el catálogo
 * de otra empresa; el destino sin validar es peor y es el cruce que el diseño prohíbe: mover a MI
 * gente a un departamento de OTRA empresa. Que los dos estén en el ámbito no alcanza —en el
 * consolidado los de dos empresas lo están—, así que se compara la empresa de cada uno.
 */
export async function fusionarDepartamentos(origenId: string, destinoId: string): Promise<Resultado> {
  const permitido = await exigirEdicion()
  if ('error' in permitido) return permitido
  if (origenId === destinoId) return { error: 'El departamento de origen y el de destino son el mismo' }

  // Una sola lectura, ya acotada por ámbito: `getDepartamentos` aplica el filtro.
  const visibles = await getDepartamentos(permitido.ambito, { incluirInactivos: true })
  const origen = visibles.find(d => d.id === origenId)
  const destino = visibles.find(d => d.id === destinoId)
  if (!origen) return { error: 'El departamento de origen no existe o está fuera de tu ámbito' }
  if (!destino) return { error: 'El departamento de destino no existe o está fuera de tu ámbito' }
  if (origen.empresa_id !== destino.empresa_id) {
    return {
      error: 'No se pueden fusionar departamentos de dos empresas distintas: su gente quedaría ' +
        'con un departamento que no es de su empresa.',
    }
  }

  const sb = getSupabase()
  const db = clienteConAmbito(permitido.ambito)
  // Mismo caso que en `actualizarDepartamento`: UPDATE masivo por `departamento_id` (FK), no por
  // `id`. No entra en `db.escribir`. `aplicarAmbito` sigue siendo el filtro real.
  let qMover = sb.from('employees').update({ departamento_id: destinoId }).eq('departamento_id', origenId)
  qMover = aplicarAmbito(qMover, permitido.ambito)
  const { error: errorMover } = await qMover
  if (errorMover) return { error: errorMover.message }

  // Acotada también, aunque el origen ya se validó arriba: el filtro es lo que IMPIDE la
  // escritura, la validación es lo que da el mensaje.
  const errorBaja = await db.escribir(
    'rrhh_departamentos', origenId, { activo: false }, 'El departamento de origen',
  )
  if (errorBaja) return { error: errorBaja }

  revalidar()
  return { ok: true }
}

/**
 * Asigna o CAMBIA el departamento de un colaborador.
 *
 * Nació para resolver a los que el backfill dejó sin ligar —desde la sección "Sin departamento" de
 * Catálogos— y hoy sirve para las dos cosas, porque cambiar de departamento tampoco tenía pantalla:
 * esa sección sólo lista a quien no tiene ninguno, así que a quien ya tenía uno no se le podía
 * mover. Ahora también se edita desde la ficha de la persona.
 *
 * ── Cuándo escribe en la bitácora, y cuándo NO ──
 * Sólo cuando había un departamento ANTES. Pasar de ninguno a uno es completar un dato que faltaba
 * —el backfill dejó 31 de 44 personas así— y registrarlo como 'traslado' llenaría 31 expedientes
 * con un movimiento que dice que esa gente se movió de área cuando lo único que pasó es que
 * alguien terminó de cargar la migración. Un traslado es de un lugar a otro; de la nada a un lugar
 * no es un traslado, es una corrección.
 *
 * Cambiar de un departamento a otro SÍ es un hecho del expediente, y ahí 'traslado' es exactamente
 * la palabra: es el único de los tipos del CHECK que significa "se movió de área".
 */
export async function asignarDepartamento(
  employeeId: string,
  departamentoId: string | null,
): Promise<Resultado> {
  const permitido = await exigirEdicion()
  if ('error' in permitido) return permitido

  const db = clienteConAmbito(permitido.ambito)

  // `empresa_id` viaja en esta MISMA lectura acotada, y de ahí sale la empresa del movimiento: es
  // la de la persona tocada, no la activa del ámbito. Ver la nota de `insertarEnEmpresa` abajo.
  const { data: antes, error: errorAntes } = await db.tabla('employees', 'departamento_id,empresa_id')
    .eq('id', employeeId)
    .maybeSingle()
  if (errorAntes) return { error: `No se pudo leer el departamento actual: ${errorAntes.message}` }
  if (!antes) return { error: 'Ese colaborador no existe o está fuera de tu ámbito' }

  const persona = antes as { departamento_id: string | null; empresa_id: string | null }
  const anterior = persona.departamento_id ?? null
  if (anterior === departamentoId) return { ok: true }

  const errorUpdate = await db.escribir(
    'employees', employeeId, { departamento_id: departamentoId }, 'Ese colaborador',
  )
  if (errorUpdate) return { error: errorUpdate }

  // Ver el bloque de arriba: de "sin departamento" a uno no es un traslado.
  if (anterior !== null) {
    const nombres = await nombresDeCatalogo('rrhh_departamentos', [anterior, departamentoId])
    // La empresa es la de la PERSONA (leída arriba por el ámbito), no la activa: `db.insertar`
    // pondría la del ámbito y además lanzaría en el consolidado, donde este flujo hoy funciona.
    // El verificador de la migración exige que `rrhh_movimientos.empresa_id` coincida con la de su
    // `employee_id`, y en la base no hay nada que lo sostenga —ni FK compuesta ni trigger—: lo
    // sostiene esta línea.
    await db.insertarEnEmpresa('rrhh_movimientos', persona.empresa_id, {
      employee_id: employeeId,
      tipo: 'traslado',
      valor_anterior: nombres.get(anterior) ?? 'departamento eliminado',
      valor_nuevo: departamentoId
        ? nombres.get(departamentoId) ?? 'departamento eliminado'
        : 'sin departamento',
      registrado_por_email: permitido.email,
    })
  }

  revalidar()
  return { ok: true }
}

/**
 * Cambia el puesto de un colaborador, y lo deja en la bitácora.
 *
 * ── El hueco que cierra ──
 * `puesto_id` sólo se podía poner al dar de alta: no había pantalla ni acción para cambiarlo
 * después. Quien ascendía o cambiaba de función se quedaba con el puesto del día que entró, y el
 * catálogo de puestos mostraba una foto vieja de la empresa.
 *
 * ── El movimiento no es opcional ──
 * Cambiar de puesto es un hecho del expediente, igual que cambiar de jefatura. Sin la fila de
 * `rrhh_movimientos`, "¿desde cuándo es Analista Senior?" no tiene respuesta y el nuevo valor
 * borra al anterior sin dejar rastro. Se escribe con el tipo 'cambio_puesto', que la migración
 * 20260903000004 agregó al CHECK — no se reusó 'ascenso' porque no todo cambio de puesto lo es, ni
 * 'traslado', que en el uso corriente significa cambiar de sede.
 *
 * ── El orden, y qué pasa si se corta ──
 * Primero el `puesto_id`, después el movimiento. Si falla el segundo, el puesto queda cambiado sin
 * su renglón en la bitácora: un hueco visible en el historial. Al revés quedaría un movimiento
 * diciendo que alguien cambió de puesto cuando no cambió, que es una bitácora que MIENTE — y una
 * bitácora en la que no se puede confiar no sirve para nada. Se elige el hueco.
 *
 * Se guardan los NOMBRES y no los ids: la bitácora se lee años después, y para entonces el puesto
 * pudo haberse renombrado o desactivado. Un uuid ahí sería ilegible.
 */
export async function asignarPuesto(
  employeeId: string,
  puestoId: string | null,
): Promise<Resultado> {
  const permitido = await exigirEdicion()
  if ('error' in permitido) return permitido

  const db = clienteConAmbito(permitido.ambito)

  // `empresa_id` en la misma lectura acotada, como en `asignarDepartamento`: es la empresa que
  // lleva el movimiento.
  const { data: antes, error: errorAntes } = await db.tabla('employees', 'puesto_id,empresa_id')
    .eq('id', employeeId)
    .maybeSingle()
  if (errorAntes) return { error: `No se pudo leer el puesto actual: ${errorAntes.message}` }
  if (!antes) return { error: 'Ese colaborador no existe o está fuera de tu ámbito' }

  const persona = antes as { puesto_id: string | null; empresa_id: string | null }
  const anterior = persona.puesto_id ?? null
  // Sin cambio no se escribe nada: un movimiento por guardar el mismo valor llenaría la bitácora
  // de renglones que no dicen nada, y taparía los que sí.
  if (anterior === puestoId) return { ok: true }

  // Un puesto desactivado no se ofrece en las listas, pero eso es solo la pantalla: la acción es
  // un endpoint, y sin esta comprobación se podía asignar uno inactivo con solo conocer su id. Va
  // DESPUÉS del «sin cambio», así que quien ya lo ocupa no se ve afectado, y solo mira el destino:
  // quitar el puesto (`null`) o sacar a alguien de uno inactivo sigue siendo posible.
  if (puestoId) {
    const { data: destino, error: errorDestino } = await db
      .tabla('rrhh_puestos', 'activo,empresa_id').eq('id', puestoId).maybeSingle()
    if (errorDestino) return { error: `No se pudo leer el puesto: ${errorDestino.message}` }
    // Un id que no existe (o de otra empresa, que el ámbito no deja ver) no se asigna: antes `destino`
    // nulo seguía adelante y la persona quedaba apuntando a un puesto inexistente.
    if (!destino) return { error: 'Ese puesto no existe o está fuera de tu ámbito' }
    const puesto = destino as { activo: boolean; empresa_id: string | null }
    if (puesto.empresa_id !== persona.empresa_id) {
      return { error: 'El puesto tiene que ser de la misma empresa que el colaborador' }
    }
    if (!puesto.activo) {
      return { error: 'Ese puesto está desactivado: reactívalo en Catálogos para asignarlo' }
    }
  }

  const errorUpdate = await db.escribir(
    'employees', employeeId, { puesto_id: puestoId }, 'Ese colaborador',
  )
  if (errorUpdate) return { error: errorUpdate }

  const nombres = await nombresDeCatalogo('rrhh_puestos', [anterior, puestoId])
  // La empresa de la persona, no la activa. Ver la nota de `asignarDepartamento`.
  await db.insertarEnEmpresa('rrhh_movimientos', persona.empresa_id, {
    employee_id: employeeId,
    tipo: 'cambio_puesto',
    valor_anterior: anterior ? nombres.get(anterior) ?? 'puesto eliminado' : 'sin puesto',
    valor_nuevo: puestoId ? nombres.get(puestoId) ?? 'puesto eliminado' : 'sin puesto',
    registrado_por_email: permitido.email,
  })

  revalidar()
  return { ok: true }
}

/**
 * Los nombres de un puñado de filas de un catálogo, para la bitácora. Ignora los nulos.
 *
 * La bitácora guarda NOMBRES y no ids porque se lee años después, cuando el puesto o el
 * departamento pudo renombrarse, fusionarse o desactivarse. Un uuid ahí sería ilegible, y resolver
 * el nombre al leer daría el nombre de HOY para un movimiento de hace tres años.
 */
async function nombresDeCatalogo(
  tabla: 'rrhh_puestos' | 'rrhh_departamentos',
  ids: (string | null)[],
): Promise<Map<string, string>> {
  const reales = ids.filter((x): x is string => x !== null)
  if (reales.length === 0) return new Map()

  const { data } = await getSupabase().from(tabla).select('id,nombre').in('id', reales)

  return new Map(((data ?? []) as unknown as { id: string; nombre: string }[])
    .map(p => [p.id, p.nombre]))
}

/**
 * Asigna la empresa de un colaborador. El backfill los dejó todos en la principal.
 *
 * El `.eq('id', employeeId)` se acota además con `aplicarAmbito`: sin eso, alguien con el ámbito
 * de AISA podría escribir `empresa_id` sobre una fila de MPL Asesores con solo conocer su uuid.
 * El filtro va sobre el valor ACTUAL de `empresa_id` —la empresa de la que sale la persona—, así
 * que mover a alguien HACIA tu empresa exige tener acceso a la empresa de la que viene. Es la
 * misma regla que "no editás lo que no es tuyo" aplicada a un traslado.
 *
 * ── El ORIGEN no es la única mitad ──
 * El filtro de la consulta valida de dónde sale la persona; `alcanzaAEmpresa` valida a dónde
 * entra. Sin lo segundo, alguien podía sacar a una persona de su ámbito y dejarla en una empresa
 * a la que no tiene acceso —un traslado que él mismo no puede deshacer, y que a efectos prácticos
 * es hacer desaparecer a alguien del padrón—. La función todavía no tiene llamadores; que esté
 * cerrada de los dos lados es lo que la hace segura de conectar el día que el §8.2 se implemente.
 *
 * Y el `.select('id')`, por lo de siempre: un `update` acotado que no toca ninguna fila devuelve
 * `error: null`, o sea éxito silencioso. Ver lib/empresas/escritura.ts.
 *
 * OJO, ESTA FUNCIÓN HOY LANZA SIEMPRE. El Incremento 2 le puso un guard a `db.escribir` que
 * rechaza cualquier cambio que incluya `empresa_id`, y eso es justo lo único que esta función
 * escribe. No tiene llamadores, así que no rompe nada en producción, pero no la conectes tal
 * como está: el §8.2 necesita primero un verbo propio en `clienteConAmbito` para el traslado.
 * Está explicado en PENDIENTES.md.
 */
export async function asignarEmpresa(employeeId: string, empresaId: string): Promise<Resultado> {
  const permitido = await exigirEdicion()
  if ('error' in permitido) return permitido

  if (!alcanzaAEmpresa(permitido.ambito, empresaId)) {
    return { error: 'Esa empresa de destino está fuera de tu ámbito' }
  }

  const db = clienteConAmbito(permitido.ambito)
  const error = await db.escribir('employees', employeeId, { empresa_id: empresaId }, 'Ese colaborador')
  if (error) return { error }
  revalidar()
  return { ok: true }
}

// Sin `empresa_id`, por lo mismo que `crearDepartamento`.
export async function crearPuesto(datos: {
  departamento_id: string | null
  nombre: string
  descripcion: string
}): Promise<Resultado> {
  const permitido = await exigirEdicion()
  if ('error' in permitido) return permitido
  const empresa = empresaDelAmbito(permitido.ambito)
  if ('error' in empresa) return empresa

  const nombre = datos.nombre.trim()
  if (!nombre) return { error: 'El nombre del puesto es requerido' }

  // Como `crearDepartamento`: `insertarEnEmpresa` no lanza en consolidado. El `codigo` que
  // devuelve es el SQLSTATE crudo de Postgres, que es lo que esta acción necesita para distinguir
  // «ya existe» de cualquier otro fallo sin leer el texto del mensaje.
  const { error, codigo } = await clienteConAmbito(permitido.ambito).insertarEnEmpresa(
    'rrhh_puestos',
    empresa.empresaId,
    { departamento_id: datos.departamento_id, nombre, descripcion: datos.descripcion.trim() },
  )
  if (error) {
    return {
      error: codigo === '23505'
        ? `Ya existe un puesto equivalente a "${nombre}" en esa empresa`
        : error,
    }
  }
  revalidar()
  return { ok: true }
}

export async function actualizarPuesto(
  id: string,
  datos: {
    nombre?: string; descripcion?: string; departamento_id?: string | null; activo?: boolean
    salario_min?: number | null; salario_max?: number | null
  },
): Promise<Resultado> {
  const tocaBanda = datos.salario_min !== undefined || datos.salario_max !== undefined
  const permitido = await exigirEdicion({ compensacion: tocaBanda })
  if ('error' in permitido) return permitido

  const parche: Record<string, unknown> = {}
  if (datos.nombre !== undefined) {
    const nombre = datos.nombre.trim()
    if (!nombre) return { error: 'El nombre del puesto es requerido' }
    parche.nombre = nombre
  }
  if (datos.descripcion !== undefined) parche.descripcion = datos.descripcion.trim()
  if (datos.departamento_id !== undefined) parche.departamento_id = datos.departamento_id
  if (datos.activo !== undefined) parche.activo = datos.activo
  if (tocaBanda) {
    const { salario_min: min, salario_max: max } = datos
    for (const v of [min, max]) {
      if (v != null && !(Number.isFinite(v) && v >= 0)) {
        return { error: 'La banda salarial no puede ser negativa' }
      }
    }
    if (min != null && max != null && max < min) {
      return { error: 'El máximo de la banda no puede ser menor que el mínimo' }
    }
    if (min !== undefined) parche.salario_min = min
    if (max !== undefined) parche.salario_max = max
  }

  // Acotado, por lo mismo que `actualizarDepartamento`: el catálogo es de una empresa desde el
  // Incremento 0, y `getPuestos` ya no devuelve los de las demás. Poder editarlos sin poder
  // verlos es el mismo agujero por la puerta de atrás.
  const error = await clienteConAmbito(permitido.ambito).escribir('rrhh_puestos', id, parche, 'Ese puesto')
  if (error) return { error }
  revalidar()
  return { ok: true }
}

export async function eliminarPuesto(id: string): Promise<Resultado> {
  const permitido = await exigirBorrado()
  if ('error' in permitido) return permitido

  // Las llaves foráneas NO protegen aquí, y por eso se mira antes: `employees.puesto_id` es
  // `on delete set null` (borrar dejaría a la gente sin puesto, sin rastro de por qué) y
  // `rrhh_competencias.puesto_id` es `on delete cascade` (se irían las competencias del puesto y
  // las respuestas de evaluaciones ya enviadas perderían su competencia). Se cuentan TODAS las
  // personas, también las dadas de baja: siguen apuntando al puesto. Quien quiera retirarlo sin
  // más, lo desactiva.
  const sb = getSupabase()
  const [personas, competencias] = await Promise.all([
    sb.from('employees').select('id', { count: 'exact', head: true }).eq('puesto_id', id),
    sb.from('rrhh_competencias').select('id', { count: 'exact', head: true }).eq('puesto_id', id),
  ])
  if (personas.error || competencias.error) {
    return { error: 'No se pudo comprobar si el puesto está en uso' }
  }
  if ((personas.count ?? 0) > 0) {
    return { error: 'Ese puesto lo ocupa o lo ocupó alguien: desactívalo en vez de eliminarlo' }
  }
  if ((competencias.count ?? 0) > 0) {
    return { error: 'Ese puesto tiene competencias de desempeño: desactívalo en vez de eliminarlo' }
  }

  // El borrado también: es la escritura más difícil de deshacer de las tres.
  const error = await clienteConAmbito(permitido.ambito).borrar('rrhh_puestos', id, 'Ese puesto')
  if (error) return { error }
  revalidar()
  return { ok: true }
}


// ─── Centros de costo ───────────────────────────────────────────────────────────

/**
 * Avisa si el código colisiona con un centro existente.
 *
 * Compara NORMALIZADO, con `normalizarCodigo`: el índice único de la base hace lo mismo, y sin esta
 * comprobación previa la pantalla mostraría "duplicate key value violates unique constraint", que no
 * le dice nada a nadie. La colisión es el caso esperado, no la excepción — 'ADM-01' y 'adm 01' son
 * el mismo centro escrito por dos personas.
 */
async function codigoYaUsado(
  ambito: Ambito,
  codigo: string,
  excluirId?: string,
): Promise<CentroCosto | undefined> {
  const norma = normalizarCodigo(codigo)
  const existentes = await getCentrosCosto(ambito, { incluirInactivos: true })
  return existentes.find(c => c.id !== excluirId && normalizarCodigo(c.codigo) === norma)
}

// Sin `empresa_id`, por lo mismo que los otros dos. Acá además era opcional, así que un llamador
// que se olvidara de mandarlo creaba el centro con `null` — invisible para todas las empresas, que
// es lo que el paso 3b de la migración de los cimientos vino a hacer imposible.
export async function crearCentroCosto(datos: {
  codigo: string
  nombre: string
}): Promise<Resultado> {
  const permitido = await exigirEdicion()
  if ('error' in permitido) return permitido
  const empresa = empresaDelAmbito(permitido.ambito)
  if ('error' in empresa) return empresa

  const codigo = datos.codigo.trim()
  if (!codigo) return { error: 'El código del centro de costo es requerido' }
  // Un código de sólo puntuación pasa el `trim` y normaliza a vacío: no identifica nada.
  if (!normalizarCodigo(codigo)) {
    return { error: 'El código tiene que llevar al menos una letra o un número' }
  }

  const choque = await codigoYaUsado(permitido.ambito, codigo)
  if (choque) {
    return {
      error: `Ya existe el centro de costo "${choque.codigo}"` +
        `${choque.activo ? '' : ' (está inactivo: reactivalo en vez de crearlo de nuevo)'}`,
    }
  }

  const { error } = await clienteConAmbito(permitido.ambito).insertarEnEmpresa(
    'rrhh_centros_costo',
    empresa.empresaId,
    { codigo, nombre: datos.nombre.trim() },
  )
  if (error) return { error }
  revalidar()
  return { ok: true }
}

/**
 * Edita un centro de costo. NO se borra: se desactiva.
 *
 * Un centro con historia en la planilla no se puede hacer desaparecer sin dejar sin explicación los
 * períodos que ya se pagaron con él. `activo = false` lo saca de las listas y lo deja en el archivo.
 */
export async function actualizarCentroCosto(
  id: string,
  datos: { codigo?: string; nombre?: string; activo?: boolean },
): Promise<Resultado> {
  const permitido = await exigirEdicion()
  if ('error' in permitido) return permitido

  const parche: Record<string, unknown> = {}

  if (datos.codigo !== undefined) {
    const codigo = datos.codigo.trim()
    if (!codigo) return { error: 'El código del centro de costo es requerido' }
    if (!normalizarCodigo(codigo)) {
      return { error: 'El código tiene que llevar al menos una letra o un número' }
    }
    const choque = await codigoYaUsado(permitido.ambito, codigo, id)
    if (choque) return { error: `Ya existe el centro de costo "${choque.codigo}"` }
    parche.codigo = codigo
  }
  if (datos.nombre !== undefined) parche.nombre = datos.nombre.trim()
  if (datos.activo !== undefined) parche.activo = datos.activo

  // Acotado, igual que los otros dos catálogos del grupo 4.
  const error = await clienteConAmbito(permitido.ambito)
    .escribir('rrhh_centros_costo', id, parche, 'Ese centro de costo')
  if (error) return { error }
  revalidar()
  return { ok: true }
}
