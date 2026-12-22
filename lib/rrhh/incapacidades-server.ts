import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import type { Ambito } from '@/lib/empresas/ambito'
import { leerPaginado } from './paginar'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { aplicarAlcance, type Alcance } from './alcance'
import {
  contrasteBoleta, diasDeIncapacidad, esVigente, repartir, tieneDiasMaterializados,
  ESTADOS_INCAPACIDAD,
  type ConteoIncapacidad, type ContrasteBoleta, type EstadoIncapacidad, type ParametroLegal,
  type Reparto, type TipoIncapacidad,
} from './incapacidades'

/** Los estados que todavía cuentan. Se deriva de `esVigente` para que no puedan discrepar. */
const ESTADOS_VIGENTES: EstadoIncapacidad[] = ESTADOS_INCAPACIDAD.filter(esVigente)
import { getFeriados } from './solicitudes'

/**
 * Lecturas de las incapacidades.
 *
 * El cálculo NO vive acá: vive en `lib/rrhh/incapacidades.ts`, que es puro y está probado. Este
 * archivo trae los datos y llama al motor, igual que `procesos-server.ts`.
 *
 * ── Lo que se DERIVA en cada lectura, y por qué no está guardado ──
 * El conteo de días, el reparto patrono/IHSS y el contraste con la boleta se calculan al leer. La
 * tabla guarda sólo los hechos: el rango, el tipo, y los días que escribió el médico. El día que el
 * contador confirme el parámetro, todas las incapacidades ya registradas empiezan a mostrar su
 * reparto sin tocar una sola fila — y si el parámetro cambia por un decreto nuevo, cada una sigue
 * repartiéndose con la regla de SU fecha.
 *
 * ── El diagnóstico se protege por COLUMNA, no por fila ──
 * El alcance decide qué filas se ven; el diagnóstico decide qué columnas. Es el mismo cortafuegos
 * que protege el salario en `expediente.ts`, aplicado al otro dato sensible que este incremento
 * introduce: una jefatura necesita saber que alguien está incapacitado y hasta cuándo — eso es lo
 * que le desarma el equipo esta semana— y NO necesita saber de qué.
 *
 * Quién lo ve: RRHH (alcance sobre todo el padrón) y la propia persona sobre sí misma. Una jefatura
 * no. La protección es la lista de columnas del `select`, no un `if` en la pantalla: lo que no se
 * pide no puede filtrarse por un componente que alguien agregue después.
 *
 * ── Dos filtros encadenados, y ninguno reemplaza al otro ──
 * El ÁMBITO recorta de qué EMPRESAS son las filas (`clienteConAmbito`) y el ALCANCE de qué PERSONAS
 * (`aplicarAlcance`). Un admin de AISA con alcance `todos` pasa el segundo con el id de alguien de
 * MPL: lo que lo frena es el primero. Por eso todas las funciones de este archivo reciben el ámbito
 * PRIMERO, por delante del alcance, y no hay forma de leer una incapacidad o sus días sin él.
 *
 * ── Los días registrados también se derivan ──
 * `diasRegistrados` cuenta las filas de `rrhh_ausencias` que cuelgan del caso, y se compara con las
 * que el conteo dice que deberían ser. Es lo que hace visible una materialización a medias en vez de
 * dejarla escondida: un caso con menos días de los que le corresponden se ve en la lista.
 */

export interface Incapacidad {
  id: string
  /** La empresa de la fila: la que las acciones usan para escribir los días del caso. */
  empresa_id: string
  employee_id: string
  tipo: TipoIncapacidad
  desde: string
  hasta: string
  dias_boleta: number | null
  diagnostico: string
  medico: string
  centro_medico: string
  boleta_documento_id: string | null
  estado: EstadoIncapacidad
  /** Quién REPORTÓ. Desde el reporte del colaborador puede ser la propia persona. */
  registrado_por_email: string
  /** Quién CONFIRMÓ que la boleta existe. Vacío en una reportada, y en las que creó RRHH directo. */
  confirmado_por_email: string
  confirmado_en: string | null
  /** Rastro de una modificación posterior. Los tres van juntos o ninguno (CHECK en la base). */
  modificado_por_email: string
  modificado_en: string | null
  motivo_modificacion: string
  notas: string
  anulado_por_email: string
  anulado_en: string | null
  motivo_anulacion: string
  created_at: string
}

