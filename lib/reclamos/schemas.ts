import { z } from 'zod'
import { FECHA_ISO } from './fecha-gasto'

export const IDENTIDAD_REGEX = /^\d{4}-\d{4}-\d{5}$/

// Datos específicos de Gastos Médicos guardados en reclamos.datos_tipo.
// diagnostico/total los captura el usuario; detalle_id/dependiente_id/certificado
// son de la póliza y sirven para la sincronización a Salesforce (incremento 2).
export const gastosMedicosSchema = z.object({
  diagnostico:    z.string().trim().min(1, 'El diagnóstico es requerido'),
  total:          z.number({ error: 'El monto es requerido' }).positive('El monto debe ser mayor a 0'),
  detalle_id:     z.string().trim().min(1, 'Falta la referencia de la póliza (detalle_id)'),
  dependiente_id: z.string().trim().default(''),
  certificado:    z.string().trim().default(''),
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
})
export type CrearReclamoGMInput = z.infer<typeof crearReclamoGMSchema>
