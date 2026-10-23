import 'server-only'
import { randomUUID } from 'node:crypto'
import { enviarCorreo, validarConfigCorreo } from '@/lib/correo'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { getEmpresas } from '@/lib/empresas/queries'
import { resolverUrlBase } from '@/lib/portal-admin/bienvenida'
import { normalizarEmail } from '@/lib/rrhh/alcance'
import { esUuid } from '@/lib/rrhh/tramites/guard-tramites'
import { getSupabase } from '@/lib/supabase/server'
import { aQuienAvisar, correoDeNovedadCaso, TITULO_NOVEDAD_CASO, type AdminExplicito } from './avisos-casos'
import { entornoDeAmbito, getAdminsRrhhExplicitos, type Entorno, type FilaCaso } from './casos-server'
import { registrarFallo } from './registro'
import { RUTA_CASOS } from './tipos'

/**
 * Los avisos de casos (Ruling 4): la fila de la campana y el correo, siempre genéricos.
 *
 * ── Cuándo ──
 * Lo que origina RRHH (designar, escribirle a quien reportó con nombre) se avisa al momento, con
 * `after()` desde atencion-actions.ts. Lo que origina QUIEN REPORTA (un caso nuevo, una respuesta)
 * nunca se avisa al momento: marca `aviso_pendiente` en la base y lo avisa `correrAvisosDeCasos`, que
 * corre una vez al día desde el cron. Así la hora de un aviso no delata la hora de un reporte.
 *
 * ── Qué lleva ──
 * Cada fila es `caso_novedad` con una `referencia_id` ALEATORIA (nunca el id del caso), el título fijo
 * y el enlace a la pantalla de casos; el correo no dice ni "caso". No se usa `notificaciones-server`,
 * que registra el id de referencia y el destinatario en el log.
 *
 * ── Fallos ──
 * `avisarNovedadCaso` nunca lanza: un aviso que no sale no puede deshacer lo que ya pasó. Todo fallo
 * deja SOLO la etapa (`registrarFallo('avisar')`), nunca el error, el correo ni el caso. La corrida
 * lanza un error genérico si no pudo leer o tomar los avisos (después de registrar 'corrida'): la ruta
 * del cron lo atrapa.
 */

/** Lo que admite la columna `correo_error` sin decir nada del destinatario ni del caso. */
const CORREO_NO_SALIO = 'No se pudo enviar el correo'
const FALLO_CORRIDA = 'Los avisos de casos fallaron'

type Config = ReturnType<typeof validarConfigCorreo>
type Cliente = ReturnType<typeof clienteConAmbito>

function urlDelPortal(): string | null {
  return resolverUrlBase({
    NEXTAUTH_URL: process.env.NEXTAUTH_URL,
    VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
  })
}

/**
 * Un aviso por destinatario en esa empresa: la fila primero (si Resend falla, la campana igual se
 * entera), después el correo y su estado. Sin la fila no hay correo. NUNCA lanza.
 */
export async function avisarNovedadCaso(destinatarios: readonly string[], empresaId: string): Promise<void> {
  try {
    const correos = [...new Set(destinatarios.map(normalizarEmail).filter(c => c !== ''))].sort()
    if (correos.length === 0) return
    const db = clienteConAmbito(ambitoUna(empresaId))
    const correo = correoDeNovedadCaso(urlDelPortal())
    const config = validarConfigCorreo({
      RESEND_API_KEY: process.env.RESEND_API_KEY,
      CORREO_REMITENTE: process.env.CORREO_REMITENTE,
    })
    // En serie, por el límite de tasa de Resend (como los demás avisos).
    for (const destinatario of correos) await avisarA(db, empresaId, destinatario, correo, config)
  } catch {
    registrarFallo('avisar')
  }
}

