import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { enviarCorreo, validarConfigCorreo } from '@/lib/correo'
import { resolverUrlBase } from '@/lib/portal-admin/bienvenida'
import { alcanzaAEmpresa, type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito, type ClienteConAmbito } from '@/lib/empresas/cliente'
import { normalizarEmail, tipoAlcanceDeRol } from './alcance'
import { getAristasMando, getEmployeeIdsPorEmails } from './guard'
import {
  claseDe, correoDeNotificacion, destinatariosDe, hrefDe, TIPOS_NOTIFICACION,
  type AvisoNotificacion, type CandidatoRrhh, type TipoNotificacion,
} from './notificaciones'
import { componerPerms, rolDeClave, type FilaPermisosDb, type RrhhRole } from './permissions'
import type { CorreoAviso } from './avisos'
import { registrarFallo } from './registro-avisos'

// El IO de las notificaciones: quién puede enterarse (con los permisos reales), la fila de la
// campana, el correo y la lista que ve cada persona. La regla de a quién avisar y el texto del correo
// son de `./notificaciones` (puro, con sus tests); acá solo se lee, se escribe y se envía.
//
// ── `notificar` nunca lanza ──
// Se llama después de una escritura que YA ocurrió (crear o resolver una solicitud, una incapacidad,
// un trámite). Un correo que no sale o una fila que no se crea no pueden deshacerla ni ponerle un
// error en pantalla a quien la hizo: todo va a `console.error('[notificaciones] …')` y a `errores`.
// Dos excepciones que no son fallos: el correo sin configurar (un `console.warn` por llamada) y el
// evento ya notificado, un 23505 de un reintento (`console.info`, fuera de `errores`).
//
// ── Las tablas del portal se leen sin ámbito, y por qué no es una fuga ──
// `user_portal_access`, `portal_users`, `portal_roles` y `user_empresa_access` no son tablas de
// tenant (no llevan `empresa_id`): son QUIÉN administra qué, lo mismo que lee el guard. De acá solo
// salen correos, roles y empresas, para decidir a quién avisar; nada de eso vuelve a una pantalla.
// Lo que es de una empresa —el sujeto y las notificaciones— va siempre por `clienteConAmbito`.

const PORTAL_ID = 'rrhh'

/** Igual que en el guard: el super admin es admin_rrhh, de todas las empresas. */
const ROL_SUPER_ADMIN: RrhhRole = 'admin_rrhh'

/** Lo que admite la columna `correo_error` (CHECK de la migración). */
const MAX_ERROR_CORREO = 500
/** Lo que admite la columna `titulo` (CHECK de la migración). */
const MAX_TITULO = 200

/**
 * Los avisos que van a quien resuelve (y no al solicitante). `salida_registrada` no espera
 * resolución: va a la jefatura de la cadena de mando y a admin_rrhh (spec §7: aviso al jefe y
 * registro a RRHH). `solicitud_paso_rrhh` va solo a admin_rrhh. Las dos reglas viven en
 * `destinatariosDe`.
 */
const NUEVOS: readonly TipoNotificacion[] = [
  'solicitud_nueva', 'solicitud_paso_rrhh', 'salida_registrada', 'incapacidad_nueva', 'tramite_nuevo',
  'credito_nuevo',
]

/**
 * Las personas con acceso a RRHH, con los permisos que les daría el guard hoy: `portal_roles` manda
 * y lo que falte cae al código (`componerPerms`). El super admin entra como admin_rrhh de todas las
 * empresas aunque no tenga fila de acceso. Lanza si una lectura falla: una lista incompleta dejaría
 * a alguien sin su aviso sin que nadie lo note, y `notificar` ya registra el error.
 */
