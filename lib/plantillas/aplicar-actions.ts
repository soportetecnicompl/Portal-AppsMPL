'use server'
import { revalidatePath } from 'next/cache'
import { motivoSinEmpresaActiva } from '@/lib/empresas/ambito'
import type { Resultado } from '@/lib/firma/emision'
import { exigirGestorPlantillas } from './gestores-server'
import { aplicarAPersonas, type OrigenAplicar, type ResultadoPersona } from './aplicar-server'

/**
 * Pide la firma de una plantilla a las personas elegidas. El permiso se corta primero; las entradas
 * llegan como `unknown` y se normalizan a locales tipados antes de usarse. El tope de personas lo
 * aplica `aplicarAPersonas`.
 */

function normalizarOrigen(origen: unknown): OrigenAplicar | null {
  if (typeof origen !== 'object' || origen === null) return null
  const o = origen as Record<string, unknown>
  if (o.tipo === 'texto' && typeof o.codigo === 'string' && o.codigo.trim() !== '') {
    return { tipo: 'texto', codigo: o.codigo }
  }
  if (o.tipo === 'pdf' && typeof o.plantillaId === 'string' && o.plantillaId.trim() !== '') {
    return { tipo: 'pdf', plantillaId: o.plantillaId }
  }
  return null
}

function normalizarIds(ids: unknown): string[] | null {
  if (!Array.isArray(ids)) return null
  const out: string[] = []
  for (const i of ids) {
    if (typeof i !== 'string' || i.trim() === '') return null
    out.push(i)
  }
  return out
}

export async function aplicarPlantilla(
  origen: unknown, employeeIds: unknown,
): Promise<Resultado<{ resultados: ResultadoPersona[] }>> {
  const permiso = await exigirGestorPlantillas()
  if (!permiso.ok) return permiso
  const { ctx } = permiso
  const motivo = motivoSinEmpresaActiva(ctx.ambito)
  if (motivo) return { ok: false, error: motivo }

  const org = normalizarOrigen(origen)
  if (!org) return { ok: false, error: 'La plantilla elegida no es válida' }
  const ids = normalizarIds(employeeIds)
  if (!ids) return { ok: false, error: 'La lista de personas no es válida' }

  try {
    const r = await aplicarAPersonas(ctx, org, ids)
    if (!r.ok) return r
    revalidatePath('/portales/rrhh', 'layout')
    return { ok: true, resultados: r.resultados }
  } catch (e) {
    console.error('Plantillas: no se pudo aplicar la plantilla:', e instanceof Error ? e.message : e)
    return { ok: false, error: 'No se pudo pedir la firma; inténtalo de nuevo' }
  }
}
