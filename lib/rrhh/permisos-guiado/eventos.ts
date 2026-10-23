import type { EventoCalendario } from '@/lib/google/calendario'
import type { EstadoSolicitud } from '../estados-solicitud'
import type { TipoGuiado } from './etapas'

/**
 * Qué se escribe en Google Calendar por cada permiso guiado (spec §8). Módulo PURO: la cola que lo
 * lleva a Google vive en `eventos-server.ts`.
 *
 * Dos destinos:
 *  - el calendario PERSONAL del colaborador, con el motivo en la descripción;
 *  - el calendario COMPARTIDO de la empresa ("Ausencias MPL"), con solo la persona y el tipo. Nunca
 *    lleva descripción (ni motivo): lo ve toda la empresa. En "Salgo por trabajo" el destino va en el
 *    título, porque es lo que el equipo necesita saber.
 *
 * Vacaciones y Home Office son de día completo (`hasta` inclusivo: el fin exclusivo que pide Google lo
 * calcula `lib/google/calendario.ts`); diligencia y salida son de un solo día, con hora.
 */

export interface SolicitudParaEventos {
  tipo: TipoGuiado
  estado: EstadoSolicitud
  /** Nombre visible de la persona: "Ana Pérez". */
  colaborador: string
  desde: string
  hasta: string
  horaDesde?: string | null
  horaHasta?: string | null
  motivo?: string | null
  destino?: string | null
}

const ETIQUETA: Record<Exclude<TipoGuiado, 'salida_trabajo'>, string> = {
  vacaciones: 'Vacaciones',
  home_office: 'Home Office',
  diligencia_personal: 'Diligencia personal',
}

/** Solo una solicitud aprobada del todo (o la salida, que nace registrada) llega a Google. */
const LISTAS: readonly EstadoSolicitud[] = ['aprobada', 'registrada']

export function eventosDe(
  s: SolicitudParaEventos,
): { personal: EventoCalendario; compartido: EventoCalendario } | null {
  if (!LISTAS.includes(s.estado)) return null

  const tipo = s.tipo === 'salida_trabajo' ? `Fuera: ${(s.destino ?? '').trim()}` : ETIQUETA[s.tipo]
  const cuando: Pick<EventoCalendario, 'diaCompleto' | 'conHora'> =
    s.tipo === 'vacaciones' || s.tipo === 'home_office'
      ? { diaCompleto: { desde: s.desde, hasta: s.hasta } }
      : { conHora: { dia: s.desde, horaDesde: s.horaDesde ?? '', horaHasta: s.horaHasta ?? '' } }
  const motivo = (s.motivo ?? '').trim()

  return {
    personal: { titulo: tipo, ...(motivo ? { descripcion: motivo } : {}), ...cuando },
    compartido: { titulo: `${s.colaborador.trim()}, ${tipo}`, ...cuando },
  }
}

/**
 * El id que se le da a Google para el evento de una fila de `rrhh_eventos_calendario`: el uuid de la
 * fila sin guiones y en minúsculas (hexadecimal, que es base32hex válido). Determinista: un reintento
 * de la misma fila pide el mismo id y Google responde 409 en vez de duplicar el evento.
 */
export function idClienteDe(filaId: string): string {
  return filaId.replace(/-/g, '').toLowerCase()
}
