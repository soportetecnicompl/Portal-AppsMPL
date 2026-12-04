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
 * IP: el PRIMER valor de `x-forwarded-for` (el cliente, según el proxy del despliegue; en Vercel el
 * encabezado lo fija la plataforma). Sin encabezado, `x-real-ip`, y si tampoco, un cubo común
 * `desconocida` (falla hacia el límite más estricto, no hacia ninguno).
 */
async function contexto(): Promise<ContextoFirma> {
  const h = await headers()
  const ip = h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip')?.trim() || 'desconocida'
  return { ip, userAgent: h.get('user-agent') ?? '' }
}

export async function obtenerSolicitudPublica(token: string): Promise<RespuestaSolicitud> {
  return solicitudPublica(token, await contexto())
}

export async function firmarPorToken(token: string, datos: DatosFirma): Promise<RespuestaFirma> {
  return firmarConContexto(token, datos, await contexto())
}
