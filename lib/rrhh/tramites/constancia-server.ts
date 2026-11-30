import 'server-only'
import { randomUUID } from 'node:crypto'
import { getSupabase } from '@/lib/supabase/server'
import { clienteConAmbito, type ClienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaAEmpresa, type Ambito } from '@/lib/empresas/ambito'
import { normalizarEmail } from '../alcance'
import { rutaDocumento } from '../documentos'
import { BUCKET, verificarObjetoSubido } from '../documentos-server'
import { describirPendientes, sinPendientes, type Resolucion } from '../marcadores'
import { esCaracterNoImprimible, esConstanciaDemasiadoLarga, generarConstanciaPdf } from './constancia-pdf'
import {
  fechaLarga, llavesSueltas, NUMERO_AL_EMITIR, resolverConstancia, SUELDO_OCULTO, sueldoDeConstancia, type DatosConstancia,
} from './marcadores'
import { getPlantillaActiva } from './plantillas-server'
import { traducirError } from './tramites-server'
import { esConstancia, TIPO_TRAMITE_META, type FilaTramite, type ModeloConstancia } from './tipos'

/**
 * Emitir una constancia al aprobarla (spec §5 y §6). EL ORDEN ES LA GARANTÍA:
 *
 *   1. La plantilla activa se lee UNA vez: esa misma fila sirve para comprobar, para el PDF y para
 *      la traza (`datos.plantilla`). Si RRHH activa otra versión a mitad de camino, esta emisión sigue
 *      con la que leyó, y el trámite dice cuál fue.
 *   2. Los datos de la persona (con ámbito). El sueldo SOLO en el modelo con sueldo: el de sin sueldo
 *      ni siquiera lee `rrhh_contratos`.
 *   3. Todo lo que puede fallar por un dato, ANTES del número: el texto se resuelve con un número de
 *      prueba y se niega si queda un marcador faltante o desconocido, una llave suelta (`{{nombre}`,
 *      `{{{nombre}}}`: se imprimiría tal cual en una carta), o si el PDF de prueba no se puede escribir
 *      (un carácter fuera de la fuente, más páginas que el tope). Nada se escribe y no se gasta un
 *      correlativo.
 *   4. El número (`rrhh_tramite_siguiente_numero`, con bloqueo en la base; el año lo decide la base en
 *      hora de Honduras). DESDE ACÁ, una falla deja un HUECO en la numeración, nunca un repetido: la
 *      migración lo documenta así.
 *   5. El PDF definitivo; 6. el bucket privado, en la carpeta de la persona, con una ruta que decide el
 *      servidor, sin upsert, y verificado contra el objeto real; 7. su fila en `rrhh_documentos` con
 *      `tramite_id` (el trigger exige que el trámite siga pendiente).
 *   8. Recién ahí la aprobación: UN update con `estado = 'pendiente'` en el WHERE y todos los campos
 *      juntos (la base exige documento y número en una constancia aprobada). Si toca cero filas (otra
 *      persona de RRHH lo resolvió primero) o falla, se borran la fila del documento y el objeto.
 *
 * El que pierde la carrera borra su fila aunque el trámite ya esté resuelto: la migración
 * 20261016000000 deja borrar el documento de un trámite resuelto que NO es su `documento_id`. Si la
 * base igual rechaza el borrado, el objeto se conserva (ver `deshacer`).
 *
 * Lo que sale de acá hacia el navegador: `{ ok, numero }` o la vista previa enmascarada. El sueldo
 * viaja solo dentro del PDF y de `datos.texto`, que se queda en el servidor. La consola recibe solo
 * mensajes, nunca datos ni texto.
 */

