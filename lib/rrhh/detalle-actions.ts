'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaA } from './alcance'
import { empresaDelColaborador } from './empresa-del-colaborador'
import { requireRrhhPerms } from './guard'
import { validarBeneficiarios, type DependienteBase } from './detalle'

const RUTA = '/portales/rrhh'
const revalidar = () => revalidatePath(RUTA, 'layout')

type Resultado = { error: string } | { ok: true }

/**
 * Escrituras del detalle del expediente: dependientes, educación e historial laboral.
 *
 * Ninguna es compensación, así que ninguna pide `canSeeCompensation` — solo `canEdit` y el
 * alcance. Y como en el resto del módulo, cada acción llama al guard antes de tocar la base:
 * una server action es un endpoint HTTP y el layout no la protege.
 *
 * ── Las tres tablas NO llevan `empresa_id`, y el corte de empresa igual tiene que existir ──
 * `rrhh_dependientes`, `rrhh_educacion` y `rrhh_historial_laboral` viajan con la PERSONA, no con
 * la empresa: los hijos de alguien y el empleo que tuvo antes de entrar al grupo no cambian
 * porque lo trasladen de MPL a AISA. Por eso quedaron fuera de `TABLAS_CON_EMPRESA` y de la
 * migración 20261121000001 (es la decisión D2, y `lib/empresas/tablas.ts` la fija con un test).
 *
 * Que la tabla no lleve empresa no quiere decir que la ESCRITURA no tenga que acotarse. El corte
 * que falta no está en la fila: está en la PERSONA. Por eso `exigir` lo pone acá abajo.
 */

/**
 * El guard de las siete acciones del detalle: permiso, alcance y ÁMBITO.
 *
 * ── El hueco que cierra (C-A5) ──
 * Hasta acá `exigir` comprobaba `canEdit`/`canDelete` y `alcanzaA(alcance, employeeId)`, y nada
 * más. `alcanzaA` con alcance `'todos'` —el de `admin_rrhh`, `analista_rrhh` y `auditor`—
 * devuelve TRUE PARA CUALQUIER ID del grupo, porque recorta de qué PERSONAS son las filas y no de
 * qué EMPRESAS. Resultado: un `admin_rrhh` cuyo ámbito es AISA podía agregar, editar y borrar
 * dependientes, estudios y empleos anteriores en la ficha de alguien de MPL Asesores con sólo
 * conocer su uuid. Ninguna de las tres tablas tiene `empresa_id`, así que no había consulta
 * acotada que lo frenara después.
 *
 * El corte es el mismo que usan solicitudes, incapacidades, trámites, documentos y el expediente:
 * resolver la persona POR EL ÁMBITO antes de tocar nada. `empresaDelColaborador` lee `employees`
 * —que sí lleva `empresa_id`— con `clienteConAmbito`, así que una persona de otra empresa no
 * vuelve. Se descarta la empresa que devuelve: acá no hay fila que etiquetar, sólo una persona
 * que autorizar.
 *
 * El mensaje es el MISMO que el del alcance, a propósito: distinguir «no es de tu empresa» de «no
 * es de tu equipo» confirma que esa persona existe. Es la misma decisión que en
 * `expediente-actions.ts`.
 */
async function exigir(employeeId: string, borrado = false): Promise<{ error: string } | { ok: true }> {
  const { perms, alcance, ambito } = await requireRrhhPerms()
  if (borrado ? !perms.canDelete : !perms.canEdit) {
    return { error: 'No tienes permiso para modificar el expediente' }
  }
  if (!alcanzaA(alcance, employeeId)) {
    return { error: 'Ese colaborador está fuera de tu alcance' }
  }
  const empresa = await empresaDelColaborador(clienteConAmbito(ambito), employeeId)
  if (!empresa.ok) return { error: 'Ese colaborador está fuera de tu alcance' }
  return { ok: true }
}

/**
 * Valida el reparto de beneficiarios contra el estado que quedaría DESPUÉS del cambio.
 *
 * Validar el estado actual no serviría: lo que importa es si el cambio deja el reparto cuadrado.
 * Se lee lo que hay, se aplica el cambio en memoria y se valida el resultado — así el mensaje
 * habla de lo que va a pasar y no de lo que ya pasaba.
 */
async function validarRepartoTras(
  employeeId: string,
  cambio: (actuales: DependienteBase[]) => DependienteBase[],
): Promise<{ error: string } | { ok: true }> {
  const { data, error } = await getSupabase()
    .from('rrhh_dependientes')
    .select('id,nombre,porcentaje,es_beneficiario,activo')
    .eq('employee_id', employeeId)
  if (error) return { error: `No se pudieron leer los dependientes: ${error.message}` }

  const actuales = (data ?? []) as unknown as (DependienteBase & { id: string })[]
  const validacion = validarBeneficiarios(cambio(actuales))
  if (!validacion.ok) return { error: validacion.error }
  return { ok: true }
}

