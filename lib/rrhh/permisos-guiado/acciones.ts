/**
 * Qué botones ve cada actor en una solicitud guiada (`flujo = 2`). Módulo PURO.
 *
 * La bandeja y el historial no deciden nada por su cuenta: el servidor arma esta proyección con las
 * MISMAS reglas que validan las acciones (`puedeResolverEtapa`, `puedeCancelar`,
 * `puedeConfirmarSueldo`, `sueldoEditable`) y el cliente solo pinta lo que llega. Lo que no se sabe
 * sin IO (si hay jefe vigente, si el actor está en la cadena de mando) entra como `mando`, leído en
 * el servidor con `leerMando`. Las acciones siguen validando: esto solo evita ofrecer un botón que
 * después falla.
 */

import { puedeAccionar, type EstadoSolicitud } from '../estados-solicitud'
import type { RrhhRole } from '../permissions'
import {
  esTipoGuiado, puedeCancelar, puedeConfirmarSueldo, puedeResolverEtapa, sueldoEditable,
} from './etapas'

export type AccionGuiada = 'aprobar_jefe' | 'aprobar_rrhh' | 'rechazar' | 'cancelar' | 'confirmar_sueldo'

export interface AccionesSolicitud {
  acciones: AccionGuiada[]
  /**
   * Qué control de sueldo acompaña a "Aprobar": `proponer` (la jefatura, en la etapa del jefe),
   * `confirmar` (RRHH, en la etapa de RRHH de Home Office) o ninguno.
   */
  sueldoAlAprobar: 'proponer' | 'confirmar' | null
}

/** Lo mínimo de la fila para decidir. */
export interface FilaParaAcciones {
  tipo: string
  estado: EstadoSolicitud
  flujo?: number
  desde: string
  solicitante_email: string
  jefe_aprobo_email?: string | null
}

export function accionesGuiadas(e: {
  fila: FilaParaAcciones
  actor: { email: string; role: RrhhRole; canApprove: boolean }
  /**
   * La cadena de mando del solicitante vista por el actor. `null` si no se pudo comprobar: la etapa
   * del jefe no se ofrece (falla cerrado). La etapa de RRHH no la necesita.
   */
  mando: { jefeVigente: boolean; enCadenaDeMando: boolean } | null
  /** Hoy en Honduras (`fechaEnHonduras()`), para la salida registrada que ya pasó. */
  hoy: string
}): AccionesSolicitud {
  const { fila, actor, mando, hoy } = e
  if (fila.flujo !== 2 || !esTipoGuiado(fila.tipo)) return { acciones: [], sueldoAlAprobar: null }

  const acciones: AccionGuiada[] = []
  let sueldoAlAprobar: AccionesSolicitud['sueldoAlAprobar'] = null
  const jefeAproboEmail = fila.jefe_aprobo_email ?? null

  // En la etapa de RRHH no cuentan el jefe vigente ni la cadena (como en pendientes.ts).
  const datosMando = fila.estado === 'pendiente_rrhh' ? { jefeVigente: true, enCadenaDeMando: false } : mando
  if (datosMando) {
    const etapa = puedeResolverEtapa({
      tipo: fila.tipo, flujo: 2, estado: fila.estado, actor,
      solicitanteEmail: fila.solicitante_email,
      jefeVigente: datosMando.jefeVigente, enCadenaDeMando: datosMando.enCadenaDeMando, jefeAproboEmail,
    })
    if (etapa.ok && etapa.etapa === 'jefe') {
      acciones.push('aprobar_jefe', 'rechazar')
      if (sueldoEditable({ tipo: fila.tipo, estado: fila.estado, role: actor.role, fase: 'proponer' })) {
        sueldoAlAprobar = 'proponer'
      }
    } else if (etapa.ok) {
      acciones.push('aprobar_rrhh', 'rechazar')
      // Vacaciones no lleva sueldo: su lista de estados en `sueldoEditable` está vacía.
      if (sueldoEditable({ tipo: fila.tipo, estado: fila.estado, role: actor.role, fase: 'confirmar' })) {
        sueldoAlAprobar = 'confirmar'
      }
    }
  }

  if (puedeConfirmarSueldo({
    tipo: fila.tipo, estado: fila.estado, actor, solicitanteEmail: fila.solicitante_email, jefeAproboEmail,
  }).ok) {
    acciones.push('confirmar_sueldo')
  }

  // Fechas YYYY-MM-DD: el orden de texto es el de calendario. La misma regla que `cancelarGuiada`.
  const salidaPasada = fila.estado === 'registrada' && fila.desde < hoy
  if (!salidaPasada && puedeCancelar({
    estado: fila.estado, tipo: fila.tipo, flujo: 2, actor, solicitanteEmail: fila.solicitante_email, jefeAproboEmail,
  })) {
    acciones.push('cancelar')
  }

  return { acciones, sueldoAlAprobar }
}

/**
 * Por qué vía se cancela esta solicitud, si este actor puede: `2` (`cancelarGuiada`, con
 * `puedeCancelar`), `1` (la de siempre, con `puedeAccionar`) o `null`. La misma regla que cada acción.
 */
export function viaDeCancelar(e: {
  fila: FilaParaAcciones
  actor: { email: string; role: RrhhRole; canApprove: boolean; canEdit: boolean }
  hoy: string
}): 1 | 2 | null {
  const { fila, actor, hoy } = e
  if (fila.flujo === 2) {
    return accionesGuiadas({ fila, actor, mando: null, hoy }).acciones.includes('cancelar') ? 2 : null
  }
  return fila.flujo === 1 && puedeAccionar(fila, 'cancelada', actor).ok ? 1 : null
}
