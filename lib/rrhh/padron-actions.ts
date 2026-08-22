'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireRrhhPerms } from './guard'
import { validarAlta, type DatosAlta } from './padron'
import { COLUMNAS_COLABORADOR, type Colaborador } from './types'

const RUTA = '/portales/rrhh'
const revalidar = () => revalidatePath(RUTA, 'layout')

/**
 * El alta del colaborador. La escritura que le faltaba a RRHH.
 *
 * ── Por qué esta acción es el prerrequisito del Incremento 3 ──
 * Hasta acá, `lib/rrhh/` no tenía un solo `insert` sobre `employees`: el padrón que RRHH
 * administra solo se podía alimentar desde IT Manager. MPL decidió invertirlo — *"IT debe
 * alimentarse de los empleados de RRHH"* — y esta acción es la que lo hace posible. Hasta que
 * exista y esté verificada, no se le puede quitar a IT su formulario de alta, o el portal se queda
 * sin ninguna forma de contratar a nadie.
 *
 * ── La validación NO vive acá ──
 * Vive en `lib/rrhh/padron.ts`, que es puro y está probado. Acá queda solo lo que necesita la base:
 * el permiso, el correo duplicado y el insert.
 */

type Resultado =
  | { ok: true; colaborador: Colaborador }
  /** Un alta que choca con alguien que ya existe. Lleva a quién, para poder ofrecer su ficha. */
  | { ok: false; error: string; duplicado: { id: string; nombre: string; activo: boolean } }
  | { ok: false; error: string; duplicado?: undefined }

export async function crearColaborador(datos: Partial<DatosAlta>): Promise<Resultado> {
  const { perms, alcance } = await requireRrhhPerms()

  if (!perms.canCreate) return { ok: false, error: 'No tenés permiso para dar de alta colaboradores' }

  // El alta toca el padrón completo, no una fila que ya exista, así que el alcance no se puede
  // aplicar como filtro: hay que exigirlo entero. Una jefatura tiene canCreate para registrar
  // SOLICITUDES de su equipo (Incremento 2), no para incorporar gente nueva a la empresa.
  if (alcance.tipo !== 'todos') {
    return {
      ok: false,
      error: 'Dar de alta a un colaborador es una operación de Recursos Humanos: incorpora a ' +
        'alguien al padrón de toda la empresa, no a un equipo.',
    }
  }

  const hoy = new Date().toISOString().slice(0, 10)
  const validacion = validarAlta(datos, hoy)
  if (!validacion.ok) return { ok: false, error: validacion.error }
  const fila = validacion.fila

  const sb = getSupabase()

  // ── El correo duplicado, comprobado ANTES ──
  //
  // `employees.email` es UNIQUE, así que la base lo rechazaría igual — pero con un 23505 de
  // PostgREST que en pantalla no dice nada útil. Y el caso real no es un error de dedo: es alguien
  // recontratado, o alguien que RRHH cree nuevo y ya está en el padrón porque IT lo creó antes de
  // este incremento. A esa persona hay que mandarla a su ficha, no crearle una segunda fila.
  const { data: existente, error: errorBusqueda } = await sb
    .from('employees')
    .select('id,first_name,last_name,status')
    .eq('email', fila.email)
    .maybeSingle()

  // Un fallo de la BÚSQUEDA no se puede confundir con "no existe": seguir adelante convertiría un
  // error de red en un intento de insert que la base rechazaría con un mensaje peor.
  if (errorBusqueda) {
    return { ok: false, error: `No se pudo comprobar si el correo ya existe: ${errorBusqueda.message}` }
  }

  if (existente) {
    const e = existente as unknown as {
      id: string; first_name: string; last_name: string; status: string
    }
    const nombre = `${e.first_name} ${e.last_name}`
    const activo = e.status === 'active'
    return {
      ok: false,
      error: activo
        ? `${nombre} ya está en el padrón con ese correo.`
        : `${nombre} ya está en el padrón con ese correo, como inactivo. Si vuelve a la empresa, ` +
          `reactivá su ficha en vez de crear una segunda: así conserva su antigüedad y su expediente.`,
      duplicado: { id: e.id, nombre, activo },
    }
  }

  // `dept` NO se manda: la sincroniza el trigger `b_rrhh_sincronizar_dept` desde
  // `departamento_id`. Y `empresa_id` en null lo resuelve `a_rrhh_empresa_por_defecto`, que pone
  // la empresa principal. Las dos cosas están probadas contra un Postgres real.
  const { data, error } = await sb
    .from('employees')
    .insert(fila)
    .select(COLUMNAS_COLABORADOR)
    .maybeSingle()

  if (error || !data) {
    return { ok: false, error: `No se pudo dar de alta: ${error?.message ?? 'sin datos'}` }
  }

  // La bitácora unificada de §4.5 del spec: la historia de una persona empieza acá.
  await sb.from('activity_log').insert({
    type: 'onboarding',
    description: `Alta de ${fila.first_name} ${fila.last_name} en el padrón — ingreso ${fila.start_date}`,
    employee_id: (data as unknown as Colaborador).id,
  })

  revalidar()
  // También la vista de empleados de IT Manager, que lee el mismo padrón.
  revalidatePath('/portales/it-manager', 'layout')
  return { ok: true, colaborador: data as unknown as Colaborador }
}
