import 'server-only'
import { createHash } from 'node:crypto'
import { getSupabase } from '@/lib/supabase/server'
import { alcanzaA, type Alcance } from './alcance'
import { ambitoUna, type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import {
  montoDeContrato, resolverPlantilla, type DatosContrato, type Resolucion,
} from './contrato-documento'

/**
 * Lecturas del contrato como documento.
 *
 * ── El cuerpo es COMPENSACIÓN ──
 * El texto resuelto lleva el salario adentro, así que leerlo exige `canSeeCompensation` además del
 * alcance. Es la misma línea que traza `lib/rrhh/compensacion.ts` para las columnas: una jefatura
 * alcanza a su equipo y no ve sus sueldos, y un contrato en texto plano sería la puerta de atrás a
 * ese mismo dato. No alcanza con esconder la pestaña — acá el cuerpo NO SE PIDE.
 */

export interface PlantillaContrato {
  id: string
  nombre: string
  cuerpo: string
  activo: boolean
  actualizado_por_email: string
  updated_at: string
}

export interface ContratoDocumento {
  id: string
  contrato_id: string
  plantilla_id: string | null
  cuerpo: string
  hash: string
  estado: 'enviado' | 'firmado'
  enviado_el: string
  enviado_por_email: string
  firmado_el: string | null
  firmado_por_email: string
  nombre_firmante: string
}

const COL_PLANTILLA = 'id,nombre,cuerpo,activo,actualizado_por_email,updated_at'
const COL_DOCUMENTO =
  'id,contrato_id,plantilla_id,cuerpo,hash,estado,enviado_el,enviado_por_email,' +
  'firmado_el,firmado_por_email,nombre_firmante'

/**
 * La huella del texto firmado.
 *
 * Sirve para comparar una copia impresa contra lo que la base dice que se firmó. NO es una barrera
 * contra quien controla la base —podría cambiar el texto y el hash a la vez— y por eso no se
 * presenta como inviolabilidad en ninguna pantalla.
 */
export function hashDeContrato(cuerpo: string): string {
  return createHash('sha256').update(cuerpo, 'utf8').digest('hex')
}

export async function getPlantillasContrato(ambito: Ambito): Promise<PlantillaContrato[]> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_plantillas_contrato', COL_PLANTILLA)
    .order('nombre')

  if (error) throw new Error(`No se pudieron leer las plantillas: ${error.message}`)
  return (data ?? []) as unknown as PlantillaContrato[]
}

/**
 * La plantilla activa DE UNA EMPRESA. `null` si no hay ninguna: la pantalla lo dice en vez de
 * generar en blanco.
 *
 * ── Por qué recibe una empresa y no un ámbito ──
 *
 * Porque un contrato se imprime para UNA persona, que es de UNA empresa, y la plantilla que le
 * corresponde es la de esa empresa — no «alguna del ámbito». Con el ámbito, el consolidado
 * elegiría entre las de varias, y `.limit(1)` convierte esa elección en un sorteo.
 *
 * Y ese era el modo de falla, que es el que importa: hasta el PR 2A esta función leía la tabla
 * ENTERA, sin ningún filtro, y se quedaba con la más reciente. No fallaba nunca. Simplemente, un
 * contrato de AISA se imprimía con la plantilla de MPL Asesores —su razón social y su RTN— y nadie
 * lo notaba hasta que alguien lo firmaba. Un error que no se ve es peor que uno que revienta.
 *
 * `empresaId` sale de la ficha de la persona del contrato, que `getDatosDelContrato` ya lee con
 * ámbito para la razón social y el RTN. No se recibe de la petición.
 *
 * NO confundir con el `getPlantillaActiva` de `lib/rrhh/tramites/plantillas-server.ts`: ese es
 * sobre `rrhh_tramite_plantillas`, que es GLOBAL por diseño, y no se toca.
 */
export async function getPlantillaActiva(empresaId: string): Promise<PlantillaContrato | null> {
  const { data, error } = await clienteConAmbito(ambitoUna(empresaId))
    .tabla('rrhh_plantillas_contrato', COL_PLANTILLA)
    .eq('activo', true)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) throw new Error(`No se pudo leer la plantilla: ${error.message}`)
  return (data as unknown as PlantillaContrato) ?? null
}

interface FilaContrato {
  id: string
  employee_id: string
  tipo: string
  jornada: string
  salario_base: number | string | null
  moneda: string
  fecha_inicio: string
  fecha_fin: string | null
}

