import { createHash, timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { correrAvisosDeVencimiento } from '@/lib/rrhh/avisos-server'

/**
 * El disparador automático de los avisos de vencimiento de vacaciones.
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
  const hoy = new Date().toISOString().slice(0, 10)

  try {
    const resultado = await correrAvisosDeVencimiento(hoy)
    // Los fallidos van en el cuerpo Y en el log: el cuerpo lo ve quien llame a mano, el log es lo
    // que queda cuando lo llamó el cron y nadie estaba mirando.
    if (resultado.fallidos.length > 0) {
      console.error('[avisos] envíos fallidos', resultado.fallidos)
    }
    return NextResponse.json({ hoy, ...resultado })
  } catch (e) {
    console.error('[avisos] la corrida falló', e)
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'La corrida de avisos falló' },
      { status: 500 },
    )
  }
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
