import { diasDelRango } from '@/lib/rrhh/calendario'
import { mesesDelRango } from './periodos'
import type { Desglose } from './plantilla'
import type { Rango } from './tipos'

/**
 * Ausentismo: lo que la gente deja de trabajar sin haberlo planeado como descanso.
 *
 * Cuentan los permisos (con y sin sueldo), la incapacidad y la falta injustificada. NO cuentan las
 * vacaciones ni el home office: las primeras son descanso planeado y el segundo no es ausencia. Se
 * muestran aparte, como contexto. La lista es explícita: un tipo nuevo que alguien agregue a la base
 * no entra al ausentismo hasta que se decida aquí.
 */
export const TIPOS_AUSENTISMO = [
  'permiso_con_sueldo', 'permiso_sin_sueldo', 'incapacidad', 'falta_injustificada',
] as const

export interface AusenciaAnalitica {
  employee_id: string
  fecha: string
  tipo: string
  departamentoId: string | null
}

export interface IncapacidadAnalitica {
  employee_id: string
  tipo: string
  desde: string
  hasta: string
  estado: string
}

export function cuentaComoAusentismo(tipo: string): boolean {
  return (TIPOS_AUSENTISMO as readonly string[]).includes(tipo)
}

const enRango = (f: string, r: Rango) => f >= r.desde && f <= r.hasta

/**
 * Las filas que cuentan como ausentismo dentro del rango, una por persona y día. La tabla solo es
 * única por (persona, fecha, tipo): una persona puede tener, el mismo día, un permiso y una
 * incapacidad. Es UN día de ausencia, no dos; contar filas inflaría la tasa.
 */
function filasDeAusentismo(ausencias: readonly AusenciaAnalitica[], r: Rango): AusenciaAnalitica[] {
  const vistas = new Set<string>()
  return ausencias.filter(a => {
    if (!cuentaComoAusentismo(a.tipo) || !enRango(a.fecha, r)) return false
    const clave = `${a.employee_id}|${a.fecha}`
    if (vistas.has(clave)) return false
    vistas.add(clave)
    return true
  })
}

/** `rrhh_ausencias` guarda una fila por día (y solo en días hábiles): contar filas es contar días. */
export function diasDeAusentismo(ausencias: readonly AusenciaAnalitica[], r: Rango): number {
  return filasDeAusentismo(ausencias, r).length
}

/** Sin plantilla o sin días hábiles no hay base: `null`, nunca NaN ni infinito. */
export function tasaDeAusentismo(dias: number, plantillaPromedio: number, diasHabiles: number): number | null {
  const base = plantillaPromedio * diasHabiles
  return base > 0 ? dias / base : null
}

export function serieMensual(ausencias: readonly AusenciaAnalitica[], r: Rango): { mes: string; dias: number }[] {
  const porMes = new Map(mesesDelRango(r).map(m => [m, 0]))
  for (const a of filasDeAusentismo(ausencias, r)) {
    const mes = a.fecha.slice(0, 7)
    porMes.set(mes, (porMes.get(mes) ?? 0) + 1)
  }
  return [...porMes].map(([mes, dias]) => ({ mes, dias }))
}

/**
 * Días por tipo, contados por fila. Si una persona tiene dos tipos el mismo día, cada tipo muestra 1:
 * en ese caso raro la suma por tipo puede superar el total de `diasDeAusentismo`.
 */
export function desgloseAusenciasPorTipo(
  ausencias: readonly AusenciaAnalitica[], r: Rango,
): { tipo: string; dias: number; cuenta: boolean }[] {
  const porTipo = new Map<string, number>()
  for (const a of ausencias) {
    if (enRango(a.fecha, r)) porTipo.set(a.tipo, (porTipo.get(a.tipo) ?? 0) + 1)
  }
  return [...porTipo]
    .map(([tipo, dias]) => ({ tipo, dias, cuenta: cuentaComoAusentismo(tipo) }))
    .sort((x, y) => Number(y.cuenta) - Number(x.cuenta) || y.dias - x.dias)
}

export function ausentismoPorDepartamento(ausencias: readonly AusenciaAnalitica[], r: Rango): Desglose[] {
  const porDepto = new Map<string | null, number>()
  for (const a of filasDeAusentismo(ausencias, r)) {
    porDepto.set(a.departamentoId, (porDepto.get(a.departamentoId) ?? 0) + 1)
  }
  return [...porDepto].map(([clave, valor]) => ({ clave, valor })).sort((x, y) => y.valor - x.valor)
}

/**
 * Casos y días de incapacidad por tipo, solo la `registrada`. NO se lee ningún dato clínico: el tipo
 * (enfermedad, maternidad, riesgo profesional) es una categoría administrativa, no un diagnóstico.
 * Los días son corridos y solo los que caen dentro del rango.
 */
export function incapacidadesPorTipo(
  incapacidades: readonly IncapacidadAnalitica[], r: Rango,
): { tipo: string; casos: number; dias: number }[] {
  const porTipo = new Map<string, { casos: number; dias: number }>()
  for (const i of incapacidades) {
    if (i.estado !== 'registrada' || i.hasta < r.desde || i.desde > r.hasta) continue
    const solape = diasDelRango(i.desde > r.desde ? i.desde : r.desde, i.hasta < r.hasta ? i.hasta : r.hasta).length
    const previo = porTipo.get(i.tipo) ?? { casos: 0, dias: 0 }
    porTipo.set(i.tipo, { casos: previo.casos + 1, dias: previo.dias + solape })
  }
  return [...porTipo].map(([tipo, v]) => ({ tipo, ...v })).sort((x, y) => y.dias - x.dias)
}
