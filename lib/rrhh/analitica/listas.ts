import type {
  DetalleAnalitica, FilaAlta, FilaAusencia, FilaBaja, FilaContrato, FilaEvaluacion, FilaFueraHoy,
  FilaIncapacidad, FilaIncompleta, FilaPlantilla, FilaProceso, FilaSaldo,
} from './detalle'
import { etiquetaCubeta, etiquetaEstado, etiquetaTipo, etiquetaTipoContrato } from './etiquetas'
import type { ListaClave } from './recorte'

/**
 * Las once listas: cómo se llaman, qué columnas tienen y cómo se calcula cada celda. Es la ÚNICA
 * definición: la pantalla pinta estas columnas y el Excel las escribe (con las fechas como fechas
 * reales y los números como números). Nada de compensación, diagnóstico ni correo.
 */
export type TipoCelda = 'texto' | 'fecha' | 'numero'
export interface ColumnaDeLista<F> {
  encabezado: string
  tipo: TipoCelda
  valor: (f: F) => string | number | null
}
export interface DefinicionDeLista<F> {
  clave: ListaClave
  /** Nombre de la hoja de Excel (máximo 31 caracteres, sin caracteres que Excel rechaza). */
  hoja: string
  titulo: string
  /** `consolidado` agrega la columna Empresa donde corresponde. */
  columnas: (consolidado: boolean) => ColumnaDeLista<F>[]
  /** Qué cuenta cada fila [singular, plural] cuando no es una por persona. Sin ella, personas. */
  unidad?: readonly [string, string]
}

type Dato<K extends ListaClave> = DetalleAnalitica[K][number]

const texto = <F>(encabezado: string, valor: (f: F) => string): ColumnaDeLista<F> => ({ encabezado, tipo: 'texto', valor })
const fecha = <F>(encabezado: string, valor: (f: F) => string | null): ColumnaDeLista<F> => ({ encabezado, tipo: 'fecha', valor })
const numero = <F>(encabezado: string, valor: (f: F) => number | null): ColumnaDeLista<F> => ({ encabezado, tipo: 'numero', valor })
const si = (b: boolean) => (b ? 'Sí' : 'No')

export const LISTAS: { [K in ListaClave]: DefinicionDeLista<Dato<K>> } = {
  plantilla: {
    clave: 'plantilla', hoja: 'Plantilla', titulo: 'Plantilla al cierre',
    columnas: consolidado => [
      texto<FilaPlantilla>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      texto('Sede', f => f.sede), texto('Puesto', f => f.puesto),
      ...(consolidado ? [texto<FilaPlantilla>('Empresa', f => f.empresa)] : []),
      texto('Tipo de contrato', f => etiquetaTipoContrato(f.tipoContrato)),
      fecha('Fecha de ingreso', f => f.ingreso), numero('Antigüedad (meses)', f => f.antiguedadMeses),
    ],
  },
  altas: {
    clave: 'altas', hoja: 'Altas', titulo: 'Altas del periodo',
    columnas: consolidado => [
      texto<FilaAlta>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      texto('Sede', f => f.sede), texto('Puesto', f => f.puesto),
      ...(consolidado ? [texto<FilaAlta>('Empresa', f => f.empresa)] : []),
      texto('Tipo de contrato', f => etiquetaTipoContrato(f.tipoContrato)), fecha('Fecha de ingreso', f => f.ingreso),
    ],
  },
  bajas: {
    clave: 'bajas', hoja: 'Bajas', titulo: 'Bajas del periodo',
    columnas: consolidado => [
      texto<FilaBaja>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      texto('Sede', f => f.sede), texto('Puesto', f => f.puesto),
      ...(consolidado ? [texto<FilaBaja>('Empresa', f => f.empresa)] : []),
      fecha('Fecha de ingreso', f => f.ingreso), fecha('Fecha de baja', f => f.baja),
      numero('Antigüedad al salir (meses)', f => f.antiguedadMeses),
    ],
  },
  incompletos: {
    clave: 'incompletos', hoja: 'Datos incompletos', titulo: 'Personas con fechas incompletas',
    columnas: () => [
      texto<FilaIncompleta>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      texto('Sede', f => f.sede), texto('Estado laboral', f => etiquetaEstado(f.estadoLaboral)),
      fecha('Fecha de ingreso', f => f.ingreso), fecha('Fecha de baja', f => f.baja), texto('Qué falta', f => f.falta),
    ],
  },
  ausencias: {
    clave: 'ausencias', hoja: 'Ausentismo', titulo: 'Días de ausencia del periodo', unidad: ['día', 'días'],
    columnas: () => [
      texto<FilaAusencia>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      fecha('Fecha', f => f.fecha), texto('Tipo', f => etiquetaTipo(f.tipo)),
      texto('¿Cuenta como ausentismo?', f => si(f.cuenta)),
    ],
  },
  incapacidades: {
    clave: 'incapacidades', hoja: 'Incapacidades', titulo: 'Incapacidades registradas', unidad: ['caso', 'casos'],
    columnas: () => [
      texto<FilaIncapacidad>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      texto('Tipo', f => etiquetaTipo(f.tipo)), fecha('Desde', f => f.desde), fecha('Hasta', f => f.hasta),
      numero('Días en el periodo', f => f.dias),
    ],
  },
  fueraHoy: {
    clave: 'fueraHoy', hoja: 'Fuera hoy', titulo: 'Fuera hoy',
    columnas: () => [
      texto<FilaFueraHoy>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      texto('Tipo de ausencia', f => f.tipos.map(etiquetaTipo).join(', ')),
    ],
  },
  saldos: {
    clave: 'saldos', hoja: 'Vacaciones', titulo: 'Saldos de vacaciones',
    columnas: () => [
      texto<FilaSaldo>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      numero('Saldo (días)', f => f.saldo), fecha('Próximo vencimiento', f => f.venceFecha),
      numero('Días para vencer', f => f.venceDias), texto('Más de 30 días', f => si(f.masDe30)),
      texto('Por vencer en 90 días', f => si(f.porVencer)),
    ],
  },
  contratos: {
    clave: 'contratos', hoja: 'Contratos', titulo: 'Contratos por vencer',
    columnas: () => [
      texto<FilaContrato>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      texto('Tipo de contrato', f => etiquetaTipoContrato(f.tipoContrato)), fecha('Fecha de fin', f => f.fin),
      numero('Días restantes', f => f.diasRestantes), texto('Situación', f => etiquetaCubeta(f.cubeta)),
    ],
  },
  evaluaciones: {
    clave: 'evaluaciones', hoja: 'Evaluaciones', titulo: 'Evaluaciones',
    columnas: () => [
      texto<FilaEvaluacion>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      texto('Periodo', f => f.periodo), texto('Estado', f => etiquetaEstado(f.estado)),
      fecha('Creada', f => f.creada), fecha('Enviada', f => f.enviada),
      numero('Días desde el envío', f => f.diasDesdeEnvio), texto('Sin firmar más de 30 días', f => si(f.sinFirmar30)),
    ],
  },
  procesos: {
    clave: 'procesos', hoja: 'Procesos', titulo: 'Altas y bajas en curso',
    columnas: () => [
      texto<FilaProceso>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      texto('Proceso', f => (f.tipo === 'alta' ? 'Alta' : 'Baja')), texto('Estado', f => etiquetaEstado(f.estado)),
      fecha('Fecha objetivo', f => f.fechaObjetivo),
    ],
  },
}
