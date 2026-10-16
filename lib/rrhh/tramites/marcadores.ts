import { montoDeContrato } from '../contrato-documento'
import { resolverMarcadores, type Resolucion } from '../marcadores'
import type { ModeloConstancia } from './tipos'

/**
 * Los marcadores de la constancia de trabajo (spec §3). El texto lo pega RRHH; acá solo se dice qué
 * se puede usar y con qué se resuelve. Módulo PURO: sin IO y sin `new Date()` (la fecha de emisión
 * entra ya calculada).
 */
export const MARCADORES_CONSTANCIA = [
  { clave: 'nombre', descripcion: 'Nombre completo de la persona' },
  { clave: 'identidad', descripcion: 'Número de identidad' },
  { clave: 'puesto', descripcion: 'Puesto que ocupa' },
  { clave: 'departamento', descripcion: 'Departamento' },
  { clave: 'empresa', descripcion: 'Nombre legal de la empresa' },
  { clave: 'fecha_ingreso', descripcion: 'Fecha de ingreso, en letras ("3 de marzo de 2021")' },
  { clave: 'fecha_emision', descripcion: 'Fecha de emisión, en letras' },
  { clave: 'numero', descripcion: 'Número correlativo de la constancia (AAAA-NNNN)' },
  { clave: 'sueldo', descripcion: 'Moneda y sueldo del contrato vigente. Solo en el modelo con sueldo', soloConSueldo: true },
] as const satisfies readonly { clave: string; descripcion: string; soloConSueldo?: true }[]

export type ClaveConstancia = (typeof MARCADORES_CONSTANCIA)[number]['clave']

export type DatosConstancia = Record<Exclude<ClaveConstancia, 'sueldo'>, string> & { sueldo?: string }

/** Lo que muestra la vista previa en lugar del sueldo y del número: nunca el dato real. */
export const SUELDO_OCULTO = '«sueldo del expediente»'
export const NUMERO_AL_EMITIR = '«se asigna al emitir»'

/** Para la vista previa de una plantilla en Catálogos: datos inventados, completos. */
export const DATOS_DE_EJEMPLO: Required<DatosConstancia> = {
  nombre: 'Ana María Pérez López', identidad: '0801-1990-12345', puesto: 'Analista de operaciones',
  departamento: 'Operaciones', empresa: 'Empresa de Ejemplo, S.A.', fecha_ingreso: '3 de marzo de 2021',
  fecha_emision: '15 de octubre de 2026', numero: '2026-0001', sueldo: SUELDO_OCULTO,
}

export function clavesDelModelo(modelo: ModeloConstancia): ReadonlySet<string> {
  return new Set(
    MARCADORES_CONSTANCIA
      .filter(m => modelo === 'constancia_con_sueldo' || !('soloConSueldo' in m))
      .map(m => m.clave),
  )
}

/**
 * Resuelve la constancia. En el modelo sin sueldo, `sueldo` NO es una clave conocida: un `{{sueldo}}`
 * en esa plantilla sale como desconocido y la emisión se niega, aunque el dato venga en `datos`.
 */
export function resolverConstancia(cuerpo: string, modelo: ModeloConstancia, datos: DatosConstancia): Resolucion {
  const { sueldo, ...resto } = datos
  const valores = modelo === 'constancia_con_sueldo' ? { ...resto, sueldo: sueldo ?? '' } : resto
  return resolverMarcadores(cuerpo, valores, clavesDelModelo(modelo))
}

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
]

function diasDelMes(anio: number, mes: number): number {
  if (mes === 2) return (anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0 ? 29 : 28
  return [4, 6, 9, 11].includes(mes) ? 30 : 31
}

/**
 * '2026-10-15' → '15 de octubre de 2026'. Aritmética de texto: sin `Date`, sin zona horaria.
 * Vacía si no es una fecha 'AAAA-MM-DD' real (13 meses, 31 de abril, 29 de febrero sin bisiesto…).
 */
export function fechaLarga(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '')
  if (!m) return ''
  const anio = Number(m[1])
  const mes = Number(m[2])
  const dia = Number(m[3])
  if (anio < 1000 || mes < 1 || mes > 12 || dia < 1 || dia > diasDelMes(anio, mes)) return ''
  return `${dia} de ${MESES[mes - 1]} de ${m[1]}`
}

/**
 * 'HNL 25,000.00': moneda y monto tal como están en el contrato. Vacío si falta cualquiera, o si el
 * salario no es un número positivo: un sueldo en cero o negativo jamás se imprime en una carta, se
 * trata como faltante y la emisión se niega. La moneda se toma tal cual del dato (la tabla la limita
 * a HNL/USD); no se adivina ni se traduce.
 */
export function sueldoDeConstancia(salario: number | null | undefined, moneda: string | null | undefined): string {
  if (salario === null || salario === undefined || !Number.isFinite(salario) || Math.round(salario * 100) <= 0) return ''
  const monto = montoDeContrato(salario)
  const m = (moneda ?? '').trim()
  return monto === '' || m === '' ? '' : `${m} ${monto}`
}

/** Los mismos `{{...}}` que reconoce `resolverMarcadores`, en el mismo orden de búsqueda. */
const SPAN_MARCADOR = /\{\{[^{}]*\}\}/g
const MAX_FRAGMENTO = 15

/**
 * Una llave `{` o `}` que no es parte de un `{{marcador}}` (`{{nombre}`, `{{{nombre}}}`, `{{nom{bre}}`,
 * `{nombre}}`): saldría impresa tal cual en la carta. Una constancia no tiene uso legítimo para las
 * llaves, así que cualquier llave que quede fuera de un marcador es un error. Equivale a resolver con
 * datos sin llaves y buscar llaves en el resultado, pero devuelve el trozo del TEXTO ORIGINAL alrededor
 * de la primera (hasta ~30 caracteres), para que quien escribe sepa dónde está. Null si no hay.
 */
export function llavesSueltas(cuerpo: string): string | null {
  const sinMarcadores = cuerpo.replace(SPAN_MARCADOR, s => ' '.repeat(s.length))
  const i = sinMarcadores.search(/[{}]/)
  if (i === -1) return null
  return cuerpo.slice(Math.max(0, i - MAX_FRAGMENTO), i + MAX_FRAGMENTO).replace(/\s+/g, ' ').trim()
}
