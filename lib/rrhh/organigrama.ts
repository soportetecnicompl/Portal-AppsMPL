import { cadenaDeMando } from './alcance'
import type { AristaMando } from './types'

/**
 * Organigrama y antigüedad.
 *
 * Módulo PURO: sin Supabase, sin guard, sin `new Date()`. Las fechas de referencia entran por
 * parámetro, igual que en documentos.ts, para que todo sea comprobable.
 */

// ── El árbol ────────────────────────────────────────────────────────────────────

export interface NodoArbol<T> {
  dato: T
  hijos: NodoArbol<T>[]
}

export interface Arbol<T> {
  raices: NodoArbol<T>[]
  /** Raíces porque su `jefe_id` es nulo: no reportan a nadie. */
  sinJefe: number
  /**
   * Raíces porque su jefe NO está en el conjunto. No es dato corrupto: pasa cuando el alcance es
   * 'equipo' y el jefe de la propia jefatura queda fuera de su vista.
   */
  recortadas: number
  /**
   * Nodos que ningún camino alcanza desde una raíz, o sea: los que están en un ciclo o cuelgan de
   * uno. Se REPORTAN en vez de perderse — es la diferencia entre una pantalla que avisa de un
   * dato corrupto y una que muestra menos gente de la que hay sin decir nada.
   */
  enCiclo: T[]
  total: number
}

/**
 * Arma el organigrama a partir de `jefe_id`.
 *
 * Es iterativo, nunca recursivo al construir, y garantiza el invariante que hace confiable la
 * pantalla: **todo nodo termina en el árbol o en `enCiclo`**. Un constructor ingenuo que solo
 * siguiera los enlaces desde las raíces perdería los ciclos en silencio, y el CHECK de la base
 * solo corta el auto-ciclo: A→B→A es perfectamente insertable.
 */
export function construirArbol<T extends AristaMando>(nodos: readonly T[]): Arbol<T> {
  const porId = new Map<string, T>(nodos.map(x => [x.id, x]))
  const hijosDe = new Map<string, T[]>()

  let sinJefe = 0
  let recortadas = 0
  const idsRaiz: string[] = []

  for (const x of nodos) {
    if (x.jefe_id === null || x.jefe_id === undefined) {
      idsRaiz.push(x.id)
      sinJefe++
    } else if (!porId.has(x.jefe_id)) {
      idsRaiz.push(x.id)
      recortadas++
    } else {
      hijosDe.set(x.jefe_id, [...(hijosDe.get(x.jefe_id) ?? []), x])
    }
  }

  // Construcción por niveles con conjunto de visitados. El visitado no es una optimización: es lo
  // que impide colgarse si un nodo apareciera dos veces por datos inconsistentes.
  const visitados = new Set<string>()
  function armar(id: string): NodoArbol<T> {
    visitados.add(id)
    const hijos = (hijosDe.get(id) ?? [])
      .filter(h => !visitados.has(h.id))
      .map(h => armar(h.id))
    return { dato: porId.get(id)!, hijos }
  }

  const raices = idsRaiz.map(armar)

  // Lo que no se visitó no se alcanza desde ninguna raíz: está en un ciclo o cuelga de uno.
  const enCiclo = nodos.filter(x => !visitados.has(x.id))

  return { raices, sinJefe, recortadas, enCiclo, total: nodos.length }
}

/**
 * ¿Poner a `jefeId` como jefe de `employeeId` crearía un ciclo?
 *
 * La base NO puede impedir esto: su CHECK solo corta el auto-ciclo, porque un CHECK no puede
 * mirar otras filas. Así que la validación vive acá, y por eso tiene tests.
 *
 * La regla es una sola: hay ciclo si `jefeId` ya está POR DEBAJO de `employeeId` en el
 * organigrama. Reutiliza `cadenaDeMando`, que devuelve la descendencia incluyendo la raíz — con
 * lo cual el caso "ponerse a sí mismo" queda cubierto por la misma comprobación.
 */
export function crearíaCiclo(
  aristas: readonly AristaMando[],
  employeeId: string,
  jefeId: string,
): boolean {
  return cadenaDeMando(aristas, employeeId).includes(jefeId)
}

// ── Antigüedad ──────────────────────────────────────────────────────────────────

