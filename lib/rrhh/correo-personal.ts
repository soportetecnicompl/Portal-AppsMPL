// Validación del correo personal del colaborador. Módulo PURO: sin base, sin guard.
//
// ── Para qué sirve el dato ──
// Es a donde se mandan los accesos del colaborador nuevo. Por eso no puede ser el correo
// corporativo: ese buzón todavía no lo puede abrir quien está por entrar, y mandarle las
// credenciales ahí las dejaría sin destinatario.

export type ValidacionCorreoPersonal =
  | { ok: true; correo: string }
  | { ok: false; error: string }

// Deliberadamente simple: algo@dominio.tld sin espacios. Una validación estricta del RFC rechaza
// direcciones reales; la prueba de verdad de un correo es que llegue.
const FORMATO = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/

/**
 * Valida y NORMALIZA el correo personal: devuelve el texto recortado y en minúsculas para que la
 * acción guarde exactamente lo que se validó.
 */
export function validarCorreoPersonal(correo: string, corporativo: string): ValidacionCorreoPersonal {
  const limpio = (correo ?? '').trim().toLowerCase()
  if (!limpio) return { ok: false, error: 'Falta el correo personal del colaborador' }
  if (!FORMATO.test(limpio)) {
    return { ok: false, error: 'El correo personal no tiene un formato válido (ejemplo: nombre@gmail.com)' }
  }
  if (limpio === (corporativo ?? '').trim().toLowerCase()) {
    return {
      ok: false,
      error: 'El correo personal no puede ser el corporativo: las credenciales se envían a un buzón que la persona ya pueda abrir',
    }
  }
  return { ok: true, correo: limpio }
}
