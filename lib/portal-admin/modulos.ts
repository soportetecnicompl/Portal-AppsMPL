import { portales, type Portal } from '@/lib/portales'

/**
 * Qué módulos se pueden habilitar o deshabilitar y cómo se interpreta lo guardado.
 *
 * Módulo PURO (sin IO), el molde de `lectura.ts`: `modulos-server.ts` lee y escribe la tabla y la
 * decisión vive acá, donde sí tiene pruebas.
 *
 * ── Qué se puede apagar ──
 * Los módulos de `lib/portales.ts` que están construidos (`url !== '#'`). Administración NO está en
 * esa lista y no tiene interruptor: si pudiera apagarse a sí misma, nadie podría volver a
 * encenderla. Los módulos sin construir ya se ven apagados ("Próximamente").
 */
export function modulosConmutables(): Portal[] {
  return portales.filter(p => p.url !== '#')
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
 */
export function idsDeshabilitados(filas: readonly FilaModulo[]): Set<string> {
  return new Set(filas.filter(f => f.habilitado === false).map(f => f.portal_id))
}

/** El texto de aviso cuando alguien llega a un módulo deshabilitado. Una sola redacción. */
export function avisoDeModuloDeshabilitado(nombre: string): string {
  return `${nombre} está deshabilitado por ahora. Si lo necesita, consulte con el administrador.`
}
