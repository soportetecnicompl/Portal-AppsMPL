import { getPortalRoles, type PortalRoleDB, type PortalUser } from './types'
import type { Portal } from '@/lib/portales'

/**
 * Correo de bienvenida que se manda al dar de alta a alguien: el link al portal
 * y los módulos a los que tiene permiso, con su rol en cada uno.
 *
 * Todo lo de este archivo es puro a propósito — no lee la base ni la red — para
 * que el contenido del correo se pueda probar sin mandar nada. El envío vive en
 * `lib/correo.ts` y quien los une es `enviarCorreoBienvenida` en `actions.ts`.
 */

export interface ModuloAsignado {
  nombre: string
  descripcion: string
  /** Label del rol tal como lo ve el usuario, nunca el `key` si se puede evitar. */
  rol: string
  /** Link absoluto: en un correo no sirve una ruta relativa. */
  url: string
}

export interface CorreoBienvenida {
  asunto: string
  html: string
  texto: string
}

const ROL_SUPER_ADMIN = 'Super administrador'

/**
 * URL base con la que se arman los links del correo, sin slash final, o null si
 * no hay ninguna.
 *
 * `NEXTAUTH_URL` gana cuando está: es la forma de apuntar a un dominio propio.
 * Si no, cae a la URL que Vercel expone sola, para que el correo no dependa de
 * configurar una variable que ninguna otra parte de la aplicación usa —
 * NextAuth v5 deduce su URL de las cabeceras y nunca lee `NEXTAUTH_URL`, así que
 * en producción puede perfectamente no existir.
 *
 * Es `VERCEL_PROJECT_PRODUCTION_URL` y no `VERCEL_URL` a propósito: la segunda
 * apunta al deployment que está corriendo, así que un envío hecho desde un
 * preview mandaría al usuario a una URL efímera que muere en unos días.
 */
export function resolverUrlBase(env: {
  NEXTAUTH_URL?: string
  VERCEL_PROJECT_PRODUCTION_URL?: string
}): string | null {
  const sinSlashFinal = (url: string) => url.replace(/\/+$/, '')

  const explicita = env.NEXTAUTH_URL?.trim()
  if (explicita) return sinSlashFinal(explicita)

  // Vercel la entrega como host pelado ("algo.vercel.app"), pero se normaliza el
  // protocolo por si eso cambia: concatenar a ciegas daría "https://https://…".
  const deVercel = env.VERCEL_PROJECT_PRODUCTION_URL?.trim()
  if (deVercel) return `https://${sinSlashFinal(deVercel).replace(/^https?:\/\//, '')}`

  return null
}

/** Un módulo con `url: '#'` está anunciado pero no existe: no se enlaza. */
function existe(portal: Portal): boolean {
  return portal.url !== '#'
}

function absoluta(ruta: string, baseUrl: string): string {
  return new URL(ruta, baseUrl).toString()
}

/**
 * Resuelve el label del rol. `portal_roles` es la fuente de verdad, pero un
 * módulo puede no tener roles configurados todavía: en ese caso cae al catálogo
 * por defecto de `types.ts`, y si tampoco está ahí muestra el `key` crudo —
 * feo, pero honesto, y mejor que un hueco en el correo.
 */
function labelDelRol(portalId: string, key: string, roles: PortalRoleDB[]): string {
  const enBase = roles.find(r => r.portal_id === portalId && r.key === key)
  if (enBase) return enBase.label

  const porDefecto = getPortalRoles(portalId).find(r => r.value === key)
  return porDefecto?.label ?? key
}

/**
 * Módulos que el correo va a listar, en el orden del catálogo (el mismo que ve
 * el usuario en la portada) y no en el orden en que se le otorgaron.
 *
 * Un super admin entra a todo sin necesitar filas en `user_portal_access`, así
 * que para él se lista el catálogo completo.
 */
export function modulosAsignados(
  user: PortalUser,
  portales: Portal[],
  roles: PortalRoleDB[],
  baseUrl: string,
): ModuloAsignado[] {
  const disponibles = portales.filter(existe)

  if (user.is_super_admin) {
    return disponibles.map(p => ({
      nombre: p.nombre,
      descripcion: p.descripcion,
      rol: ROL_SUPER_ADMIN,
      url: absoluta(p.url, baseUrl),
    }))
  }

  const rolPorPortal = new Map((user.access ?? []).map(a => [a.portal_id, a.role]))

  return disponibles
    .filter(p => rolPorPortal.has(p.id))
    .map(p => ({
      nombre: p.nombre,
      descripcion: p.descripcion,
      rol: labelDelRol(p.id, rolPorPortal.get(p.id)!, roles),
      url: absoluta(p.url, baseUrl),
    }))
}

/**
 * Por qué NO se le puede mandar la bienvenida todavía, o null si sí se puede.
 *
 * Existe porque el alta y los permisos son dos pasos separados: se crea al
 * usuario primero y se le marcan los módulos después. Sin esta guarda el correo
 * saldría con la lista vacía, que es justo lo que el correo viene a comunicar.
 */
