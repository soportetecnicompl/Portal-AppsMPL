import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { ambitoVarias } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'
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

/**
 * Nombres de plantilla activos, con las empresas (activas) que los tienen y las que no.
 *
 * `rrhh_plantillas_firma` es de tenant: se lee por el cliente con ámbito, nunca con `.from()`.
 * Recibe las `empresas` que ya devolvió el guard (las del usuario, activas) y el ámbito es esa
 * lista explícita —el consolidado de SUS empresas, no la empresa activa—, porque la pregunta
 * («¿en cuáles de mis empresas falta esta plantilla?») es de todas ellas. Así un usuario no ve
 * ni los nombres de plantilla ni las empresas que no le corresponden.
 */
export async function getCatalogoNombres(empresasDelUsuario: Empresa[]): Promise<
  { ok: true; nombres: NombreDelCatalogo[] } | { ok: false; error: string }
> {
  try {
  // faltaEn considera solo empresas activas a propósito: una empresa inactiva no debe verse como un hueco permanente.
  const empresas = empresasDelUsuario
    .filter(e => e.activo)
    .map(e => ({ id: e.id, nombre: e.nombre }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  if (empresas.length === 0) return { ok: true, nombres: [] }

  const db = clienteConAmbito(ambitoVarias(empresas.map(e => e.id)))
  const pl = await db.tabla('rrhh_plantillas_firma', 'empresa_id,nombre').eq('activa', true)
  if (pl.error) return { ok: false, error: pl.error.message }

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

/**
 * Plantillas de texto libre activas, con las empresas (activas) que las tienen y las que no.
 *
 * Mismo molde que `getCatalogoNombres`: `rrhh_plantillas_documento` es de tenant y se lee por el
 * cliente con ámbito, con el consolidado de las `empresas` del usuario que devolvió el guard.
 */
export async function getCatalogoTextos(empresasDelUsuario: Empresa[]): Promise<
  { ok: true; textos: TextoDelCatalogo[] } | { ok: false; error: string }
> {
  try {
    // Solo empresas activas, como en getCatalogoNombres: una inactiva no es un hueco permanente.
    const empresas = empresasDelUsuario
      .filter(e => e.activo)
      .map(e => ({ id: e.id, nombre: e.nombre }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
    if (empresas.length === 0) return { ok: true, textos: [] }

    const db = clienteConAmbito(ambitoVarias(empresas.map(e => e.id)))
    // El cliente con ámbito no expone `.like`: el filtro `libre_%` se aplica abajo, fila por fila.
    const pl = await db.tabla(TABLA_PLANTILLAS, 'empresa_id,codigo,titulo').eq('activa', true)
    if (pl.error) return { ok: false, error: pl.error.message }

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
