'use server'
import { fechaEnHonduras } from '@/lib/fechas'
import { revalidatePath } from 'next/cache'
import { requireRrhhPerms } from './guard'
import {
  correrAvisosDeVencimiento, correrRecordatoriosDeFirma,
  type ResultadoAvisos, type ResultadoRecordatorios,
} from './avisos-server'

type Resultado<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }

/**
 * Manda los avisos diarios ahora, a pedido de RRHH: vencimiento de vacaciones y evaluaciones
 * enviadas sin firmar (este recordatorio está apagado, devuelve ceros, mientras
 * `EVALUACIONES_ANTERIORES_SOLO_LECTURA` sea `true`).
 *
 * ── Por qué existe, si ya hay un cron ──
 * Porque el cron depende de que Vercel lo tenga habilitado en el plan, y porque un proceso
 * automático que nadie puede disparar a mano es un proceso que nadie puede COMPROBAR. Con este
 * botón, quien administra RRHH ve el resultado —cuántos salieron, a quién no y por qué— sin
 * esperar al día siguiente ni abrir los logs.
 *
 * ── Es la misma función que corre el cron ──
 * No una versión "manual" aparte. Dos caminos con dos implementaciones se separan, y el que corre
 * solo es el que nadie mira.
 *
 * ── Y es idempotente ──
 * Apretar el botón cinco veces seguidas manda los correos UNA vez: la reserva por clave primaria
 * hace que las otras cuatro corridas no encuentren nada que enviar. Por eso el botón no necesita
 * confirmación ni bloqueo.
 *
 * ── Pero NO es la misma corrida que la del cron: va acotada al ámbito ──
 * Ahí es donde los dos caminos se separan, y tiene que ser así. Acá hay una persona mirando: el
 * resultado le vuelve al navegador con los nombres de los fallidos y los omitidos, y la pantalla
 * los muestra. El cron no le muestra nada a nadie y corre para todo el grupo; este botón manda y
 * reporta únicamente lo que el ámbito de quien aprieta alcanza. El alcance no sirve para esto —un
 * admin de RRHH de AISA tiene `alcance.tipo === 'todos'`—: lo único que lo limita a su empresa es
 * el ámbito.
 */
export async function enviarAvisosDeVencimiento(): Promise<
  Resultado<{ resultado: ResultadoAvisos; firmas: ResultadoRecordatorios }>
> {
  const { perms, alcance, ambito } = await requireRrhhPerms()

  if (!perms.canEdit) {
    return { ok: false, error: 'No tenés permiso para mandar los avisos de vencimiento' }
  }
  // Manda correo a todo el padrón DE SU ÁMBITO, así que exige alcance de toda la empresa igual
  // que la acción de dar de alta. Una jefatura con `can_edit` no debería poder disparar un envío
  // masivo. Ojo: este chequeo NO acota por empresa —un admin de AISA también tiene 'todos'—; eso
  // lo hace el ámbito que se pasa abajo.
  if (alcance.tipo !== 'todos') {
    return {
      ok: false,
      error: 'Este envío alcanza a toda la empresa, así que sólo lo puede correr Recursos Humanos',
    }
  }

  const hoy = fechaEnHonduras()

  try {
    // Los MISMOS dos procesos que corre el cron, en el mismo orden. Si el botón corriera sólo uno,
    // el otro sería el que nadie puede comprobar.
    const resultado = await correrAvisosDeVencimiento(hoy, ambito)
    const firmas = await correrRecordatoriosDeFirma(hoy, ambito)
    revalidatePath('/portales/rrhh', 'layout')
    return { ok: true, resultado, firmas }
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : 'No se pudo correr el proceso de avisos',
    }
  }
}
