import { validarRango } from './periodos'
import type { Rango } from './tipos'

export const PESTANAS = ['plantilla', 'ausentismo', 'vacaciones', 'contratos'] as const
export type Pestana = (typeof PESTANAS)[number]

type Params = Record<string, string | string[] | undefined>

const primero = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

/** Lee la URL y la corrige: una URL editada a mano no puede tumbar la pantalla. */
export function leerParametros(
  sp: Params, hoy: string,
): { rango: Rango; comparar: boolean; pestana: Pestana; aviso: string | null } {
  const validado = validarRango({ desde: primero(sp.desde), hasta: primero(sp.hasta) }, hoy)
  const pestana = PESTANAS.find(p => p === primero(sp.pestana)) ?? 'plantilla'
  return {
    rango: validado.rango,
    comparar: primero(sp.comparar) !== '0',
    pestana,
    aviso: validado.corregido ? (validado.motivo ?? null) : null,
  }
}

export function construirQuery(p: { desde: string; hasta: string; comparar: boolean; pestana: Pestana }): string {
  return `desde=${p.desde}&hasta=${p.hasta}&comparar=${p.comparar ? '1' : '0'}&pestana=${p.pestana}`
}
