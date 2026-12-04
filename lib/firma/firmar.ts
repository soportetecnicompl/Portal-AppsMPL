'use server'
import { headers } from 'next/headers'
import {
  firmarConContexto, solicitudPublica,
  type ContextoFirma, type DatosFirma, type RespuestaFirma, type RespuestaSolicitud,
} from './firmar-server'

/**
 * Acciones PÚBLICAS (sin sesión) de la firma por enlace. Cada export de este archivo es un endpoint
 * POST: por eso NO reciben la IP ni el user agent —el navegador los elegiría—. Se leen aquí de los
 * encabezados de la petición y se pasan al núcleo (`firmar-server.ts`).
 *
 * IP, en este orden: `x-vercel-forwarded-for` (lo fija Vercel y el cliente no puede enviarlo), luego
 * `x-real-ip`, luego el PRIMER valor de `x-forwarded-for`. Si no hay ninguna, `ip` va vacía y el
 * núcleo limita por el hash del token (un cubo común «desconocida» bloquearía a todos a la vez).
 */
async function contexto(): Promise<ContextoFirma> {
  const h = await headers()
  const ip =
    h.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() ||
    h.get('x-real-ip')?.trim() ||
    h.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    ''
  return { ip, userAgent: h.get('user-agent') ?? '' }
}

export async function obtenerSolicitudPublica(token: string): Promise<RespuestaSolicitud> {
  return solicitudPublica(token, await contexto())
}

export async function firmarPorToken(token: string, datos: DatosFirma): Promise<RespuestaFirma> {
  return firmarConContexto(token, datos, await contexto())
}
