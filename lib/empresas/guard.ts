import 'server-only'
import { getPortalUserByEmail } from '@/lib/portal-admin/queries'
import { getSupabase } from '@/lib/supabase/server'
import { elegirAmbito, type Ambito } from './ambito'
import { empresaDeCookie } from './cookie'
import { getEmpresasDeUsuario } from './queries'
import type { Empresa } from './types'

/**
 * Error del ámbito con el motivo distinguible, mismo molde que `ErrorRrhh`.
 *
 * 'sin_empresas' NO es un fallo de autenticación ni de permisos: es una configuración incompleta.
 * Redirigir por eso mandaría a la persona a una pantalla que no explica nada, así que los layouts
 * lo muestran con el correo para que se pueda arreglar en dos clics.
 */
export type MotivoEmpresa = 'no_encontrado' | 'sin_empresas'

export class ErrorEmpresa extends Error {
  constructor(public readonly motivo: MotivoEmpresa, mensaje: string) {
    super(mensaje)
    this.name = 'ErrorEmpresa'
  }
}

export interface ContextoEmpresa {
  /** De qué empresas son las filas. Lo único que se le pasa a las consultas. */
  ambito: Ambito
  /** Las empresas que este usuario puede ver, para el selector y para los nombres de la franja. */
  empresas: Empresa[]
  /** Si tiene habilitada la opción "Todas las empresas". */
  puedeVerConsolidado: boolean
}

/**
 * El ámbito de quien consulta.
 *
 * Lo llaman los guards de cada módulo (`requireRrhhPerms`, `requireITManagerPerms`), no las
 * consultas: el ámbito se produce UNA vez por petición, en la puerta, y viaja en el contexto.
 *
 * Devuelve también la lista de empresas porque el selector y la franja la necesitan y ya está
 * leída — pedirla otra vez desde el layout serían dos consultas para el mismo dato.
 */
export async function resolverContextoEmpresa(email: string): Promise<ContextoEmpresa> {
  const portalUser = await getPortalUserByEmail(email)
  if (!portalUser) {
    throw new ErrorEmpresa('no_encontrado', `El usuario ${email} no está en portal_users`)
  }

  const empresas = await getEmpresasDeUsuario(portalUser.id, portalUser.is_super_admin)
  if (empresas.length === 0) {
    throw new ErrorEmpresa(
      'sin_empresas',
      `El usuario ${email} no tiene ninguna empresa asignada: pedile a un super administrador ` +
        `que se la asigne en Administración → Usuarios`,
    )
  }

  const puedeVerConsolidado = portalUser.puede_ver_consolidado || portalUser.is_super_admin
  const ambito = elegirAmbito({
    permitidas: empresas.map(e => ({ id: e.id, nombre: e.nombre })),
    cookie: await empresaDeCookie(),
    puedeVerConsolidado,
  })

  return { ambito, empresas, puedeVerConsolidado }
}

/**
 * La empresa del EMPLEADO por su correo — no la del usuario del portal.
 *
 * ── Por qué no alcanza con `resolverContextoEmpresa` ──
 * Esa función exige una fila en `portal_users` con al menos una empresa asignada: es el ámbito de
 * quien ADMINISTRA un módulo. El alta pública de tickets (`createTicketPublic`, y
 * `getTicketsDeUsuario` para su propia lista) la usa cualquier colaborador autenticado, sea o no
 * usuario del portal — es la misma idea que llevó a `lib/rrhh/guard.ts` a resolver el vínculo
 * correo→employee_id ANTES de que exista un ámbito: acá el ámbito lo produce ESTA consulta, así
 * que no hay uno que aplicarle.
 *
 * Devuelve `null` y no lanza cuando el correo no está en `employees`: quien llama decide qué decir
 * (un empleado nuevo que aún no está en el padrón no es un error de esquema).
 */
export async function empresaDelSolicitante(email: string): Promise<string | null> {
  const { data } = await getSupabase()
    .from('employees')
    .select('empresa_id')
    .eq('email', email.trim().toLowerCase())
    .maybeSingle()
  return (data as { empresa_id: string } | null)?.empresa_id ?? null
}
