import { ETIQUETA_ESTADO_LABORAL } from '@/lib/rrhh/types'

const TIPOS: Record<string, string> = {
  permiso_con_sueldo: 'Permiso con sueldo', permiso_sin_sueldo: 'Permiso sin sueldo',
  incapacidad: 'Incapacidad', falta_injustificada: 'Falta injustificada',
  vacaciones: 'Vacaciones', home_office: 'Home office', enfermedad: 'Enfermedad',
  prenatal: 'Prenatal', postnatal: 'Postnatal', maternidad: 'Maternidad', riesgo_profesional: 'Riesgo profesional',
  diligencia_personal: 'Diligencia personal', salida_trabajo: 'Salida por trabajo',
}
const TIPOS_CONTRATO: Record<string, string> = {
  permanente: 'Permanente', temporal: 'Temporal', por_obra: 'Por obra',
  servicios_profesionales: 'Servicios profesionales', servicios: 'Servicios', pasantia: 'Pasantía',
}
const CUBETAS: Record<string, string> = { vencido: 'Vencido', '0-30': '0 a 30 días', '31-60': '31 a 60 días', '61-90': '61 a 90 días' }
const ESTADOS: Record<string, string> = {
  borrador: 'Borrador', enviada: 'Enviada', firmada: 'Firmada', abierto: 'Abierto', bloqueado: 'Bloqueado',
  // Los cinco estados laborales salen de su fuente única, no copiados a mano: acá decía
  // `licencia`, un valor que el CHECK de la base dejó de aceptar, y le faltaba
  // `permiso_sin_sueldo`, que es el que sí existe. Ver ESTADOS_LABORALES en lib/rrhh/types.ts.
  ...ETIQUETA_ESTADO_LABORAL,
}
export const etiquetaTipo = (t: string) => TIPOS[t] ?? t
export const etiquetaTipoContrato = (t: string) => (t === '' ? '' : (TIPOS_CONTRATO[t] ?? t))
export const etiquetaCubeta = (c: string) => CUBETAS[c] ?? c
export const etiquetaEstado = (e: string) => ESTADOS[e] ?? e
