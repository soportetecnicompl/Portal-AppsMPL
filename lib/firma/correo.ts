// El correo con el enlace de firma. Módulo PURO: arma el contenido, no lo envía.
//
// Es el único correo del portal cuyo enlace da acceso a algo (firmar un documento a nombre de la
// persona): el enlace ES la credencial, así que el cuerpo avisa que es personal y vale hasta una
// fecha. El texto que viene de usuarios (nombre, documento) se escapa antes de entrar al html.
import type { Correo } from '@/lib/correo'

export interface DatosCorreoFirma {
  /** A quién se saluda. */
  nombre: string
  /** El enlace completo `…/firmar/<token>`. Lo arma `enlaceDeFirma`; acá solo se escapa. */
  enlace: string
  caduca: Date
  /** El documento que se pide firmar, si se quiere nombrar. */
  documento?: string
  /** El buzón de destino. Vacío si quien llama lo asigna después. */
  para?: string
  /** Quién pide la firma. Por defecto «Recursos Humanos». Es texto del sistema, pero se escapa igual. */
  origen?: string
}

function esc(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** «11 de diciembre de 2026», en la hora de Honduras. Una fecha inválida no tumba el envío. */
function fechaLarga(fecha: Date): string {
  if (Number.isNaN(fecha.getTime())) return 'la fecha indicada por RRHH'
  return new Intl.DateTimeFormat('es', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Tegucigalpa',
  }).format(fecha)
}

const AZUL = '#11327b'
const GRIS_TEXTO = '#4b4b57'
const GRIS_SUAVE = '#8a8a99'

export function armarCorreoFirma(p: DatosCorreoFirma): Correo {
  const nombre = p.nombre.trim() || 'colaborador'
  const documento = p.documento?.trim() ?? ''
  const hasta = fechaLarga(p.caduca)
  const origen = p.origen?.trim() || 'Recursos Humanos'

  const queFirmar = documento ? `el documento «${documento}»` : 'un documento'
  const text = [
    `Hola, ${nombre}:`,
    '',
    `${origen} te pide firmar ${queFirmar}.`,
    '',
    `Ábrelo aquí, léelo completo y fírmalo: ${p.enlace}`,
    '',
    `El enlace es personal, sirve una sola vez y vale hasta el ${hasta}. No lo reenvíes.`,
    `Si no esperabas este correo, ignóralo y avisa a ${origen}.`,
  ].join('\n')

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
              <p style="margin:0;color:#ffffff;font-size:20px;font-weight:700;">${esc(origen)}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 16px 0;color:${AZUL};font-size:18px;font-weight:700;">Hola, ${esc(nombre)}</p>
              <p style="margin:0 0 24px 0;color:${GRIS_TEXTO};font-size:14px;line-height:1.6;">
                ${esc(origen)} te pide firmar ${documento ? `el documento <strong>${esc(documento)}</strong>` : 'un documento'}.
                Ábrelo, léelo completo y fírmalo desde el botón.
              </p>
              <p style="margin:0 0 28px 0;">
                <a href="${esc(p.enlace)}"
                   style="display:inline-block;background:#23265c;color:#ffffff;font-size:15px;font-weight:700;
                          text-decoration:none;padding:13px 28px;border-radius:6px;">Leer y firmar</a>
              </p>
              <p style="margin:0;padding-top:20px;border-top:1px solid #eaeaf1;color:${GRIS_SUAVE};font-size:12px;line-height:1.6;">
                El enlace es personal, sirve una sola vez y vale hasta el ${esc(hasta)}. No lo reenvíes.
                Si el botón no funciona, copia este enlace: ${esc(p.enlace)}<br>
                Si no esperabas este correo, ignóralo y avisa a ${esc(origen)}.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`

  return { to: p.para ?? '', subject: `${origen} te pide una firma`, html, text }
}