type Fallo = { ok: false; error: string }
const NO_EXISTE: Fallo = { ok: false, error: 'Ese trámite no existe' }
const NO_ES_CONSTANCIA: Fallo = { ok: false, error: 'Ese trámite no es una constancia' }
const NO_PENDIENTE: Fallo = { ok: false, error: 'Este trámite ya no está pendiente: recarga la página' }
const OTRA_EMPRESA: Fallo = {
  ok: false,
  error: 'La persona ya no es de la empresa de este trámite: recházalo y que lo vuelva a pedir.',
}
const INACTIVA: Fallo = {
  ok: false,
  error: 'La persona ya no está activa: rechaza el trámite o aclara con ella su situación antes de emitir una constancia.',
}
const CONTRATO_TERMINADO: Fallo = {
  ok: false,
  error: 'No se puede emitir la constancia: el contrato vigente ya terminó. Actualiza el contrato o rechaza el trámite.',
}
const NO_NUMERO: Fallo = { ok: false, error: 'No se pudo asignar el número de la constancia. Inténtalo de nuevo.' }
const NO_GUARDO: Fallo = { ok: false, error: 'No se pudo guardar el PDF de la constancia. Inténtalo de nuevo.' }
const TITULO = 'CONSTANCIA DE TRABAJO'
/** El número de la resolución de prueba: del largo de uno real de cinco cifras, para que el PDF de prueba no mida menos. */
const NUMERO_DE_PRUEBA = '0000-00000'
const NUMERO_VALIDO = /^[0-9]{4}-[0-9]{4,}$/

const sinPlantilla = (m: ModeloConstancia): Fallo => ({
  ok: false,
  error: `No hay una plantilla activa de «${TIPO_TRAMITE_META[m].label}». Cárgala en Catálogos > Plantillas de constancia.`,
})

export interface ContextoConstancia {
  datos: DatosConstancia
  /** El nombre legal de la empresa DEL TRÁMITE: el membrete del PDF. */
  membrete: string
}

/**
 * Los datos con que se resuelve la constancia de un trámite, o el motivo por el que no se puede
 * emitir, siempre ANTES de gastar un número:
 *   - `OTRA_EMPRESA` si la persona ya no es de la empresa del trámite, esté su empresa nueva dentro
 *     del ámbito o fuera (entonces la lectura con ámbito no la trae). No revela nada: quien llama ya
 *     leyó el trámite con ámbito, y la persona existe (borrarla borra en cascada sus trámites). La
 *     fila del documento tampoco se podría enlazar: el trigger exige la misma empresa.
 *   - `INACTIVA` si la persona no está `active` o su `end_date` ya pasó (una constancia de trabajo
 *     de alguien que ya no trabaja acá es un documento falso). Una salida hoy o futura todavía vale.
 *   - En el modelo con sueldo, `CONTRATO_TERMINADO` si el contrato vigente tiene `fecha_fin` antes de
 *     `hoy`. El modelo sin sueldo no lee `rrhh_contratos`.
 * Las columnas de esas reglas van en las mismas lecturas: ninguna consulta de más.
 *
 * No reutiliza `getDatosDelContrato`: aquella parte de un contrato concreto (lee `rrhh_contratos` por
 * id, y el sueldo siempre), y acá el modelo sin sueldo no puede tocar esa tabla.
 */