export interface IncapacidadResuelta extends Incapacidad {
  colaborador: string
  conteo: ConteoIncapacidad
  /** El reparto, o el motivo por el que no se puede calcular. Ver `repartir`. */
  reparto: Reparto
  contraste: ContrasteBoleta
  /** Cuántos días tiene de verdad en `rrhh_ausencias`. Ver el bloque de arriba. */
  diasRegistrados: number
  /** `true` cuando `diasRegistrados` no llega a los días hábiles del rango. */
  diasIncompletos: boolean
  /**
   * `false` cuando el diagnóstico no se pidió por permiso. La pantalla lo usa para decir "oculto"
   * en vez de mostrar un vacío que se lee como "no lo escribieron".
   */
  verDiagnostico: boolean
}

const COL_BASE =
  'id,empresa_id,employee_id,tipo,desde,hasta,dias_boleta,medico,centro_medico,' +
  'boleta_documento_id,estado,registrado_por_email,confirmado_por_email,confirmado_en,' +
  'modificado_por_email,modificado_en,motivo_modificacion,' +
  'notas,anulado_por_email,anulado_en,motivo_anulacion,created_at'

/**
 * La lista de columnas según quién consulta. Ver el bloque de cabecera.
 *
 * Una jefatura (`alcance.tipo === 'equipo'`) no recibe la columna `diagnostico`: no se filtra en la
 * pantalla, no se pide. El colaborador sobre sí mismo sí, porque es su propio dato.
 *
 * Se exporta para el test: comprobar el cortafuegos por COMPORTAMIENTO —los dos alcances, las dos
 * listas de columnas— es más firme que leer este archivo como texto y buscar la palabra.
 */
export function columnas(alcance: Alcance): { select: string; verDiagnostico: boolean } {
  const verDiagnostico = alcance.tipo !== 'equipo'
  return {
    select: verDiagnostico ? `${COL_BASE},diagnostico` : COL_BASE,
    verDiagnostico,
  }
}

/**
 * Un techo, por el mismo motivo que el de las ausencias: una lista recortada en silencio se lee
 * igual que una completa. Con 45 personas es inalcanzable en la práctica.
 */
const LIMITE = 2000

/**
 * Los parámetros de los tres tipos de incapacidad, con todas sus vigencias.
 *
 * Se traen TODAS las vigencias y no sólo la actual: el motor elige por la fecha de inicio de cada
 * incapacidad, y una incapacidad de marzo tiene que repartirse con la regla de marzo. Filtrar acá
 * por la vigencia de hoy haría imposible ese cálculo, y lo haría en silencio.
 */
export async function getParametrosIncapacidad(): Promise<ParametroLegal[]> {
  const { data, error } = await getSupabase()
    .from('rrhh_parametros_legales')
    .select('clave,valor,unidad,vigente_desde,vigente_hasta,fuente,nota')
    .like('clave', 'incapacidad.%')
    .order('clave')
    .order('vigente_desde')

  // Un fallo acá NO puede devolver lista vacía: sin parámetros el motor diría "sin_parametro", que
  // es un mensaje tranquilizador y falso. Es el mismo criterio que `getRealidad` en procesos.
  if (error) throw new Error(`No se pudieron leer los parámetros legales: ${error.message}`)

  return ((data ?? []) as unknown as ParametroLegal[]).map(p => ({
    ...p,
    // PostgREST devuelve `numeric` como string. Sin esta conversión, `Number.isInteger` fallaría
    // sobre '3' y todo parámetro cargado se reportaría como valor inválido.
    valor: p.valor === null ? null : Number(p.valor),
  }))
}

