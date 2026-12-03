// El ÚNICO `console` del camino del cron diario de RRHH.
//
// Calcado de `lib/rrhh/casos/registro.ts` y de `lib/reclamos/registro.ts`, por la misma razón: lo
// que se imprime queda en los logs de Vercel, con la retención y el acceso que esos logs tengan, y
// fuera de todo control de acceso del portal.
//
// El caso concreto que lo motivó: hasta el 2026-11-20, `app/api/rrhh/avisos-diarios/route.ts`
// imprimía `fallidos` entero, y `fallidos` es `{ nombre, email, error }[]`. O sea que cada día a
// las 13:00 UTC, cada persona a la que no se le pudo mandar un aviso dejaba su nombre y su correo
// en los logs de la plataforma. Nadie los leía; quedaban igual.
//
// Lo que se pierde es saber DESDE EL LOG a quién no le llegó el correo. No se pierde del todo: ese
// detalle sigue en el resultado de `lib/rrhh/avisos-actions.ts`, que es el camino con sesión —el
// botón de RRHH— y que `components/rrhh/solicitudes-view.tsx` pinta en pantalla. Al log va cuánto
// y de qué clase.

import { MOTIVOS_FALLO_CORREO, type MotivoFalloCorreo } from '@/lib/motivos-correo'

const ETAPAS_AVISOS = [
  // La corrida de avisos de vencimiento y recordatorios de firma falló entera.
  'corrida',
  // La mezcla diaria del Pulse falló.
  'pulse-mezcla',
  // La purga de notificaciones leídas devolvió error o lanzó.
  'notificaciones-purga',
  // No se pudo reservar un aviso: no se sabe si salió, así que no se manda.
  'reserva',
  // El aviso salió pero no se pudo anotar el envío.
  'anotar-envio',
  // El envío falló y tampoco se pudo liberar la reserva.
  'liberar-reserva',
  // Una notificación no pudo crear su fila.
  'notificacion',
  // No se pudo marcar una notificación como leída.
  'marcar-leida',
] as const

export type EtapaAvisos = (typeof ETAPAS_AVISOS)[number]

const ETAPAS: ReadonlySet<string> = new Set(ETAPAS_AVISOS)

export function registrarFallo(etapa: EtapaAvisos): void {
  console.error(`[avisos] falló: ${ETAPAS.has(etapa) ? etapa : 'desconocida'}`)
}

/**
 * Cuántos fallaron en una etapa, cuando el número dice algo que el solo «falló» no dice.
 *
 * No va la lista: aunque lo que haya adentro no sean datos de nadie —ids de ronda del Pulse, por
 * ejemplo— una lista de ids en el log, junto a una hora, es un hilo del que se tira. Lo que falló
 * se consulta en la base, que es donde tiene control de acceso.
 */
export function registrarConteo(etapa: EtapaAvisos, cuantos: number): void {
  if (cuantos === 0) return
  console.error(`[avisos] ${ETAPAS.has(etapa) ? etapa : 'desconocida'}: ${cuantos}`)
}

/**
 * Por qué no se le pudo mandar el aviso a una persona.
 *
 * Cada sitio que empuja a `fallidos` declara la suya. Es lo que se cuenta en el log, en vez de la
 * lista con nombre y correo.
 */
export const CLASES_FALLO_AVISO = ['sin-empresa', 'reserva', 'envio'] as const
export type ClaseFalloAviso = (typeof CLASES_FALLO_AVISO)[number]

/**
 * Cuántos envíos fallaron por cada motivo, a partir de los fallidos de una corrida.
 *
 * Solo cuenta los de clase `envio`: las otras dos clases (`sin-empresa`, `reserva`) no tienen un
 * motivo de correo porque el correo ni se intentó. Un fallido de envío sin motivo cuenta como
 * `desconocido`. Devuelve números por etiqueta del vocabulario cerrado, nunca el texto del error.
 */
export function contarMotivosDeEnvio(
  fallidos: readonly { clase: ClaseFalloAviso; motivo?: MotivoFalloCorreo }[],
): Partial<Record<MotivoFalloCorreo, number>> {
  const cuenta: Partial<Record<MotivoFalloCorreo, number>> = {}
  for (const f of fallidos) {
    if (f.clase !== 'envio') continue
    const motivo = f.motivo ?? 'desconocido'
    cuenta[motivo] = (cuenta[motivo] ?? 0) + 1
  }
  return cuenta
}

/**
 * Cuántos fallaron y de qué clase. Números, nunca personas.
 *
 * Imprime siempre las tres clases, incluidas las que dieron cero: un renglón con la misma forma
 * todos los días se puede comparar de un vistazo, y un cero explícito distingue «no pasó» de «no
 * se midió».
 *
 * Si hubo envíos fallidos, el mismo renglón agrega POR QUÉ (`motivos-de-envio=cuota:1`): una etiqueta
 * de `MOTIVOS_FALLO_CORREO`, que no lleva ni una dirección ni un texto de Resend. Se imprimen solo
 * los motivos con al menos uno, y solo etiquetas del vocabulario: cualquier otra clave se descarta.
 */
export function registrarEnviosFallidos(
  porClase: Record<ClaseFalloAviso, number>,
  motivosDeEnvio: Partial<Record<MotivoFalloCorreo, number>> = {},
): void {
  const total = CLASES_FALLO_AVISO.reduce((n, c) => n + (porClase[c] ?? 0), 0)
  if (total === 0) return
  const desglose = CLASES_FALLO_AVISO.map(c => `${c}=${porClase[c] ?? 0}`).join(' ')
  const motivos = MOTIVOS_FALLO_CORREO
    .filter(m => (motivosDeEnvio[m] ?? 0) > 0)
    .map(m => `${m}:${motivosDeEnvio[m]}`)
    .join(',')
  const sufijo = motivos ? ` motivos-de-envio=${motivos}` : ''
  console.error(`[avisos] envíos fallidos: total=${total} ${desglose}${sufijo}`)
}
