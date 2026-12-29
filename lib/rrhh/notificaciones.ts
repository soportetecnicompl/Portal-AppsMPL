// A quién se avisa cuando entra o se resuelve una solicitud, y qué dice el correo.
//
// Módulo PURO: sin Supabase, sin Resend, sin reloj. El servidor le pasa los candidatos y las aristas
// de mando ya leídos; el envío y la tabla `rrhh_notificaciones` viven aparte.
//
// ── Quién resuelve qué (sin reglas nuevas de permiso) ──
//   solicitud    → `canApprove` (admin_rrhh y jefatura), dentro de su alcance
//   incapacidad  → `canEdit` (admin_rrhh y analista_rrhh), lo que exige confirmarIncapacidad
//   trámite      → `puedeResolverTramites` (admin_rrhh y analista_rrhh)
//   crédito      → `puedeResolverCreditos` (admin_rrhh): días por compensación
//
// ── Lo sensible no puede pasar por acá ──
// `AvisoNotificacion` no tiene ningún campo para motivo, resolución, asunto, descripción, notas,
// diagnóstico ni texto libre: un correo viaja por servidores ajenos y se reenvía sin querer, así que
// lo que no cabe en el tipo no puede llegar al correo ni a la fila de la campana.

import { cadenaDeMando, normalizarEmail, tipoAlcanceDeRol } from './alcance'
import { escapar, type CorreoAviso } from './avisos'
import { RUTA_CREDITOS, puedeResolverCreditos, textoDias } from './creditos'
import { metaTipoAusencia } from './estados-solicitud'
import { puedeResolverTramites, type Perms, type RrhhRole } from './permissions'
import { TIPO_TRAMITE_META, type TipoTramite } from './tramites/tipos'
import type { AristaMando } from './types'

/** Los tipos de notificación. El CHECK de la migración tiene exactamente estos. */
export const TIPOS_NOTIFICACION = [
  'solicitud_nueva',
  'solicitud_resuelta',
  'incapacidad_nueva',
  'incapacidad_resuelta',
  'tramite_nuevo',
  'tramite_resuelto',
  // Permisos guiados: le toca a RRHH tras el jefe, y el aviso de una salida por trabajo.
  'solicitud_paso_rrhh',
  'salida_registrada',
  // Casos (C3): el aviso genérico. NO está en `AvisoNotificacion` a propósito: `notificar()` registra el
  // id de referencia y no puede usarse para casos; sus avisos los arma lib/rrhh/casos.
  'caso_novedad',
  // Días por compensación: a RRHH (hay uno por aprobar), a quien lo pidió y a la persona.
  'credito_nuevo',
  'credito_resuelto',
  'credito_propio',
  // La lista de quienes acumulan muchos días, a su jefatura. Tampoco está en `AvisoNotificacion`: no es
  // de UNA persona. La arma lib/rrhh/alerta-jefatura.
  'alerta_vacaciones',
] as const

export type TipoNotificacion = (typeof TIPOS_NOTIFICACION)[number]

export type ClaseNotificable = 'solicitud' | 'incapacidad' | 'tramite' | 'credito'

/** Una persona con acceso a RRHH que podría tener que enterarse. */
export interface CandidatoRrhh {
  email: string
  role: RrhhRole
  perms: Pick<Perms, 'canApprove' | 'canEdit'>
  employeeId: string | null
  /** Empresas en las que puede operar; 'todas' para quien no está acotado. */
  empresas: readonly string[] | 'todas'
  activo: boolean
}

/** Quién puede resolver una clase, sin mirar todavía de quién es la solicitud. */
export function puedeResolverClase(
  clase: ClaseNotificable,
  c: Pick<CandidatoRrhh, 'role' | 'perms'>,
): boolean {
  switch (clase) {
    case 'solicitud':
      return c.perms.canApprove
    case 'incapacidad':
      return c.perms.canEdit
    case 'tramite':
      return puedeResolverTramites(c.role)
    case 'credito':
      return puedeResolverCreditos(c.role)
  }
}

/** Si el alcance del candidato llega hasta el sujeto de la solicitud. */
export function alcanzaAlSujeto(
  c: Pick<CandidatoRrhh, 'role' | 'employeeId'>,
  sujetoEmployeeId: string,
  aristas: readonly AristaMando[],
): boolean {
  switch (tipoAlcanceDeRol(c.role)) {
    case 'todos':
      return true
    case 'equipo':
      return c.employeeId !== null && cadenaDeMando(aristas, c.employeeId).includes(sujetoEmployeeId)
    case 'propio':
      return false
  }
}

