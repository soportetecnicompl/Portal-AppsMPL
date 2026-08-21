// Formateo de montos y números para toda la interfaz. Antes cada vista lo
// hacía a mano con `toFixed` + una regex de miles, y el símbolo `$` estaba
// repartido en más de quince sitios.
//
// La moneda es USD: es lo que el portal muestra hoy. Guardar la moneda por
// licencia es una mejora aparte (ver el spec, "Fuera de alcance").
//
// El locale es `en-US` a propósito: los montos del portal se escriben con coma
// de miles y punto decimal ($1,234.56), que es lo que ya muestran todas las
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
