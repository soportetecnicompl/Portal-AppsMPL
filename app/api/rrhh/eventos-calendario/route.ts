import { createHash, timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { barrerSolicitudesSinEventos, reintentarEventos } from '@/lib/rrhh/permisos-guiado/eventos-server'

/**
 * El reintento diario de los eventos de Google Calendar de los permisos guiados (spec §8 y §10b.6).
 *
 * Dos pasos, en este orden y cada uno envuelto (el fallo de uno no impide el otro):
 *  1. `reintentarEventos`: la cola de `rrhh_eventos_calendario` (pendientes, por borrar, con error);
 *  2. `barrerSolicitudesSinEventos`: las solicitudes guiadas aprobadas o registradas recientes que no
 *     tienen ninguna fila en la cola (la base falló antes de insertarlas). Va DESPUÉS: solo mira lo que
 *     no tiene filas, así lo que el barrido crea hoy no gasta un segundo intento el mismo día.
 *
 * Es un cron APARTE del de avisos diarios (ver vercel.json) para no tocar ese endpoint.
 *
 * La puerta es la misma que la de `app/api/rrhh/avisos-diarios/route.ts`: el secreto compartido
 * `CRON_SECRET` en `Authorization: Bearer`, que es lo que manda Vercel Cron. Falla CERRADO (503 sin
 * secreto configurado) y compara en tiempo constante. La respuesta lleva solo conteos; un fallo
 * responde un texto fijo y registra solo qué paso falló, nunca el mensaje de la excepción. Si no hay
 * empresas activas la corrida no puede empezar: responde 500 diciendo que es configuración.
 */
export const dynamic = 'force-dynamic'

/** Solicitudes por paso y por corrida; las funciones además lo topan en su `MAX_LOTE`. */
const LIMITE = 100
const FALLO = 'La sincronización con Google Calendar falló'
const LOG = '[permisos-guiados] cron de Google Calendar: falló el paso'

export async function GET(request: Request) {
  const secreto = process.env.CRON_SECRET?.trim()
  if (!secreto) {
    return NextResponse.json(
      { error: 'Falta configurar CRON_SECRET: el reintento de eventos no corre sin él' },
      { status: 503 },
    )
  }

  const enviado = request.headers.get('authorization') ?? ''
  if (!igualEnTiempoConstante(enviado, `Bearer ${secreto}`)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  let fallo = false
  // Que la corrida entera no pueda empezar (no hay empresas activas) NO es el fallo de un evento: un 200
  // con ceros no lo vería nadie durante meses. Se responde 500 con el motivo (texto fijo, de configuración).
  let imposible: string | null = null
  let procesados = 0
  try {
    const r = await reintentarEventos(LIMITE)
    procesados = r.procesados
    imposible ??= r.errorDeCorrida ?? null
  } catch {
    console.error(LOG, 'reintento')
    fallo = true
  }

  let barridas = 0
  try {
    const r = await barrerSolicitudesSinEventos(LIMITE)
    barridas = r.barridas
    imposible ??= r.errorDeCorrida ?? null
  } catch {
    console.error(LOG, 'barrido')
    fallo = true
  }

  if (imposible) {
    console.error(LOG, 'inicio: la corrida no pudo empezar')
    return NextResponse.json({ error: imposible }, { status: 500 })
  }
  if (fallo) return NextResponse.json({ error: FALLO }, { status: 500 })
  return NextResponse.json({ eventos: { procesados, barridas } })
}

/**
 * Compara dos cadenas sin cortar en la primera diferencia: los HASH (32 bytes siempre) con
 * `timingSafeEqual`, que lanza con largos distintos. Copia de la de avisos diarios, que no se puede
 * importar (un archivo de ruta solo exporta lo que Next espera).
 */
function igualEnTiempoConstante(a: string, b: string): boolean {
  const resumen = (s: string) => createHash('sha256').update(s, 'utf8').digest()
  return timingSafeEqual(resumen(a), resumen(b))
}
