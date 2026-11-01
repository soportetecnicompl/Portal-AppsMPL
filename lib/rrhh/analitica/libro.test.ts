import ExcelJS from 'exceljs'
import { describe, it, expect } from 'vitest'
import { armarAnalitica } from './analitica'
import type { ResultadoAnalitica } from './analitica-server'
import { COLUMNAS_PROHIBIDAS } from './columnas'
import { armarDetalle, type FichaPersona } from './detalle'
import { libroDeAnalitica, nombreDeLibro } from './libro'
import { LISTAS } from './listas'
import type { ListaClave } from './recorte'
import type { PersonaAnalitica } from './tipos'

const RANGO = { desde: '2026-03-01', hasta: '2026-03-31' }
const CLAVES = ['plantilla', 'altas', 'bajas', 'incompletos', 'ausencias', 'incapacidades', 'fueraHoy', 'saldos', 'contratos', 'evaluaciones', 'procesos'] as const satisfies readonly ListaClave[]

const persona = (id: string, start: string | null, end: string | null = null, estado = 'activo'): PersonaAnalitica => ({
  id, empresa_id: 'e1', departamento_id: 'd1', sede: 'TGU', estado_laboral: estado, start_date: start, end_date: end,
})
const ficha = (id: string, nombre: string, inicio: string | null, fin: string | null = null): FichaPersona => ({
  id, nombre, departamento: 'Operaciones', sede: 'TGU', puesto: 'Analista', empresa: 'MPL',
  tipoContrato: 'permanente', estadoLaboral: 'activo', inicio, fin,
})

/** Un resultado con una fila en cada lista. `conDatos: false` lo deja todo vacío. */
function resultado(opciones: { consolidado?: boolean; nombreC?: string; conDatos?: boolean } = {}): ResultadoAnalitica {
  const { consolidado = false, nombreC = 'Carla Soto', conDatos = true } = opciones
  const personas = conDatos
    ? [persona('A', '2025-01-01'), persona('B', '2025-01-01', '2026-03-10', 'inactivo'), persona('C', '2026-03-05'), persona('D', null)]
    : []
  const fichas = new Map<string, FichaPersona>([
    ['A', ficha('A', 'Ana Pérez', '2025-01-01')], ['B', ficha('B', 'Beto Ruiz', '2025-01-01', '2026-03-10')],
    ['C', ficha('C', nombreC, '2026-03-05')], ['D', ficha('D', 'Dani Vega', null)],
  ])
  const ausencias = conDatos ? [{ employee_id: 'A', fecha: '2026-03-03', tipo: 'incapacidad', departamentoId: 'd1' }] : []
  const incapacidades = conDatos ? [{ employee_id: 'A', tipo: 'enfermedad', desde: '2026-03-02', hasta: '2026-03-04', estado: 'registrada' }] : []
  const saldos = conDatos ? [{ employee_id: 'A', departamentoId: 'd1', disponible: 31, vencimiento: { numero: 1, dias: 5, fecha: '2026-04-01' } }] : []
  const contratos = conDatos ? [{ employee_id: 'C', tipo: 'temporal', fecha_fin: '2026-03-25', vigente: true }] : []
  const evaluaciones = conDatos ? [{ employee_id: 'A', estado: 'borrador', periodo: '2025', created_at: '2026-03-05T10:00:00Z', enviada_el: null }] : []
  const procesos = conDatos ? [{ employee_id: 'C', tipo: 'onboarding', estado: 'abierto', fecha_objetivo: '2026-03-25' }] : []
  const fueraHoy = conDatos ? [{ employeeId: 'A', tipos: ['permiso_con_sueldo'] }] : []
  const datos = armarAnalitica({
    hoy: '2026-03-20', rango: RANGO, comparar: true, personas, ausencias, incapacidades, saldos, contratos,
    evaluaciones, procesos, feriados: new Set<string>(),
    fueraHoy: fueraHoy.map(x => ({ colaborador: fichas.get(x.employeeId)!.nombre, tipos: x.tipos })),
    nombresDepartamento: new Map([['d1', 'Operaciones']]), nombresEmpresa: new Map([['e1', 'MPL']]), consolidado,
  })
  const detalle = armarDetalle({
    hoy: '2026-03-20', rango: RANGO, alcanceTipo: 'todos', miEmployeeId: null, personas, fichas, ausencias,
    incapacidades, saldos, contratos, evaluaciones, procesos, fueraHoy,
  })
  return { ...datos, detalle }
}

async function leer(r: ResultadoAnalitica): Promise<ExcelJS.Workbook> {
  const buffer = await libroDeAnalitica(r)
  const libro = new ExcelJS.Workbook()
  await libro.xlsx.load(buffer as unknown as ExcelJS.Buffer)
  return libro
}
/** El número de columna (base 1) de un encabezado. */
function col(hoja: ExcelJS.Worksheet, encabezado: string): number {
  for (let i = 1; i <= hoja.columnCount; i++) if (hoja.getRow(1).getCell(i).value === encabezado) return i
  throw new Error(`la hoja ${hoja.name} no tiene la columna ${encabezado}`)
}
const encabezados = (h: ExcelJS.Worksheet) => (h.getRow(1).values as unknown[]).slice(1).map(v => String(v))

