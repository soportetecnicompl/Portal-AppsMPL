import 'server-only'
import { exigirModuloHabilitado } from '@/lib/portal-admin/modulos-server'
import { auth } from '@/auth'
import { getPortalUserByEmail, getPortalRoleByKey } from '@/lib/portal-admin/queries'
import { getSupabase } from '@/lib/supabase/server'
import { componerPerms, rolDeClave, type Perms, type RrhhRole } from './permissions'
import {
  alcanceEquipo,
  alcancePropio,
  alcanceTodos,
  cadenaDeMando,
  normalizarEmail,
  tipoAlcanceDeRol,
  type Alcance,
} from './alcance'
import { COLUMNAS_MANDO, type AristaMando } from './types'
import { ErrorEmpresa, resolverContextoEmpresa } from '@/lib/empresas/guard'
import type { Ambito } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'

export type { Alcance } from './alcance'

const PORTAL_ID = 'rrhh'

/**
 * A qué rol de rrhh se traduce `is_super_admin`.
 *
 * En los otros cuatro módulos la línea es `isSuperAdmin ? 'admin' : access.role`. Aquí la clave
 * del rol administrador es 'admin_rrhh', no 'admin': si se dejara 'admin',
 * `getPortalRoleByKey('rrhh','admin')` devolvería null y el super admin caería siempre al fallback
 * de código — un comportamiento decidido por accidente al elegir el nombre de la clave.
 */
const ROL_SUPER_ADMIN: RrhhRole = 'admin_rrhh'

/**
 * Respuesta a la pregunta abierta §11.5 del spec: ¿`is_super_admin` implica ver salarios?
 *
 * Decisión: SÍ, y es una sola constante para que revertirla sea una línea. El motivo es que hoy
 * el super admin es quien administra `portal_roles` y `user_portal_access` (app/portales/admin
 * exige `is_super_admin` estricto), así que podría concederse el permiso a sí mismo en dos clics;
 * negárselo en TypeScript sería teatro, no una barrera. Si la respuesta del negocio es "no",
 * poner esto en false: el super admin conserva todo lo demás y pierde solo la compensación.
 */
// El tipo `boolean` es explícito a propósito: sin él TypeScript infiere el literal `true` y el
// bloque que apaga la compensación queda inalcanzable por tipos, o sea que deja de ser un
// interruptor y pasa a ser código muerto.
export const SUPER_ADMIN_VE_COMPENSACION: boolean = true

/**
 * Tope de filas del organigrama que se traen para resolver el alcance 'equipo'.
 *
 * No es una optimización, es la condición que sostiene la decisión de caminar la cadena de mando
 * en TypeScript (ver lib/rrhh/alcance.ts). Si el padrón supera este tope, la lista llegaría
 * truncada y una jefatura vería un equipo incompleto SIN ningún error: por eso se lanza en vez de
 * seguir. Ese día toca bajar la caminata a una función de Postgres con la CTE recursiva.
 */
export const LIMITE_PADRON = 2000

export type MotivoRrhh = 'no_autenticado' | 'sin_acceso' | 'sin_vinculo' | 'padron_excedido' | 'sin_empresas'

/**
 * Error del guard con el motivo distinguible.
 *
 * Importa la distinción: 'sin_acceso' se resuelve con un redirect a /portales?sin_acceso=rrhh,
 * mientras 'sin_vinculo' es un problema de datos (un usuario del portal que no es empleado) y
 * redirigir por eso mandaría a la persona a una pantalla que no explica nada.
 */
export class ErrorRrhh extends Error {
  constructor(public readonly motivo: MotivoRrhh, mensaje: string) {
    super(mensaje)
    this.name = 'ErrorRrhh'
  }
}

export interface ContextoRrhh {
  email: string
  perms: Perms
  alcance: Alcance
  /**
   * De qué empresas son las filas. Encadenado con el alcance: el ámbito recorta de qué EMPRESAS,
   * el alcance de qué PERSONAS. Una jefatura de AISA ve `su equipo ∩ AISA`.
   */
  ambito: Ambito
  /** Para el selector de la franja. Ya está leído acá, así que el layout no lo pide de nuevo. */
  empresas: Empresa[]
  puedeVerConsolidado: boolean
}

/**
 * Puerta de entrada del módulo. Mismo molde que lib/reclamos/guard.ts —el patrón más reciente del
 * repo— con dos cosas más: los dos permisos nuevos y el Alcance.
 *
 * Se llama en cada server action y en cada server component, igual que `requireReclamosPerms`.
 * El layout de app/portales/rrhh sigue haciendo su propio chequeo con redirect: el layout protege
 * el árbol de rutas, este guard protege cada lectura y cada escritura.
 */
