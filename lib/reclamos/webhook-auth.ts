import 'server-only'

/** Nombre de la cabecera que n8n valida con su credencial Header Auth. */
export const CABECERA_SECRETO = 'x-mpl-webhook-secret'

/**
 * Cabecera de autenticación de los webhooks n8n. El secreto vive en
 * N8N_WEBHOOK_SECRET (Vercel + .env.local) y en la credencial Header Auth de
 * n8n; ver docs/superpowers/specs/2026-08-06-webhooks-n8n-auth-dedup-design.md.
 */
export function cabecerasWebhook():
  | { ok: true; headers: Record<string, string> }
  | { ok: false; error: string } {
  const secreto = process.env.N8N_WEBHOOK_SECRET?.trim()
  if (!secreto) return { ok: false, error: 'Configuración faltante: N8N_WEBHOOK_SECRET' }
  return { ok: true, headers: { [CABECERA_SECRETO]: secreto } }
}
