// El Ámbito: de qué EMPRESAS son las filas que se devuelven.
//
// Módulo PURO a propósito, mismo molde que lib/rrhh/alcance.ts. lib/empresas/guard.ts hace el IO
// (cookie + Supabase) y no se puede testear en este repo; todo lo que DECIDE el ámbito vive acá y
// por eso sí tiene tests.
//
// La relación con el Alcance de RRHH, que conviene tener clara porque son dos filtros encadenados:
//   el ÁMBITO recorta de qué EMPRESAS son las filas,
//   el ALCANCE recorta de qué PERSONAS.
// Una jefatura de AISA ve `su equipo ∩ AISA`.

// ── La marca ────────────────────────────────────────────────────────────────────
// Campo fantasma que solo este módulo puede producir. Sin él el tipo sería estructural y
// cualquiera podría escribir `getColaboradores({ tipo: 'varias', empresaIds: [...] })` a mano: la
// firma obligatoria seguiría compilando y el ámbito dejaría de proteger nada. No existe en runtime.
declare const MARCA_AMBITO: unique symbol
interface Marca {
  readonly [MARCA_AMBITO]: 'lib/empresas/ambito'
}

/**
 * Los dos ámbitos posibles.
 *
 * `varias` es una LISTA EXPLÍCITA, nunca "sin filtro". Es la decisión más importante del módulo:
 * si el consolidado fuera la ausencia de filtro, cualquier bug que perdiera el ámbito por el
 * camino mostraría todo a todos. Así, el consolidado de quien tiene dos empresas filtra a esas
 * dos aunque existan cinco.
 */
export type Ambito =
  | ({ tipo: 'una'; empresaId: string } & Marca)
  | ({ tipo: 'varias'; empresaIds: string[] } & Marca)

export type TipoAmbito = Ambito['tipo']

const marcar = <T extends { tipo: TipoAmbito }>(a: T): T & Marca => a as T & Marca

/** El valor de cookie que pide el consolidado. No es un uuid, así que no colisiona con ninguno. */
export const VALOR_CONSOLIDADO = 'todas'

/** Una empresa candidata a ser la activa. Lo mínimo que `elegirAmbito` necesita. */
export type EmpresaElegible = { id: string; nombre: string }

// ── Constructoras ───────────────────────────────────────────────────────────────

export function ambitoUna(empresaId: string): Ambito {
  const id = empresaId.trim()
  if (!id) throw new Error('Ámbito sin empresa_id')
  return marcar({ tipo: 'una' as const, empresaId: id })
}

/**
 * El consolidado de un conjunto de empresas.
 *
 * Lanza si la lista viene vacía, por la misma razón que `alcanceEquipo`: un `in('empresa_id', [])`
 * devuelve cero filas en el mejor caso y se malinterpreta como "sin filtro" en el peor. Y una
 * lista vacía solo puede significar un usuario sin empresas asignadas, que según el diseño no
 * entra al módulo — eso es un error de configuración, no un ámbito.
 *
 * Con UNA sola empresa colapsa a `ambitoUna`. No es un atajo: quien tiene el consolidado habilitado
 * pero acceso a una sola empresa no está viendo un consolidado de nada, así que tampoco debería
 * caer en la prohibición de escribir.
 */
export function ambitoVarias(empresaIds: readonly string[]): Ambito {
  const ids = [...new Set(empresaIds.map(i => i.trim()).filter(Boolean))]
  if (ids.length === 0) {
    throw new Error('Ámbito consolidado vacío: un usuario sin empresas no entra al módulo')
  }
  if (ids.length === 1) return ambitoUna(ids[0])
  return marcar({ tipo: 'varias' as const, empresaIds: ids })
}

// ── Preguntas sobre el ámbito ───────────────────────────────────────────────────

export function esConsolidado(ambito: Ambito): boolean {
  return ambito.tipo === 'varias'
}

/**
 * En qué empresa se escribe. LANZA en consolidado.
 *
 * El diseño dice que en consolidado no se crea nada: el sistema tendría que adivinar la empresa y
 * va a adivinar mal. Los botones desactivados en la interfaz son cortesía; esta función es la
 * barrera, y por eso la llama el cliente con ámbito antes de todo `insert`.
 */
export function empresaParaEscribir(ambito: Ambito): string {
  if (ambito.tipo === 'varias') {
    throw new Error(
      'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar',
    )
  }
  return ambito.empresaId
}

/**
 * Lo mismo que `empresaParaEscribir`, pero devuelve el motivo en vez de lanzar: `null` si se puede
 * escribir, el mensaje si no.
 *
 * Existe para las server actions. Una acción que lanza llega a la pantalla como una explosión
 * genérica, no como el cartel que dice qué hacer; con esto devuelven el `{ ok: false, error }` de
 * siempre. Es la MISMA decisión que `empresaParaEscribir` —se apoya en ella, no la reimplementa—,
 * así que «en consolidado no se escribe» sigue teniendo un solo lugar donde se decide.
 *
 * Toda acción que escribe en una tabla con empresa la llama ANTES de leer o calcular nada, también
 * las que modifican una fila ya existente (aprobar, editar): la franja del consolidado dice «solo
 * lectura», y el módulo no puede contradecirla.
 */
