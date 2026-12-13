// Los avisos de casos (Ruling 4): el texto fijo y a quién le toca el aviso de la corrida diaria.
//
// Módulo PURO: sin Supabase, sin Resend, sin reloj. El envío vive en avisos-casos-server.ts.
//
// ── Genérico a propósito ──
// La campana dice "Tienes una novedad en un caso" y el correo, que viaja por servidores ajenos y se
// reenvía sin querer, ni eso: "Tienes una novedad en el portal de RRHH", sin la palabra "caso", sin
// nombres, sin tipo y sin contenido, con un enlace al portal de RRHH (no a la pantalla de casos). El
// correo no tiene ningún parámetro que no sea la URL del portal: lo que no entra a la firma no puede
// llegar al texto.

import { escapar, type CorreoAviso } from '../avisos'
import type { AristaMando } from '../types'
import { designadosValidos, enConflicto, receptoresValidos, type HechosCaso, type Persona } from './visibilidad'

export const TITULO_NOVEDAD_CASO = 'Tienes una novedad en un caso'
export const ASUNTO_NOVEDAD_CASO = 'Tienes una novedad en el portal de RRHH'

const CUERPO = 'Tienes algo nuevo en el portal de Recursos Humanos. Entra para verlo.'
const SIN_ENLACE = 'Entra al portal, en Recursos Humanos.'
const RUTA_PORTAL = '/portales/rrhh'

/** El correo de una novedad. Sin `urlPortal` sale sin enlace en vez de con uno roto. */
export function correoDeNovedadCaso(urlPortal: string | null): CorreoAviso {
  const base = urlPortal ? urlPortal.trim().replace(/\/+$/, '') : ''
  const enlace = base ? `${base}${RUTA_PORTAL}` : null

  const texto = [CUERPO, '', enlace ? `Abrir el portal: ${enlace}` : SIN_ENLACE].join('\n')
  const html = [
    '<div style="font-family:system-ui,-apple-system,sans-serif;font-size:15px;line-height:1.6;color:#1e1e1e">',
    `<p>${escapar(CUERPO)}</p>`,
    enlace
      ? `<p><a href="${escapar(enlace)}" style="color:#11327b">Abrir el portal</a></p>`
      : `<p>${escapar(SIN_ENLACE)}</p>`,
    '</div>',
  ].join('')

  return { asunto: ASUNTO_NOVEDAD_CASO, html, texto }
}

/**
 * Un `admin_rrhh` con fila EXPLÍCITA en `user_portal_access` y usuario activo (Ruling 6): el único que
 * puede ser respaldo. `employeeId` es su ficha (por correo); `empresas`, las que puede ver.
 */
export interface AdminExplicito {
  email: string
  employeeId: string | null
  empresas: 'todas' | readonly string[]
}

const correos = (personas: readonly { email: string }[]): string[] =>
  [...new Set(personas.map(p => p.email.trim().toLowerCase()).filter(c => c !== ''))].sort()

/**
 * A quién le toca el aviso diario de un caso, con la misma regla que `relacionCon` (visibilidad.ts):
 * sus designados que cuentan; si no hay, los receptores válidos de su empresa; si tampoco (el hueco),
 * el respaldo: admins explícitos de esa empresa, con ficha y sin conflicto. Un caso archivado solo lo
 * ve su designado: sin él, nadie. Correos normalizados, sin repetidos y ordenados.
 */
export function aQuienAvisar(
  h: HechosCaso,
  receptores: readonly Persona[],
  aristas: readonly AristaMando[],
  admins: readonly AdminExplicito[],
): string[] {
  const designados = designadosValidos(h, aristas)
  if (designados.length > 0) return correos(designados)
  if (h.estado === 'archivado') return []

  const validos = receptoresValidos(h, receptores, aristas)
  if (validos.length > 0) return correos(validos)

  // Sin ficha no se puede comprobar la cadena de mando: falla cerrado, como el respaldo en relacionCon.
  return correos(admins.filter(a =>
    a.employeeId !== null
    && (a.empresas === 'todas' || a.empresas.includes(h.empresaId))
    && !enConflicto({ employeeId: a.employeeId, email: a.email }, h, aristas)))
}