export async function getDatosConstancia(
  ambito: Ambito,
  tramite: Pick<FilaTramite, 'employee_id' | 'empresa_id'>,
  modelo: ModeloConstancia,
  hoy: string,
): Promise<ContextoConstancia | Fallo> {
  const employeeId = tramite.employee_id
  const { data: emp, error } = await clienteConAmbito(ambito)
    .tabla('employees', 'id,first_name,last_name,start_date,empresa_id,puesto_id,departamento_id,status,end_date')
    .eq('id', employeeId)
    .maybeSingle()
  if (error) throw new Error(`No se pudo leer a la persona: ${error.message}`)
  const e = emp as {
    id: string; first_name: string | null; last_name: string | null; start_date: string | null
    empresa_id: string | null; puesto_id: string | null; departamento_id: string | null
    status: string | null; end_date: string | null
  } | null
  if (!e || e.id !== employeeId || !e.empresa_id || !alcanzaAEmpresa(ambito, e.empresa_id)) return OTRA_EMPRESA
  if (e.empresa_id !== tramite.empresa_id) return OTRA_EMPRESA
  if (e.status !== 'active' || (e.end_date !== null && e.end_date !== undefined && e.end_date < hoy)) return INACTIVA

  const sb = getSupabase()
  const db = clienteConAmbito(ambito)
  const nada = Promise.resolve({ data: null, error: null })
  const [expediente, empresa, puesto, depto, contrato] = await Promise.all([
    sb.from('rrhh_expediente').select('identidad').eq('employee_id', employeeId).maybeSingle(),
    sb.from('rrhh_empresas').select('id,nombre,razon_social').eq('id', tramite.empresa_id).maybeSingle(),
    // Los dos catálogos van por el cliente con ámbito desde el Incremento 3: el id sale de una
    // fila de `employees` ya leída con ámbito, así que el filtro no cambia nada hoy — lo que
    // cambia es que el guardián de `lib/empresas/tablas.ts` ahora lo VE.
    e.puesto_id ? db.tabla('rrhh_puestos', 'nombre').eq('id', e.puesto_id).maybeSingle() : nada,
    e.departamento_id ? db.tabla('rrhh_departamentos', 'nombre').eq('id', e.departamento_id).maybeSingle() : nada,
    // El sueldo: solo para el modelo que lo imprime. El de sin sueldo ni siquiera lo pide. Por el
    // cliente con ámbito desde el PR 2A: `rrhh_contratos` ya tiene columna de empresa, así que el
    // salario de alguien de otra empresa no sale de la base ni para descartarse acá.
    modelo === 'constancia_con_sueldo'
      ? db.tabla('rrhh_contratos', 'salario_base,moneda,fecha_fin').eq('employee_id', employeeId).eq('vigente', true).maybeSingle()
      : nada,
  ])
  for (const r of [expediente, empresa, puesto, depto, contrato]) {
    if (r.error) throw new Error(`No se pudieron leer los datos de la constancia: ${r.error.message}`)
  }

  const fe = empresa.data as { id?: string; nombre: string | null; razon_social: string | null } | null
  // Doble cerrojo: la fila de la empresa tiene que ser la del trámite.
  const laEmpresa = fe && (fe.id === undefined || fe.id === tramite.empresa_id) ? fe : null
  const legal = (laEmpresa?.razon_social ?? '').trim() || (laEmpresa?.nombre ?? '').trim()
  const c = contrato.data as { salario_base: number | string | null; moneda: string | null; fecha_fin?: string | null } | null
  if (modelo === 'constancia_con_sueldo' && c && typeof c.fecha_fin === 'string' && c.fecha_fin < hoy) return CONTRATO_TERMINADO
  const datos: DatosConstancia = {
    nombre: `${e.first_name ?? ''} ${e.last_name ?? ''}`.trim(),
    identidad: ((expediente.data as { identidad: string | null } | null)?.identidad ?? '').trim(),
    puesto: (puesto.data as { nombre: string | null } | null)?.nombre ?? '',
    departamento: (depto.data as { nombre: string | null } | null)?.nombre ?? '',
    empresa: legal,
    fecha_ingreso: fechaLarga(e.start_date),
    fecha_emision: fechaLarga(hoy),
    numero: '',
    ...(modelo === 'constancia_con_sueldo'
      ? { sueldo: sueldoDeConstancia(c?.salario_base == null ? null : Number(c.salario_base), c?.moneda) }
      : {}),
  }
  return { datos, membrete: legal }
}

const esFallo = (x: ContextoConstancia | Fallo): x is Fallo => 'ok' in x

/**
 * El nombre de quien emite, del padrón por su correo y SIN el ámbito de la franja: RRHH de MPL emite
 * para AISA o ACC y su fila es de MPL. Es la única lectura sin ámbito del módulo y solo trae el nombre
 * (el correo, para confirmar la fila). Sin fila, con otra o si la lectura falla: su correo.
 */
async function nombreDelEmisor(email: string): Promise<string> {
  const correo = normalizarEmail(email)
  const { data, error } = await getSupabase()
    .from('employees')
    .select('first_name,last_name,email')
    .eq('email', correo)
    .limit(5)
  if (error) return email
  const filas = (data ?? []) as { first_name: string | null; last_name: string | null; email: string | null }[]
  const e = filas.find(f => normalizarEmail(f.email ?? '') === correo)
  if (!e) return email
  return `${e.first_name ?? ''} ${e.last_name ?? ''}`.trim() || email
}

