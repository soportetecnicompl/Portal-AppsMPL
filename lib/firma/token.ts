import { createHash, randomBytes } from 'node:crypto'

// Token de un solo uso para el enlace de firma: 256 bits aleatorios en base64url.
// Solo se guarda el SHA-256 (hex); el token en claro viaja únicamente en el enlace.
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function generarToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url')
  return { token, hash: hashToken(token) }
}