function enEmpresa(c: CandidatoRrhh, empresaId: string): boolean {
  return c.empresas === 'todas' || c.empresas.includes(empresaId)
}

/**
 * A quién se le avisa de una solicitud nueva: activos de esa empresa que pueden resolver la clase y
 * alcanzan al sujeto, menos quien la pidió. Si no queda nadie, los admin_rrhh activos de esa empresa
 * (menos el actor). Correos normalizados, sin repetidos y ordenados.
 *
 * Dos tipos de los permisos guiados tienen su propia regla (con `tipo`):
 *   solicitud_paso_rrhh → solo admin_rrhh de la empresa: la etapa de RRHH y la confirmación del
 *                         sueldo son suyas, y la jefatura ya actuó.
 *   salida_registrada   → la jefatura de la cadena de mando (aunque no pueda aprobar: la salida no
 *                         espera aprobación) y además admin_rrhh, que lleva el registro.
 * Ninguno de los dos le llega al actor ni al solicitante (`solicitanteEmail`).
 */
export function destinatariosDe(e: {
  clase: ClaseNotificable
  /** El tipo del aviso, para los que tienen regla propia. */
  tipo?: TipoNotificacion
  empresaId: string
  sujetoEmployeeId: string
  actorEmail: string
  /** Quien pidió la solicitud, si no es el actor: tampoco recibe el aviso. */
  solicitanteEmail?: string
  candidatos: readonly CandidatoRrhh[]
  aristas: readonly AristaMando[]
}): string[] {
  const actor = normalizarEmail(e.actorEmail)
  const solicitante = normalizarEmail(e.solicitanteEmail ?? '')
  // Un correo en blanco no es un destinatario: entraría a la lista como '' y taparía el respaldo.
  const deLaEmpresa = e.candidatos.filter(
    (c) => c.activo && normalizarEmail(c.email) !== '' && enEmpresa(c, e.empresaId),
  )

  const sinExcluidos = (lista: readonly CandidatoRrhh[]): string[] =>
    [...new Set(lista.map((c) => normalizarEmail(c.email)))]
      .filter((m) => m !== actor && m !== solicitante)
      .sort()
  const admins = deLaEmpresa.filter((c) => c.role === 'admin_rrhh')

  if (e.tipo === 'solicitud_paso_rrhh') return sinExcluidos(admins)
  if (e.tipo === 'salida_registrada') {
    const jefes = deLaEmpresa.filter(
      (c) => tipoAlcanceDeRol(c.role) === 'equipo' && alcanzaAlSujeto(c, e.sujetoEmployeeId, e.aristas),
    )
    return sinExcluidos([...jefes, ...admins])
  }

  const quienResuelve = sinExcluidos(
    deLaEmpresa.filter(
      (c) => puedeResolverClase(e.clase, c) && alcanzaAlSujeto(c, e.sujetoEmployeeId, e.aristas),
    ),
  )
  if (quienResuelve.length > 0) return quienResuelve

  return sinExcluidos(admins)
}

export type AvisoNotificacion =
  | { tipo: 'solicitud_nueva'; tipoAusencia: string; desde: string; hasta: string }
  | {
      tipo: 'solicitud_resuelta'
      tipoAusencia: string
      desde: string
      hasta: string
      resultado: 'aprobada' | 'rechazada'
    }
  /** Tras el jefe le toca a RRHH (aprobar o confirmar el sueldo). Sin motivo ni sueldo. */
  | { tipo: 'solicitud_paso_rrhh'; tipoAusencia: string; desde: string; hasta: string }
  /** Una salida por trabajo: el día y nada más, nunca el destino. */
  | { tipo: 'salida_registrada'; dia: string }
  | { tipo: 'incapacidad_nueva' }
  | { tipo: 'incapacidad_resuelta'; resultado: 'confirmada' | 'anulada' }
  | {
      tipo: 'tramite_nuevo'
      tipoTramite: TipoTramite
      pedidoEl: string
      rango: { desde: string; hasta: string } | null
    }
  | { tipo: 'tramite_resuelto'; tipoTramite: TipoTramite; resultado: 'aprobada' | 'rechazada' }
  /** Días por compensación, sin el motivo: a RRHH, a quien los pidió y a la persona. */
  | { tipo: 'credito_nuevo'; dias: number; fecha: string }
  | { tipo: 'credito_resuelto'; resultado: 'aprobada' | 'rechazada'; dias: number }
  | { tipo: 'credito_propio'; resultado: 'aprobada' | 'rechazada'; dias: number }

