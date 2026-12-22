/**
 * Una empresa del grupo.
 *
 * Es la misma fila que `Empresa` de lib/rrhh/types.ts, más `codigo`. Vive acá porque desde el
 * multiempresa la empresa dejó de ser un catálogo de RRHH y pasó a ser el eje de todo el portal.
 * `lib/rrhh/types.ts` la re-exporta desde acá para no romper a sus consumidores.
 */
export interface Empresa {
  id: string
  nombre: string
  razon_social: string
  rtn: string
  /** Código corto (MPL, AISA, ACC): lo que entra en una tabla apretada o en un CSV. */
  codigo: string
  es_principal: boolean
  activo: boolean
  created_at: string
  updated_at: string
}

/**
 * La empresa con sus datos legales y de contacto. Aparte de `COLUMNAS_EMPRESA` a propósito: esa lista
 * la lee todo el portal, y estos campos solo los necesita la pantalla de administración.
 */
export interface EmpresaCompleta extends Empresa {
  direccion?: string
  ciudad?: string
  telefono?: string
  correo?: string
  representante_nombre?: string
  representante_identidad?: string
  representante_cargo?: string
}

export const COLUMNAS_EMPRESA =
  'id,nombre,razon_social,rtn,codigo,es_principal,activo,created_at,updated_at'