/**
 * Lo pendiente de una resolución, más lo que la plantilla sola no ve: un membrete vacío (la empresa sin
 * nombre legal) y las llaves que quedaron sueltas en el texto ya resuelto.
 */
function pendientes(plantilla: string, r: Resolucion, membrete: string): string | null {
  const partes: string[] = []
  const conEmpresa: Resolucion = membrete === '' && !r.faltantes.includes('empresa')
    ? { ...r, faltantes: [...r.faltantes, 'empresa'].sort() }
    : r
  if (!sinPendientes(conEmpresa)) partes.push(describirPendientes(conEmpresa))
  // La misma regla que Catálogos al guardar (`llavesSueltas`), sobre la plantilla —el mensaje cita el
  // trozo del texto de RRHH— y otra vez sobre el texto resuelto, por si una llave vino en un dato (ahí
  // no se cita: el trozo sería un dato de la persona).
  const enPlantilla = llavesSueltas(plantilla)
  if (enPlantilla !== null) {
    partes.push(`la plantilla tiene llaves sueltas cerca de «${enPlantilla}»: corrígela en Catálogos`)
  } else if (llavesSueltas(r.cuerpo) !== null) {
    partes.push('el texto resuelto tiene llaves sueltas ({ o }) que vienen de un dato de la persona: corrígelo en su expediente')
  }
  return partes.length > 0 ? `No se puede emitir la constancia: ${partes.join('; ')}.` : null
}

/** Un error del PDF que se puede mostrar tal cual, o null si es otro (y se relanza). */
function errorDelPdf(e: unknown): string | null {
  if (esCaracterNoImprimible(e) || esConstanciaDemasiadoLarga(e)) return e.message
  return null
}

export type VistaPrevia =
  | { ok: true; plantilla: string; cuerpo: string; faltantes: string[]; desconocidos: string[] }
  | Fallo

/**
 * El texto que se emitiría, sin gastar número ni escribir nada. El sueldo y el número salen
 * enmascarados; lo que falta o no existe, marcado y en las listas. Quién la pide lo decide la acción
 * (`puedeResolver` sobre la fila leída con ámbito).
 */
export async function getVistaPreviaConstancia(
  ambito: Ambito, tramite: FilaTramite, hoy: string,
): Promise<VistaPrevia> {
  if (!esConstancia(tramite.tipo)) return NO_ES_CONSTANCIA
  if (!alcanzaAEmpresa(ambito, tramite.empresa_id)) return NO_EXISTE
  const plantilla = await getPlantillaActiva(tramite.tipo)
  if (!plantilla) return sinPlantilla(tramite.tipo)
  const ctx = await getDatosConstancia(ambito, tramite, tramite.tipo, hoy)
  if (esFallo(ctx)) return ctx
  // Nunca el dato real: si hay sueldo se muestra enmascarado; si falta, la resolución lo marca.
  const datos: DatosConstancia = {
    ...ctx.datos, numero: NUMERO_AL_EMITIR, ...(ctx.datos.sueldo ? { sueldo: SUELDO_OCULTO } : {}),
  }
  const r = resolverConstancia(plantilla.cuerpo, tramite.tipo, datos)
  return { ok: true, plantilla: plantilla.nombre, cuerpo: r.cuerpo, faltantes: r.faltantes, desconocidos: r.desconocidos }
}

const comoError = (e: unknown): Error => (e instanceof Error ? e : new Error('error desconocido'))

/**
 * Deshace lo escrito de una emisión que no llegó a aprobar. Best-effort: solo registra mensajes.
 *
 * Con fila de documento, el objeto se borra SOLO si la fila se borró (como documentos-actions.ts):
 * si la base no la deja borrar puede ser porque el update final SÍ se aplicó y se perdió la respuesta
 * —el trámite está aprobado con ese documento— y borrar el objeto lo dejaría apuntando a un PDF que no
 * existe. Un objeto de más es limpieza; una constancia aprobada sin su PDF, no. Sin fila (falló la
 * verificación o el insert), el objeto se borra siempre.
 */