// Una tabla y no el prefijo del nombre: `salida_registrada` es una solicitud aunque no lo diga, y un
// tipo nuevo de `AvisoNotificacion` sin clase no compila. Solo esos tipos: `caso_novedad` no tiene
// clase (no pasa por `notificar()`).
const CLASE_DE: Record<AvisoNotificacion['tipo'], ClaseNotificable> = {
  solicitud_nueva: 'solicitud',
  solicitud_resuelta: 'solicitud',
  solicitud_paso_rrhh: 'solicitud',
  salida_registrada: 'solicitud',
  incapacidad_nueva: 'incapacidad',
  incapacidad_resuelta: 'incapacidad',
  tramite_nuevo: 'tramite',
  tramite_resuelto: 'tramite',
  credito_nuevo: 'credito',
  credito_resuelto: 'credito',
  credito_propio: 'credito',
}

/** Solo para los tipos de `AvisoNotificacion`: `caso_novedad` no tiene clase (no pasa por `notificar()`). */
export function claseDe(tipo: AvisoNotificacion['tipo']): ClaseNotificable {
  return CLASE_DE[tipo]
}

/** La pantalla a la que lleva cada notificación. */
export function hrefDe(tipo: TipoNotificacion): string {
  switch (tipo) {
    case 'solicitud_nueva':
    case 'solicitud_paso_rrhh':
    case 'salida_registrada':
      return '/portales/rrhh/vacaciones'
    case 'solicitud_resuelta':
      return '/portales/rrhh/mis-vacaciones'
    case 'incapacidad_nueva':
    case 'incapacidad_resuelta':
      return '/portales/rrhh/incapacidades'
    case 'tramite_nuevo':
      return '/portales/rrhh/tramites'
    case 'tramite_resuelto':
      return '/portales/rrhh/mis-tramites'
    case 'caso_novedad':
      return '/portales/rrhh/casos'
    case 'credito_nuevo':
    case 'credito_resuelto':
      return RUTA_CREDITOS
    case 'credito_propio':
      return '/portales/rrhh/mis-vacaciones?vista=saldo'
    case 'alerta_vacaciones':
      return '/portales/rrhh/vacaciones'
  }
}

