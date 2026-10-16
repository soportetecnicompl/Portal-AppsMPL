'use server'
import { z } from 'zod'
import { ErrorRrhh, miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { normalizarConsulta, type ResultadosBusqueda } from './buscador'
import { buscarEnRrhh } from './buscador-server'

/**
 * El buscador de RRHH. Una Server Action es un endpoint público: quien busca (correo, rol, alcance y
 * ámbito) sale SIEMPRE de la sesión del guard, nunca de un parámetro. Una consulta demasiado corta no
 * llama al guard ni a la base. Este archivo solo exporta acciones async.
 */

const consultaSchema = z.string().max(200)
const SIN_ACCESO = 'No tenés acceso al buscador de Recursos Humanos'

export async function buscarRrhh(
  consulta: unknown,
): Promise<{ ok: true; resultados: ResultadosBusqueda } | { ok: false; error: string }> {
  const parsed = consultaSchema.safeParse(consulta)
  if (!parsed.success) return { ok: false, error: 'La búsqueda no es válida' }
  const q = normalizarConsulta(parsed.data)
  if (q === null) return { ok: true, resultados: { pantallas: [], personas: [], solicitudes: [] } }
  try {
    const ctx = await requireRrhhPerms()
    // En alcance propio el guard ya resolvió quién es: no se vuelve a pedir.
    const miId = ctx.alcance.tipo === 'propio' ? ctx.alcance.employeeId : await miColaboradorId(ctx.email)
    return { ok: true, resultados: await buscarEnRrhh(ctx, miId, q) }
  } catch (e) {
    if (e instanceof ErrorRrhh) return { ok: false, error: SIN_ACCESO }
    throw e
  }
}