export function razonParaNoEnviar(user: PortalUser, modulos: ModuloAsignado[]): string | null {
  if (!user.active) {
    return 'El usuario está desactivado: actívalo antes de enviarle la bienvenida.'
  }
  if (modulos.length === 0) {
    return 'Asigna al menos un módulo antes de enviar la bienvenida.'
  }
  return null
}

/**
 * Escapa el texto que se interpola en el html. El nombre lo escribe un admin a
 * mano, así que no es hostil por diseño, pero tampoco hay razón para meterlo
 * crudo en el markup.
 */
function esc(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const AZUL = '#11327b'
const AZUL_HOVER = '#23265c'
const GRIS_TEXTO = '#4b4b57'
const GRIS_SUAVE = '#8a8a99'
const BORDE = '#eaeaf1'

function tarjetaModulo(m: ModuloAsignado): string {
  return `
    <tr>
      <td style="padding:0 0 12px 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
               style="border:1px solid ${BORDE};border-radius:8px;">
          <tr>
            <td style="padding:16px 18px;">
              <a href="${m.url}" style="color:${AZUL};font-size:16px;font-weight:700;text-decoration:none;">${esc(m.nombre)}</a>
              <span style="display:inline-block;margin-left:8px;padding:2px 8px;border-radius:10px;background:${BORDE};color:${AZUL};font-size:11px;font-weight:700;">${esc(m.rol)}</span>
              <p style="margin:6px 0 0 0;color:${GRIS_TEXTO};font-size:13px;line-height:1.5;">${esc(m.descripcion)}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>`
}

export function construirBienvenida(
  user: PortalUser,
  portales: Portal[],
  roles: PortalRoleDB[],
  baseUrl: string,
): CorreoBienvenida {
  const modulos = modulosAsignados(user, portales, roles, baseUrl)
  const portada = absoluta('/portales', baseUrl)
  const nombre = user.full_name.trim() || user.email

  const notaSuperAdmin = user.is_super_admin
    ? `<p style="margin:0 0 20px 0;color:${GRIS_TEXTO};font-size:14px;line-height:1.6;">
         Además eres <strong>super administrador</strong>: entras a cualquier módulo, incluida la
         administración de usuarios y roles.
       </p>`
    : ''

  const html = `<!doctype html>
<html lang="es">
<body style="margin:0;padding:0;background:#f6f6f9;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f6f6f9;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"
               style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;font-family:Segoe UI,Helvetica,Arial,sans-serif;">
          <tr>
            <td style="background:linear-gradient(to right,#121e6c,#919395);padding:28px 32px;">
              <p style="margin:0;color:#ffffff;font-size:20px;font-weight:700;">Portal de Aplicaciones MPL</p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 16px 0;color:${AZUL};font-size:18px;font-weight:700;">Hola, ${esc(nombre)}</p>
              <p style="margin:0 0 24px 0;color:${GRIS_TEXTO};font-size:14px;line-height:1.6;">
                Ya tienes acceso al Portal de Aplicaciones. Entra con tu cuenta de Google
                <strong>${esc(user.email)}</strong> — no necesitas crear ninguna contraseña.
              </p>
              <p style="margin:0 0 28px 0;">
                <a href="${portada}"
                   style="display:inline-block;background:${AZUL_HOVER};color:#ffffff;font-size:15px;font-weight:700;
                          text-decoration:none;padding:13px 28px;border-radius:6px;">Abrir el portal</a>
              </p>
              <p style="margin:0 0 12px 0;color:${AZUL};font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;">
                Tus módulos
              </p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                ${modulos.map(tarjetaModulo).join('')}
              </table>
              ${notaSuperAdmin}
              <p style="margin:24px 0 0 0;padding-top:20px;border-top:1px solid ${BORDE};color:${GRIS_SUAVE};font-size:12px;line-height:1.6;">
                Si algún módulo no te abre o necesitas acceso a otro, escríbele a Soporte Técnico.
                Si el botón no funciona, copia este link: ${portada}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`

  const lineas = [
    `Hola, ${nombre}`,
    '',
    `Ya tienes acceso al Portal de Aplicaciones MPL. Entra con tu cuenta de Google ${user.email} — no necesitas crear ninguna contraseña.`,
    '',
    `Abrir el portal: ${portada}`,
    '',
    'TUS MÓDULOS',
    ...modulos.map(m => `- ${m.nombre} (${m.rol}): ${m.url}`),
  ]

  if (user.is_super_admin) {
    lineas.push(
      '',
      'Además eres super administrador: entras a cualquier módulo, incluida la administración de usuarios y roles.',
    )
  }

  lineas.push('', 'Si algún módulo no te abre o necesitas acceso a otro, escríbele a Soporte Técnico.')

  return {
    asunto: 'Tus accesos al Portal MPL',
    html,
    texto: lineas.join('\n'),
  }
}
