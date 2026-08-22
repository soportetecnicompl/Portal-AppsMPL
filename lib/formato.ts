// Formateo de montos, números y fechas para toda la interfaz. Antes cada vista
// lo hacía a mano con `toFixed` + una regex de miles, y el símbolo `$` estaba
// repartido en más de quince sitios.

/**
 * Zona horaria de la operación. Honduras no tiene horario de verano.
 *
 * Es la fuente única: las funciones de Vercel corren en UTC, así que cualquier
 * fecha derivada de la zona del proceso se corre un día entre las 18:00 y la
 * medianoche. Nunca usar `toLocaleDateString` sin `timeZone` explícito.
 */
export const ZONA = 'America/Tegucigalpa'

// ── Montos y números ─────────────────────────────────────────
// La moneda es USD: es lo que el portal muestra hoy. Guardar la moneda por
// licencia es una mejora aparte (ver el spec, "Fuera de alcance").
//
// El locale es `en-US` a propósito: los montos del portal se escriben con coma
// de miles y punto decimal ($1,234.56), que es lo que ya mostraban todas las
// vistas. `es-HN` invertiría los separadores y cambiaría el símbolo.

const CONFIG_BASE = { style: 'currency', currency: 'USD' } as const

export function moneda(n: number, opciones: { decimales?: number } = {}): string {
  const valor = Number.isFinite(n) ? n : 0
  const decimales = opciones.decimales ?? 0
  return new Intl.NumberFormat('en-US', {
    ...CONFIG_BASE,
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  }).format(valor)
}

export function numero(n: number): string {
  const valor = Number.isFinite(n) ? n : 0
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(valor)
}

export function porcentaje(n: number): string {
  const valor = Number.isFinite(n) ? n : 0
  return `${Math.round(valor)}%`
}

// ── Fechas mostradas ─────────────────────────────────────────

const FMT_FECHA_HORA = new Intl.DateTimeFormat('es-HN', {
  timeZone: ZONA, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
})
const FMT_FECHA_CORTA = new Intl.DateTimeFormat('es-HN', {
  timeZone: ZONA, day: '2-digit', month: 'short', year: 'numeric',
})
const FMT_HORA = new Intl.DateTimeFormat('es-HN', {
  timeZone: ZONA, hour: '2-digit', minute: '2-digit',
})
const FMT_DIA_COMPLETO = new Intl.DateTimeFormat('es-HN', {
  timeZone: ZONA, weekday: 'long', day: '2-digit', month: 'long', year: 'numeric',
})

/** Una fecha vacía o inválida se muestra como raya, no como "Invalid Date". */
function conFormato(iso: string | null | undefined, fmt: Intl.DateTimeFormat): string {
  if (!iso) return '—'
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return '—'
  return fmt.format(new Date(ms))
}

/** "21 de ago de 2026, 07:30 p. m." */
export function fechaHora(iso: string | null | undefined): string {
  return conFormato(iso, FMT_FECHA_HORA)
}

/** "21 de ago de 2026" */
export function fechaCorta(iso: string | null | undefined): string {
  return conFormato(iso, FMT_FECHA_CORTA)
}

/** "07:30 p. m." */
export function hora(iso: string | null | undefined): string {
  return conFormato(iso, FMT_HORA)
}

/**
 * "viernes 21 de agosto de 2026". El historial agrupa por esta cadena, así que
 * fijar la zona es lo que impide que un movimiento de la tarde caiga en el día
 * siguiente.
 */
export function diaCompleto(iso: string | null | undefined): string {
  return conFormato(iso, FMT_DIA_COMPLETO)
}
