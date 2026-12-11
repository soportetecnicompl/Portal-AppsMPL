import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { TABLA_PLANTILLAS } from '@/lib/plantillas/server'
import { esDeSistema } from '@/lib/plantillas/texto'
import type { NombreDelCatalogo, TareaFirmaChecklist, TextoDelCatalogo } from './checklist-firmas'

/** Tareas de firma de la checklist (catálogo global, ambos tipos de proceso). */
export async function getTareasFirmaChecklist(): Promise<
  { ok: true; tareas: TareaFirmaChecklist[] } | { ok: false; error: string }
> {
  try {
  const { data, error } = await getSupabase()
    .from('rrhh_plantilla_tareas')
    .select('id,tipo_proceso,carril,clave,titulo,descripcion,orden,obligatoria,bloquea_cierre,activo,plantilla_firma_nombre,plantilla_firma_tipo,plantilla_firma_codigo')
    .eq('clase', 'firma')
    .order('tipo_proceso')
    .order('carril')
    .order('orden')
  if (error) return { ok: false, error: error.message }

  const tareas = (data ?? []).map((f: Record<string, unknown>): TareaFirmaChecklist => ({
    id: f.id as string,
    tipo: f.tipo_proceso as TareaFirmaChecklist['tipo'],
    carril: f.carril as TareaFirmaChecklist['carril'],
    clave: f.clave as string,
    titulo: f.titulo as string,
    descripcion: (f.descripcion as string | null) ?? '',
    orden: f.orden as number,
    obligatoria: f.obligatoria as boolean,
    bloqueaCierre: f.bloquea_cierre as boolean,
    activo: f.activo as boolean,
    plantillaTipo: f.plantilla_firma_tipo === 'texto' ? 'texto' : 'pdf',
    plantillaNombre: (f.plantilla_firma_nombre as string | null) ?? '',
    plantillaCodigo: (f.plantilla_firma_codigo as string | null) ?? '',
  }))
  return { ok: true, tareas }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

/** Nombres de plantilla activos, con las empresas (activas) que los tienen y las que no. */
export async function getCatalogoNombres(): Promise<
  { ok: true; nombres: NombreDelCatalogo[] } | { ok: false; error: string }
> {
  try {
  const sb = getSupabase()
  // faltaEn considera solo empresas activas a propósito: una empresa inactiva no debe verse como un hueco permanente.
  const [emp, pl] = await Promise.all([
    sb.from('rrhh_empresas').select('id,nombre').eq('activo', true).order('nombre'),
    sb.from('rrhh_plantillas_firma').select('empresa_id,nombre').eq('activa', true),
  ])
  if (emp.error) return { ok: false, error: emp.error.message }
  if (pl.error) return { ok: false, error: pl.error.message }

  const empresas = (emp.data ?? []) as Array<{ id: string; nombre: string }>
  const nombreEmpresa = new Map(empresas.map(e => [e.id, e.nombre]))
  const porNombre = new Map<string, Set<string>>()
  for (const p of (pl.data ?? []) as Array<{ empresa_id: string; nombre: string }>) {
    const e = nombreEmpresa.get(p.empresa_id)
    if (!e) continue
    const set = porNombre.get(p.nombre) ?? new Set<string>()
    set.add(e)
    porNombre.set(p.nombre, set)
  }

  const nombres = [...porNombre.entries()]
    .map(([nombre, set]): NombreDelCatalogo => ({
      nombre,
      empresas: empresas.filter(e => set.has(e.nombre)).map(e => e.nombre),
      faltaEn: empresas.filter(e => !set.has(e.nombre)).map(e => e.nombre),
    }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  return { ok: true, nombres }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

/** Plantillas de texto libre activas, con las empresas (activas) que las tienen y las que no. */
export async function getCatalogoTextos(): Promise<
  { ok: true; textos: TextoDelCatalogo[] } | { ok: false; error: string }
> {
  try {
    const sb = getSupabase()
    const [emp, pl] = await Promise.all([
      sb.from('rrhh_empresas').select('id,nombre').eq('activo', true).order('nombre'),
      sb.from(TABLA_PLANTILLAS).select('empresa_id,codigo,titulo').eq('activa', true).like('codigo', 'libre_%'),
    ])
    if (emp.error) return { ok: false, error: emp.error.message }
    if (pl.error) return { ok: false, error: pl.error.message }

    const empresas = (emp.data ?? []) as Array<{ id: string; nombre: string }>
    const ordenEmpresa = new Map(empresas.map((e, i) => [e.id, i]))
    const porCodigo = new Map<string, Array<{ empresa: number; titulo: string }>>()
    for (const p of (pl.data ?? []) as Array<{ empresa_id: string; codigo: string; titulo: string }>) {
      const i = ordenEmpresa.get(p.empresa_id)
      if (i === undefined || esDeSistema(p.codigo) || !p.codigo.startsWith('libre_')) continue
      const lista = porCodigo.get(p.codigo) ?? []
      lista.push({ empresa: i, titulo: p.titulo })
      porCodigo.set(p.codigo, lista)
    }

    const textos = [...porCodigo.entries()]
      .map(([codigo, lista]): TextoDelCatalogo => {
        const idx = new Set(lista.map(l => l.empresa))
        const primera = [...lista].sort((a, b) => a.empresa - b.empresa)[0]
        return {
          codigo,
          titulo: primera.titulo,
          empresas: empresas.filter((_, i) => idx.has(i)).map(e => e.nombre),
          faltaEn: empresas.filter((_, i) => !idx.has(i)).map(e => e.nombre),
        }
      })
      .sort((a, b) => a.titulo.localeCompare(b.titulo, 'es'))
    return { ok: true, textos }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}
