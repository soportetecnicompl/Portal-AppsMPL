export interface ColumnaCsv<T> {
  encabezado: string
  valor: (fila: T) => string | number | null | undefined
}

/**
 * Un valor que empieza por = + - @ lo interpreta Excel como fórmula. Se le
 * antepone una comilla simple para que se abra como texto.
 */
function neutralizarFormula(texto: string): string {
  return /^[=+\-@]/.test(texto) ? `'${texto}` : texto
}

function celda(valor: string | number | null | undefined): string {
  if (valor === null || valor === undefined) return ''
  const texto = neutralizarFormula(String(valor))
  return /[",\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto
}

export function generarCsv<T>(filas: T[], columnas: ColumnaCsv<T>[]): string {
  const lineas = [columnas.map(c => celda(c.encabezado)).join(',')]
  for (const fila of filas) {
    lineas.push(columnas.map(c => celda(c.valor(fila))).join(','))
  }
  return lineas.join('\r\n')
}

/**
 * Dispara la descarga en el navegador. El BOM al inicio hace que Excel en
 * Windows abra el archivo en UTF-8 y no rompa los acentos.
 */
export function descargarCsv(nombreArchivo: string, contenido: string): void {
  const blob = new Blob([`﻿${contenido}`], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombreArchivo.endsWith('.csv') ? nombreArchivo : `${nombreArchivo}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
