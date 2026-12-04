// El correo con los accesos de la cuenta de Google. Armado PURO (no envía nada), salvo
// `enlacePortalAccesos`, que lee el entorno.
//
// ── Qué lleva y qué no ──
// SOLO la cuenta de Google: usuario y contraseña temporal. El enlace al portal queda fuera mientras
// el dominio del portal no sea el definitivo (decisión del 2026-12-04): lo enciende el interruptor
// `ACCESOS_INCLUIR_ENLACE_PORTAL`, apagado por defecto.
//
// La contraseña es un secreto: va en el cuerpo (es lo que la persona necesita) y NUNCA en el asunto
// —los asuntos se ven en notificaciones y listados—. Todo lo que entra al html se escapa.
import { urlBaseFirma } from '@/lib/firma/server'
import type { Correo } from '@/lib/correo'

export interface DatosCorreoAccesos {
  nombre: string
  correoGoogle: string
  contrasena: string
  /** La URL del portal, o `null` para no incluir ningún enlace. */
  enlacePortal: string | null
}

function esc(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const AZUL = '#2b2e70'
const GRIS_TEXTO = '#4b4b57'
const GRIS_SUAVE = '#8a8a99'

/**
 * El enlace al portal para el correo de accesos, o `null` si no corresponde incluirlo.
 *
 * Solo se incluye si el interruptor vale EXACTAMENTE `true` y `FIRMA_URL_BASE` es una URL válida
 * (se reusa `urlBaseFirma`, con sus reglas de https). Una base inválida NO tumba el alta: la cuenta
 * ya está creada y lo que importa es que lleguen las credenciales, así que el correo sale sin enlace.
 *
 * El enlace es la RAÍZ del portal (la base tal cual, sin barra final), no una ruta: el middleware
 * lleva a quien entra a donde le toca, y una ruta fija quedaría vieja al cambiar el dominio.
 */
export function enlacePortalAccesos(): string | null {
  if (process.env.ACCESOS_INCLUIR_ENLACE_PORTAL !== 'true') return null
  const base = urlBaseFirma()
  return base.ok ? base.base : null
}

/** `j***@gmail.com`: lo justo para que quien opera reconozca el destino sin ver el dato completo. */
export function enmascararCorreo(correo: string): string {
  const arroba = correo.lastIndexOf('@')
  if (arroba < 1) return '***'
  // `Array.from` parte por caracteres, no por unidades UTF-16: un primer carácter astral no se corta.
  return `${Array.from(correo)[0]}***${correo.slice(arroba)}`
}

export function armarCorreoAccesos(p: DatosCorreoAccesos): Correo {
  const nombre = p.nombre.trim() || 'colaborador'

  const text = [
    `Hola, ${nombre}:`,
    '',
    'Estos son los accesos de tu cuenta de Google de la empresa:',
    '',
    `Usuario: ${p.correoGoogle}`,
    `Contraseña temporal: ${p.contrasena}`,
    '',
    'Es temporal: Google te va a pedir cambiarla en tu primer ingreso. Elige una que solo tú conozcas.',
    ...(p.enlacePortal ? ['', `Portal: ${p.enlacePortal}`] : []),
    '',
    'No compartas este correo. Si no lo esperabas, avisa a Soporte Técnico.',
  ].join('\n')

  const enlace = p.enlacePortal
    ? `<p style="margin:0 0 24px 0;color:${GRIS_TEXTO};font-size:14px;line-height:1.6;">Portal: <a href="${esc(p.enlacePortal)}">${esc(p.enlacePortal)}</a></p>`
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
              <p style="margin:0;color:#ffffff;font-size:20px;font-weight:700;">Tus accesos</p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 16px 0;color:${AZUL};font-size:18px;font-weight:700;">Hola, ${esc(nombre)}</p>
              <p style="margin:0 0 16px 0;color:${GRIS_TEXTO};font-size:14px;line-height:1.6;">
                Estos son los accesos de tu cuenta de Google de la empresa:
              </p>
              <p style="margin:0 0 8px 0;color:${GRIS_TEXTO};font-size:14px;">Usuario: <strong>${esc(p.correoGoogle)}</strong></p>
              <p style="margin:0 0 24px 0;color:${GRIS_TEXTO};font-size:14px;">Contraseña temporal: <strong style="font-family:Consolas,monospace;">${esc(p.contrasena)}</strong></p>
              <p style="margin:0 0 24px 0;color:${GRIS_TEXTO};font-size:14px;line-height:1.6;">
                Es temporal: Google te va a pedir cambiarla en tu primer ingreso. Elige una que solo tú conozcas.
              </p>
              ${enlace}
              <p style="margin:0;padding-top:20px;border-top:1px solid #eaeaf1;color:${GRIS_SUAVE};font-size:12px;line-height:1.6;">
                No compartas este correo. Si no lo esperabas, avisa a Soporte Técnico.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`

  return { to: '', subject: 'Tus accesos a la cuenta de la empresa', html, text }
}