export async function getCandidatosRrhh(): Promise<CandidatoRrhh[]> {
  const sb = getSupabase()

  // Las cuatro lecturas son de tablas chicas (decenas de filas) y no dependen entre sí. Los usuarios
  // se leen todos: hacen falta los que tienen acceso y además todos los super admin.
  const [accesos, usuarios, roles, empresas] = await Promise.all([
    sb.from('user_portal_access').select('user_id,role').eq('portal_id', PORTAL_ID),
    sb.from('portal_users').select('id,email,active,is_super_admin'),
    // Columnas explícitas (lib/rrhh no usa `*`): las tres opcionales de `FilaPermisosDb` existen
    // desde 20260821000000_rrhh_permisos.sql. Si faltaran, la consulta falla y `notificar` lo registra.
    sb.from('portal_roles')
      .select('key,can_create,can_edit,can_delete,can_ticket,can_approve,can_payroll,can_see_compensation')
      .eq('portal_id', PORTAL_ID),
    sb.from('user_empresa_access').select('user_id,empresa_id'),
  ])
  for (const [nombre, r] of [
    ['los accesos a RRHH', accesos], ['los usuarios del portal', usuarios],
    ['los roles de RRHH', roles], ['los accesos a empresas', empresas],
  ] as const) {
    if (r.error) throw new Error(`No se pudieron leer ${nombre}: ${r.error.message}`)
  }

  type Usuario = { id: string; email: string | null; active: boolean; is_super_admin: boolean }
  const porId = new Map(((usuarios.data ?? []) as Usuario[]).map(u => [u.id, u]))
  const rolesDb = new Map(
    ((roles.data ?? []) as (FilaPermisosDb & { key: string })[]).map(r => [r.key, r]),
  )
  const empresasDe = new Map<string, string[]>()
  for (const f of (empresas.data ?? []) as { user_id: string; empresa_id: string }[]) {
    empresasDe.set(f.user_id, [...(empresasDe.get(f.user_id) ?? []), f.empresa_id])
  }

  // Un usuario una sola vez: si es super admin, su rol de la fila de acceso no cuenta (como el guard).
  const elegidos = new Map<string, { usuario: Usuario; role: RrhhRole }>()
  for (const a of (accesos.data ?? []) as { user_id: string; role: string | null }[]) {
    const usuario = porId.get(a.user_id)
    if (!usuario || elegidos.has(usuario.id)) continue
    elegidos.set(usuario.id, {
      usuario, role: usuario.is_super_admin ? ROL_SUPER_ADMIN : rolDeClave(a.role),
    })
  }
  for (const usuario of porId.values()) {
    if (usuario.is_super_admin && !elegidos.has(usuario.id)) {
      elegidos.set(usuario.id, { usuario, role: ROL_SUPER_ADMIN })
    }
  }

  const lista = [...elegidos.values()]
  // El vínculo con el padrón solo hace falta para caminar la cadena de mando de la jefatura.
  const deEquipo = lista
    .filter(c => tipoAlcanceDeRol(c.role) === 'equipo')
    .map(c => normalizarEmail(c.usuario.email ?? ''))
    .filter(e => e !== '')
  const vinculo = deEquipo.length > 0 ? await getEmployeeIdsPorEmails(deEquipo) : new Map<string, string>()

  return lista.map(({ usuario, role }) => {
    const email = normalizarEmail(usuario.email ?? '')
    const perms = componerPerms(role, rolesDb.get(role) ?? null)
    return {
      email,
      role,
      perms: { canApprove: perms.canApprove, canEdit: perms.canEdit },
      employeeId: tipoAlcanceDeRol(role) === 'equipo' ? (vinculo.get(email) ?? null) : null,
      empresas: usuario.is_super_admin ? 'todas' : (empresasDe.get(usuario.id) ?? []),
      activo: usuario.active,
    }
  })
}

/**
 * Lo que pasó y a quién le toca enterarse. Sin campos de texto libre: lo que no cabe en
 * `AvisoNotificacion` no puede llegar a la fila ni al correo.
 */
export interface EventoNotificable {
  aviso: AvisoNotificacion
  referenciaId: string
  sujetoEmployeeId: string
  actorEmail: string
  ambito: Ambito
  /** La empresa de la cosa que cambió; si no viene, la del sujeto. */
  empresaId?: string
  /**
   * Obligatorio en los `*_resuelta` y `tramite_resuelto`: es a quien se le avisa. En los avisos a
   * quien resuelve es lo contrario: esa persona queda fuera de los destinatarios.
   */
  solicitanteEmail?: string
}

