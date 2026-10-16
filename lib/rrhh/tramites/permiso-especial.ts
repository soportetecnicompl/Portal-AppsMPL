import { esHabil } from '../habiles'
import { diasHasta } from '../documentos'
import { MAX_ASUNTO, type DatosPermiso, type TipoPermisoEspecial, type UnidadPermiso } from './tipos'

/**
 * El permiso especial (spec §4 y §5). Los tipos y sus días los fija RRHH en `rrhh_politicas`
 * (`permiso_especial.<tipo>.dias`); sin valor, el tipo no se ofrece. El portal no supone números de
 * ley. Módulo PURO: fechas como texto ISO y aritmética en UTC, sin zona horaria.
 */

export interface PoliticaPermiso {
  clave: string
  valor: number | null
  unidad: string
  etiqueta: string
}

/** Ningún permiso especial pasa de 60 días: un valor mayor en la política es un error de captura. */
export const MAX_DIAS_PERMISO = 60
/** Hasta cuántos días adelante puede empezar un permiso que se pide hoy (un matrimonio se planea con meses). */
export const MAX_ANTICIPACION_PERMISO = 180
/**
 * Hasta cuántos días ATRÁS puede empezar: un duelo se avisa casi siempre después de que pasó. Decisión
 * de producto (Task 16, ronda 1), pendiente de confirmar con RRHH.
 */
export const MAX_RETROACTIVO_PERMISO = 30
/** La misma forma de clave que acepta `permisoSchema`. */
const CLAVE = /^permiso_especial\.([a-z0-9_]{1,60})\.dias$/
const MS_DIA = 86_400_000

/** ¿Existe ese día? Sin `Date`: 2026-02-31 y 2026-13-01 no existen. */
export function esFechaReal(f: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(f)
  if (!m) return false
  const a = Number(m[1])
  const mes = Number(m[2])
  const d = Number(m[3])
  if (mes < 1 || mes > 12 || d < 1) return false
  const bisiesto = (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0
  return d <= [31, bisiesto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mes - 1]!
}

const sumarDias = (fecha: string, n: number): string =>
  new Date(Date.parse(`${fecha}T00:00:00Z`) + n * MS_DIA).toISOString().slice(0, 10)

const diasValidos = (dias: number): boolean => Number.isInteger(dias) && dias >= 1 && dias <= MAX_DIAS_PERMISO

/**
 * Los permisos que se ofrecen: solo las políticas `permiso_especial.<clave>.dias` con un entero de 1 a
 * `MAX_DIAS_PERMISO` y una unidad de días. Sin valor (null), con otra unidad o con un número raro, el
 * tipo no se ofrece: no se adivina.
 */
export function tiposPermisoEspecial(politicas: readonly PoliticaPermiso[]): TipoPermisoEspecial[] {
  const tipos: TipoPermisoEspecial[] = []
  for (const p of politicas) {
    const m = CLAVE.exec(p.clave)
    if (!m || p.valor === null) continue
    const dias = Number(p.valor)
    if (!diasValidos(dias)) continue
    if (p.unidad !== 'dias_habiles' && p.unidad !== 'dias_calendario') continue
    tipos.push({ clave: m[1]!, etiqueta: (p.etiqueta ?? '').trim() || m[1]!, dias, unidad: p.unidad })
  }
  return tipos.sort((x, y) => x.etiqueta.localeCompare(y.etiqueta, 'es'))
}

/**
 * Las fechas del permiso. En días hábiles: N días hábiles desde `desde` (si `desde` no es hábil,
 * empieza el siguiente). En días calendario: N días seguidos, y las ausencias son solo los hábiles del
 * tramo, igual que una solicitud (la planilla no descuenta un domingo). null si la fecha no existe o los
 * días no son válidos.
 */
export function rangoDelPermiso(
  desde: string, dias: number, unidad: UnidadPermiso, feriados: ReadonlySet<string>,
): { hasta: string; fechas: string[] } | null {
  if (!esFechaReal(desde) || !diasValidos(dias)) return null
  if (unidad === 'dias_calendario') {
    const fechas: string[] = []
    for (let i = 0; i < dias; i++) {
      const f = sumarDias(desde, i)
      if (esHabil(f, feriados)) fechas.push(f)
    }
    return { hasta: sumarDias(desde, dias - 1), fechas }
  }
  const fechas: string[] = []
  // El tope de vueltas: con un calendario absurdo (todo feriado) no se cuelga.
  for (let i = 0; fechas.length < dias && i < 366; i++) {
    const f = sumarDias(desde, i)
    if (esHabil(f, feriados)) fechas.push(f)
  }
  if (fechas.length < dias) return null
  return { hasta: fechas[fechas.length - 1]!, fechas }
}

/**
 * Por qué no vale ese inicio para un permiso que se PIDE hoy (`hoy` = la fecha de Honduras), o null.
 * Desde `MAX_RETROACTIVO_PERMISO` días atrás hasta `MAX_ANTICIPACION_PERMISO` días adelante.
 */
export function motivoInicioInvalido(desde: string, hoy: string): string | null {
  const distancia = diasHasta(desde, hoy)
  if (distancia < -MAX_RETROACTIVO_PERMISO) {
    return `El permiso no puede empezar más de ${MAX_RETROACTIVO_PERMISO} días antes de hoy`
  }
  if (distancia > MAX_ANTICIPACION_PERMISO) {
    return `El permiso se puede pedir con hasta ${MAX_ANTICIPACION_PERMISO} días de anticipación`
  }
  return null
}

/** Los datos que se guardan en el trámite: del tipo de la política y del rango que calculó el servidor. */
export function datosDelPermiso(
  tipo: TipoPermisoEspecial, desde: string, rango: { hasta: string },
): DatosPermiso {
  return { permiso: tipo.clave, etiqueta: tipo.etiqueta, desde, hasta: rango.hasta, dias: tipo.dias, unidad: tipo.unidad }
}

/** "Permiso especial: Duelo"; si la etiqueta ya dice "Permiso…", tal cual. Acotado al CHECK del asunto. */
export function asuntoDelPermiso(tipo: Pick<TipoPermisoEspecial, 'etiqueta'>): string {
  const asunto = /^permiso\b/i.test(tipo.etiqueta) ? tipo.etiqueta : `Permiso especial: ${tipo.etiqueta}`
  return asunto.slice(0, MAX_ASUNTO).trim()
}