async function avisarA(
  db: Cliente, empresaId: string, destinatario: string, correo: ReturnType<typeof correoDeNovedadCaso>, config: Config,
): Promise<void> {
  try {
    const alta = await db.insertarEnEmpresa('rrhh_notificaciones', empresaId, {
      destinatario_email: destinatario,
      tipo: 'caso_novedad',
      referencia_id: randomUUID(),
      titulo: TITULO_NOVEDAD_CASO,
      href: RUTA_CASOS,
      correo_estado: 'pendiente',
    })
    const id = (alta.data[0] as { id?: string } | undefined)?.id
    if (alta.error || !id) {
      registrarFallo('avisar')
      return
    }

    let estado: { correo_estado: 'enviado' | 'fallido' | 'deshabilitado'; correo_error: string }
    if ('error' in config) {
      estado = { correo_estado: 'deshabilitado', correo_error: config.error }
    } else {
      let salio: boolean
      try {
        salio = !('error' in (await enviarCorreo({ to: destinatario, subject: correo.asunto, html: correo.html, text: correo.texto })))
      } catch {
        salio = false
      }
      if (!salio) registrarFallo('avisar')
      // El error de Resend no se guarda: puede traer el destinatario, y la fila ya dice que falló.
      estado = salio ? { correo_estado: 'enviado', correo_error: '' } : { correo_estado: 'fallido', correo_error: CORREO_NO_SALIO }
    }
    if (await db.escribir('rrhh_notificaciones', id, estado, 'La notificación')) registrarFallo('avisar')
  } catch {
    registrarFallo('avisar')
  }
}

type Tomado = { id: string; empresaId: string }

/** Apaga y devuelve los avisos pendientes en una sola sentencia (`rrhh_casos_tomar_avisos`). Lanza si falla. */
async function tomarAvisos(): Promise<Tomado[]> {
  const { data, error } = await getSupabase().rpc('rrhh_casos_tomar_avisos')
  if (error || !Array.isArray(data)) throw new Error('No se pudieron tomar los avisos')
  return (data as { id: unknown; empresa_id: unknown }[]).flatMap(f =>
    esUuid(f.id) && typeof f.empresa_id === 'string' ? [{ id: f.id.toLowerCase(), empresaId: f.empresa_id }] : [])
}

/**
 * La corrida diaria: toma los avisos pendientes de los casos y avisa UNA vez a cada persona por
 * empresa, sin importar cuántos casos le tocan (`aQuienAvisar` decide a quién, con la regla de
 * `relacionCon`). Devuelve cuántos casos se tomaron y cuántos avisos se intentaron.
 *
 * Lee TODO antes de tomar: si una lectura falla, los avisos siguen pendientes y salen mañana. Un caso
 * tomado que no estaba en la lectura (llegó entre las dos) obliga a leer otra vez. Un caso de una
 * empresa inactiva no tiene a quién avisar (nadie lo ve en el portal) y se pierde su aviso.
 *
 * Lee los casos de las empresas activas sin ids en la URL (como la bandeja), y avisa por empresa y por
 * correo en orden alfabético: el orden de las filas no dice qué caso fue cuál.
 */
export async function correrAvisosDeCasos(): Promise<{ casos: number; avisos: number }> {
  let tomados: Tomado[]
  const porEmpresa = new Map<string, Set<string>>()
  try {
    const ambito = ambitoVarias((await getEmpresas()).map(e => e.id))
    const leer = () => Promise.all([entornoDeAmbito(ambito), getAdminsRrhhExplicitos()])
    let [entorno, admins] = await leer()
    tomados = await tomarAvisos()
    let casos = indice(entorno)
    if (tomados.some(t => !casos.has(t.id))) {
      [entorno, admins] = await leer()
      casos = indice(entorno)
    }
    for (const t of tomados) {
      const caso = casos.get(t.id)
      if (!caso || caso.empresaId !== t.empresaId) continue
      for (const correo of destinatariosDe(caso, entorno, admins)) {
        const lista = porEmpresa.get(caso.empresaId) ?? new Set<string>()
        lista.add(correo)
        porEmpresa.set(caso.empresaId, lista)
      }
    }
  } catch {
    registrarFallo('corrida')
    throw new Error(FALLO_CORRIDA)
  }

  let avisos = 0
  for (const empresaId of [...porEmpresa.keys()].sort()) {
    const lista = [...porEmpresa.get(empresaId)!]
    await avisarNovedadCaso(lista, empresaId)
    avisos += lista.length
  }
  return { casos: tomados.length, avisos }
}

const indice = (entorno: Entorno) => new Map(entorno.casos.map(c => [c.id, c]))

const destinatariosDe = (caso: FilaCaso, entorno: Entorno, admins: readonly AdminExplicito[]) =>
  aQuienAvisar(caso.hechos, entorno.receptores.get(caso.empresaId) ?? [], entorno.aristas, admins)