export interface ResultadoNotificar {
  /** Filas de la campana creadas. */
  filas: number
  enviados: number
  fallidos: number
  /** Si el correo no está configurado (sin RESEND_API_KEY o sin remitente). */
  deshabilitado: boolean
  errores: string[]
}

/** La URL de los enlaces del correo; la misma resolución que los avisos de vencimiento. */
function urlDelPortal(): string | null {
  return resolverUrlBase({
    NEXTAUTH_URL: process.env.NEXTAUTH_URL,
    VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
  })
}

function mensajeDe(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/**
 * Un 23505 (violación del índice único del evento). `insertarEnEmpresa` devuelve solo el mensaje de
 * PostgREST, sin el código, así que se reconoce por su texto fijo de Postgres.
 */
function esDuplicado(mensaje: string): boolean {
  return /duplicate key value violates unique constraint/i.test(mensaje)
}

/** Si el correo está configurado, y si no, por qué. */
export function configDeCorreo(): ReturnType<typeof validarConfigCorreo> {
  return validarConfigCorreo({
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    CORREO_REMITENTE: process.env.CORREO_REMITENTE,
  })
}

/**
 * Un destinatario: la fila de la campana primero y el correo después.
 *
 * Lo usan `notificar` y la alerta a la jefatura (./alerta-jefatura-server), que no es de UNA persona y
 * por eso no cabe en `AvisoNotificacion`. `registrar` recibe el detalle de lo que falló.
 *  - `repetida`: este evento ya se le había avisado; no se manda otro correo.
 *  - `sin-fila`: no se pudo guardar; tampoco se manda correo.
 *  - los demás: la fila quedó, y así terminó el correo.
 */
export async function entregarNotificacion(d: {
  db: ClienteConAmbito
  empresaId: string
  destinatario: string
  tipo: TipoNotificacion
  referenciaId: string
  correo: CorreoAviso
  config: ReturnType<typeof validarConfigCorreo>
  registrar: (mensaje: string) => void
}): Promise<'repetida' | 'sin-fila' | 'enviado' | 'fallido' | 'deshabilitado'> {
  const { db, destinatario, tipo, correo, config, registrar } = d
  const alta = await db.insertarEnEmpresa('rrhh_notificaciones', d.empresaId, {
    destinatario_email: destinatario,
    tipo,
    referencia_id: d.referenciaId,
    titulo: correo.asunto.slice(0, MAX_TITULO),
    href: hrefDe(tipo),
    correo_estado: 'pendiente',
  })
  const id = (alta.data[0] as { id?: string } | undefined)?.id
  // El índice único dice que este evento ya se le avisó (un reintento): es lo esperado, no un fallo,
  // así que no se registra nada (y menos el correo del destinatario). Ver lib/rrhh/registro-avisos.ts.
  if (alta.error && esDuplicado(alta.error)) return 'repetida'
  if (alta.error || !id) {
    registrar(`sin fila ni correo para ${destinatario} (${tipo} ${d.referenciaId}): ${alta.error ?? 'el alta no devolvió id'}`)
    return 'sin-fila'
  }

  let estado: { correo_estado: 'enviado' | 'fallido' | 'deshabilitado'; correo_error: string }
  if ('error' in config) {
    estado = { correo_estado: 'deshabilitado', correo_error: config.error.slice(0, MAX_ERROR_CORREO) }
  } else {
    let fallo: string | null
    try {
      const envio = await enviarCorreo({ to: destinatario, subject: correo.asunto, html: correo.html, text: correo.texto })
      fallo = 'error' in envio ? envio.error : null
    } catch (err) {
      fallo = mensajeDe(err) || 'No se pudo contactar al servicio de correo'
    }
    if (fallo === null) {
      estado = { correo_estado: 'enviado', correo_error: '' }
    } else {
      registrar(`el correo a ${destinatario} no salió: ${fallo}`)
      estado = { correo_estado: 'fallido', correo_error: fallo.slice(0, MAX_ERROR_CORREO) }
    }
  }

  // La fila ya existe: que falle anotar el estado del correo no cambia que el aviso quedó.
  try {
    const errorEstado = await db.escribir('rrhh_notificaciones', id, estado, 'La notificación')
    if (errorEstado) registrar(`no se pudo guardar el estado del correo a ${destinatario}: ${errorEstado}`)
  } catch (err) {
    registrar(`no se pudo guardar el estado del correo a ${destinatario}: ${mensajeDe(err)}`)
  }
  return estado.correo_estado
}

/**
 * Crea la fila de la campana y manda el correo, una por destinatario. NUNCA lanza.
 *
 * La fila va primero y el correo después: si Resend falla, la campana igual se entera. Si la fila no
 * se pudo crear —el índice único dice que ya existía (un reintento), o la empresa está fuera del
 * ámbito— no se manda correo a esa persona: así un reintento nunca duplica el aviso.
 */
export async function notificar(e: EventoNotificable): Promise<ResultadoNotificar> {
  const resultado: ResultadoNotificar = { filas: 0, enviados: 0, fallidos: 0, deshabilitado: false, errores: [] }
  // Dos destinos distintos a propósito: el texto con el correo se queda en `resultado.errores`,
  // que se lee con sesión; al log va solo la etapa. Ver lib/rrhh/registro-avisos.ts.
  const registrar = (mensaje: string) => {
    registrarFallo('notificacion')
    resultado.errores.push(mensaje)
  }

  try {
    const tipo = e.aviso.tipo
    const db = clienteConAmbito(e.ambito)

    const { data: sujeto, error } = await db
      .tabla('employees', 'id,first_name,last_name,empresa_id')
      .eq('id', e.sujetoEmployeeId)
      .maybeSingle()
    if (error) {
      registrar(`no se pudo leer al colaborador ${e.sujetoEmployeeId}: ${error.message}`)
      return resultado
    }
    const fila = sujeto as { first_name: string; last_name: string; empresa_id: string } | null
    const empresaId = (e.empresaId ?? fila?.empresa_id ?? '').trim()
    if (!empresaId) {
      registrar(`sin empresa para el aviso ${tipo} de ${e.referenciaId}`)
      return resultado
    }
    const persona = fila ? `${fila.first_name ?? ''} ${fila.last_name ?? ''}`.trim() : ''

    let destinatarios: string[]
    if (NUEVOS.includes(tipo)) {
      const candidatos = await getCandidatosRrhh()
      const aristas = candidatos.some(c => c.employeeId !== null) ? await getAristasMando() : []
      destinatarios = destinatariosDe({
        clase: claseDe(tipo),
        tipo,
        empresaId,
        sujetoEmployeeId: e.sujetoEmployeeId,
        actorEmail: e.actorEmail,
        solicitanteEmail: e.solicitanteEmail,
        candidatos,
        aristas,
      })
    } else {
      const solicitante = normalizarEmail(e.solicitanteEmail ?? '')
      if (!solicitante) {
        registrar(`el aviso ${tipo} de ${e.referenciaId} no trae a quién avisar`)
        return resultado
      }
      // Quien resolvió lo suyo no se avisa a sí mismo.
      destinatarios = solicitante === normalizarEmail(e.actorEmail) ? [] : [solicitante]
    }
    if (destinatarios.length === 0) return resultado

    const correo = correoDeNotificacion(e.aviso, persona || 'un colaborador', urlDelPortal())
    const config = configDeCorreo()
    // Una vez por llamada y no por destinatario: el motivo es el mismo para todos.
    if ('error' in config) console.warn(`[notificaciones] correo deshabilitado: ${config.error}`)

    // En serie, por el límite de tasa de Resend (ver los avisos de vencimiento).
    for (const destinatario of destinatarios) {
      try {
        const r = await entregarNotificacion({
          db, empresaId, destinatario, tipo, referenciaId: e.referenciaId, correo, config, registrar,
        })
        if (r === 'repetida' || r === 'sin-fila') continue
        resultado.filas++
        if (r === 'deshabilitado') resultado.deshabilitado = true
        else if (r === 'enviado') resultado.enviados++
        else resultado.fallidos++
      } catch (err) {
        registrar(`falló el aviso a ${destinatario}: ${mensajeDe(err)}`)
      }
    }
  } catch (err) {
    registrar(`no se pudo notificar ${e.aviso.tipo} de ${e.referenciaId}: ${mensajeDe(err)}`)
  }
  return resultado
}

/** Lo que la campana muestra de una notificación. Sin el estado ni el error del correo. */
export interface NotificacionVisible {
  id: string
  tipo: TipoNotificacion
  titulo: string
  href: string
  creada: string
  leida: boolean
}

type FilaNotificacion = {
  id: string
  empresa_id: string
  destinatario_email: string
  tipo: string
  titulo: string
  href: string
  creada_el: string
  leida_el: string | null
}

const COLUMNAS_NOTIFICACION = 'id,empresa_id,destinatario_email,tipo,titulo,href,creada_el,leida_el'

/** Las propias de este ámbito, ya pasadas por el doble cerrojo (consulta y memoria). */
async function leerPropias(ambito: Ambito, email: string, limite: number): Promise<FilaNotificacion[]> {
  const mio = normalizarEmail(email)
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_notificaciones', COLUMNAS_NOTIFICACION)
    .eq('destinatario_email', mio)
    .order('creada_el', { ascending: false })
    .limit(limite)
  if (error) throw new Error(`No se pudieron leer tus notificaciones: ${error.message}`)
  return ((data ?? []) as FilaNotificacion[]).filter(
    f => alcanzaAEmpresa(ambito, f.empresa_id) && normalizarEmail(f.destinatario_email) === mio,
  )
}

/** Las últimas notificaciones de una persona, las más nuevas primero. Lanza si la base falla. */
export async function listarNotificacionesDe(
  ambito: Ambito,
  email: string,
  limite: number,
): Promise<NotificacionVisible[]> {
  const filas = await leerPropias(ambito, email, limite)
  return filas
    .filter(f => (TIPOS_NOTIFICACION as readonly string[]).includes(f.tipo))
    .map(f => ({
      id: f.id,
      tipo: f.tipo as TipoNotificacion,
      titulo: f.titulo,
      href: f.href,
      creada: f.creada_el,
      leida: f.leida_el !== null,
    }))
}

/**
 * Marca una como leída. El destinatario va en el WHERE: una notificación ajena toca cero filas y eso
 * es error. Marcar dos veces conserva la primera fecha (lo hace el trigger de la tabla).
 */
export async function marcarLeidaDe(ambito: Ambito, email: string, id: string): Promise<string | null> {
  return clienteConAmbito(ambito).escribir(
    'rrhh_notificaciones',
    id,
    { leida_el: new Date().toISOString() },
    'La notificación',
    { destinatario_email: normalizarEmail(email) },
  )
}

/** Marca como leídas las no leídas propias (hasta 100 de las más recientes). Devuelve cuántas. */
export async function marcarTodasLeidasDe(ambito: Ambito, email: string): Promise<number> {
  const noLeidas = (await leerPropias(ambito, email, 100)).filter(f => f.leida_el === null)
  let marcadas = 0
  for (const f of noLeidas) {
    const error = await marcarLeidaDe(ambito, email, f.id)
    if (error) registrarFallo('marcar-leida')
    else marcadas++
  }
  return marcadas
}

/** Borra las leídas de hace más de 90 días. Las no leídas no se tocan (lo garantiza la función SQL). */
export async function purgarNotificacionesLeidas(): Promise<{ borradas: number } | { error: string }> {
  const { data, error } = await getSupabase().rpc('rrhh_notificaciones_purgar', { p_dias: 90 })
  if (error) return { error: error.message }
  return { borradas: Number(data ?? 0) }
}
