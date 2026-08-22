'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireRrhhPerms } from './guard'
import { normalizarNombre } from './normalizar'
import { getDepartamentos } from './catalogos'

const RUTA = '/portales/rrhh'
const revalidar = () => revalidatePath(RUTA, 'layout')

type Resultado = { error: string } | { ok: true }

/**
 * Toda server action de RRHH llama a `requireRrhhPerms()` ANTES de tocar la base.
 *
 * No es ceremonia: una server action de Next es un endpoint HTTP real: cualquiera con la sesión
 * abierta puede invocarla directamente, sin pasar por la pantalla ni por el layout. El guard del
 * layout protege la navegación; esto protege la escritura. Es la misma razón por la que este
 * módulo no expone nada bajo app/api/rrhh: el matcher de middleware.ts excluye `api`, así que
 * un route handler quedaría con la service role key y sin ningún chequeo.
 */
async function exigirEdicion(): Promise<{ error: string } | { ok: true }> {
  const { perms } = await requireRrhhPerms()
  if (!perms.canEdit) return { error: 'No tienes permiso para editar los catálogos' }
  return { ok: true }
}

async function exigirBorrado(): Promise<{ error: string } | { ok: true }> {
  const { perms } = await requireRrhhPerms()
  if (!perms.canDelete) return { error: 'No tienes permiso para eliminar registros' }
  return { ok: true }
}

/**
 * Avisa si el nombre colisiona con un departamento existente de la misma empresa.
 *
 * El unique de la base ya lo impide, pero un error de constraint en pantalla dice
 * "duplicate key value violates unique constraint" y no ayuda a nadie. Y sobre todo: el backfill
 * dejó nombres derivados de texto libre, así que la colisión es el caso ESPERADO, no la
 * excepción — 'Producción' y 'Produccion ' son la misma cosa escrita distinto.
 */
async function nombreYaUsado(
  empresaId: string | null,
  nombre: string,
  excluirId?: string,
): Promise<boolean> {
  const norma = normalizarNombre(nombre)
  const existentes = await getDepartamentos({ incluirInactivos: true })
  return existentes.some(
    d =>
      d.id !== excluirId &&
      d.empresa_id === empresaId &&
      normalizarNombre(d.nombre) === norma,
  )
}

export async function crearDepartamento(datos: {
  empresa_id: string | null
  nombre: string
  sede: string
  centro_costo: string
}): Promise<Resultado> {
  const permitido = await exigirEdicion()
  if ('error' in permitido) return permitido

  const nombre = datos.nombre.trim()
  if (!nombre) return { error: 'El nombre del departamento es requerido' }
  if (await nombreYaUsado(datos.empresa_id, nombre)) {
    return { error: `Ya existe un departamento equivalente a "${nombre}" en esa empresa` }
  }

  const { error } = await getSupabase().from('rrhh_departamentos').insert({
    empresa_id: datos.empresa_id,
    nombre,
    sede: datos.sede,
    centro_costo: datos.centro_costo.trim(),
  })
  if (error) return { error: error.message }
  revalidar()
  return { ok: true }
}

export async function actualizarDepartamento(
  id: string,
  datos: { nombre?: string; sede?: string; centro_costo?: string; jefe_id?: string | null; activo?: boolean },
): Promise<Resultado> {
  const permitido = await exigirEdicion()
  if ('error' in permitido) return permitido

  const parche: Record<string, unknown> = {}
  if (datos.nombre !== undefined) {
    const nombre = datos.nombre.trim()
    if (!nombre) return { error: 'El nombre del departamento es requerido' }
    const actuales = await getDepartamentos({ incluirInactivos: true })
    const propio = actuales.find(d => d.id === id)
    if (propio && (await nombreYaUsado(propio.empresa_id, nombre, id))) {
      return { error: `Ya existe un departamento equivalente a "${nombre}" en esa empresa` }
    }
    parche.nombre = nombre
  }
  if (datos.sede !== undefined) parche.sede = datos.sede
  if (datos.centro_costo !== undefined) parche.centro_costo = datos.centro_costo.trim()
  if (datos.jefe_id !== undefined) parche.jefe_id = datos.jefe_id
  if (datos.activo !== undefined) parche.activo = datos.activo

  const sb = getSupabase()
  const { error } = await sb.from('rrhh_departamentos').update(parche).eq('id', id)
  if (error) return { error: error.message }

  // Al renombrar hay que propagar el nombre a la columna desnormalizada `dept` de su gente.
  // El trigger de la base solo se dispara cuando se toca la fila del EMPLEADO, no cuando cambia
  // el nombre del departamento: sin esto, IT Manager seguiría mostrando el nombre viejo en la
  // tabla, el reporte de costos y el selector de tickets hasta que alguien editara a cada
  // persona una por una.
  if (parche.nombre !== undefined) {
    const { error: errorDept } = await sb
      .from('employees')
      .update({ dept: parche.nombre as string })
      .eq('departamento_id', id)
    if (errorDept) return { error: errorDept.message }
  }

  revalidar()
  return { ok: true }
}

