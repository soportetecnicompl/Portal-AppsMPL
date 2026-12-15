import { portalesRaiz, portalesDeSeguros, GRUPO_SEGUROS, type Portal } from '@/lib/portales'

/**
 * Qué módulos se pueden habilitar o deshabilitar y cómo se interpreta lo guardado.
 *
 * Módulo PURO (sin IO), el molde de `lectura.ts`: `modulos-server.ts` lee y escribe la tabla y la
 * decisión vive acá, donde sí tiene pruebas.
 *
 * ── Qué se puede apagar ──
 * Todos los módulos de `lib/portales.ts`, también los que todavía no están construidos (Nómina,
 * Inventario: `url === '#'`), más la tarjeta del grupo Seguros. Administración NO está en esa lista y
 * no tiene interruptor: si pudiera apagarse a sí misma, nadie podría volver a encenderla.
 *
 * ── Seguros ──
 * Apagar Seguros apaga sus tres módulos (Reclamos, Pólizas y Órdenes de Trabajo) y su tarjeta, sin
 * tocar la fila de cada uno: al volver a encenderlo, cada uno queda como estaba.
 */
export function modulosConmutables(): Portal[] {
  return [...portalesRaiz(), GRUPO_SEGUROS, ...portalesDeSeguros()]
}

/** ¿Es un módulo que todavía no existe? Apagado, ni siquiera se pinta en la pantalla principal. */
export function estaSinConstruir(p: Portal): boolean {
  return p.url === '#'
}

/**
 * ¿Se esconde esta tarjeta de la pantalla principal? Solo los módulos sin construir y apagados: uno
 * construido y apagado se ve con su insignia "Deshabilitado", para que se entienda por qué no abre.
 */
export function ocultarTarjeta(p: Portal, deshabilitados: ReadonlySet<string>): boolean {
  return estaSinConstruir(p) && deshabilitados.has(p.id)
}

/** ¿Este id se puede conmutar? Lo usa la acción: un id inventado no escribe nada. */
export function esModuloConmutable(id: string): boolean {
  return modulosConmutables().some(p => p.id === id)
}

export interface FilaModulo {
  portal_id: string
  habilitado: boolean
  actualizado_por?: string | null
  actualizado_el?: string | null
}

/**
 * Los ids deshabilitados. Solo cuenta `habilitado === false` de forma explícita: una fila rara
 * (null, sin el campo) no apaga nada, igual que un módulo sin fila.
 *
 * Si Seguros está apagado, sus tres módulos cuentan como apagados: así cada puerta, que solo
 * pregunta por su propio id, queda cerrada sin saber nada del grupo.
 */
export function idsDeshabilitados(filas: readonly FilaModulo[]): Set<string> {
  const ids = new Set(filas.filter(f => f.habilitado === false).map(f => f.portal_id))
  if (ids.has(GRUPO_SEGUROS.id)) for (const p of portalesDeSeguros()) ids.add(p.id)
  return ids
}

/** El texto de aviso cuando alguien llega a un módulo deshabilitado. Una sola redacción. */
export function avisoDeModuloDeshabilitado(nombre: string): string {
  return `${nombre} está deshabilitado por ahora. Si lo necesita, consulte con el administrador.`
}
