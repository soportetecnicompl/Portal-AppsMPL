import 'server-only'
import type { Ambito } from '@/lib/empresas/ambito'
import type { Alcance } from '@/lib/rrhh/alcance'
import { fechaCorta } from '@/lib/formato'
import { getMisAutoevaluaciones } from '@/lib/rrhh/autoevaluacion-server'
import { getContratosPendientesDeFirma } from '@/lib/rrhh/contratos-documento-server'
import { getIncapacidadesDe } from '@/lib/rrhh/incapacidades-server'
import { getRondasPendientes } from '@/lib/rrhh/pulse/pulse-server'
import { getSolicitudes } from '@/lib/rrhh/solicitudes'
import { pendientesDe, type Pendiente } from '@/lib/rrhh/tablero'

/**
 * Lo que espera a la persona: solicitudes e incapacidades sin respuesta, contratos por firmar,
 * autoevaluaciones sin enviar y encuestas Pulse abiertas. Lo comparten el Inicio y la página
 * Pendientes para que las dos cuenten lo mismo.
 */
export async function getMisPendientes(
  ctx: { ambito: Ambito; alcance: Alcance },
  employeeId: string,
  hoy: string,
): Promise<Pendiente[]> {
  const { ambito, alcance } = ctx
  const [solicitudes, incapacidades, contratos, autoevaluaciones, pulse] = await Promise.all([
    getSolicitudes(alcance, { employeeId }),
    getIncapacidadesDe(alcance, employeeId),
    // Sólo el id y la fecha: basta saber que hay algo pendiente, no leer el contrato.
    getContratosPendientesDeFirma(alcance, employeeId),
    getMisAutoevaluaciones(employeeId),
    // Las encuestas Pulse abiertas para su grupo que todavía no respondió.
    getRondasPendientes(ambito, employeeId, hoy).catch((e: unknown) => {
      // Es un aviso opcional: que falle (p. ej. la migración del Pulse sin correr) no tumba la pantalla.
      console.error('Pulse: no se pudieron leer las encuestas pendientes:', e instanceof Error ? e.message : 'error desconocido')
      return [] as Awaited<ReturnType<typeof getRondasPendientes>>
    }),
  ])

  return pendientesDe({
    solicitudes,
    incapacidades,
    contratos,
    // Sólo las que todavía no envió: una ya enviada no espera nada de la persona.
    autoevaluaciones: autoevaluaciones.abiertas
      .filter(a => !a.enviada)
      .map(a => ({ evaluacionId: a.evaluacionId, periodo: a.periodo })),
    pulse: pulse.map(p => ({
      rondaId: p.ronda.id,
      nombre: p.ronda.nombre,
      cierra: p.ronda.cierra ? fechaCorta(`${p.ronda.cierra}T12:00:00Z`) : null,
    })),
  })
}