/**
 * Fusiona dos departamentos: mueve a todos los colaboradores del origen al destino y desactiva
 * el origen.
 *
 * Es la operación que hace usable el resultado del backfill. Sin ella, RRHH tendría que reasignar
 * empleado por empleado desde IT Manager para deshacer los duplicados que el texto libre dejó.
 *
 * El origen se DESACTIVA en vez de borrarse: cuando el Incremento 1 empiece a colgar historial
 * de movimientos del departamento, borrarlo dejaría referencias huérfanas.
 */
export async function fusionarDepartamentos(origenId: string, destinoId: string): Promise<Resultado> {
  const permitido = await exigirEdicion()
  if ('error' in permitido) return permitido
  if (origenId === destinoId) return { error: 'El departamento de origen y el de destino son el mismo' }

  const sb = getSupabase()
  const { error: errorMover } = await sb
    .from('employees')
    .update({ departamento_id: destinoId })
    .eq('departamento_id', origenId)
  if (errorMover) return { error: errorMover.message }

  const { error: errorBaja } = await sb
    .from('rrhh_departamentos')
    .update({ activo: false })
    .eq('id', origenId)
  if (errorBaja) return { error: errorBaja.message }

  revalidar()
  return { ok: true }
}

/** Asigna el departamento de un colaborador. Es cómo RRHH resuelve a los que el backfill dejó sin ligar. */
export async function asignarDepartamento(
  employeeId: string,
  departamentoId: string | null,
): Promise<Resultado> {
  const permitido = await exigirEdicion()
  if ('error' in permitido) return permitido

  const { error } = await getSupabase()
    .from('employees')
    .update({ departamento_id: departamentoId })
    .eq('id', employeeId)
  if (error) return { error: error.message }
  revalidar()
  return { ok: true }
}

/** Asigna la empresa de un colaborador. El backfill los dejó todos en la principal. */
export async function asignarEmpresa(employeeId: string, empresaId: string): Promise<Resultado> {
  const permitido = await exigirEdicion()
  if ('error' in permitido) return permitido

  const { error } = await getSupabase()
    .from('employees')
    .update({ empresa_id: empresaId })
    .eq('id', employeeId)
  if (error) return { error: error.message }
  revalidar()
  return { ok: true }
}

export async function crearPuesto(datos: {
  empresa_id: string | null
  departamento_id: string | null
  nombre: string
  descripcion: string
}): Promise<Resultado> {
  const permitido = await exigirEdicion()
  if ('error' in permitido) return permitido

  const nombre = datos.nombre.trim()
  if (!nombre) return { error: 'El nombre del puesto es requerido' }

  const { error } = await getSupabase().from('rrhh_puestos').insert({
    empresa_id: datos.empresa_id,
    departamento_id: datos.departamento_id,
    nombre,
    descripcion: datos.descripcion.trim(),
  })
  if (error) {
    return {
      error: error.code === '23505'
        ? `Ya existe un puesto equivalente a "${nombre}" en esa empresa`
        : error.message,
    }
  }
  revalidar()
  return { ok: true }
}

export async function actualizarPuesto(
  id: string,
  datos: { nombre?: string; descripcion?: string; departamento_id?: string | null; activo?: boolean },
): Promise<Resultado> {
  const permitido = await exigirEdicion()
  if ('error' in permitido) return permitido

  const parche: Record<string, unknown> = {}
  if (datos.nombre !== undefined) {
    const nombre = datos.nombre.trim()
    if (!nombre) return { error: 'El nombre del puesto es requerido' }
    parche.nombre = nombre
  }
  if (datos.descripcion !== undefined) parche.descripcion = datos.descripcion.trim()
  if (datos.departamento_id !== undefined) parche.departamento_id = datos.departamento_id
  if (datos.activo !== undefined) parche.activo = datos.activo

  const { error } = await getSupabase().from('rrhh_puestos').update(parche).eq('id', id)
  if (error) return { error: error.message }
  revalidar()
  return { ok: true }
}

export async function eliminarPuesto(id: string): Promise<Resultado> {
  const permitido = await exigirBorrado()
  if ('error' in permitido) return permitido

  const { error } = await getSupabase().from('rrhh_puestos').delete().eq('id', id)
  if (error) return { error: error.message }
  revalidar()
  return { ok: true }
}
