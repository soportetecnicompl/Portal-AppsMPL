'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireAccionGoogle } from './google-guard'
import { logActivity } from './actions'
import { notifyITManagerChange } from './realtime'
import { tenantDeEmpresa } from '@/lib/google/tenants'
import { crearUsuario } from '@/lib/google/directorio'
import { proponerCorreo } from '@/lib/google/correo'
import { generarContrasena } from '@/lib/google/contrasena'
import type { TenantGoogle } from '@/lib/google/tipos'

// Se REUSAN los contratos de actions.ts en vez de redeclararlos: dos definiciones del mismo tipo
// en el mismo módulo divergen en cuanto alguien toque una.
import type { ResultadoCon } from './actions'

const PATH = '/portales/it-manager'

const revalidate = async () => {
  revalidatePath(PATH, 'layout')
  await notifyITManagerChange()
}

/** El mensaje cuando la empresa todavía no tiene Workspace conectado. No es un error de sistema. */
const SIN_TENANT =
  'Esa empresa no tiene Google Workspace conectado. Cargá su tenant en google_tenants para habilitar estas acciones.'

interface FilaEmpleado {
  id: string
  first_name: string
  last_name: string
  email: string
  empresa_id: string | null
}

/** Lee el empleado y su tenant, o devuelve el error que corresponde. */
async function empleadoYTenant(
  employeeId: string,
): Promise<{ error: string } | { empleado: FilaEmpleado; tenant: TenantGoogle }> {
  const db = getSupabase()
  const { data } = await db
    .from('employees')
    .select('id,first_name,last_name,email,empresa_id')
    .eq('id', employeeId)
    .maybeSingle()

  const empleado = data as FilaEmpleado | null
  if (!empleado) return { error: 'Ese empleado no existe' }

  // Un empleado sin empresa asignada no tiene de dónde sacar un tenant: mismo mensaje que
  // "esta empresa no tiene Workspace conectado", porque para quien opera la pantalla es el
  // mismo bloqueo.
  if (!empleado.empresa_id) return { error: SIN_TENANT }

  const tenant = await tenantDeEmpresa(empleado.empresa_id)
  if (!tenant) return { error: SIN_TENANT }

  return { empleado, tenant }
}

/** Lo que hay que mostrar en el formulario de alta antes de que el admin confirme. */
export async function correoSugerido(
  employeeId: string,
): Promise<ResultadoCon<{ correo: string; dominio: string; ou: string }>> {
  try {
    await requireAccionGoogle('alta')
    const ctx = await empleadoYTenant(employeeId)
    if ('error' in ctx) return { error: ctx.error }

    return {
      data: {
        correo: proponerCorreo(ctx.empleado.first_name, ctx.empleado.last_name, ctx.tenant.dominio),
        dominio: ctx.tenant.dominio,
        ou: ctx.tenant.ou_por_defecto,
      },
    }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

/**
 * Crea la cuenta de Google del empleado.
 *
 * La contraseña temporal vuelve en `data` y NO se guarda en ninguna parte: ni en la base, ni en
 * `activity_log`, ni en un log. La pantalla la muestra una vez; si se pierde, se resetea de nuevo.
 */
export async function altaGoogle(entrada: {
  employeeId: string
  correo: string
  ou?: string
}): Promise<ResultadoCon<{ correo: string; contrasena: string }>> {
  try {
    const { email: actor } = await requireAccionGoogle('alta')

    const ctx = await empleadoYTenant(entrada.employeeId)
    if ('error' in ctx) return { error: ctx.error }
    const { empleado, tenant } = ctx

    const correo = entrada.correo.trim().toLowerCase()
    if (!correo.endsWith(`@${tenant.dominio}`)) {
      return { error: `El correo tiene que terminar en @${tenant.dominio}` }
    }

    const contrasena = generarContrasena()
    await crearUsuario(tenant, {
      correo,
      nombre: empleado.first_name,
      apellido: empleado.last_name,
      contrasena,
      ou: entrada.ou?.trim() || tenant.ou_por_defecto,
    })

    // Se completa el correo del empleado SOLO si estaba vacío: si ya tenía otro, esa diferencia la
    // decide una persona mirando la ficha, no esta acción.
    //
    // Best-effort, igual que `logActivity`: la cuenta YA existe en Google y la contraseña ya está
    // en la mano, así que un fallo escribiendo esta columna no puede tumbar la acción entera.
    // Pero tampoco puede ser silencioso, o nadie se entera de por qué la ficha quedó sin correo.
    if (!empleado.email) {
      const { error } = await getSupabase()
        .from('employees')
        .update({ email: correo })
        .eq('id', empleado.id)
      if (error) {
        console.error('[google] no se pudo guardar el correo en la ficha del empleado', {
          employeeId: empleado.id, code: error.code, message: error.message,
        })
      }
    }

    await logActivity(actor, 'google_user_create', `Cuenta de Google creada: ${correo}`, {
      employeeId: empleado.id,
    })
    await revalidate()

    return { data: { correo, contrasena } }
  } catch (e) {
    return { error: (e as Error).message }
  }
}