// `diagnostico` es opcional en la fila cruda a propósito: cuando no se pide, PostgREST no lo
// devuelve, y tiparlo como obligatorio haría que el compilador diera por presente algo ausente.
type FilaCruda = Omit<Incapacidad, 'diagnostico'> & {
  diagnostico?: string
  colaborador: { first_name: string; last_name: string } | null
}

/** Cuántos días tiene cada caso en `rrhh_ausencias`, por `incapacidad_id`. */
async function contarDias(ambito: Ambito, ids: readonly string[]): Promise<Map<string, number>> {
  const cuenta = new Map<string, number>()
  if (ids.length === 0) return cuenta

  // En trozos y paginado. Con todos los ids en un solo `.in()` la URL se desbordaba con muchos casos, y
  // sin paginar la respuesta se cortaba en las 1000 filas del tope de PostgREST: los últimos casos
  // aparecían con menos días de los que tienen (marcados como incompletos, o confirmados mal).
  const TROZO = 50
  for (let i = 0; i < ids.length; i += TROZO) {
    const trozo = ids.slice(i, i + TROZO) as string[]
    const filas = await leerPaginado<{ incapacidad_id: string | null }>(
      () => clienteConAmbito(ambito)
        .tabla('rrhh_ausencias', 'incapacidad_id')
        .in('incapacidad_id', trozo),
      'id',
      'No se pudieron leer los días de las incapacidades',
    )
    for (const fila of filas) {
      if (fila.incapacidad_id === null) continue
      cuenta.set(fila.incapacidad_id, (cuenta.get(fila.incapacidad_id) ?? 0) + 1)
    }
  }
  return cuenta
}

async function resolver(
  ambito: Ambito,
  filas: readonly FilaCruda[],
  verDiagnostico: boolean,
): Promise<IncapacidadResuelta[]> {
  const [{ fechas: feriados, aniosConMoviles }, dias] = await Promise.all([
    getFeriados(),
    contarDias(ambito, filas.map(f => f.id)),
  ])

  return filas.map(f => {
    const conteo = diasDeIncapacidad(f.desde, f.hasta, feriados, aniosConMoviles)
    const registrados = dias.get(f.id) ?? 0
    const { colaborador, ...caso } = f

    return {
      ...caso,
      // Cadena vacía cuando no se pidió. `verDiagnostico` es lo que distingue "no lo puedo ver" de
      // "nadie lo escribió", que en una pantalla se ven igual y no son lo mismo.
      diagnostico: caso.diagnostico ?? '',
      verDiagnostico,
      colaborador: colaborador
        ? `${colaborador.first_name} ${colaborador.last_name}`.trim()
        : 'Sin nombre',
      conteo,
      // Los parámetros los pone quien llama: así una lista de 40 casos los lee UNA vez.
      reparto: { ok: false, motivo: 'sin_parametro', clave: '' } as Reparto,
      contraste: contrasteBoleta(f.dias_boleta, conteo),
      diasRegistrados: registrados,
      // Una anulada no tiene días a propósito: `anularIncapacidad` los revirtió. Marcarla como
      // incompleta la pintaría en rojo para siempre por haber hecho lo correcto.
      // Sólo una REGISTRADA puede estar incompleta. Una reportada no tiene días a propósito —
      // todavía nadie vio la boleta— y una anulada los revirtió: marcar a cualquiera de las dos
      // en rojo diría que algo falló cuando el sistema hizo exactamente lo que tenía que hacer.
      diasIncompletos: tieneDiasMaterializados(f.estado) && registrados < conteo.habiles,
    }
  })
}

/** Le pone a cada caso el reparto que le toca según su fecha de inicio. */
function conReparto(
  casos: readonly IncapacidadResuelta[],
  parametros: readonly ParametroLegal[],
): IncapacidadResuelta[] {
  return casos.map(c => ({
    ...c,
    reparto: repartir(c.conteo, c.tipo, parametros, c.desde),
  }))
}

