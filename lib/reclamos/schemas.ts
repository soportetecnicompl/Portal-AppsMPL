import { z } from 'zod'
import { FECHA_ISO } from './fecha-gasto'
import { MAX_ARCHIVOS } from './adjuntos'

export const IDENTIDAD_REGEX = /^\d{4}-\d{4}-\d{5}$/

// Metadato de un archivo que ya se subió al bucket pero que todavía no tiene
// fila en reclamo_adjuntos: el wizard lo acumula mientras el reclamo aún no
// existe (paso 2) y crearReclamoGM los registra a todos justo después de
// insertar la fila de reclamos, antes de sincronizar con Salesforce.
export const adjuntoPendienteSchema = z.object({
  path:         z.string().trim().min(1, 'Falta la ruta del archivo'),
  nombre:       z.string().trim().min(1, 'Falta el nombre del archivo'),
  tipo_mime:    z.string().trim().min(1, 'Falta el tipo del archivo'),
  tamano_bytes: z.number().positive('El tamaño del archivo debe ser mayor a 0'),
})
export type AdjuntoPendiente = z.infer<typeof adjuntoPendienteSchema>

// Datos específicos de Gastos Médicos guardados en reclamos.datos_tipo.
// diagnostico/total los captura el usuario; detalle_id/dependiente_id/certificado
// son de la póliza y sirven para la sincronización a Salesforce (incremento 2).
export const gastosMedicosSchema = z.object({
  diagnostico:    z.string().trim().min(1, 'El diagnóstico es requerido'),
  total:          z.number({ error: 'El monto es requerido' }).positive('El monto debe ser mayor a 0'),
  detalle_id:     z.string().trim().min(1, 'Falta la referencia de la póliza (detalle_id)'),
  dependiente_id: z.string().trim().default(''),
  certificado:    z.string().trim().default(''),
  /** Ramo de la póliza ("Gastos Médicos Colectivo" / "... Individual"): el tablero rotula el tipo con él. */
  ramo:           z.string().trim().default(''),
})
export type GastosMedicosData = z.infer<typeof gastosMedicosSchema>

// Payload que recibe la server action crearReclamoGM.
export const crearReclamoGMSchema = z.object({
  id:                  z.string().uuid('El identificador del reclamo no es válido'),
  afectado_nombre:     z.string().trim().min(1, 'El afectado (paciente) es requerido'),
  fecha_gasto:         z.string().regex(FECHA_ISO, 'La fecha del gasto es requerida (AAAA-MM-DD)'),
  poliza_numero:       z.string().trim().default(''),
  aseguradora:         z.string().trim().default(''),
  asegurado_nombre:    z.string().trim().default(''),
  asegurado_identidad: z.string().trim().default(''),
  datos_tipo:          gastosMedicosSchema,
  adjuntos:            z.array(adjuntoPendienteSchema).max(MAX_ARCHIVOS, `Máximo ${MAX_ARCHIVOS} archivos por reclamo.`).default([]),
})
export type CrearReclamoGMInput = z.infer<typeof crearReclamoGMSchema>