export async function requireRrhhPerms(): Promise<ContextoRrhh> {
  const session = await auth()
  const email = session?.user?.email
  if (!email) throw new ErrorRrhh('no_autenticado', 'No autenticado')

  // Un módulo deshabilitado desde Administración no abre para nadie. Va antes de resolver permisos.
  await exigirModuloHabilitado(PORTAL_ID)

  const portalUser = await getPortalUserByEmail(email)

  // `active` REVOCA. Hasta ahora esta columna sólo servía para no quedarse sin super admin, así que
  // desactivar a alguien no le quitaba nada: seguía entrando y viendo lo mismo. Con gente invitada
  // de fuera del dominio eso deja de ser tolerable — para ellos la invitación es lo único que los
  // deja entrar, y desactivarla tiene que bastar. Se comprueba ANTES que el super admin: un super
  // admin desactivado tampoco pasa.
  if (portalUser && !portalUser.active) {
    throw new ErrorRrhh('sin_acceso', 'Tu usuario del portal está desactivado')
  }

  const isSuperAdmin = portalUser?.is_super_admin ?? false
  const access = portalUser?.access?.find(a => a.portal_id === PORTAL_ID)
  if (!isSuperAdmin && !access) {
    throw new ErrorRrhh('sin_acceso', 'Sin acceso al portal de Recursos Humanos')
  }

  // `rolDeClave` en vez de `as RrhhRole`: una clave desconocida baja a 'colaborador' (alcance
  // propio, cero escrituras) en lugar de heredar permisos por descarte.
  const role: RrhhRole = isSuperAdmin ? ROL_SUPER_ADMIN : rolDeClave(access?.role)

  const dbRole = await getPortalRoleByKey(PORTAL_ID, role)
  // Las columnas que pueden no existir todavía en la base (`can_approve`, las dos de RRHH) caen al
  // fallback de código dentro de `componerPerms`, que comparte esta composición con otros lectores.
  const perms: Perms = componerPerms(role, dbRole)

  if (isSuperAdmin && !SUPER_ADMIN_VE_COMPENSACION) {
    perms.canSeeCompensation = false
    perms.canPayroll = false
  }

  const alcance = await resolverAlcance(email, role)

  // El ámbito se resuelve acá y no en cada consulta: una vez por petición, en la puerta.
  // `ErrorEmpresa` se traduce a `ErrorRrhh` para que el layout siga distinguiendo un solo tipo de
  // error y no tenga que conocer el módulo de empresas.
  let contextoEmpresa
  try {
    contextoEmpresa = await resolverContextoEmpresa(email)
  } catch (e) {
    if (e instanceof ErrorEmpresa && e.motivo === 'sin_empresas') {
      throw new ErrorRrhh('sin_empresas', e.message)
    }
    throw e
  }

  return {
    email,
    perms,
    alcance,
    ambito: contextoEmpresa.ambito,
    empresas: contextoEmpresa.empresas,
    puedeVerConsolidado: contextoEmpresa.puedeVerConsolidado,
  }
}

/**
 * De qué filas se compone el alcance de este usuario.
 *
 * El vínculo entre el usuario del portal y el colaborador es el CORREO, y nada más: `portal_users`
 * y `employees` son tablas distintas, sin FK ni columna que las una (ambas tienen `email` con
 * UNIQUE). Por eso:
 *
 *  - Los roles de alcance 'todos' (admin_rrhh, analista_rrhh, auditor) NO necesitan estar en
 *    `employees`. Un contador externo o una cuenta de servicio puede administrar RRHH sin ser
 *    empleado. Se resuelve sin tocar la tabla.
 *  - Los roles 'equipo' y 'propio' SÍ lo necesitan: sin fila en `employees` no hay a quién
 *    referirse. Ahí se lanza 'sin_vinculo' en vez de degradar a una lista vacía, porque una lista
 *    vacía se lee en pantalla como "no hay datos" y esto es una configuración incompleta.
 *  - Caso real del padrón: `soportetecnico@mpl.hn` está en las dos tablas (super admin y
 *    empleado); `rrhh@mpl.hn` (la jefatura de RRHH) está en `employees` pero todavía no en
 *    `portal_users`, así que necesita fila y acceso antes de poder entrar.
 */