function textosDe(aviso: AvisoNotificacion, persona: string): { asunto: string; cuerpo: string } {
  switch (aviso.tipo) {
    case 'solicitud_nueva': {
      const L = metaTipoAusencia(aviso.tipoAusencia).label
      return {
        asunto: `Nueva solicitud pendiente: ${L} de ${persona}`,
        cuerpo: `${persona} pidió ${L} del ${aviso.desde} al ${aviso.hasta}.`,
      }
    }
    case 'solicitud_resuelta': {
      const L = metaTipoAusencia(aviso.tipoAusencia).label
      return {
        asunto: `Tu solicitud de ${L} fue ${aviso.resultado}`,
        cuerpo: `Tu solicitud de ${L} del ${aviso.desde} al ${aviso.hasta} fue ${aviso.resultado}.`,
      }
    }
    case 'solicitud_paso_rrhh': {
      const L = metaTipoAusencia(aviso.tipoAusencia).label
      return {
        // Neutro a propósito: lo usan la segunda etapa (vacaciones, home office) y la confirmación del
        // sueldo de una diligencia ya aprobada, que no espera ninguna aprobación.
        asunto: `Pendiente de RRHH: ${L} de ${persona}`,
        cuerpo: `La solicitud de ${L} de ${persona} del ${aviso.desde} al ${aviso.hasta} tiene un paso pendiente de RRHH.`,
      }
    }
    case 'salida_registrada':
      return {
        asunto: `Salida por trabajo registrada: ${persona}`,
        cuerpo: `${persona} registró una salida por trabajo el ${aviso.dia}.`,
      }
    case 'incapacidad_nueva':
      return {
        asunto: 'Nueva incapacidad pendiente',
        cuerpo: `Nueva incapacidad pendiente de ${persona}.`,
      }
    case 'incapacidad_resuelta':
      return {
        asunto: `Tu incapacidad fue ${aviso.resultado}`,
        cuerpo: `Recursos Humanos revisó tu incapacidad: fue ${aviso.resultado}.`,
      }
    case 'tramite_nuevo': {
      const T = TIPO_TRAMITE_META[aviso.tipoTramite].label
      const rango = aviso.rango ? ` (del ${aviso.rango.desde} al ${aviso.rango.hasta})` : ''
      return {
        asunto: `Nuevo trámite pendiente: ${T} de ${persona}`,
        cuerpo: `${persona} pidió ${T} el ${aviso.pedidoEl}${rango}.`,
      }
    }
    case 'tramite_resuelto': {
      const T = TIPO_TRAMITE_META[aviso.tipoTramite].label
      const resultado = aviso.resultado === 'aprobada' ? 'aprobado' : 'rechazado'
      return {
        asunto: `Tu trámite «${T}» fue ${resultado}`,
        cuerpo: `Tu trámite «${T}» fue ${resultado}.`,
      }
    }
    case 'credito_nuevo':
      return {
        asunto: `Días por compensación por aprobar: ${persona}`,
        cuerpo: `Pidieron ${textoDias(aviso.dias)} por compensación para ${persona}, por el ${aviso.fecha}.`,
      }
    case 'credito_resuelto':
      return {
        asunto: `Días por compensación de ${persona}: ${aviso.resultado}`,
        cuerpo: aviso.resultado === 'aprobada'
          ? `Recursos Humanos aprobó ${textoDias(aviso.dias)} por compensación para ${persona}.`
          : `Recursos Humanos rechazó la solicitud de días por compensación para ${persona}. El motivo está en el portal.`,
      }
    case 'credito_propio':
      return aviso.resultado === 'aprobada'
        ? {
            asunto: `Se te sumaron ${textoDias(aviso.dias)} de vacaciones por compensación`,
            cuerpo: `Recursos Humanos agregó ${textoDias(aviso.dias)} por compensación a tu saldo de vacaciones.`,
          }
        : {
            asunto: 'Una solicitud de días por compensación para vos fue rechazada',
            cuerpo: 'Recursos Humanos rechazó una solicitud de días por compensación a tu nombre. El motivo está en el portal, en tu saldo de vacaciones.',
          }
  }
}

/**
 * El correo de una notificación. `asunto` es también el título de la fila de la campana.
 * Sin `urlPortal` sale sin enlace en vez de con uno roto.
 */
export function correoDeNotificacion(
  aviso: AvisoNotificacion,
  persona: string,
  urlPortal: string | null,
): CorreoAviso {
  // El asunto es también el título de la campana: ni saltos de línea ni tabs en el nombre.
  const nombre = persona.replace(/\s+/g, ' ').trim()
  const { asunto, cuerpo } = textosDe(aviso, nombre)
  return armarCorreo({ asunto, cuerpo, href: hrefDe(aviso.tipo) }, urlPortal)
}

/** El cuerpo común de los correos de la campana: un párrafo, una lista opcional y el enlace. */
export function armarCorreo(
  { asunto, cuerpo, lista = [], href }: { asunto: string; cuerpo: string; lista?: readonly string[]; href: string },
  urlPortal: string | null,
): CorreoAviso {
  const base = urlPortal ? urlPortal.replace(/\/+$/, '') : null
  const enlace = base ? `${base}${href}` : null

  const texto = [
    cuerpo,
    ...lista.map(l => `- ${l}`),
    '',
    enlace ? `Abrirlo en el portal: ${enlace}` : 'Entrá al portal, en Recursos Humanos.',
  ].join('\n')

  const html = [
    '<div style="font-family:system-ui,-apple-system,sans-serif;font-size:15px;line-height:1.6;color:#1e1e1e">',
    `<p>${escapar(cuerpo)}</p>`,
    ...(lista.length > 0 ? [`<ul>${lista.map(l => `<li>${escapar(l)}</li>`).join('')}</ul>`] : []),
    enlace
      ? `<p><a href="${escapar(enlace)}" style="color:#11327b">Abrirlo en el portal</a></p>`
      : '<p>Entrá al portal, en Recursos Humanos.</p>',
    '</div>',
  ].join('')

  return { asunto, html, texto }
}
