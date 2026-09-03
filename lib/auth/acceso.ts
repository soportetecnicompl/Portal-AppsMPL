/**
 * Quién puede INICIAR SESIÓN en el portal.
 *
 * Módulo PURO: no toca la base ni la sesión. Es la puerta de entrada de todo el sistema, así que
 * la decisión se prueba entera sin levantar nada.
 *
 * ── Por qué por INVITACIÓN y no abriendo dominios ──
 * El portal empezó aceptando sólo `@mpl.hn`. Con varias empresas del grupo en dominios distintos,
 * la salida obvia sería agregar los otros dominios a la lista. Es la peor de las dos opciones:
 *
 *   - Abrir un dominio deja entrar a CUALQUIERA que hoy o mañana tenga una dirección en él,
 *     incluida gente que ya se fue y cuentas que se creen para otra cosa.
 *   - Invitar a una persona no cuesta trabajo extra, porque para darle acceso a un portal HAY QUE
 *     crearle su fila en `portal_users` y su `user_portal_access` de todos modos. La invitación no
 *     agrega un paso: usa el paso que ya existía.
 *
 * Así que entrar requiere una de dos cosas: estar en un dominio propio, o estar invitado y activo.
 *
 * ── El dominio propio se queda, y no es redundante ──
 * Un empleado nuevo de `@mpl.hn` que todavía no tiene fila en `portal_users` puede entrar y ver
 * "no tenés acceso a ningún portal", que es un mensaje que se entiende. Sin el camino por dominio
 * vería un fallo de autenticación de Google, que no explica nada y termina en un ticket.
 *
 * ── `active` es el interruptor, y tiene que apagar de verdad ──
 * Hasta ahora `portal_users.active` sólo se usaba para no quedarse sin super admin: desactivar a
 * alguien NO le quitaba el acceso. Con gente de fuera del dominio eso deja de ser tolerable, porque
 * para ellos la invitación es lo ÚNICO que los deja entrar y desactivarla tiene que bastar.
 */

/** El dominio del grupo. Se mantiene por compatibilidad y por el mensaje del empleado nuevo. */
export const DOMINIOS_POR_DEFECTO = ['mpl.hn'] as const

/**
 * Los dominios que entran sin invitación, leídos de `AUTH_DOMINIOS_PERMITIDOS`
 * (separados por coma). Sin la variable, sólo `mpl.hn`.
 *
 * Se normalizan: sin espacios, en minúsculas y sin la arroba si alguien la escribió.
 */
export function dominiosPermitidos(crudo?: string | null): string[] {
  if (!crudo || !crudo.trim()) return [...DOMINIOS_POR_DEFECTO]

  const lista = crudo
    .split(',')
    .map(d => d.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean)

  return lista.length > 0 ? [...new Set(lista)] : [...DOMINIOS_POR_DEFECTO]
}

/** Minúsculas y sin espacios alrededor. Mismo criterio que `portal_users.email`. */
export function normalizarCorreo(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase()
}

/**
 * El dominio de un correo, o cadena vacía si no tiene forma de correo.
 *
 * Se toma lo que sigue a la ÚLTIMA arroba: `a@b@mpl.hn` tiene dominio `mpl.hn`. Tomar la primera
 * dejaría que `atacante@evil.com@mpl.hn` se leyera como del dominio propio en algunos parsers.
 */
export function dominioDe(email: string | null | undefined): string {
  const limpio = normalizarCorreo(email)
  const corte = limpio.lastIndexOf('@')
  if (corte <= 0 || corte === limpio.length - 1) return ''
  return limpio.slice(corte + 1)
}

/** Lo mínimo que hace falta saber del usuario invitado. `null` = no está invitado. */
export interface UsuarioInvitado {
  active: boolean
}

export type Decision =
  | { ok: true; via: 'dominio' | 'invitacion' }
  | { ok: false; motivo: 'sin_correo' | 'dominio_ajeno_sin_invitacion' | 'invitacion_desactivada' }

/**
 * Si este correo puede iniciar sesión.
 *
 * `usuario` es la fila de `portal_users` ya leída, o `null` si no existe. Se recibe en vez de
 * consultarla acá para que esta función siga siendo pura — y para que quien llama decida si vale
 * la pena consultar: con un dominio propio no hace falta tocar la base.
 */
export function decidirIngreso(
  email: string | null | undefined,
  dominios: readonly string[],
  usuario: UsuarioInvitado | null,
): Decision {
  const dominio = dominioDe(email)
  if (!dominio) return { ok: false, motivo: 'sin_correo' }

  if (dominios.includes(dominio)) return { ok: true, via: 'dominio' }

  if (!usuario) return { ok: false, motivo: 'dominio_ajeno_sin_invitacion' }
  if (!usuario.active) return { ok: false, motivo: 'invitacion_desactivada' }

  return { ok: true, via: 'invitacion' }
}