/**
 * Los datos con los que se resuelve la plantilla, para un contrato concreto.
 *
 * Se lee de cinco lados porque el contrato los nombra a los cinco: la persona, su expediente, su
 * empresa, su puesto y su departamento. Lo que no esté cargado llega como cadena vacía y
 * `resolverPlantilla` lo cuenta como FALTANTE — nunca como un blanco que se imprime.
 *
 * `hoy` entra por parámetro: la fecha de emisión la decide el servidor, y si viniera del navegador
 * un contrato podría emitirse con la fecha que alguien tenga puesta en su máquina.
 */
export async function getDatosDelContrato(
  ambito: Ambito,
  alcance: Alcance,
  contratoId: string,
  hoy: string,
): Promise<{ datos: DatosContrato; employeeId: string; nombre: string; empresaId: string } | null> {
  const sb = getSupabase()
  const db = clienteConAmbito(ambito)

  // El contrato, YA acotado por empresa en la consulta. Antes del PR 2A esta lectura era por id a
  // secas y el corte de empresa llegaba después, al leer a la persona: el dato salía de la base
  // igual. Ahora no sale.
  const { data: filaContrato, error } = await db
    .tabla('rrhh_contratos', 'id,employee_id,tipo,jornada,salario_base,moneda,fecha_inicio,fecha_fin')
    .eq('id', contratoId)
    .maybeSingle()

  if (error) throw new Error(`No se pudo leer el contrato: ${error.message}`)
  const contrato = filaContrato as unknown as FilaContrato | null
  if (!contrato) return null

  // El alcance se comprueba con el employee_id del CONTRATO, no con uno que venga de afuera.
  if (!alcanzaA(alcance, contrato.employee_id)) return null

  const qEmp = db.tabla('employees', 'first_name,last_name,sede,empresa_id,puesto_id,departamento_id')
    .eq('id', contrato.employee_id)

  // Una lectura que falla se LANZA en las cinco: si se descartara, el dato saldría vacío y la pantalla
  // diría «Faltan datos» sin que falte nada.
  const [{ data: emp, error: errorEmp }, { data: exp, error: errorExp }] = await Promise.all([
    qEmp.maybeSingle(),
    sb.from('rrhh_expediente')
      .select('identidad,direccion')
      .eq('employee_id', contrato.employee_id)
      .maybeSingle(),
  ])
  if (errorEmp) throw new Error(`No se pudo leer a la persona del contrato: ${errorEmp.message}`)
  if (errorExp) throw new Error(`No se pudo leer el expediente: ${errorExp.message}`)

  const e = emp as {
    first_name: string; last_name: string; sede: string | null
    empresa_id: string | null; puesto_id: string | null; departamento_id: string | null
  } | null
  // Sin persona no hay contrato que resolver; sin empresa tampoco, porque la plantilla, la razón
  // social y el RTN salen todos de ella. `employees.empresa_id` es NOT NULL desde el Incremento 1,
  // así que este segundo corte solo cubre un tipo que todavía la declara nullable.
  if (!e || !e.empresa_id) return null

  const [lecturaEmpresa, lecturaPuesto, lecturaDepto] = await Promise.all([
    e.empresa_id
      ? sb.from('rrhh_empresas').select('nombre,razon_social,rtn').eq('id', e.empresa_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    // Los dos catálogos por el cliente con ámbito (Incremento 3): el id viene de una fila de
    // `employees` que ya se leyó con ámbito, así que el filtro no cambia nada hoy — lo que cambia
    // es que el guardián de `lib/empresas/tablas.ts` ahora lo ve.
    e.puesto_id
      ? db.tabla('rrhh_puestos', 'nombre').eq('id', e.puesto_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    e.departamento_id
      ? db.tabla('rrhh_departamentos', 'nombre').eq('id', e.departamento_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])
  const fallo = lecturaEmpresa.error ?? lecturaPuesto.error ?? lecturaDepto.error
  if (fallo) throw new Error(`No se pudieron leer los datos del contrato: ${fallo.message}`)
  const [empresa, puesto, depto] = [lecturaEmpresa.data, lecturaPuesto.data, lecturaDepto.data]

  const nombre = `${e.first_name} ${e.last_name}`.trim()
  const emp2 = empresa as { nombre: string; razon_social: string; rtn: string } | null
  const expediente = exp as { identidad: string | null; direccion: string | null } | null

  return {
    employeeId: contrato.employee_id,
    nombre,
    empresaId: e.empresa_id,
    datos: {
      colaborador: nombre,
      identidad: expediente?.identidad ?? '',
      direccion: expediente?.direccion ?? '',
      empresa: emp2?.nombre ?? '',
      razon_social: emp2?.razon_social ?? '',
      rtn_empresa: emp2?.rtn ?? '',
      puesto: (puesto as { nombre: string } | null)?.nombre ?? '',
      departamento: (depto as { nombre: string } | null)?.nombre ?? '',
      sede: e.sede ?? '',
      tipo_contrato: contrato.tipo,
      jornada: contrato.jornada,
      salario: montoDeContrato(
        contrato.salario_base === null ? null : Number(contrato.salario_base),
      ),
      moneda: contrato.moneda,
      fecha_inicio: contrato.fecha_inicio,
      fecha_fin: contrato.fecha_fin ?? '',
      fecha_emision: hoy,
    },
  }
}

/**
 * La vista previa: cómo quedaría el contrato con los datos de hoy, y qué le falta.
 *
 * Devuelve la resolución completa —con las marcas visibles y las listas— en vez de negarse cuando
 * falta algo. Es lo que hace evidente QUÉ falta cargar: un error que dijera "faltan datos" sin
 * mostrar el casi-contrato obligaría a adivinar cuál.
 */
export async function getVistaPreviaContrato(
  ambito: Ambito,
  alcance: Alcance,
  contratoId: string,
  hoy: string,
): Promise<{ resolucion: Resolucion; plantilla: PlantillaContrato | null; nombre: string } | null> {
  // En serie y no en paralelo, a propósito: la plantilla que corresponde es la de la empresa DE LA
  // PERSONA del contrato, y esa empresa sale de la primera lectura. Pedirlas a la vez obligaría a
  // elegir la plantilla sin saber de quién es el contrato, que es exactamente lo que hacía antes.
  const contexto = await getDatosDelContrato(ambito, alcance, contratoId, hoy)
  if (!contexto) return null
  const plantilla = await getPlantillaActiva(contexto.empresaId)

  return {
    resolucion: resolverPlantilla(plantilla?.cuerpo ?? '', contexto.datos),
    plantilla,
    nombre: contexto.nombre,
  }
}

/**
 * El documento de un contrato, o null si no se generó todavía, o el ámbito o el alcance no llegan.
 *
 * ── Por qué los TRES cortes, y no dos ──
 *
 * El cuerpo de un contrato es compensación —lleva el salario escrito— **y** es de una empresa:
 * lleva la razón social y el RTN de quien contrata. Así que hacen falta los tres filtros, y cada
 * uno corta algo distinto:
 *
 *  - el permiso de compensación decide si se puede ver un salario,
 *  - el **alcance** recorta de qué PERSONAS,
 *  - el **ámbito** recorta de qué EMPRESAS.
 *
 * Hasta el 2026-11-21 faltaba el tercero, y el segundo no lo suplía: `alcanzaA` con alcance
 * `'todos'` —que es el de `admin_rrhh`, `analista_rrhh` y `auditor`— devuelve true para CUALQUIER
 * id. O sea que alguien de AISA con permiso de compensación, escribiendo a mano el UUID de un
 * contrato de MPL en `/portales/rrhh/contratos/<uuid>/imprimir`, veía el contrato entero con el
 * sueldo. No era una lista que se pudiera recorrer —había que conocer el UUID— pero los UUID de
 * contratos circulan en enlaces internos y en la ficha del colaborador.
 *
 * ── Y por qué el ámbito ahora va EN LA CONSULTA ──
 *
 * El arreglo del 2026-11-21 cerró el agujero leyendo al dueño con ámbito DESPUÉS de traer el
 * documento: la fila salía de la base y se descartaba en el servidor. Era correcto y era lo único
 * posible, porque `rrhh_contratos_documento` no tenía columna de empresa.
 *
 * Desde el PR 2A la tiene, así que el corte baja a la consulta y el cuerpo con el salario ya no
 * sale de la base. La comprobación de alcance contra el dueño se queda ADEMÁS, no en vez: son dos
 * filtros distintos y el de personas lo sigue haciendo `alcanzaA`.
 */
export async function getContratoDocumento(
  ambito: Ambito,
  alcance: Alcance,
  puedeVerCompensacion: boolean,
  contratoId: string,
): Promise<ContratoDocumento | null> {
  // El cuerpo lleva el salario: sin el permiso de compensación no se pide. Ver el encabezado.
  // Va PRIMERO a propósito: un rol sin compensación no paga ninguna lectura.
  if (!puedeVerCompensacion) return null

  const db = clienteConAmbito(ambito)
  const { data, error } = await db
    .tabla('rrhh_contratos_documento', COL_DOCUMENTO)
    .eq('contrato_id', contratoId)
    .maybeSingle()

  if (error) throw new Error(`No se pudo leer el documento del contrato: ${error.message}`)
  const doc = data as unknown as ContratoDocumento | null
  // `null` y no un error: la página hace `notFound()`, y para quien está fuera de su ámbito ese
  // contrato no existe. Distinguir «no existe» de «existe y no podés verlo» filtra información.
  if (!doc) return null

  // El alcance, que es el otro corte: de qué PERSONAS. Se comprueba contra el dueño del contrato,
  // leído también con ámbito.
  const { data: c } = await db
    .tabla('rrhh_contratos', 'employee_id').eq('id', contratoId).maybeSingle()
  const dueno = (c as { employee_id: string } | null)?.employee_id
  if (!dueno || !alcanzaA(alcance, dueno)) return null

  return doc
}

/**
 * Los documentos de varios contratos a la vez, por contrato_id. Para la pestaña de contratos.
 *
 * Recibe ámbito desde el PR 2A. En el censo de `lib/rrhh/alcance-sin-ambito.ts` esta función era
 * categoría (c) —deuda— con una nota: no tenía ningún llamador, así que el corte entraba «cuando
 * apareciera uno». Entra ahora, con la columna, que es cuando se puede hacer bien.
 */
export async function getContratosDocumentoDe(
  ambito: Ambito,
  alcance: Alcance,
  puedeVerCompensacion: boolean,
  employeeId: string,
): Promise<Map<string, ContratoDocumento>> {
  if (!puedeVerCompensacion || !alcanzaA(alcance, employeeId)) return new Map()

  const db = clienteConAmbito(ambito)
  const { data: contratos } = await db
    .tabla('rrhh_contratos', 'id').eq('employee_id', employeeId)

  const ids = ((contratos ?? []) as unknown as { id: string }[]).map(c => c.id)
  if (ids.length === 0) return new Map()

  const { data, error } = await db
    .tabla('rrhh_contratos_documento', COL_DOCUMENTO)
    .in('contrato_id', ids)

  if (error) throw new Error(`No se pudieron leer los documentos: ${error.message}`)
  return new Map(
    ((data ?? []) as unknown as ContratoDocumento[]).map(d => [d.contrato_id, d]),
  )
}

/**
 * Los contratos de una persona que esperan su firma.
 *
 * Devuelve SÓLO el id y la fecha de emisión, nunca el cuerpo. Es deliberado: esto alimenta el
 * tablero, que sólo necesita saber que hay algo pendiente. Traer el texto —con el salario adentro—
 * para pintar un renglón que dice "tenés un contrato por firmar" sería mover un dato sensible sin
 * ninguna razón.
 *
 * Por eso tampoco pide `canSeeCompensation`: la EXISTENCIA de un contrato pendiente no es un dato
 * de compensación. Leerlo sí, y para eso está `getContratoDocumento`.
 */
export async function getContratosPendientesDeFirma(
  ambito: Ambito,
  alcance: Alcance,
  employeeId: string,
): Promise<{ contratoId: string; enviadoEl: string }[]> {
  if (!alcanzaA(alcance, employeeId)) return []

  const db = clienteConAmbito(ambito)
  const { data: contratos } = await db
    .tabla('rrhh_contratos', 'id').eq('employee_id', employeeId)

  const ids = ((contratos ?? []) as unknown as { id: string }[]).map(c => c.id)
  if (ids.length === 0) return []

  const { data, error } = await db
    .tabla('rrhh_contratos_documento', 'contrato_id,enviado_el')
    .in('contrato_id', ids)
    .eq('estado', 'enviado')

  if (error) throw new Error(`No se pudieron leer los contratos pendientes: ${error.message}`)
  return ((data ?? []) as unknown as { contrato_id: string; enviado_el: string }[])
    .map(d => ({ contratoId: d.contrato_id, enviadoEl: d.enviado_el }))
}
