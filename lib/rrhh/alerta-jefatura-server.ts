import 'server-only'
import { randomUUID } from 'node:crypto'
import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { agruparAlertas, claveDeAlerta, textosDeAlerta, type PersonaAlerta } from './alerta-jefatura'
import { ambitoDeLaCorrida, confirmar, getClavesEnviadas, liberar, reservarClave, urlDelPortal } from './avisos-server'
import { armarCorreo, hrefDe } from './notificaciones'
import { configDeCorreo, entregarNotificacion, getCandidatosRrhh } from './notificaciones-server'
import { antiguedad } from './organigrama'
import { leerPaginado } from './paginar'
import { getUmbralAlertaJefatura } from './politicas'
import { registrarFallo } from './registro-avisos'
import { getSaldosDelPadron } from './saldo-server'

/** Solo conteos: esto vuelve al cron, y ahí no van nombres ni correos. */
export interface ResultadoAlertaJefatura {
  /** El umbral vigente, o null si la política está apagada. */
  umbral: number | null
  /** Filas de la campana creadas. */
  avisos: number
  /** Personas incluidas en algún aviso. */
  personas: number
  /** Llegan al umbral y no hay ni jefatura con acceso ni administración de RRHH a quien decirle. */
  sinDestinatario: number
  fallidos: number
}

/**
 * Avisa a cada jefatura quiénes de su equipo acumulan muchos días. Corre en el cron diario con
 * `ambito: null` (todas las empresas activas). Reserva antes de avisar, como el resto de los avisos;
 * si a nadie le quedó la fila de la campana, libera para reintentar mañana.
 */
export async function correrAlertaJefatura(hoy: string, ambito: Ambito | null): Promise<ResultadoAlertaJefatura> {
  const r: ResultadoAlertaJefatura = { umbral: null, avisos: 0, personas: 0, sinDestinatario: 0, fallidos: 0 }
  const umbral = await getUmbralAlertaJefatura()
  if (umbral === null) return r
  r.umbral = umbral

  const delaCorrida = await ambitoDeLaCorrida(ambito)
  const db = clienteConAmbito(delaCorrida)
  type Emp = {
    id: string; first_name: string; last_name: string; email: string | null
    empresa_id: string | null; jefe_id: string | null; start_date: string | null
  }
  const [padron, saldos, candidatos, yaAvisadas] = await Promise.all([
    leerPaginado<Emp>(
      () => db.tabla('employees', 'id,first_name,last_name,email,empresa_id,jefe_id,start_date').eq('status', 'active'),
      'id',
      'No se pudo leer el padrón',
    ),
    getSaldosDelPadron(hoy, delaCorrida),
    getCandidatosRrhh(),
    getClavesEnviadas(db),
  ])

  // Una jefatura inactiva no está en el padrón activo: su gente cae a Recursos Humanos.
  const correoDe = new Map(padron.map(e => [e.id, e.email ?? '']))
  const personas: PersonaAlerta[] = padron.flatMap(e => {
    const saldo = saldos.get(e.id)
    if (!saldo || !e.empresa_id) return []
    return [{
      employeeId: e.id,
      nombre: `${e.first_name} ${e.last_name}`.trim(),
      empresaId: e.empresa_id,
      jefeEmail: (e.jefe_id && correoDe.get(e.jefe_id)) || '',
      disponible: saldo.saldo.disponible,
      anios: antiguedad(e.start_date, hoy)?.anios ?? 0,
    }]
  })

  const { grupos, sinDestinatario } = agruparAlertas(personas, umbral, candidatos, yaAvisadas)
  r.sinDestinatario = sinDestinatario
  const config = configDeCorreo()

  for (const g of grupos) {
    const reservadas: PersonaAlerta[] = []
    for (const p of g.personas) {
      const reserva = await reservarClave(db, claveDeAlerta(p, umbral), p.employeeId, g.empresaId, g.destinatarios[0]!)
      if (reserva === 'reservada') reservadas.push(p)
      else if (reserva === 'fallo') r.fallidos++
    }
    if (reservadas.length === 0) continue

    const correo = armarCorreo({ ...textosDeAlerta(reservadas, umbral), href: hrefDe('alerta_vacaciones') }, urlDelPortal())
    const referenciaId = randomUUID()
    let entregados = 0
    for (const destinatario of g.destinatarios) {
      try {
        const salida = await entregarNotificacion({
          db, empresaId: g.empresaId, destinatario, tipo: 'alerta_vacaciones', referenciaId, correo, config,
          registrar: () => registrarFallo('notificacion'),
        })
        if (salida === 'sin-fila') r.fallidos++
        else entregados++
      } catch {
        registrarFallo('notificacion')
        r.fallidos++
      }
    }
    for (const p of reservadas) {
      if (entregados > 0) await confirmar(db, claveDeAlerta(p, umbral))
      else await liberar(db, claveDeAlerta(p, umbral))
    }
    r.avisos += entregados
    if (entregados > 0) r.personas += reservadas.length
  }
  return r
}
