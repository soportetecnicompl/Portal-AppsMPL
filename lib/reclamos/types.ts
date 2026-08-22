export type EstadoReclamo =
  | 'nuevo'
  | 'documentacion_incompleta'
  | 'en_proceso'
  | 'enviado_aseguradora'
  | 'aprobado'
  | 'rechazado'
  | 'pagado_cerrado'

export type SyncEstado = 'pendiente' | 'sincronizado' | 'error'

export interface ReclamoTipo {
  id: string
  nombre: string
  descripcion: string
  sf_record_type: string | null
  emoji: string
  color: string
  orden: number
  activo: boolean
}

export interface Reclamo {
  id: string
  numero: string
  tipo_id: string
  estado: EstadoReclamo
  poliza_numero: string
  aseguradora: string
  asegurado_nombre: string
  asegurado_identidad: string
  afectado_nombre: string
  fecha_gasto: string | null
  datos_tipo: Record<string, unknown>
  sf_reclamo_id: string | null
  sf_case_id: string | null
  sf_sync_estado: SyncEstado
  sf_sync_error: string | null
  agente_email: string | null
  creado_por_email: string
  created_at: string
  updated_at: string
}

export interface ReclamoNota {
  id: string
  reclamo_id: string
  autor_email: string
  tipo: 'nota' | 'cambio_estado' | 'sistema'
  contenido: string
  estado_anterior: string | null
  estado_nuevo: string | null
  created_at: string
}

export interface ReclamoAdjunto {
  id: string
  reclamo_id: string
  storage_path: string
  nombre_original: string
  tipo_mime: string
  tamano_bytes: number
  subido_por_email: string
  sf_sync_estado: SyncEstado
  created_at: string
}

export interface ReclamoBusqueda {
  id: string
  usuario_email: string
  identidad: string
  nombre_titular: string
  polizas: number
  created_at: string
}