async function deshacer(
  db: ClienteConAmbito, path: string, documentoId: string | null, tramiteId: string,
): Promise<void> {
  const sb = getSupabase()
  if (documentoId) {
    try {
      // Acotado por empresa desde el PR 2A, y por el trámite como antes. `borrar` además CUENTA las
      // filas: si no borró ninguna devuelve mensaje en vez de `null`, así que una fila que ya no
      // está —o que no es de este trámite— ahora conserva el PDF en lugar de borrarlo. Es el lado
      // que este helper ya elegía: un objeto de más es limpieza, una constancia sin su PDF no.
      const error = await db.borrar('rrhh_documentos', documentoId, 'El documento', { tramite_id: tramiteId })
      if (error) {
        console.error('Trámites: no se pudo borrar el documento de una constancia no aprobada; el PDF se conserva:', error)
        return
      }
    } catch (e) {
      const err = comoError(e)
      console.error('Trámites: no se pudo borrar el documento de una constancia no aprobada; el PDF se conserva:', err.message)
      return
    }
  }
  try {
    const { error } = await sb.storage.from(BUCKET).remove([path])
    if (error) console.error('Trámites: no se pudo borrar el PDF de una constancia no aprobada:', error.message)
  } catch (e) {
    const err = comoError(e)
    console.error('Trámites: no se pudo borrar el PDF de una constancia no aprobada:', err.message)
  }
}

function entradaPdf(ctx: ContextoConstancia, cuerpo: string, numero: string, emisor: string, ahora: Date) {
  return { membrete: ctx.membrete, titulo: TITULO, cuerpo, numero, fechaEmision: ctx.datos.fecha_emision, emisor, emitidaEl: ahora }
}

/**
 * Emite la constancia de un trámite pendiente y lo aprueba. `tramite` es la fila que la acción acaba
 * de leer con ámbito y sobre la que ya decidió `puedeResolver`; `email` es el de la sesión; `ahora`
 * entra para que la fecha del PDF y `resuelto_el` sean deterministas.
 */
