/**
 * Los datos que los documentos y los trámites piden de una empresa. Ninguno es obligatorio al crearla:
 * se puede dar de alta con el nombre y la lista marca lo que quedó pendiente de llenar.
 */
export const CAMPOS_EMPRESA = [
  { campo: 'razon_social', etiqueta: 'Razón social' },
  { campo: 'rtn', etiqueta: 'RTN' },
  { campo: 'direccion', etiqueta: 'Dirección' },
  { campo: 'ciudad', etiqueta: 'Ciudad' },
  { campo: 'telefono', etiqueta: 'Teléfono' },
  { campo: 'correo', etiqueta: 'Correo' },
  { campo: 'representante_nombre', etiqueta: 'Representante legal' },
  { campo: 'representante_identidad', etiqueta: 'Identidad del representante' },
  { campo: 'representante_cargo', etiqueta: 'Cargo del representante' },
] as const

export type CampoEmpresa = (typeof CAMPOS_EMPRESA)[number]['campo']

export function datosPendientes(empresa: Partial<Record<CampoEmpresa, string>>): string[] {
  return CAMPOS_EMPRESA.filter(c => !empresa[c.campo]?.trim()).map(c => c.etiqueta)
}