/**
 * La LÍNEA DE MANDO de una persona: ella, su jefe, el jefe de su jefe, hasta arriba.
 *
 * Es la inversa de `cadenaDeMando` (que baja) y existe por lo que un colaborador ve del
 * organigrama. Con alcance 'propio' el padrón filtrado trae una sola fila, así que el "organigrama"
 * era una tarjeta suelta: no decía dónde está la persona, que es exactamente lo único que un
 * organigrama tiene que decirle.
 *
 * Devuelve los ids en orden, desde `hojaId` hacia la raíz. Un ciclo en los datos (A jefe de B, B
 * jefe de A) termina la caminata en vez de colgarla: el conjunto de visitados corta. Es el mismo
 * cuidado que `cadenaDeMando`, y por el mismo motivo — los ciclos son datos corruptos, pero un
 * permiso no se puede colgar esperando que los datos estén bien.
 *
 * Subir la cadena NO es lo mismo que ampliar el alcance: son los nombres de quienes ya aparecen en
 * la firma de cualquier aprobación de esa persona. Lo que se muestra de ellos lo decide el `select`
 * del servidor, que no pide compensación.
 */
export function lineaDeMando(aristas: readonly AristaMando[], hojaId: string): string[] {
  const jefeDe = new Map<string, string | null>()
  for (const a of aristas) jefeDe.set(a.id, a.jefe_id)

  const visitados = new Set<string>([hojaId])
  const linea = [hojaId]

  let actual: string | null = jefeDe.get(hojaId) ?? null
  while (actual && !visitados.has(actual)) {
    visitados.add(actual)
    linea.push(actual)
    actual = jefeDe.get(actual) ?? null
  }

  return linea
}

export interface Antiguedad {
  anios: number
  meses: number
  dias: number
}

/**
 * Años, meses y días CUMPLIDOS entre el ingreso y la fecha de referencia.
 *
 * Se calcula sobre los componentes de la fecha ISO y no restando milisegundos: restar
 * milisegundos y dividir por 365 da resultados equivocados en años bisiestos, y "cumplió 6 años"
 * es una afirmación sobre el calendario, no sobre una cantidad de tiempo.
 *
 * El día ANTES del aniversario todavía no cuenta el año: quien ingresó el 21 de agosto de 2020
 * cumple 6 años el 21 de agosto de 2026, no el 20.
 */
/** Último día del mes (1-12) de ese año. */
function ultimoDiaDelMes(anio: number, mes: number): number {
  return new Date(Date.UTC(anio, mes, 0)).getUTCDate()
}

/**
 * Suma meses a una fecha, RECORTANDO el día al último del mes destino.
 *
 * El recorte es la decisión que hace bien la aritmética: 31 de enero más un mes es 28 o 29 de
 * febrero, no el 3 de marzo. Sin esto, un ingreso el día 31 produce antigüedades con días
 * negativos.
 */
function sumarMeses(anio: number, mes: number, dia: number, meses: number): [number, number, number] {
  const total = anio * 12 + (mes - 1) + meses
  const a = Math.floor(total / 12)
  const m = (total % 12) + 1
  return [a, m, Math.min(dia, ultimoDiaDelMes(a, m))]
}

/** Días de calendario entre dos fechas, en UTC para que no las corra un horario de verano. */
function diasEntre(a1: number, m1: number, d1: number, a2: number, m2: number, d2: number): number {
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86_400_000)
}

/**
 * Años, meses y días CUMPLIDOS entre el ingreso y la fecha de referencia.
 *
 * Se calcula avanzando meses de calendario y midiendo el resto en días, NO restando milisegundos
 * y dividiendo por 365: "cumplió 6 años" es una afirmación sobre el calendario, y la división da
 * resultados equivocados en años bisiestos.
 *
 * El día ANTES del aniversario todavía no cuenta el año: quien ingresó el 21 de agosto de 2020
 * cumple 6 años el 21 de agosto de 2026, no el 20.
 *
 * Convención para el 29 de febrero: su aniversario en un año no bisiesto es el 28 de febrero, por
 * el recorte de `sumarMeses`. Es la interpretación habitual y la más favorable al colaborador
 * —cumple un día antes—, pero es una convención y no una regla que este código pueda deducir.
 */
export function antiguedad(fechaIngreso: string | null | undefined, hoy: string): Antiguedad | null {
  if (!fechaIngreso) return null

  const [ai, mi, di] = fechaIngreso.split('-').map(Number)
  const [ah, mh, dh] = hoy.split('-').map(Number)
  if ([ai, mi, di, ah, mh, dh].some(v => !Number.isFinite(v))) return null

  // Fecha futura: cero, nunca negativo. Una antigüedad negativa no significa nada y en pantalla
  // se leería como un error del sistema en vez de como un dato mal capturado.
  if (Date.UTC(ah, mh - 1, dh) < Date.UTC(ai, mi - 1, di)) {
    return { anios: 0, meses: 0, dias: 0 }
  }

  // Meses de calendario transcurridos, retrocediendo uno si el día del mes todavía no llegó.
  let meses = (ah * 12 + mh) - (ai * 12 + mi)
  let [fa, fm, fd] = sumarMeses(ai, mi, di, meses)
  if (Date.UTC(fa, fm - 1, fd) > Date.UTC(ah, mh - 1, dh)) {
    meses--
    ;[fa, fm, fd] = sumarMeses(ai, mi, di, meses)
  }

  return {
    anios: Math.floor(meses / 12),
    meses: meses % 12,
    dias: diasEntre(fa, fm, fd, ah, mh, dh),
  }
}

