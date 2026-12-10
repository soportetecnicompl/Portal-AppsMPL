/**
 * Reglas puras de la checklist de firmas (sin imports de servidor: lo usan componentes de cliente).
 */

export type TipoProcesoChecklist = 'onboarding' | 'offboarding'

export interface TareaFirmaChecklist {
  id: string
  tipo: TipoProcesoChecklist
  carril: 'rrhh' | 'it'
  clave: string
  titulo: string
  descripcion: string
  orden: number
  obligatoria: boolean
  bloqueaCierre: boolean
  activo: boolean
  plantillaNombre: string
}

export interface NombreDelCatalogo {
  nombre: string
  empresas: string[]
  faltaEn: string[]
}

export interface EntradaTareaFirma {
  tipo: TipoProcesoChecklist
  carril: 'rrhh' | 'it'
  titulo: string
  descripcion: string
  orden: number
  obligatoria: boolean
  bloqueaCierre: boolean
  plantillaNombre: string
}

export const MAX_TITULO = 120
const MAX_CLAVE = 60

/** «Firma del reglamento» → 'firma_del_reglamento'. */
export function claveDesdeTitulo(titulo: string): string {
  return titulo
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, MAX_CLAVE)
    .replace(/_+$/g, '')
}

export function validarTareaFirma(
  e: unknown,
): { ok: true; valor: EntradaTareaFirma } | { ok: false; error: string } {
  if (typeof e !== 'object' || e === null) return { ok: false, error: 'Datos inválidos.' }
  const r = e as Record<string, unknown>

  const titulo = typeof r.titulo === 'string' ? r.titulo.trim() : ''
  if (!titulo) return { ok: false, error: 'El título es obligatorio.' }
  if (titulo.length > MAX_TITULO) return { ok: false, error: `El título no puede pasar de ${MAX_TITULO} caracteres.` }

  if (r.tipo !== 'onboarding' && r.tipo !== 'offboarding') return { ok: false, error: 'Tipo de proceso inválido.' }
  if (r.carril !== 'rrhh' && r.carril !== 'it') return { ok: false, error: 'Carril inválido.' }
  if (typeof r.orden !== 'number' || !Number.isInteger(r.orden) || r.orden < 0) {
    return { ok: false, error: 'El orden debe ser un entero mayor o igual a cero.' }
  }

  const plantillaNombre = typeof r.plantillaNombre === 'string' ? r.plantillaNombre.trim() : ''
  if (!plantillaNombre) return { ok: false, error: 'Elige la plantilla de firma.' }

  return {
    ok: true,
    valor: {
      tipo: r.tipo,
      carril: r.carril,
      titulo,
      descripcion: typeof r.descripcion === 'string' ? r.descripcion.trim() : '',
      orden: r.orden,
      obligatoria: r.obligatoria === true,
      bloqueaCierre: r.bloqueaCierre === true,
      plantillaNombre,
    },
  }
}