describe('libroDeAnalitica', () => {
  it('tiene las doce hojas en orden: Resumen y las once listas', async () => {
    const libro = await leer(resultado())
    expect(libro.worksheets.map(h => h.name)).toEqual([
      'Resumen', 'Plantilla', 'Altas', 'Bajas', 'Datos incompletos', 'Ausentismo',
      'Incapacidades', 'Fuera hoy', 'Vacaciones', 'Contratos', 'Evaluaciones', 'Procesos',
    ])
  })

  it('cada hoja de lista tiene los encabezados de LISTAS y una fila por persona de su lista', async () => {
    const r = resultado()
    const libro = await leer(r)
    for (const k of CLAVES) {
      const hoja = libro.getWorksheet(LISTAS[k].hoja)!
      expect(encabezados(hoja)).toEqual(LISTAS[k].columnas(false).map(c => c.encabezado))
      expect(hoja.rowCount).toBe(r.detalle[k].length + 1)
    }
  })

  it('las hojas no están vacías por accidente: con datos, cada lista trae al menos una fila', async () => {
    const r = resultado()
    for (const k of CLAVES) expect(r.detalle[k].length).toBeGreaterThan(0)
  })

  it('encabezado en negrita, primera fila fija y filtro automático', async () => {
    const hoja = (await leer(resultado())).getWorksheet('Altas')!
    expect(hoja.getRow(1).font?.bold).toBe(true)
    expect(hoja.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 })
    expect(hoja.autoFilter).toBeTruthy()
  })

  it('las fechas son fechas reales de Excel y los números son números', async () => {
    const libro = await leer(resultado())
    const altas = libro.getWorksheet('Altas')!
    const ingreso = altas.getRow(2).getCell(col(altas, 'Fecha de ingreso')).value
    expect(ingreso).toBeInstanceOf(Date)
    expect((ingreso as Date).toISOString().slice(0, 10)).toBe('2026-03-05')
    const bajas = libro.getWorksheet('Bajas')!
    const antiguedad = bajas.getRow(2).getCell(col(bajas, 'Antigüedad al salir (meses)')).value
    expect(typeof antiguedad).toBe('number')
  })

  it.each(['=CMD()', '+1+1', '-2+3', '@SUMA(1)'])('un nombre que empieza por "%s" queda como texto, no como fórmula', async nombre => {
    const altas = (await leer(resultado({ nombreC: nombre }))).getWorksheet('Altas')!
    const celda = altas.getRow(2).getCell(col(altas, 'Nombre'))
    expect(celda.value).toBe(nombre)
    expect(typeof celda.value).toBe('string')
  })

  it('ninguna hoja tiene una columna prohibida ni de correo', async () => {
    const libro = await leer(resultado())
    for (const hoja of libro.worksheets) {
      for (const e of encabezados(hoja).map(x => x.toLowerCase())) {
        for (const p of [...COLUMNAS_PROHIBIDAS, 'correo', 'email']) expect(e).not.toContain(p)
      }
    }
  })

  it('la hoja Resumen lleva Indicador, Detalle, Periodo y Valor, con las razones como porcentaje', async () => {
    const resumen = (await leer(resultado())).getWorksheet('Resumen')!
    expect(encabezados(resumen)).toEqual(['Indicador', 'Detalle', 'Periodo', 'Valor'])
    let hallada = false
    resumen.eachRow((fila, n) => {
      if (n > 1 && fila.getCell(1).value === 'Rotación' && String(fila.getCell(3).value).startsWith('2026-03')) {
        hallada = true
        expect(fila.getCell(4).numFmt).toBe('0.0%')
      }
    })
    expect(hallada).toBe(true)
  })

  it('sin consolidado no hay columna Empresa; con consolidado sí', async () => {
    const sin = (await leer(resultado())).getWorksheet('Altas')!
    expect(encabezados(sin)).not.toContain('Empresa')
    const con = (await leer(resultado({ consolidado: true }))).getWorksheet('Altas')!
    expect(encabezados(con)).toContain('Empresa')
  })

  it('un libro sin personas en ninguna lista igual se genera, con las doce hojas y solo encabezados', async () => {
    const libro = await leer(resultado({ conDatos: false }))
    expect(libro.worksheets).toHaveLength(12)
    for (const k of CLAVES) expect(libro.getWorksheet(LISTAS[k].hoja)!.rowCount).toBe(1)
  })
})

describe('nombreDeLibro', () => {
  it('lleva el rango', () => {
    expect(nombreDeLibro(resultado())).toBe('analitica-rrhh-2026-03-01-a-2026-03-31.xlsx')
  })
})