/**
 * Días de vacaciones que corresponden por antigüedad.
 *
 * Escala del artículo 346 del Código del Trabajo de Honduras: 10 días hábiles al cumplir el
 * primer año, 12 al segundo, 15 al tercero, y 20 del cuarto en adelante.
 *
 * Es el puente al Incremento 2: el saldo de vacaciones se calcula desde acá. Cuando exista
 * `rrhh_parametros_legales`, esta escala se muda a la base con vigencia — hoy vive en código
 * porque todavía no hay dónde parametrizarla, y dejarla implícita sería peor.
 */
export function diasVacacionesPorAntiguedad(aniosCumplidos: number): number {
  if (aniosCumplidos < 1) return 0
  if (aniosCumplidos < 2) return 10
  if (aniosCumplidos < 3) return 12
  if (aniosCumplidos < 4) return 15
  return 20
}

/** Antigüedad en español, para la interfaz. */
export function textoAntiguedad(a: Antiguedad | null): string {
  if (!a) return 'Sin fecha de ingreso'

  const partes: string[] = []
  if (a.anios > 0) partes.push(`${a.anios} ${a.anios === 1 ? 'año' : 'años'}`)
  if (a.meses > 0) partes.push(`${a.meses} ${a.meses === 1 ? 'mes' : 'meses'}`)
  if (partes.length === 0) partes.push(`${a.dias} ${a.dias === 1 ? 'día' : 'días'}`)

  return partes.join(' y ')
}

// ── Agrupar por departamento ────────────────────────────────────────────────────

export interface GrupoOrganigrama<T> {
  /** `null` para el grupo de quienes no tienen departamento asignado. */
  departamentoId: string | null
  nombre: string
  personas: T[]
}

/**
 * El padrón agrupado por departamento.
 *
 * ── Por qué hace falta, teniendo el árbol ──
 * El árbol (`construirArbol`) es la vista correcta y no sirve todavía: las 44 personas del padrón
 * tienen `jefe_id` en NULL, así que todas son raíz y el árbol se dibuja como una lista plana. Eso
 * NO es un defecto del árbol —es el dato que falta— pero mientras falte, el organigrama no ayuda
 * a entender la empresa.
 *
 * El departamento sí está cargado. Agrupar por él da la otra lectura de la misma pregunta —quién
 * trabaja con quién— con los datos que hoy existen, y sigue sirviendo después: son dos cortes de
 * la organización, no uno provisional y uno definitivo.
 *
 * ── El grupo sin departamento va AL FINAL y se nombra ──
 * No se esconde ni se mezcla: es la tarea pendiente que la pantalla de catálogos ya reporta, y
 * verla acá es lo que hace evidente cuánto falta por asignar.
 */
export function agruparPorDepartamento<T extends { departamento_id: string | null }>(
  personas: readonly T[],
  nombreDe: ReadonlyMap<string, string>,
): GrupoOrganigrama<T>[] {
  const grupos = new Map<string | null, T[]>()
  for (const p of personas) {
    const clave = p.departamento_id
    const ya = grupos.get(clave)
    if (ya) ya.push(p)
    else grupos.set(clave, [p])
  }

  const conDepto: GrupoOrganigrama<T>[] = []
  let sinDepto: GrupoOrganigrama<T> | null = null

  for (const [departamentoId, gente] of grupos) {
    const grupo: GrupoOrganigrama<T> = {
      departamentoId,
      // Un id que el catálogo no conoce NO se colapsa con "sin departamento": son dos problemas
      // distintos —uno es un dato faltante y el otro un catálogo desincronizado— y mostrarlos
      // igual haría invisible al segundo.
      nombre: departamentoId === null
        ? 'Sin departamento'
        : nombreDe.get(departamentoId) ?? 'Departamento desconocido',
      personas: gente,
    }
    if (departamentoId === null) sinDepto = grupo
    else conDepto.push(grupo)
  }

  conDepto.sort((a, b) => a.nombre.localeCompare(b.nombre))
  return sinDepto ? [...conDepto, sinDepto] : conDepto
}