export async function emitirConstanciaEn(p: {
  ambito: Ambito; tramite: FilaTramite; email: string; hoy: string; resolucion: string; ahora: Date
}): Promise<{ ok: true; numero: string } | Fallo> {
  const t = p.tramite
  if (!esConstancia(t.tipo)) return NO_ES_CONSTANCIA
  if (!alcanzaAEmpresa(p.ambito, t.empresa_id)) return NO_EXISTE
  if (t.estado !== 'pendiente') return NO_PENDIENTE

  // 1. La plantilla, UNA vez.
  const plantilla = await getPlantillaActiva(t.tipo)
  if (!plantilla) return sinPlantilla(t.tipo)
  // 2. Los datos.
  const ctx = await getDatosConstancia(p.ambito, t, t.tipo, p.hoy)
  if (esFallo(ctx)) return ctx
  const emisor = await nombreDelEmisor(p.email)

  // 3. Todo lo que puede faltar, ANTES del número: el texto y el PDF de prueba.
  const prueba = resolverConstancia(plantilla.cuerpo, t.tipo, { ...ctx.datos, numero: NUMERO_DE_PRUEBA })
  const pendiente = pendientes(plantilla.cuerpo, prueba, ctx.membrete)
  if (pendiente) return { ok: false, error: pendiente }
  try {
    await generarConstanciaPdf(entradaPdf(ctx, prueba.cuerpo, NUMERO_DE_PRUEBA, emisor, p.ahora))
  } catch (e) {
    const msg = errorDelPdf(e)
    if (msg === null) throw e
    return { ok: false, error: msg }
  }

  // 4. El número. Desde acá, una falla deja un hueco (nunca un repetido).
  const sb = getSupabase()
  const db = clienteConAmbito(p.ambito)
  const num = await sb.rpc('rrhh_tramite_siguiente_numero', { p_empresa_id: t.empresa_id })
  const numero = typeof num.data === 'string' && NUMERO_VALIDO.test(num.data) ? num.data : null
  if (num.error || !numero) {
    console.error('Trámites: no se pudo numerar una constancia:', num.error?.message ?? 'sin número')
    return NO_NUMERO
  }

  // 5. El PDF definitivo, con el número.
  const final = resolverConstancia(plantilla.cuerpo, t.tipo, { ...ctx.datos, numero })
  const pendienteFinal = pendientes(plantilla.cuerpo, final, ctx.membrete)
  if (pendienteFinal) return { ok: false, error: pendienteFinal }
  let bytes: Uint8Array
  try {
    bytes = await generarConstanciaPdf(entradaPdf(ctx, final.cuerpo, numero, emisor, p.ahora))
  } catch (e) {
    const msg = errorDelPdf(e)
    if (msg === null) throw e
    return { ok: false, error: msg }
  }

  // 6. Al bucket privado, en la carpeta de la persona; ruta decidida acá, nunca upsert.
  const path = rutaDocumento(t.employee_id, `constancia-${numero}.pdf`, randomUUID())
  const subida = await sb.storage.from(BUCKET).upload(path, bytes, { contentType: 'application/pdf', upsert: false })
  if (subida.error) {
    console.error('Trámites: no se pudo subir una constancia:', subida.error.message)
    return NO_GUARDO
  }

  let documentoId: string | null = null
  try {
    const verificado = await verificarObjetoSubido(path, bytes.length, 'application/pdf')
    if (!verificado.ok) {
      // El motivo lleva tamaños y tipos, no datos de la persona; igual, a la consola va el hecho y nada más.
      console.error('Trámites: el PDF subido de una constancia no se pudo verificar')
      await deshacer(db, path, null, t.id)
      return NO_GUARDO
    }

    // 7. Su fila del expediente, colgada del trámite (que sigue pendiente).
    //
    // `insertarEnEmpresa` con la empresa DEL TRÁMITE —`t.empresa_id`, de la fila que la acción ya
    // leyó con ámbito—, no `insertar` con la de la franja. Dos razones, y las dos importan:
    // el documento tiene que quedar en la misma empresa que su trámite y que su persona —y las dos
    // son la MISMA empresa, porque el trigger `rrhh_tramites_reglas` (20261015000000:162) no deja
    // nacer un trámite cuya empresa difiera de la de su persona; que el documento la herede es lo
    // que mira el chequeo 4 del verificador de la migración—, y este verbo NO lanza en
    // consolidado. El cerrojo del consolidado vive en la ACCIÓN (`aprobarTramite` lo pone desde
    // H7); esta capa tiene que seguir siendo correcta con un ámbito consolidado, porque si lanzara
    // acá lo haría con el PDF ya subido y el número ya consumido.
    const doc = await db.insertarEnEmpresa('rrhh_documentos', t.empresa_id, {
      employee_id: t.employee_id, tipo: 'constancia', storage_path: path, nombre_original: `Constancia ${numero}.pdf`,
      tipo_mime: 'application/pdf', tamano_bytes: bytes.length, fecha_emision: p.hoy, subido_por_email: p.email,
      notas: TIPO_TRAMITE_META[t.tipo].label, tramite_id: t.id,
    })
    const id = (doc.data[0] as { id?: unknown } | undefined)?.id
    if (doc.error || typeof id !== 'string') {
      console.error('Trámites: no se pudo registrar una constancia:', doc.error ?? 'sin id')
      await deshacer(db, path, null, t.id)
      return NO_GUARDO
    }
    documentoId = id

    // 8. La aprobación: al final, un solo update, con el estado en el WHERE.
    const error = await db.escribir('rrhh_tramites', t.id, {
      estado: 'aprobada',
      resuelto_por_email: p.email,
      resuelto_el: p.ahora.toISOString(),
      resolucion: p.resolucion,
      documento_id: documentoId,
      numero,
      datos: { ...t.datos, texto: final.cuerpo, plantilla: { id: plantilla.id, nombre: plantilla.nombre } },
    }, 'El trámite', { estado: 'pendiente', tipo: t.tipo })
    if (error) {
      await deshacer(db, path, documentoId, t.id)
      return { ok: false, error: traducirError(error) }
    }
  } catch (e) {
    await deshacer(db, path, documentoId, t.id)
    throw e
  }
  return { ok: true, numero }
}
