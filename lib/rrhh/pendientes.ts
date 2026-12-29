// Qué le toca resolver a cada persona, y qué pidió ella misma.
//
// Módulo PURO: sin Supabase ni reloj. El servidor le pasa las filas ya leídas; acá solo se decide
// qué cuenta, llamando a las MISMAS funciones que validan en el servidor (`puedeAccionar`,
// `transicionIncapacidadValida`, `puedeResolver`), para que la lista no prometa nada que la acción
// después niegue.
//
// Lo sensible no entra: ni motivo, ni diagnóstico, ni asunto, ni resolución. Las filas se leen por
// columnas sueltas y los tipos de salida no tienen dónde ponerlos.

import { alcanzaA, type Alcance } from './alcance'
import { RUTA_CREDITOS, puedeResolverEste, textoDias } from './creditos'
import { ESTADO_SOLICITUD_META, metaTipoAusencia, puedeAccionar, type EstadoSolicitud } from './estados-solicitud'
import { transicionIncapacidadValida, type EstadoIncapacidad } from './incapacidades'
import type { ClaseNotificable } from './notificaciones'
import type { Perms } from './permissions'
import { puedeResolver } from './tramites/estados'
import { ESTADO_TRAMITE_META, TIPO_TRAMITE_META, type FilaTramite } from './tramites/tipos'
import { fechaEnHonduras } from '../fechas'

export interface PendienteDeResolver {
  clave: string
  clase: ClaseNotificable
  etiqueta: string
  persona: string
  detalle: string
  href: string
  creada: string
}

export interface ItemPropio {
  clave: string
  etiqueta: string
  estado: string
  detalle: string
  href: string
  creada: string
}

interface FilaSolicitud {
  id: string
  employee_id: string
  tipo: string
  estado: string
  desde: string
  hasta: string
  solicitante_email: string
  created_at: string
}

interface FilaIncapacidad {
  id: string
  employee_id: string
  estado: string
  desde: string
  hasta: string
  created_at: string
}

interface Filas {
  solicitudes: readonly FilaSolicitud[]
  incapacidades: readonly FilaIncapacidad[]
  tramites: readonly FilaTramite[]
}

/** Lo único que hace falta de un trámite para decidir si le toca a alguien: sin texto libre. */
type FilaTramitePorResolver = Pick<
  FilaTramite, 'id' | 'empresa_id' | 'employee_id' | 'tipo' | 'estado' | 'solicitante_email' | 'created_at'
>

export interface FilaCreditoPorResolver {
  id: string
  employee_id: string
  estado: string
  fecha: string
  dias: number | string
  created_at: string
}

