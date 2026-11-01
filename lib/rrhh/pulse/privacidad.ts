import { UMBRAL_PULSE } from './tipos'

/**
 * Las dos reglas que deciden si un grupo del Pulse se puede mostrar (spec §4.1 y §4.2).
 *
 * Módulo PURO. Los agregados (agregados.ts) y el servidor (resultados-server.ts) preguntan acá y no
 * deciden por su cuenta: si hubiera dos lugares que deciden qué se ve, podrían discrepar.
 */

/** Un corte de un nivel (un departamento, una sede) y cuántas personas respondieron en él. */
export interface CorteContado {
  clave: string
  n: number
}

/** ¿Este grupo es lo bastante grande para mostrarse? */
export function alcanzaUmbral(n: number, umbral: number = UMBRAL_PULSE): boolean {
  return n >= umbral
}

/**
 * Qué cortes de UN nivel se pueden mostrar, sabiendo que el total del nivel se muestra.
 *
 * El umbral solo no alcanza: si el total es 21 y se ven A = 10 y B = 8, el oculto C = 3 se despeja
 * restando. Por eso, mientras quede oculto UN solo corte, o los ocultos sumen menos que el umbral,
 * se oculta también el siguiente más chico (pierde menos información que ocultar uno grande). A
 * igual tamaño se desempata por clave, para que el resultado no dependa del orden de entrada.
 */
export function clavesVisibles(
  cortes: readonly CorteContado[],
  umbral: number = UMBRAL_PULSE,
): Set<string> {
  const ocultos = new Set(cortes.filter(c => !alcanzaUmbral(c.n, umbral)).map(c => c.clave))
  const candidatos = cortes
    .filter(c => !ocultos.has(c.clave))
    .sort((a, b) => a.n - b.n || a.clave.localeCompare(b.clave))
  const sumaOculta = () => cortes.reduce((s, c) => (ocultos.has(c.clave) ? s + c.n : s), 0)

  while (ocultos.size > 0 && (ocultos.size === 1 || sumaOculta() < umbral) && candidatos.length > 0) {
    ocultos.add(candidatos.shift()!.clave)
  }

  return new Set(cortes.filter(c => !ocultos.has(c.clave)).map(c => c.clave))
}
