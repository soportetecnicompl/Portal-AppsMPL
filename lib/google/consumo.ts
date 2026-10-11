import type { SkuAsignado } from './licencias'

// Sin 'use server' a propósito: exportar algo de un módulo con esa directiva lo vuelve una Server
// Action pública, invocable por POST. Todo lo de acá es lógica pura y la usan la página, la ruta y
// la vista.

/** Un SKU de Google tal como se ofrece en un selector. */
export interface SkuConocido {
  skuId: string
  skuName: string
}

/**
 * Cuántas asignaciones tiene cada SKU en UN tenant: empresa → (SKU → cantidad).
 *
 * Es un objeto plano y no un `Map` porque viaja de la página (servidor) a la vista (cliente), y un
 * `Map` no se serializa. Va por empresa y no global porque el mismo SKU puede existir en dos
 * tenants: sumarlos le mostraría a una empresa el consumo de la otra.
 */
export type ConsumoPorEmpresa = Record<string, Record<string, number>>

/**
 * Cuántas asignaciones tiene cada SKU, contadas de lo que Google reporta.
 *
 * Puro: recibe el mapa y devuelve el conteo. Todo lo que decide el módulo de Licencias sobre
 * consumo sale de acá, así que se prueba sin red. Las asignaciones sin `skuId` (`null`: es lo que
 * guarda `asignacionesDeTenant` cuando Google no manda el id) no se pueden atribuir a ninguna
 * licencia, así que no cuentan.
 */
export function contarPorSku(asignaciones: Map<string, SkuAsignado>): Map<string, number> {
  const cuenta = new Map<string, number>()
  for (const { skuId } of asignaciones.values()) {
    if (!skuId) continue
    cuenta.set(skuId, (cuenta.get(skuId) ?? 0) + 1)
  }
  return cuenta
}

/**
 * Los SKU que se ofrecen para asignar: la UNIÓN de lo que Google reporta y de lo que el operador
 * declaró en el módulo de Licencias.
 *
 * Con sólo la primera fuente, un SKU que nadie tiene todavía no aparece: la empresa compra diez
 * puestos de un plan nuevo y el selector sale vacío, justo cuando hay que asignarlos. La segunda
 * fuente (los `google_sku_id` de las licencias del portal) cubre ese hueco.
 *
 * Deduplica por `skuId`. Para el nombre manda el de Google; si Google no lo trae (`''`), cae al que
 * escribió el operador, que es el que va a reconocer en pantalla. Lo que no tiene id se descarta
 * venga de donde venga: una opción de menú sin valor no se puede asignar.
 */
export function unirSkus(
  deGoogle: { skuId: string | null; skuName: string }[],
  delPortal: { skuId: string | null; skuName: string }[],
): SkuConocido[] {
  const porId = new Map<string, SkuConocido>()
  // Google primero: el que llega antes fija el nombre, y el siguiente sólo lo completa si venía vacío.
  for (const { skuId, skuName } of [...deGoogle, ...delPortal]) {
    if (!skuId) continue
    const actual = porId.get(skuId)
    if (!actual) porId.set(skuId, { skuId, skuName })
    else if (!actual.skuName && skuName) actual.skuName = skuName
  }
  return [...porId.values()]
}

/**
 * El consumo que se le muestra a una licencia, o `null` si no hay nada que mostrar.
 *
 * `null` y no `0`, a propósito: "0 de 10 asignadas" se leería como "nadie la usa", y lo que pasa
 * en estos casos es otra cosa — no tenemos el dato:
 * - la licencia no tiene SKU (Adobe, Microsoft): no es de Google;
 * - el SKU no aparece en el conteo: Google no lo reporta porque nadie lo tiene todavía;
 * - la empresa no figura: no tiene Workspace conectado, o Google no contestó.
 */
export function consumoDeLicencia(
  consumo: ConsumoPorEmpresa,
  licencia: { empresa_id: string; google_sku_id: string | null },
): number | null {
  const { empresa_id: empresa, google_sku_id: sku } = licencia
  if (!sku) return null
  // `Object.hasOwn` y no `consumo[empresa]?.[sku]`: el SKU es texto libre (el formulario deja
  // escribir cualquiera) y un objeto plano hereda `constructor`, `toString`, `__proto__`… Un SKU
  // llamado `constructor` devolvía la función `Object`, y la vista la pintaba como si fuera un número.
  if (!Object.hasOwn(consumo, empresa)) return null
  const deLaEmpresa = consumo[empresa]
  return Object.hasOwn(deLaEmpresa, sku) ? deLaEmpresa[sku] : null
}

/** Lo mínimo de una licencia que hace falta para decidir su uso. */
export type LicenciaConUso = {
  empresa_id: string
  google_sku_id: string | null
  assigned_count?: number
}

/**
 * De dónde sale la cifra de uso de una licencia:
 * - `google`: conteo de Google (hay `google_sku_id` y dato).
 * - `portal-sin-google`: hay `google_sku_id` pero no dato de Google; se cae al registro del portal.
 * - `portal`: no es una licencia de Google (Adobe y compañía); el registro del portal es la única fuente.
 */
export type FuenteDeUso = 'google' | 'portal-sin-google' | 'portal'

/** Cómo se dice la fuente en pantalla. `portal` no se etiqueta: no hay otra con la que confundirla. */
export const ETIQUETA_FUENTE: Record<FuenteDeUso, string | null> = {
  google: 'Asignadas en Google',
  'portal-sin-google': 'Registro del portal (sin dato de Google)',
  portal: null,
}