export function pendientesPorResolver(
  e: Omit<Filas, 'tramites'> & {
    tramites: readonly FilaTramitePorResolver[]
    /** Los días por compensación pendientes. */
    creditos?: readonly FilaCreditoPorResolver[]
    actor: {
      email: string
      employeeId: string | null
      perms: Pick<Perms, 'role' | 'canApprove' | 'canEdit' | 'canSeeCompensation'>
    }
    alcance: Alcance
    nombres: ReadonlyMap<string, { nombre: string; empresaId: string }>
  },
): PendienteDeResolver[] {
  const { actor, alcance, nombres } = e
  const visible = (employeeId: string) => nombres.has(employeeId) && alcanzaA(alcance, employeeId)
  const persona = (employeeId: string) => nombres.get(employeeId)?.nombre ?? ''
  const salida: PendienteDeResolver[] = []

  for (const s of e.solicitudes) {
    if (s.estado !== 'pendiente' || !visible(s.employee_id)) continue
    const decision = puedeAccionar(
      { estado: s.estado as EstadoSolicitud, solicitante_email: s.solicitante_email },
      'aprobada',
      { email: actor.email, canApprove: actor.perms.canApprove, canEdit: actor.perms.canEdit },
    )
    if (!decision.ok) continue
    salida.push({
      clave: `solicitud:${s.id}`,
      clase: 'solicitud',
      etiqueta: 'Solicitud por resolver',
      persona: persona(s.employee_id),
      detalle: `${metaTipoAusencia(s.tipo).label} · ${s.desde} al ${s.hasta}`,
      href: '/portales/rrhh/vacaciones',
      creada: s.created_at,
    })
  }

  // Confirmar una incapacidad exige canEdit y que la máquina de estados permita reportada → registrada.
  if (actor.perms.canEdit) {
    for (const i of e.incapacidades) {
      if (!visible(i.employee_id)) continue
      if (!transicionIncapacidadValida(i.estado as EstadoIncapacidad, 'registrada')) continue
      salida.push({
        clave: `incapacidad:${i.id}`,
        clase: 'incapacidad',
        etiqueta: 'Incapacidad por confirmar',
        persona: persona(i.employee_id),
        detalle: `${i.desde} al ${i.hasta}`,
        href: '/portales/rrhh/incapacidades',
        creada: i.created_at,
      })
    }
  }

  for (const t of e.tramites) {
    if (t.estado !== 'pendiente' || !visible(t.employee_id)) continue
    const actorTramite = {
      email: actor.email,
      employeeId: actor.employeeId,
      role: actor.perms.role,
      canSeeCompensation: actor.perms.canSeeCompensation,
    }
    // Rechazar no pide el permiso de compensación; aprobar sí. Le toca si puede cualquiera de las dos.
    const puede = puedeResolver(t, 'aprobada', actorTramite).ok || puedeResolver(t, 'rechazada', actorTramite).ok
    if (!puede) continue
    salida.push({
      clave: `tramite:${t.id}`,
      clase: 'tramite',
      etiqueta: `${TIPO_TRAMITE_META[t.tipo].label} por resolver`,
      persona: persona(t.employee_id),
      detalle: `Pedido el ${fechaEnHonduras(new Date(t.created_at))}`,
      href: '/portales/rrhh/tramites',
      creada: t.created_at,
    })
  }

  for (const c of e.creditos ?? []) {
    if (c.estado !== 'pendiente' || !visible(c.employee_id)) continue
    if (!puedeResolverEste(actor.perms.role, actor.employeeId, c.employee_id)) continue
    salida.push({
      clave: `credito:${c.id}`,
      clase: 'credito',
      etiqueta: 'Días por compensación por aprobar',
      persona: persona(c.employee_id),
      detalle: `${textoDias(Number(c.dias))} · ${c.fecha}`,
      href: RUTA_CREDITOS,
      creada: c.created_at,
    })
  }

  return salida.sort((a, b) => a.creada.localeCompare(b.creada))
}

/** Lo propio con su estado, lo más nuevo primero, `tope` por clase. Sin motivo, resolución ni asunto. */
export function loMio(e: Filas, tope: number): ItemPropio[] {
  const nuevosPrimero = <T extends { created_at: string }>(filas: readonly T[]) =>
    [...filas].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, tope)

  const solicitudes: ItemPropio[] = nuevosPrimero(e.solicitudes).map(s => ({
    clave: `solicitud:${s.id}`,
    etiqueta: metaTipoAusencia(s.tipo).label,
    estado: ESTADO_SOLICITUD_META[s.estado as EstadoSolicitud]?.label ?? s.estado,
    detalle: `${s.desde} al ${s.hasta}`,
    href: '/portales/rrhh/mis-vacaciones',
    creada: s.created_at,
  }))
  const incapacidades: ItemPropio[] = nuevosPrimero(e.incapacidades).map(i => ({
    clave: `incapacidad:${i.id}`,
    etiqueta: 'Incapacidad',
    estado: i.estado,
    detalle: `${i.desde} al ${i.hasta}`,
    href: '/portales/rrhh/incapacidades',
    creada: i.created_at,
  }))
  const tramites: ItemPropio[] = nuevosPrimero(e.tramites).map(t => ({
    clave: `tramite:${t.id}`,
    etiqueta: TIPO_TRAMITE_META[t.tipo]?.label ?? t.tipo,
    estado: ESTADO_TRAMITE_META[t.estado]?.label ?? t.estado,
    detalle: `Pedido el ${fechaEnHonduras(new Date(t.created_at))}`,
    href: '/portales/rrhh/mis-tramites',
    creada: t.created_at,
  }))

  return [...solicitudes, ...incapacidades, ...tramites].sort((a, b) => b.creada.localeCompare(a.creada))
}
