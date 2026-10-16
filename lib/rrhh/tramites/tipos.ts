// Tipos y constantes de Trámites (spec 2026-10-15-tramites-design.md).
//
// Módulo PURO: sin IO, sin React, sin 'server-only'. Lo importan los módulos puros, los de servidor
// y —solo tipos y constantes— los componentes.
import { ESTADO_SOLICITUD_META } from '../estados-solicitud'

export const TIPOS_TRAMITE = ['constancia_sin_sueldo', 'constancia_con_sueldo', 'libre', 'permiso_especial'] as const
export type TipoTramite = (typeof TIPOS_TRAMITE)[number]

export const MODELOS_CONSTANCIA = ['constancia_sin_sueldo', 'constancia_con_sueldo'] as const satisfies readonly TipoTramite[]
export type ModeloConstancia = (typeof MODELOS_CONSTANCIA)[number]

export const ESTADOS_TRAMITE = ['pendiente', 'aprobada', 'rechazada', 'cancelada'] as const
export type EstadoTramite = (typeof ESTADOS_TRAMITE)[number]

export const MAX_ASUNTO = 150
export const MAX_DESCRIPCION = 4000
export const MAX_DESTINATARIO = 120
export const MAX_RESOLUCION = 1000
export const MAX_NOMBRE_PLANTILLA = 120
export const MAX_CUERPO_PLANTILLA = 15000

export function esConstancia(tipo: string): tipo is ModeloConstancia {
  return (MODELOS_CONSTANCIA as readonly string[]).includes(tipo)
}

export const TIPO_TRAMITE_META: Record<TipoTramite, { label: string; descripcion: string }> = {
  constancia_sin_sueldo: {
    label: 'Constancia de trabajo',
    descripcion: 'Dice dónde trabajas, desde cuándo y en qué puesto.',
  },
  constancia_con_sueldo: {
    label: 'Constancia de trabajo con sueldo',
    descripcion: 'La misma constancia, con tu sueldo. La aprueba RRHH con acceso a compensación.',
  },
  libre: { label: 'Solicitud a RRHH', descripcion: 'Para lo que no tiene un formulario propio.' },
  permiso_especial: {
    label: 'Permiso especial',
    descripcion: 'Matrimonio, duelo y los demás que fija la política de RRHH.',
  },
}

/** Los colores de las solicitudes; las etiquetas en masculino, porque es "el trámite". */
export const ESTADO_TRAMITE_META: Record<EstadoTramite, { label: string; color: string; bg: string; dot: string }> = {
  pendiente: { ...ESTADO_SOLICITUD_META.pendiente, label: 'Pendiente' },
  aprobada: { ...ESTADO_SOLICITUD_META.aprobada, label: 'Aprobado' },
  rechazada: { ...ESTADO_SOLICITUD_META.rechazada, label: 'Rechazado' },
  cancelada: { ...ESTADO_SOLICITUD_META.cancelada, label: 'Cancelado' },
}

export type UnidadPermiso = 'dias_habiles' | 'dias_calendario'

/** Un permiso especial que se ofrece: sale de `rrhh_politicas` (`permiso_especial.<clave>.dias`). */
export interface TipoPermisoEspecial {
  clave: string
  etiqueta: string
  dias: number
  unidad: UnidadPermiso
}

/** Los datos de un permiso especial, tal como se guardan en `datos`. */
export interface DatosPermiso {
  permiso: string
  etiqueta: string
  desde: string
  hasta: string
  dias: number
  unidad: UnidadPermiso
}

/** La fila completa. SOLO servidor: `datos.texto` de una constancia con sueldo lleva el sueldo. */
export interface FilaTramite {
  id: string
  empresa_id: string
  employee_id: string
  tipo: TipoTramite
  estado: EstadoTramite
  asunto: string
  descripcion: string
  datos: Record<string, unknown>
  solicitante_email: string
  resuelto_por_email: string
  resolucion: string
  resuelto_el: string | null
  documento_id: string | null
  ausencia_id: string | null
  numero: string | null
  created_at: string
  updated_at: string
}

export const COLUMNAS_TRAMITE = 'id,empresa_id,employee_id,tipo,estado,asunto,descripcion,datos,solicitante_email,resuelto_por_email,resolucion,resuelto_el,documento_id,ausencia_id,numero,created_at,updated_at'

/** Lo que viaja al navegador: nunca `datos` crudo (el texto resuelto puede llevar el sueldo). */
export interface TramiteVisible {
  id: string
  tipo: TipoTramite
  estado: EstadoTramite
  asunto: string
  descripcion: string
  destinatario: string
  permiso: DatosPermiso | null
  resolucion: string
  resuelto_por_email: string
  resuelto_el: string | null
  numero: string | null
  documento_id: string | null
  created_at: string
}

/** Un renglón de la bandeja de RRHH. `noAprobar`/`noRechazar`: por qué no, o null si se puede. */
export interface TramiteEnBandeja extends TramiteVisible {
  employee_id: string
  solicitante: string
  diasPendiente: number | null
  noAprobar: string | null
  noRechazar: string | null
  /**
   * ¿Quien mira puede bajar la constancia emitida? Lo decide el servidor con la regla de
   * `descargarDocumentoTramite` (la con sueldo, solo con compensación). Solo un booleano: nunca el texto.
   */
  descargaConstancia: boolean
}

/** El adjunto de una solicitud libre, para el botón de descarga. */
export interface AdjuntoVisible {
  id: string
  nombre: string
}

const texto = (v: unknown): string => (typeof v === 'string' ? v : '')

/** Los datos de un permiso, o null si no están completos: nunca se inventa una fecha ni un día. */
export function leerPermiso(datos: Record<string, unknown>): DatosPermiso | null {
  const { permiso, etiqueta, desde, hasta, dias, unidad } = datos
  if (typeof permiso !== 'string' || typeof desde !== 'string' || typeof hasta !== 'string') return null
  if (typeof dias !== 'number' || !Number.isInteger(dias) || dias < 1) return null
  return {
    permiso,
    etiqueta: texto(etiqueta) || permiso,
    desde,
    hasta,
    dias,
    unidad: unidad === 'dias_calendario' ? 'dias_calendario' : 'dias_habiles',
  }
}

export function aVisible(f: FilaTramite): TramiteVisible {
  return {
    id: f.id,
    tipo: f.tipo,
    estado: f.estado,
    asunto: f.asunto,
    descripcion: f.descripcion,
    destinatario: texto(f.datos.destinatario),
    permiso: f.tipo === 'permiso_especial' ? leerPermiso(f.datos) : null,
    resolucion: f.resolucion,
    resuelto_por_email: f.resuelto_por_email,
    resuelto_el: f.resuelto_el,
    numero: f.numero,
    documento_id: f.documento_id,
    created_at: f.created_at,
  }
}