async function resolverAlcance(email: string, role: RrhhRole): Promise<Alcance> {
  if (tipoAlcanceDeRol(role) === 'todos') return alcanceTodos()

  const employeeId = await getEmployeeIdPorEmail(email)
  if (!employeeId) {
    throw new ErrorRrhh(
      'sin_vinculo',
      `El usuario ${email} no está vinculado a un colaborador: el rol "${role}" necesita una fila en employees con ese mismo correo`,
    )
  }

  if (tipoAlcanceDeRol(role) === 'propio') return alcancePropio(employeeId)

  const aristas = await getAristasMando()
  return alcanceEquipo(cadenaDeMando(aristas, employeeId))
}

/**
 * Qué colaborador ES quien consulta, o null si no está en el padrón.
 *
 * El autoservicio necesita esto y el alcance no lo da: un rol de alcance 'todos' alcanza a TODAS
 * las personas pero no dice cuál de ellas es. Y puede no ser ninguna — un contador externo o una
 * cuenta de servicio administra RRHH sin ser empleado (ver `resolverAlcance`), y ahí null es la
 * respuesta correcta, no un error.
 *
 * No abre ningún camino de lectura: devuelve un id y nada más. Todo lo que se lea después sigue
 * pasando por `alcanzaA` o `aplicarAlcance`, así que aunque se llamara con el correo de otra
 * persona, sus datos no salen de la base si el alcance no llega.
 */
export async function miColaboradorId(email: string): Promise<string | null> {
  return getEmployeeIdPorEmail(email)
}

/** El vínculo. Correo normalizado en los dos lados; ver normalizarEmail en ./alcance. */
async function getEmployeeIdPorEmail(email: string): Promise<string | null> {
  const { data } = await getSupabase()
    .from('employees')
    .select('id')
    .eq('email', normalizarEmail(email))
    .maybeSingle()
  return (data?.id as string | undefined) ?? null
}

/**
 * El vínculo de VARIAS personas a la vez: correo normalizado → `employees.id`.
 *
 * Sin ámbito, por el mismo motivo que `getEmployeeIdPorEmail`: resuelve el vínculo de OTRAS
 * personas para saber si su alcance llega al sujeto, y devuelve solo `id` y `email`, no datos de
 * nadie.
 *
 * Si una consulta falla LANZA. Devolver un mapa incompleto como si fuera la verdad dejaría a esas
 * personas sin vínculo y sin forma de distinguirlo de "no está en el padrón".
 *
 * Los trozos son de 80 para no desbordar la URL de PostgREST. Un correo con comillas o barra
 * invertida rompe el `.in()` de postgrest-js (no escapa las comillas internas), así que esos se
 * consultan de a uno con `.eq()`, que sí las escapa.
 */
export async function getEmployeeIdsPorEmails(emails: readonly string[]): Promise<Map<string, string>> {
  const mapa = new Map<string, string>()
  const normalizados = [...new Set(emails.map(normalizarEmail))]
  const raros = normalizados.filter(e => /["\\]/.test(e))
  const comunes = normalizados.filter(e => !/["\\]/.test(e))

  const base = () => getSupabase().from('employees').select('id,email')
  const anotar = (data: unknown, error: { message: string } | null) => {
    if (error) {
      throw new Error(`No se pudo resolver el vínculo de correos con colaboradores: ${error.message}`)
    }
    for (const fila of (data ?? []) as { id: string; email: string }[]) {
      mapa.set(normalizarEmail(fila.email), fila.id)
    }
  }

  for (let i = 0; i < comunes.length; i += 80) {
    const { data, error } = await base().in('email', comunes.slice(i, i + 80))
    anotar(data, error)
  }
  for (const correo of raros) {
    const { data, error } = await base().eq('email', correo)
    anotar(data, error)
  }
  return mapa
}

/**
 * El organigrama completo: dos columnas del padrón. Ver LIMITE_PADRON. Exportada para quien necesita
 * caminar la cadena de mando de otras personas.
 */
export async function getAristasMando(): Promise<AristaMando[]> {
  const { data } = await getSupabase()
    .from('employees')
    .select(COLUMNAS_MANDO)
    .limit(LIMITE_PADRON + 1)
  const filas = (data ?? []) as unknown as AristaMando[]
  if (filas.length > LIMITE_PADRON) {
    throw new ErrorRrhh(
      'padron_excedido',
      `El padrón supera ${LIMITE_PADRON} filas: la cadena de mando debe resolverse en Postgres (ver la CTE recursiva documentada en lib/rrhh/alcance.ts)`,
    )
  }
  return filas
}