export function motivoSinEmpresaActiva(ambito: Ambito): string | null {
  try {
    empresaParaEscribir(ambito)
    return null
  } catch (e) {
    return e instanceof Error ? e.message : 'Elegí una empresa antes de crear o modificar'
  }
}

/** ¿El ámbito alcanza a esta empresa? Para validar en memoria lo que ya se leyó. */
export function alcanzaAEmpresa(ambito: Ambito, empresaId: string): boolean {
  return ambito.tipo === 'una'
    ? ambito.empresaId === empresaId
    : ambito.empresaIds.includes(empresaId)
}

// ── Aplicar el ámbito a una consulta ────────────────────────────────────────────

/**
 * Lo mínimo que necesitamos de un builder de PostgREST. Estructural y no importado de
 * supabase-js para que este módulo siga siendo puro y testeable con un doble de prueba.
 */
export interface FiltrablePorEmpresa<Q> {
  eq(columna: string, valor: string): Q
  in(columna: string, valores: string[]): Q
}

/**
 * Traduce el ámbito a filtros. Es el ÚNICO lugar del módulo donde se decide de qué empresas son
 * las filas, así que es el único lugar que hay que auditar.
 */
export function aplicarAmbito<Q extends FiltrablePorEmpresa<Q>>(
  consulta: Q,
  ambito: Ambito,
  columna = 'empresa_id',
): Q {
  return ambito.tipo === 'una'
    ? consulta.eq(columna, ambito.empresaId)
    : consulta.in(columna, ambito.empresaIds)
}

// ── La elección de la empresa activa ────────────────────────────────────────────

/**
 * Qué ámbito le corresponde a este usuario, dado lo que puede ver y lo que pidió la cookie.
 *
 * Es la parte PURA de §3.5 del diseño: el guard hace el IO (leer los accesos y la cookie) y llama
 * a esto. La cookie NO es de fiar —la escribe el navegador y puede traer cualquier cosa—, así que
 * solo se acepta si apunta a una empresa que el usuario realmente tiene.
 *
 * El orden del fallback importa y está testeado:
 *   1. Una sola empresa → esa.
 *   2. Consolidado habilitado → el consolidado de SUS empresas.
 *   3. Si no → la primera DE SUS empresas por nombre.
 *
 * El paso 3 dice "de sus empresas" y no "la principal" a propósito: la principal puede no estar en
 * su conjunto, y caer ahí sería mostrarle datos de una empresa a la que no tiene acceso.
 */
export function elegirAmbito(params: {
  permitidas: readonly EmpresaElegible[]
  cookie: string | undefined
  puedeVerConsolidado: boolean
}): Ambito {
  const { permitidas, cookie, puedeVerConsolidado } = params
  if (permitidas.length === 0) {
    throw new Error('El usuario no tiene empresas asignadas: sin empresas no entra al módulo')
  }

  const ids = permitidas.map(e => e.id)

  // La cookie, solo si es creíble.
  if (cookie === VALOR_CONSOLIDADO && puedeVerConsolidado) return ambitoVarias(ids)
  if (cookie && ids.includes(cookie)) return ambitoUna(cookie)

  // El fallback.
  if (permitidas.length === 1) return ambitoUna(ids[0])
  if (puedeVerConsolidado) return ambitoVarias(ids)

  const primera = [...permitidas].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))[0]
  return ambitoUna(primera.id)
}

// ── Descripción para la franja ──────────────────────────────────────────────────

/**
 * El ámbito en palabras, para la franja de contexto y la bitácora.
 *
 * Recibe los nombres en un Map en vez de ir a buscarlos: así sigue siendo puro. Si falta un
 * nombre devuelve "Empresa desconocida" en vez de un uuid crudo o de lanzar — la franja es
 * decorativa y no debe tumbar una página por un dato de catálogo faltante.
 */
export function describirAmbito(ambito: Ambito, nombres: ReadonlyMap<string, string>): string {
  if (ambito.tipo === 'varias') return `Todas las empresas (${ambito.empresaIds.length})`
  return nombres.get(ambito.empresaId) ?? 'Empresa desconocida'
}

/**
 * Los nombres por id, que es lo único que `describirAmbito` necesita y no va a buscar.
 *
 * Vive acá y no en lib/empresas/queries.ts —donde nació— por dos motivos. El primero es que es
 * PURA: no toca la base, transforma una lista que ya está leída, y queries.ts empieza con
 * `import 'server-only'`. El segundo es el que la dejaba sin usar: el único consumidor real es el
 * selector de empresa, que es un componente de CLIENTE, y `server-only` está pensado para tronar
 * el build si un bundle de cliente lo incluye. Desde acá sí se puede importar.
 *
 * Toma `EmpresaElegible` y no `Empresa` para que este módulo siga sin depender de `./types`: una
 * `Empresa` entra igual, es estructuralmente compatible.
 */
export function nombresDeEmpresa(empresas: readonly EmpresaElegible[]): Map<string, string> {
  return new Map(empresas.map(e => [e.id, e.nombre]))
}