/**
 * Las incapacidades del alcance de quien consulta.
 *
 * El alcance decide QUÉ filas, no qué columnas: es el mismo `aplicarAlcance` de todo el módulo. Una
 * jefatura ve las de su equipo, RRHH todas, un colaborador sólo las suyas.
 *
 * El diagnóstico viaja en la lista, y es dato de salud. Va porque la pantalla de RRHH lo necesita
 * para saber qué está mirando, y porque `alcanzaA` ya limitó a quién puede ver: la protección está
 * en las filas, que es donde el módulo la pone siempre.
 */
export async function getIncapacidades(
  ambito: Ambito,
  alcance: Alcance,
  opciones?: { soloVigentes?: boolean },
): Promise<IncapacidadResuelta[]> {
  const { select, verDiagnostico } = columnas(alcance)
  let q = clienteConAmbito(ambito)
    .tabla('rrhh_incapacidades', `${select},colaborador:employees(first_name,last_name)`)
  // "Vigentes" son DOS estados, no uno: la reportada que espera confirmación y la registrada.
  // Filtrar por `estado = 'registrada'` —como hacía antes— escondía justamente lo que hay que
  // atender: una incapacidad reportada y nunca confirmada desaparecía de la vista por defecto.
  if (opciones?.soloVigentes) q = q.in('estado', ESTADOS_VIGENTES)

  const { data, error } = await aplicarAlcance(q, alcance, 'employee_id')
    .order('desde', { ascending: false })
    .limit(LIMITE)

  if (error) throw new Error(`No se pudieron leer las incapacidades: ${error.message}`)

  const parametros = await getParametrosIncapacidad()
  return conReparto(
    await resolver(ambito, (data ?? []) as unknown as FilaCruda[], verDiagnostico), parametros,
  )
}

/**
 * Las incapacidades de una persona, para su ficha.
 *
 * El ámbito sí se aplica acá: la persona puede ser de otra empresa y entonces no devuelve nada. El
 * alcance lo comprueba quien llama —la ficha ya hizo `getColaborador` y devolvió notFound si no
 * alcanzaba— pero el `alcance` se recibe igual, porque de él depende si el diagnóstico se pide.
 */
export async function getIncapacidadesDe(
  ambito: Ambito,
  alcance: Alcance,
  employeeId: string,
): Promise<IncapacidadResuelta[]> {
  const { select, verDiagnostico } = columnas(alcance)
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_incapacidades', `${select},colaborador:employees(first_name,last_name)`)
    .eq('employee_id', employeeId)
    .order('desde', { ascending: false })
    .limit(LIMITE)

  if (error) throw new Error(`No se pudieron leer las incapacidades: ${error.message}`)

  const parametros = await getParametrosIncapacidad()
  return conReparto(
    await resolver(ambito, (data ?? []) as unknown as FilaCruda[], verDiagnostico), parametros,
  )
}

/**
 * Un caso solo. Devuelve `null` si no existe O si es de una empresa fuera del ámbito (las dos se
 * ven igual a propósito: distinguirlas confirmaría que el id existe). El alcance lo comprueba quien
 * llama.
 *
 * Las acciones lo usan para releer el caso desde la base antes de escribir, así que trae el
 * diagnóstico siempre: no es una lectura de pantalla.
 */
export async function getIncapacidad(ambito: Ambito, id: string): Promise<IncapacidadResuelta | null> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_incapacidades', `${COL_BASE},diagnostico,colaborador:employees(first_name,last_name)`)
    .eq('id', id)
    .maybeSingle()

  if (error) throw new Error(`No se pudo leer la incapacidad: ${error.message}`)
  if (!data) return null

  const parametros = await getParametrosIncapacidad()
  return conReparto(await resolver(ambito, [data as unknown as FilaCruda], true), parametros)[0]
}
