import { fechaEnHonduras } from '@/lib/fechas'
import { createHash, timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import {
  correrAvisosDeVencimiento, correrRecordatoriosDeFirma, correrAvisosDePlazoDeProcesos,
} from '@/lib/rrhh/avisos-server'
import { correrAlertaJefatura } from '@/lib/rrhh/alerta-jefatura-server'
import { mezclarRondasVencidas } from '@/lib/rrhh/pulse/mezcla-server'
import { purgarNotificacionesLeidas } from '@/lib/rrhh/notificaciones-server'
// La única excepción del guardián de aislamiento de casos (lib/rrhh/casos/aislamiento.test.ts).
import { correrAvisosDeCasos } from '@/lib/rrhh/casos/avisos-casos-server'
import {
  registrarFallo, registrarConteo, registrarEnviosFallidos, contarMotivosDeEnvio,
} from '@/lib/rrhh/registro-avisos'

/**
 * El disparador automático de los avisos diarios del módulo.
 *
 * Hoy son siete trabajos, en este orden:
 *  1. el aviso de vencimiento de vacaciones;
 *  2. el recordatorio de las evaluaciones enviadas sin firmar (apagado, devuelve ceros, mientras
 *     `EVALUACIONES_ANTERIORES_SOLO_LECTURA` sea `true`: nadie puede firmar el flujo anterior);
 *  3. la mezcla de las rondas del Pulse que terminaron por fecha (`rrhh_pulse_mezclar`, sin que
 *     nadie abra la página);
 *  4. la purga de las notificaciones leídas de más de 90 días;
 *  5. los avisos genéricos de casos que dejó quien reporta (un caso nuevo, una respuesta): se avisan
 *     una vez al día y no al momento para que la hora del aviso no delate la del reporte (Ruling 4).
 *
 *  6. los avisos de plazo de los onboardings abiertos (faltan 1 a 3 días, o ingresa hoy, con tareas
 *     obligatorias sin hacer): un correo al carril (RRHH o IT) con pendientes, una vez por día y
 *     proceso (reserva en `rrhh_avisos_enviados`). Ver docs/operacion/avisos-de-plazo-onboarding.md.
 *
 *  7. la alerta a la jefatura por días de vacaciones acumulados (apagada mientras la política
 *     `vacaciones.alerta_jefatura_dias` esté vacía): un aviso por jefatura con su lista, una vez por
 *     persona, umbral y año de servicio.
 *
 * Van en UN endpoint y no en siete porque el plan de Vercel limita cuántos crons se pueden
 * declarar, y porque todos corren a la misma hora: partirlos gastaría cupos para no ganar nada. La
 * mezcla y la purga son independientes de los avisos y entre sí: cada una corre aunque las otras
 * fallen, y su fallo no cancela la respuesta de las demás.
 *
 * Lo llama Vercel Cron una vez al día (ver vercel.json). No hay sesión de por medio: la puerta es
 * un secreto compartido en la cabecera `Authorization`, que es lo que Vercel Cron manda.
 *
 * ── Falla CERRADO ──
 * Sin `CRON_SECRET` configurado el endpoint responde 503 y no corre nada. La alternativa —correr
 * abierto cuando no hay secreto— convertiría un despliegue mal configurado en una URL pública que
 * le manda correos a los 44 colaboradores a quien la descubra.
 *
 * ── La comparación es de tiempo constante ──
 * `===` sobre cadenas termina en el primer carácter distinto, así que el tiempo de respuesta
 * filtra cuántos caracteres del secreto acertó quien prueba. Con un endpoint que se puede llamar
 * sin límite, eso es suficiente para adivinarlo carácter por carácter.
 */
export const dynamic = 'force-dynamic'

const PURGA_FALLO = 'La purga de notificaciones falló'
const CASOS_FALLO = 'Los avisos de casos fallaron'
const JEFATURAS_FALLO = 'La alerta a las jefaturas falló'
const PLAZOS_FALLO = 'Los avisos de plazo de los procesos fallaron'

export async function GET(request: Request) {
  const secreto = process.env.CRON_SECRET?.trim()
  if (!secreto) {
    return NextResponse.json(
      { error: 'Falta configurar CRON_SECRET: el proceso de avisos no corre sin él' },
      { status: 503 },
    )
  }

  const enviado = request.headers.get('authorization') ?? ''
  if (!igualEnTiempoConstante(enviado, `Bearer ${secreto}`)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  // El "hoy" lo decide el SERVIDOR una vez, y viaja como dato: es la misma regla que en el resto
  // del módulo, y acá además evita que dos partes del proceso caigan en días distintos si la
  // corrida cruza la medianoche.
  const hoy = fechaEnHonduras()

  // El resultado de los avisos, o el error que los cortó. Se separa de la mezcla para que la
  // mezcla corra aunque los avisos fallen (y al revés): son dos trabajos sin nada en común salvo el
  // horario, y la mezcla protege el anonimato, así que no debe depender de que Resend esté arriba.
  let avisos:
    | {
        ok: true
        vencimientos: Awaited<ReturnType<typeof correrAvisosDeVencimiento>>
        firmas: Awaited<ReturnType<typeof correrRecordatoriosDeFirma>>
      }
    | { ok: false; error: string }
  try {
    // En serie y no con Promise.all: los dos procesos escriben en la misma tabla de reservas y los
    // dos mandan correo por Resend. Solaparlos no ahorra nada apreciable —son decenas de filas— y
    // duplicaría la tasa de envío contra el mismo límite.
    // `null` es el ámbito, y es el ÚNICO llamador que puede pasarlo: acá no hay sesión de la que
    // resolver una empresa y el proceso tiene que correr para todo el grupo —MPL Asesores, AISA,
    // ACC y las que vengan— en una sola pasada. No hay fuga porque no hay pantalla: cada persona
    // recibe solo el correo de su propio vencimiento y este resultado vuelve al cron y al log.
    // El botón de RRHH (lib/rrhh/avisos-actions.ts) pasa el ámbito de quien lo aprieta.
    const vencimientos = await correrAvisosDeVencimiento(hoy, null)
    const firmas = await correrRecordatoriosDeFirma(hoy, null)

    // El DETALLE (nombre y correo de cada fallido) va solo en el cuerpo, que lo ve quien llama a
    // mano con el secreto del cron, y en el resultado del botón de RRHH, que corre con sesión. Al
    // log van números por clase: el log queda en Vercel, fuera del control de acceso del portal, y
    // cuando lo llamó el cron nadie estaba mirando. Ver lib/rrhh/registro-avisos.ts.
    const fallidos = [...vencimientos.fallidos, ...firmas.fallidos]
    registrarEnviosFallidos(
      {
        'sin-empresa': fallidos.filter(f => f.clase === 'sin-empresa').length,
        reserva: fallidos.filter(f => f.clase === 'reserva').length,
        envio: fallidos.filter(f => f.clase === 'envio').length,
      },
      // Por qué falló cada envío, en etiquetas fijas: sin la dirección ni el texto de Resend.
      contarMotivosDeEnvio(fallidos),
    )

    avisos = { ok: true, vencimientos, firmas }
  } catch (e) {
    registrarFallo('corrida')
    avisos = { ok: false, error: e instanceof Error ? e.message : 'La corrida de avisos falló' }
  }

  // Tercer paso: la mezcla del Pulse, para todo el grupo. Va DESPUÉS de los avisos y en serie, y
  // envuelta: un fallo de la mezcla no cancela la respuesta de los avisos (se reporta en el cuerpo
  // y en el log). Si los avisos fallaron corre igual —es barata e independiente— y la respuesta
  // sigue siendo 500, como antes.
  let mezcla: Awaited<ReturnType<typeof mezclarRondasVencidas>> | { error: string }
  try {
    mezcla = await mezclarRondasVencidas(hoy)
    registrarConteo('pulse-mezcla', mezcla.fallidas.length)
  } catch (e) {
    registrarFallo('pulse-mezcla')
    mezcla = { error: e instanceof Error ? e.message : 'La mezcla del Pulse falló' }
  }

  // Cuarto paso: la purga de notificaciones leídas (90 días; la función SQL no toca las no leídas).
  // Independiente de los otros: envuelta, y su fallo —lanzado o devuelto— no cambia el estado de la
  // respuesta. El detalle (un mensaje de la base) va solo al log; el cuerpo lleva un texto genérico.
  let notificaciones: Awaited<ReturnType<typeof purgarNotificacionesLeidas>>
  try {
    const purga = await purgarNotificacionesLeidas()
    if ('error' in purga) {
      // `purga.error` viene de una función SQL por PostgREST: puede traer la fila entera.
      registrarFallo('notificaciones-purga')
      notificaciones = { error: PURGA_FALLO }
    } else {
      notificaciones = purga
    }
  } catch {
    // El error no se mira: su mensaje puede traer la fila entera, y al log va solo la etapa.
    registrarFallo('notificaciones-purga')
    notificaciones = { error: PURGA_FALLO }
  }

  // Quinto paso: los avisos de casos. Envuelto como la purga: su fallo no cambia el estado de la
  // respuesta. Aquí NO se registra nada: el error podría traer datos de un caso, y la etapa ya la dejó
  // `registrarFallo('corrida')` dentro de casos. El cuerpo lleva solo un texto genérico.
  let casos: Awaited<ReturnType<typeof correrAvisosDeCasos>> | { error: string }
  try {
    casos = await correrAvisosDeCasos()
  } catch {
    casos = { error: CASOS_FALLO }
  }

  // Sexto paso: los avisos de plazo de los onboardings. Envuelto como los anteriores: su fallo no
  // cambia el estado de la respuesta y el cuerpo lleva un texto genérico (el detalle, a lo sumo la
  // etapa, va al log por `registrarFallo`). El resultado no lleva nombres ni correos.
  let plazos: Awaited<ReturnType<typeof correrAvisosDePlazoDeProcesos>> | { error: string }
  try {
    plazos = await correrAvisosDePlazoDeProcesos(hoy, null)
  } catch {
    registrarFallo('corrida')
    plazos = { error: PLAZOS_FALLO }
  }

  // Séptimo paso: la alerta a la jefatura. Envuelto como los anteriores; el resultado son solo conteos.
  let jefaturas: Awaited<ReturnType<typeof correrAlertaJefatura>> | { error: string }
  try {
    jefaturas = await correrAlertaJefatura(hoy, null)
  } catch {
    registrarFallo('corrida')
    jefaturas = { error: JEFATURAS_FALLO }
  }

  if (!avisos.ok) return NextResponse.json({ error: avisos.error, mezcla, notificaciones, casos, plazos, jefaturas }, { status: 500 })
  return NextResponse.json({
    hoy, vencimientos: avisos.vencimientos, firmas: avisos.firmas, mezcla, notificaciones, casos, plazos,
    jefaturas,
  })
}

/**
 * Compara dos cadenas sin cortar en la primera diferencia.
 *
 * Usa `timingSafeEqual` de Node, que es la primitiva hecha para esto, en vez de un bucle escrito a
 * mano: la primera versión de esta función lo era, y comparar bytes en tiempo constante es
 * exactamente el tipo de código que parece trivial y se escribe mal.
 *
 * Se comparan los HASH y no las cadenas por dos razones: `timingSafeEqual` lanza si los búferes
 * tienen distinto largo —y atrapar esa excepción volvería a filtrar el largo del secreto— y un
 * SHA-256 siempre mide 32 bytes, así que el largo deja de decir nada.
 */
function igualEnTiempoConstante(a: string, b: string): boolean {
  const resumen = (s: string) => createHash('sha256').update(s, 'utf8').digest()
  return timingSafeEqual(resumen(a), resumen(b))
}
