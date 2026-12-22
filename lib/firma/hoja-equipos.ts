// Datos y texto de la hoja de responsabilidad de equipos. Módulo PURO: sin I/O ni 'server-only'.
// Convierte el texto de la plantilla (párrafos, **negrita** y marcadores {{…}}) en bloques que
// el PDF dibuja; el bloque `equipos` es donde va la tabla de equipos.

export type TipoEquipo = 'laptop' | 'desktop' | 'monitor' | 'phone' | 'accessory' | 'other'
export type Condicion = 'nueva' | 'buena' | 'usada' | 'reacondicionada'

export interface EquipoHoja {
  tipo: TipoEquipo
  marca: string
  modelo: string
  serie: string
  etiquetaIt: string
  condicion: Condicion | null
  /** 'aaaa-mm-dd' */
  asignadoEl: string | null
  /** «Marca Modelo» de cada hijo. */
  accesorios: string[]
}

export interface DatosHoja {
  fecha: string
  personaNombre: string
  empresaNombre: string
  encargadoNombre: string
  emitidoPor: string
  /** Fecha y hora ya formateadas. */
  emitidoEl: string
  equipos: EquipoHoja[]
}

export type Segmento = { texto: string; negrita: boolean }
export type BloqueHoja = { tipo: 'parrafo'; segmentos: Segmento[] } | { tipo: 'equipos' }

export const DEPARTAMENTO_COBRO = 'Departamento de IT'

export class ErrorHoja extends Error {}

const TIPOS: Record<TipoEquipo, string> = {
  laptop: 'Laptop',
  desktop: 'Computadora de escritorio',
  monitor: 'Monitor',
  phone: 'Teléfono',
  accessory: 'Accesorio',
  other: 'Equipo',
}

const CONDICIONES: Record<Condicion, string> = {
  nueva: 'Nueva',
  buena: 'Buena',
  usada: 'Usada',
  reacondicionada: 'Reacondicionada',
}

const VACIO = '—'

export function etiquetaTipo(t: TipoEquipo): string {
  return TIPOS[t] ?? TIPOS.other
}

/** «Laptop Lenovo». Sin marca, solo el tipo. */
export function lineaMarca(e: EquipoHoja): string {
  return [etiquetaTipo(e.tipo), e.marca.trim()].filter(Boolean).join(' ')
}

export function etiquetaCondicion(c: Condicion | null): string {
  return c ? (CONDICIONES[c] ?? 'Sin especificar') : 'Sin especificar'
}

function partes(d: Date, conHora: boolean): Record<string, string> {
  const fmt = new Intl.DateTimeFormat('es', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    ...(conHora ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' as const } : {}),
    timeZone: 'America/Tegucigalpa',
  })
  const out: Record<string, string> = {}
  for (const p of fmt.formatToParts(d)) out[p.type] = p.value
  return out
}

/** dd/mm/aaaa, en la hora de Honduras. */
export function fechaCorta(d: Date): string {
  const p = partes(d, false)
  return `${p.day}/${p.month}/${p.year}`
}

/** dd/mm/aaaa hh:mm, en la hora de Honduras. */
export function fechaHoraCorta(d: Date): string {
  const p = partes(d, true)
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`
}

/** «Laptop Lenovo V15 G4 (serie X)»; con varios: « y N más». Sin equipos, vacío. */
export function resumenEquipos(equipos: EquipoHoja[]): string {
  const primero = equipos[0]
  if (!primero) return ''
  const modelo = primero.modelo.trim() || VACIO
  const serie = primero.serie.trim() || VACIO
  const resto = equipos.length - 1
  return `${lineaMarca(primero)} ${modelo} (serie ${serie})${resto > 0 ? ` y ${resto} más` : ''}`
}

/** «Hoja de responsabilidad — Laptop Lenovo V15 G4 (serie X)»; con varios: « y N más». */
export function nombreSolicitud(equipos: EquipoHoja[]): string {
  if (!equipos[0]) return 'Hoja de responsabilidad'
  return `Hoja de responsabilidad — ${resumenEquipos(equipos)}`
}

const MARCADOR = /\{\{\s*([^{}]*?)\s*\}\}/g

function valorMarcador(nombre: string, d: DatosHoja): string {
  if (!nombre) throw new ErrorHoja('La plantilla tiene un marcador vacío: {{}}')
  switch (nombre) {
    case 'fecha': return d.fecha
    case 'persona_nombre': return d.personaNombre
    case 'empresa_nombre': return d.empresaNombre
    case 'departamento_cobro': return DEPARTAMENTO_COBRO
    case 'encargado_nombre': return d.encargadoNombre
    default: throw new ErrorHoja(`Marcador desconocido en la plantilla: {{${nombre}}}`)
  }
}

function armarParrafo(parrafo: string, datos: DatosHoja): Segmento[] {
  // Primero se parte la negrita sobre la plantilla y luego se sustituye, para que un valor
  // con «**» (un nombre) no altere el formato.
  const trozos = parrafo.split('**')
  if (trozos.length % 2 === 0) throw new ErrorHoja('La plantilla tiene una negrita (**) sin cerrar')
  const segmentos: Segmento[] = []
  trozos.forEach((trozo, i) => {
    const texto = trozo.replace(MARCADOR, (_m, nombre: string) => valorMarcador(nombre, datos))
    if (texto) segmentos.push({ texto, negrita: i % 2 === 1 })
  })
  return segmentos
}

export interface OpcionesBloques {
  /** 'exigido' (por defecto): la hoja de equipos. 'prohibido': plantillas sin equipos. */
  equipos?: 'exigido' | 'prohibido'
}

export function armarBloques(texto: string, datos: DatosHoja, opciones: OpcionesBloques = {}): BloqueHoja[] {
  const prohibido = opciones.equipos === 'prohibido'
  const bloques: BloqueHoja[] = []
  for (const bruto of texto.split(/\r?\n[ \t]*\r?\n/)) {
    const parrafo = bruto.trim()
    if (!parrafo) continue
    if (/\{\{\s*equipos\s*\}\}/.test(parrafo)) {
      if (prohibido) throw new ErrorHoja('El marcador {{equipos}} no se puede usar en esta plantilla')
      if (!/^\{\{\s*equipos\s*\}\}$/.test(parrafo)) {
        throw new ErrorHoja('El marcador {{equipos}} debe ir solo en su párrafo')
      }
      bloques.push({ tipo: 'equipos' })
      continue
    }
    bloques.push({ tipo: 'parrafo', segmentos: armarParrafo(parrafo, datos) })
  }
  if (prohibido) return bloques
  const cuantos = bloques.filter(b => b.tipo === 'equipos').length
  if (cuantos === 0) throw new ErrorHoja('El texto de la hoja no tiene el marcador {{equipos}}')
  if (cuantos > 1) throw new ErrorHoja('El texto de la hoja tiene el marcador {{equipos}} más de una vez')
  return bloques
}
