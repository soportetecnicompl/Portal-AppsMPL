// Tipos, estados y reglas puras de los casos de RRHH. Sin I/O.
// Los valores coinciden literalmente con los CHECK de 20261022000000_rrhh_casos.sql.

export const TIPOS_CASO = ['queja', 'conflicto', 'acoso', 'otro'] as const
export type TipoCaso = (typeof TIPOS_CASO)[number]

export const TIPO_CASO_META: Record<TipoCaso, { label: string }> = {
  queja: { label: 'Queja' },
  conflicto: { label: 'Conflicto entre personas' },
  acoso: { label: 'Acoso' },
  otro: { label: 'Otro' },
}

export const ESTADOS_CASO = ['nuevo', 'en_atencion', 'resuelto', 'archivado'] as const
export type EstadoCaso = (typeof ESTADOS_CASO)[number]

export const ESTADO_CASO_META: Record<EstadoCaso, { label: string }> = {
  nuevo: { label: 'Recibido' },
  en_atencion: { label: 'En atención' },
  resuelto: { label: 'Resuelto' },
  archivado: { label: 'Archivado' },
}

/** El estado solo avanza: devuelve el siguiente o null si ya es el último. */
export function siguienteEstado(e: EstadoCaso): EstadoCaso | null {
  const i = ESTADOS_CASO.indexOf(e)
  return i === -1 ? null : (ESTADOS_CASO[i + 1] ?? null)
}

export const TIPOS_MENSAJE = ['nota_interna', 'a_quien_reporta', 'de_quien_reporta'] as const
export type TipoMensaje = (typeof TIPOS_MENSAJE)[number]

export const ACCIONES_RASTRO = [
  'abrir',
  'no_involucrado',
  'excusarse',
  'designar',
  'quitar_designado',
  'cambiar_estado',
] as const
export type AccionRastro = (typeof ACCIONES_RASTRO)[number]

/** Bajo este número de personas en el ámbito, un reporte anónimo no es anónimo de verdad. */
export const UMBRAL_ANONIMO = 5
export const MAX_ADJUNTOS = 3
export const RUTA_CASOS = '/portales/rrhh/casos'

/**
 * Lo único de un caso que llega a la pantalla de quien reporta (lo arma casos-server.ts). Vive aquí,
 * en el módulo puro, para que los componentes cliente lo tipen sin importar el servidor de casos:
 * sin ids de ficha, sin correos, sin autores de RRHH, sin notas internas ni resolución.
 */
export interface MensajeParaReportante { n: number; de: 'rrhh' | 'tu'; texto: string; dia: string }
export interface CasoParaReportante {
  tipo: TipoCaso
  estado: EstadoCaso
  creadoDia: string
  mensajes: MensajeParaReportante[]
  puedeResponder: boolean
}
export interface MiCasoEnLista { id: string; tipo: TipoCaso; estado: EstadoCaso; creadoDia: string; actualizadoDia: string }

/**
 * Las proyecciones de RRHH al atender (las arma casos-server.ts; viven aquí por la misma razón):
 * la fila de la bandeja (semana, nunca el día; sin contenido ni quién reportó), lo que ve el receptor
 * al abrir (sin quién reportó) y el caso completo del designado. Sin correos.
 */
export type RelacionDeBandeja = 'designado' | 'receptor' | 'gestor' | 'respaldo'
export interface ConNombre { employeeId: string; nombre: string }

/**
 * La lista de receptores que edita el super admin en Catálogos (receptores-server.ts la arma): solo
 * personas y su empresa, sin correo y sin un dato de casos. `vigente: false` = ya no cumple (sin
 * ficha activa en esa empresa o sin usuario activo con acceso a RRHH).
 */
export interface ReceptorVisible { id: string; empresaId: string; employeeId: string; nombre: string; vigente: boolean }
/** Quien se puede agregar como receptor: ficha, nombre y empresa de la ficha; sin correo. */
export interface CandidatoReceptor { employeeId: string; nombre: string; empresaId: string }

export interface FilaBandeja {
  id: string
  tipo: TipoCaso
  semana: string
  conNombre: boolean
  estado: EstadoCaso
  relacion: RelacionDeBandeja
  designados: ConNombre[]
  declarado: boolean
}

export interface VistaRecepcion {
  id: string
  tipo: TipoCaso
  semana: string
  conNombre: boolean
  fechaHechos: string | null
  descripcion: string
  involucrados: string[]
  documentos: { id: string; nombre: string }[]
}

export interface VistaAtencion extends Omit<VistaRecepcion, 'semana'> {
  estado: EstadoCaso
  creadoDia: string
  /** El nombre de quien reportó con nombre; null si es anónimo. */
  reportadoPor: string | null
  mensajes: { n: number; tipo: TipoMensaje; texto: string; dia: string; autor: string | null }[]
  designados: ConNombre[]
  resolucion: string | null
  resueltoDia: string | null
}

/**
 * Lo que llega a la pantalla del designado: la vista de atención con los designados solo por nombre.
 * El designado no designa ni quita a nadie, así que la ficha de sus compañeros no sale del servidor.
 */
export type VistaParaAtender = Omit<VistaAtencion, 'designados'> & { designados: string[] }

/** Campo por campo, a propósito: un campo nuevo de VistaAtencion no sale a la pantalla sin decidirlo aquí. */
export function paraAtender(vista: VistaAtencion): VistaParaAtender {
  return {
    id: vista.id,
    tipo: vista.tipo,
    conNombre: vista.conNombre,
    estado: vista.estado,
    creadoDia: vista.creadoDia,
    fechaHechos: vista.fechaHechos,
    descripcion: vista.descripcion,
    involucrados: vista.involucrados,
    documentos: vista.documentos.map(d => ({ id: d.id, nombre: d.nombre })),
    reportadoPor: vista.reportadoPor,
    mensajes: vista.mensajes.map(m => ({ n: m.n, tipo: m.tipo, texto: m.texto, dia: m.dia, autor: m.autor })),
    designados: vista.designados.map(d => d.nombre),
    resolucion: vista.resolucion,
    resueltoDia: vista.resueltoDia,
  }
}

/** El lunes (YYYY-MM-DD) de la semana ISO del día dado. Usa UTC, nunca la zona del proceso. */
export function semanaDe(dia: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new Error(`Fecha inválida: se esperaba AAAA-MM-DD y llegó "${dia}"`)
  const [y, m, d] = dia.split('-').map(Number)
  const t = Date.UTC(y, m - 1, d)
  if (new Date(t).toISOString().slice(0, 10) !== dia) throw new Error(`Fecha inválida: "${dia}" no existe`)
  const diasDesdeLunes = (new Date(t).getUTCDay() + 6) % 7
  return new Date(t - diasDesdeLunes * 86_400_000).toISOString().slice(0, 10)
}