export async function agregarDependiente(
  employeeId: string,
  datos: {
    nombre: string
    parentesco: string
    fecha_nacimiento?: string | null
    identidad?: string | null
    es_beneficiario?: boolean
    porcentaje?: number | null
  },
): Promise<Resultado> {
  const permitido = await exigir(employeeId)
  if ('error' in permitido) return permitido

  const nombre = datos.nombre.trim()
  if (!nombre) return { error: 'El nombre del dependiente es requerido' }

  if (datos.es_beneficiario) {
    const reparto = await validarRepartoTras(employeeId, actuales => [
      ...actuales,
      { nombre, porcentaje: datos.porcentaje ?? null, es_beneficiario: true, activo: true },
    ])
    if ('error' in reparto) return reparto
  }

  const { error } = await getSupabase().from('rrhh_dependientes').insert({
    employee_id: employeeId,
    nombre,
    parentesco: datos.parentesco,
    fecha_nacimiento: datos.fecha_nacimiento ?? null,
    identidad: datos.identidad?.trim() || null,
    es_beneficiario: datos.es_beneficiario ?? false,
    porcentaje: datos.es_beneficiario ? (datos.porcentaje ?? null) : null,
  })
  if (error) return { error: error.message }
  revalidar()
  return { ok: true }
}

export async function actualizarDependiente(
  employeeId: string,
  dependienteId: string,
  datos: { es_beneficiario?: boolean; porcentaje?: number | null; activo?: boolean },
): Promise<Resultado> {
  const permitido = await exigir(employeeId)
  if ('error' in permitido) return permitido

  const reparto = await validarRepartoTras(employeeId, actuales =>
    actuales.map(d =>
      (d as DependienteBase & { id: string }).id === dependienteId
        ? { ...d, ...datos, porcentaje: datos.porcentaje ?? d.porcentaje }
        : d,
    ),
  )
  if ('error' in reparto) return reparto

  const parche: Record<string, unknown> = {}
  if (datos.es_beneficiario !== undefined) {
    parche.es_beneficiario = datos.es_beneficiario
    // Dejar de ser beneficiario limpia el porcentaje: si quedara, la próxima designación
    // arrastraría un número que nadie eligió.
    if (!datos.es_beneficiario) parche.porcentaje = null
  }
  if (datos.porcentaje !== undefined) parche.porcentaje = datos.porcentaje
  if (datos.activo !== undefined) parche.activo = datos.activo

  const { error } = await getSupabase()
    .from('rrhh_dependientes')
    .update(parche)
    .eq('id', dependienteId)
    .eq('employee_id', employeeId)
  if (error) return { error: error.message }
  revalidar()
  return { ok: true }
}

export async function eliminarDependiente(employeeId: string, dependienteId: string): Promise<Resultado> {
  const permitido = await exigir(employeeId, true)
  if ('error' in permitido) return permitido

  const { error } = await getSupabase()
    .from('rrhh_dependientes')
    .delete()
    .eq('id', dependienteId)
    // El filtro por employee_id no es redundante: sin él, un id de otro colaborador borraría su
    // fila. Es la misma defensa que el borrado de documentos.
    .eq('employee_id', employeeId)
  if (error) return { error: error.message }
  revalidar()
  return { ok: true }
}

export async function agregarEducacion(
  employeeId: string,
  datos: { nivel: string; titulo: string; institucion: string; anio?: number | null },
): Promise<Resultado> {
  const permitido = await exigir(employeeId)
  if ('error' in permitido) return permitido

  const { error } = await getSupabase().from('rrhh_educacion').insert({
    employee_id: employeeId,
    nivel: datos.nivel,
    titulo: datos.titulo.trim(),
    institucion: datos.institucion.trim(),
    anio: datos.anio ?? null,
  })
  if (error) return { error: error.message }
  revalidar()
  return { ok: true }
}

export async function eliminarEducacion(employeeId: string, educacionId: string): Promise<Resultado> {
  const permitido = await exigir(employeeId, true)
  if ('error' in permitido) return permitido

  const { error } = await getSupabase()
    .from('rrhh_educacion').delete().eq('id', educacionId).eq('employee_id', employeeId)
  if (error) return { error: error.message }
  revalidar()
  return { ok: true }
}

export async function agregarEmpleoAnterior(
  employeeId: string,
  datos: {
    empresa: string; puesto: string
    desde?: string | null; hasta?: string | null; motivo_salida?: string
  },
): Promise<Resultado> {
  const permitido = await exigir(employeeId)
  if ('error' in permitido) return permitido

  const empresa = datos.empresa.trim()
  if (!empresa) return { error: 'El nombre de la empresa es requerido' }

  const { error } = await getSupabase().from('rrhh_historial_laboral').insert({
    employee_id: employeeId,
    empresa,
    puesto: datos.puesto.trim(),
    desde: datos.desde ?? null,
    hasta: datos.hasta ?? null,
    motivo_salida: datos.motivo_salida?.trim() ?? '',
  })
  if (error) return { error: error.message }
  revalidar()
  return { ok: true }
}

export async function eliminarEmpleoAnterior(employeeId: string, empleoId: string): Promise<Resultado> {
  const permitido = await exigir(employeeId, true)
  if ('error' in permitido) return permitido

  const { error } = await getSupabase()
    .from('rrhh_historial_laboral').delete().eq('id', empleoId).eq('employee_id', employeeId)
  if (error) return { error: error.message }
  revalidar()
  return { ok: true }
}