/** Cómo se dice la fuente en el CSV: siempre, porque ahí no hay contexto alrededor. */
export const FUENTE_CSV: Record<FuenteDeUso, string> = {
  google: 'Google',
  'portal-sin-google': 'Portal (sin dato de Google)',
  portal: 'Portal',
}

/**
 * Cuántas unidades están en uso, y de quién sale la cifra. UN número por licencia, con su fuente.
 *
 * Con `google_sku_id` y dato de Google, manda Google: el conteo REEMPLAZA al del portal (que es lo
 * que una persona fue anotando a mano en `license_assignments`) y la pantalla lo etiqueta como
 * tal. Dos cifras distintas en el mismo renglón sin decir cuál manda empujaban a decisiones de
 * compra sobre la equivocada: 0 en el registro interno y 10 en Google se leía como "sobran 10".
 *
 * Sin `google_sku_id` (Adobe y compañía) no hay otra fuente: queda el registro del portal.
 * Con `google_sku_id` pero sin dato de Google (la API falló, nadie tiene ese SKU, el rol no ve
 * Google) también se devuelve el del portal para pintar la barra, pero la fuente lo dice
 * (`portal-sin-google`) y `ahorroPorAnio` se niega a calcular encima de él.
 *
 * La misma función alimenta la pantalla (Licencias, Renovaciones, Usuarios y el asistente de alta) y el CSV: no puede haber una segunda
 * versión de la verdad entre lo que se ve y lo que se exporta.
 */
export function usoDeLicencia(l: LicenciaConUso, consumo: ConsumoPorEmpresa): { usadas: number; fuente: FuenteDeUso } {
  const deGoogle = consumoDeLicencia(consumo, l)
  if (deGoogle !== null) return { usadas: deGoogle, fuente: 'google' }
  return { usadas: l.assigned_count ?? 0, fuente: l.google_sku_id ? 'portal-sin-google' : 'portal' }
}

/**
 * Cómo se dice la fuente dentro de una frase corta ("6 disponibles según Google", "3 asignados
 * según el registro del portal, sin dato de Google"), para los lugares donde la cifra va en una
 * línea o en una opción de menú y no hay renglón aparte para la etiqueta. `portal` no se etiqueta,
 * por lo mismo que en `ETIQUETA_FUENTE`: no hay otra fuente con la que confundirla.
 */
export const FUENTE_EN_LINEA: Record<FuenteDeUso, string | null> = {
  google: 'según Google',
  'portal-sin-google': 'según el registro del portal, sin dato de Google',
  portal: null,
}

/**
 * La fuente que LIMITA los puestos de una licencia. Son las de `FuenteDeUso` más una: `portal-limita`,
 * cuando hay dato de Google pero el registro del portal tiene menos lugar (y el servidor cuenta el
 * cupo contra el registro del portal, no contra Google).
 */
export type FuenteDePuestos = FuenteDeUso | 'portal-limita'

/** Como `FUENTE_EN_LINEA`, para la fuente que limita los puestos. */
export const FUENTE_DE_PUESTOS_EN_LINEA: Record<FuenteDePuestos, string | null> = {
  ...FUENTE_EN_LINEA,
  'portal-limita': 'según el registro del portal, que es el que valida el cupo',
}

/** Los puestos de una licencia: cuántos quedan y quién los limita. */
export interface Puestos {
  /** Las unidades en uso según `usoDeLicencia` (la fuente de uso, no la limitante). */
  usadas: number
  /** Nunca negativo: más asignadas que compradas se lee "0 disponibles", no "-2". */
  disponibles: number
  /** `true` cuando no queda ningún puesto. Es lo que apaga la opción en los selectores. */
  llena: boolean
  /** La fuente que decide `disponibles`: la que tiene MENOS lugar. */
  fuente: FuenteDePuestos
}

/**
 * Cuántos puestos quedan en una licencia, para las pantallas donde "disponibles" decide si se puede
 * ELEGIRLA (Usuarios: «Asignar licencia»; asistente de alta).
 *
 * Parte de `usoDeLicencia`, no es una segunda versión de la regla. Se ofrece sólo si las DOS
 * fuentes tienen lugar, porque hay dos que pueden rechazar la asignación:
 * - Google (si hay dato): si dice llena, la rechazaría aunque el padrón diga que sobran.
 * - El registro del portal: `assignLicense` y el trigger `license_assignments_cupo` cuentan contra
 *   `license_assignments`, así que si el padrón dice llena se rechaza aunque Google diga que sobran.
 * Ofrecer algo que cualquiera de las dos va a rechazar es prometer algo falso. Lo que se muestra es
 * lo de la fuente con MENOS lugar (empate: Google) y se etiqueta con ésa.
 *
 * Sin dato de Google (no contestó, no hay tenant, el rol no ve Google) el único conteo es el del
 * padrón y la fuente lo dice: la ausencia de Google nunca cambia por sí sola lo que se podía hacer.
 */
export function puestosDeLicencia(
  l: LicenciaConUso & { total_units: number },
  consumo: ConsumoPorEmpresa,
): Puestos {
  const { usadas, fuente } = usoDeLicencia(l, consumo)
  const disponibles = Math.max(0, l.total_units - usadas)
  if (fuente !== 'google') return { usadas, disponibles, llena: disponibles === 0, fuente }

  const disponiblesPortal = Math.max(0, l.total_units - (l.assigned_count ?? 0))
  if (disponiblesPortal < disponibles) {
    return { usadas, disponibles: disponiblesPortal, llena: disponiblesPortal === 0, fuente: 'portal-limita' }
  }
  return { usadas, disponibles, llena: disponibles === 0, fuente }
}
