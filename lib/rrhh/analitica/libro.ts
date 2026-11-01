import ExcelJS from 'exceljs'
import type { ResultadoAnalitica } from './analitica-server'
import { filasDeResumen } from './resumen'
import { LISTAS, type ColumnaDeLista } from './listas'
import { PESTANAS } from './parametros'
import type { ListaClave } from './recorte'

/**
 * El libro de Excel de la analítica: una hoja Resumen (lo que muestran las cuatro pestañas) y una
 * hoja por cada lista de personas. SOLO DE SERVIDOR: lo importa la ruta de descarga, nunca un
 * componente de cliente. Las cadenas se guardan como cadenas (jamás como `{ formula }`), así que un
 * texto que empiece por =, +, - o @ queda como texto en Excel. Las columnas son las de LISTAS, que
 * no incluyen compensación, diagnóstico, texto libre ni correo.
 */
const ORDEN: readonly ListaClave[] = [
  'plantilla', 'altas', 'bajas', 'incompletos', 'ausencias', 'incapacidades',
  'fueraHoy', 'saldos', 'contratos', 'evaluaciones', 'procesos',
]
const RAZONES = new Set(['Rotación', 'Tasa de ausentismo'])
const FORMATO_FECHA = 'dd/mm/yyyy'
const ANCHO_MAXIMO = 40

function fechaUtc(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null
}

function darFormato(hoja: ExcelJS.Worksheet, columnas: number, anchos: number[]) {
  const encabezado = hoja.getRow(1)
  encabezado.font = { bold: true }
  encabezado.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EDF3' } }
  hoja.views = [{ state: 'frozen', ySplit: 1 }]
  hoja.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas } }
  anchos.forEach((a, i) => { hoja.getColumn(i + 1).width = Math.min(ANCHO_MAXIMO, a + 2) })
}

export async function libroDeAnalitica(datos: ResultadoAnalitica): Promise<Buffer> {
  const libro = new ExcelJS.Workbook()
  libro.creator = 'Portal MPL'

  const resumen = libro.addWorksheet('Resumen')
  const encabezadosResumen = ['Indicador', 'Detalle', 'Periodo', 'Valor']
  resumen.addRow(encabezadosResumen)
  const anchosResumen = encabezadosResumen.map(e => e.length)
  for (const pestana of PESTANAS) {
    for (const f of filasDeResumen(datos, pestana)) {
      const fila = resumen.addRow([f.indicador, f.detalle, f.periodo, f.valor ?? null])
      if (RAZONES.has(f.indicador) && typeof f.valor === 'number') fila.getCell(4).numFmt = '0.0%'
      ;[f.indicador, f.detalle, f.periodo, f.valor == null ? '' : String(f.valor)]
        .forEach((t, i) => { anchosResumen[i] = Math.max(anchosResumen[i], t.length) })
    }
  }
  darFormato(resumen, 4, anchosResumen)

  const consolidado = datos.plantilla.porEmpresa !== null
  for (const clave of ORDEN) {
    const def = LISTAS[clave]
    const columnas = def.columnas(consolidado) as ColumnaDeLista<unknown>[]
    const filas = datos.detalle[clave] as unknown[]
    const hoja = libro.addWorksheet(def.hoja)
    hoja.addRow(columnas.map(c => c.encabezado))
    const anchos = columnas.map(c => c.encabezado.length)
    for (const f of filas) {
      const fila = hoja.addRow([])
      columnas.forEach((c, i) => {
        const v = c.valor(f)
        const celda = fila.getCell(i + 1)
        if (v === null || v === undefined || v === '') return
        let largo = String(v).length
        if (c.tipo === 'fecha') {
          const d = fechaUtc(String(v))
          if (!d) return
          celda.value = d
          celda.numFmt = FORMATO_FECHA
          largo = FORMATO_FECHA.length
        } else if (c.tipo === 'numero') {
          if (typeof v !== 'number') return
          celda.value = v
        } else {
          celda.value = String(v)
        }
        anchos[i] = Math.max(anchos[i], largo)
      })
    }
    darFormato(hoja, columnas.length, anchos)
  }

  return Buffer.from(await libro.xlsx.writeBuffer())
}

export function nombreDeLibro(datos: ResultadoAnalitica): string {
  return `analitica-rrhh-${datos.rango.desde}-a-${datos.rango.hasta}.xlsx`
}
