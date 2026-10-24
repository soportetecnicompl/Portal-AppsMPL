const TIPOS: Record<string, string> = {
  permiso_con_sueldo: 'Permiso con sueldo', permiso_sin_sueldo: 'Permiso sin sueldo',
  incapacidad: 'Incapacidad', falta_injustificada: 'Falta injustificada',
  vacaciones: 'Vacaciones', home_office: 'Home office', enfermedad: 'Enfermedad',
  maternidad: 'Maternidad', riesgo_profesional: 'Riesgo profesional',
  diligencia_personal: 'Diligencia personal', salida_trabajo: 'Salida por trabajo',
}
const TIPOS_CONTRATO: Record<string, string> = {
  permanente: 'Permanente', temporal: 'Temporal', por_obra: 'Por obra',
  servicios_profesionales: 'Servicios profesionales', servicios: 'Servicios', pasantia: 'Pasantía',
}
const CUBETAS: Record<string, string> = { vencido: 'Vencido', '0-30': '0 a 30 días', '31-60': '31 a 60 días', '61-90': '61 a 90 días' }
const ESTADOS: Record<string, string> = {
  borrador: 'Borrador', enviada: 'Enviada', firmada: 'Firmada', abierto: 'Abierto', bloqueado: 'Bloqueado',
  activo: 'Activo', periodo_prueba: 'En periodo de prueba', suspendido: 'Suspendido', licencia: 'En licencia', inactivo: 'Inactivo',
}
export const etiquetaTipo = (t: string) => TIPOS[t] ?? t
export const etiquetaTipoContrato = (t: string) => (t === '' ? '' : (TIPOS_CONTRATO[t] ?? t))
export const etiquetaCubeta = (c: string) => CUBETAS[c] ?? c
export const etiquetaEstado = (e: string) => ESTADOS[e] ?? e
