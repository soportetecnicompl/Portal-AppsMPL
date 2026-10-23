'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { alcanzaAEmpresa, ambitoUna } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { resolverContextoEmpresa } from '@/lib/empresas/guard'
import { logActivity } from '@/lib/it-manager/activity'
import { requireSuperAdmin } from '@/lib/portal-admin/guard'
import { escribirCalendario, reiniciarIntentosConError } from './calendario-config-server'

/**
 * Configurar el calendario compartido "Ausencias MPL" de una empresa y reintentar sus eventos en
 * error (Task 15). Solo un super administrador ACTIVO, comprobado ANTES de mirar la entrada.
 *
 * La empresa tiene que estar activa y en el ámbito de quien guarda (`resolverContextoEmpresa`): un
 * super admin ve todas las activas, pero si eligió una sola en el selector, solo esa. Editar esta
 * configuración no da acceso a ningún dato de solicitudes.
 *
 * Errores fijos: ni el mensaje de la base ni el del guard salen de acá. Este archivo solo exporta
 * acciones async.
 */

const RUTA = '/portales/rrhh/catalogos'

const SOLO_SUPER_ADMIN = 'Solo un super administrador configura el calendario de ausencias.'
const EMPRESA_INVALIDA = 'La empresa no existe, está inactiva o no está a tu alcance.'
const NO_SE_PUDO_GUARDAR = 'No se pudo guardar la configuración. Inténtalo de nuevo.'
const NO_SE_PUDO_REINTENTAR = 'No se pudieron reintentar los eventos. Inténtalo de nuevo.'
const ID_VACIO = 'Escribe el ID del calendario.'
const ID_CON_ESPACIOS = 'El ID del calendario no lleva espacios.'
const ID_INVALIDO =
  'El ID del calendario no tiene un formato válido: cópialo de la configuración del calendario en Google.'
const ID_SIN_ARROBA = 'Pega el ID del calendario «Ausencias MPL», que termina en @group.calendar.google.com.'

/**
 * Lo que se acepta como id de un calendario de Google: de 5 a 256 caracteres entre letras, dígitos y
 * `. _ % + @ -`. Cubre el id de un calendario secundario (`c_<hex>@group.calendar.google.com`, el
 * caso real de "Ausencias MPL") y el de un calendario personal (un correo). No comprueba que exista:
 * eso lo dice Google la primera vez que se escribe un evento.
 *
 * Además tiene que llevar `@`: así se rechaza `primary` (el alias del calendario personal de la cuenta
 * que suplanta, que NO es el compartido) y cualquier pegado a medias del id.
 */
const FORMATO_ID = /^[A-Za-z0-9._%+@-]{5,256}$/

const entradaSchema = z.strictObject({
  empresaId: z.uuidv4({ error: EMPRESA_INVALIDA }),
  calendarId: z.string({ error: ID_VACIO })
    .min(1, { error: ID_VACIO })
    .refine(v => !/\s/.test(v), { error: ID_CON_ESPACIOS, abort: true })
    .regex(FORMATO_ID, { error: ID_INVALIDO })
    .refine(v => v.includes('@'), { error: ID_SIN_ARROBA }),
})

type Fallo = { ok: false; error: string }

/** El correo del super admin activo, o el fallo fijo. Cualquier error del guard es el mismo fallo. */
async function soloSuperAdmin(): Promise<{ ok: true; email: string } | Fallo> {
  try {
    return { ok: true, email: await requireSuperAdmin() }
  } catch {
    return { ok: false, error: SOLO_SUPER_ADMIN }
  }
}

/** ¿La empresa está activa y en el ámbito del actor? Lanza si el ámbito no se puede resolver. */
async function empresaAlAlcance(email: string, empresaId: string): Promise<{ id: string; nombre: string } | null> {
  const { ambito, empresas } = await resolverContextoEmpresa(email)
  if (!alcanzaAEmpresa(ambito, empresaId)) return null
  return empresas.find(e => e.id === empresaId) ?? null
}

export async function guardarCalendarioCompartido(
  empresaId: string,
  calendarId: string,
): Promise<{ ok: true } | Fallo> {
  const guard = await soloSuperAdmin()
  if (!guard.ok) return guard

  const parsed = entradaSchema.safeParse({ empresaId, calendarId })
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? ID_INVALIDO }

  try {
    const empresa = await empresaAlAlcance(guard.email, parsed.data.empresaId)
    if (!empresa) return { ok: false, error: EMPRESA_INVALIDA }
    if (!(await escribirCalendario(empresa.id, parsed.data.calendarId))) return { ok: false, error: NO_SE_PUDO_GUARDAR }

    // Configuración, no un dato personal: la empresa y que se cambió. Best-effort (no lanza).
    await logActivity(
      clienteConAmbito(ambitoUna(empresa.id)), empresa.id, guard.email, 'google_calendar_config',
      `Calendario compartido de ausencias configurado para ${empresa.nombre}`,
    )
  } catch {
    return { ok: false, error: NO_SE_PUDO_GUARDAR }
  }
  revalidatePath(RUTA)
  return { ok: true }
}

export async function reintentarEventosDeEmpresa(
  empresaId: string,
): Promise<{ ok: true; reintentados: number } | Fallo> {
  const guard = await soloSuperAdmin()
  if (!guard.ok) return guard

  const parsed = z.uuidv4().safeParse(empresaId)
  if (!parsed.success) return { ok: false, error: EMPRESA_INVALIDA }

  let reintentados: number
  try {
    const empresa = await empresaAlAlcance(guard.email, parsed.data)
    if (!empresa) return { ok: false, error: EMPRESA_INVALIDA }
    reintentados = await reiniciarIntentosConError(empresa.id)
  } catch {
    return { ok: false, error: NO_SE_PUDO_REINTENTAR }
  }
  revalidatePath(RUTA)
  return { ok: true, reintentados }
}
