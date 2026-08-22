import 'server-only'

// Aviso saliente para tickets que no pueden esperar a que alguien mire el
// portal. Sigue el patrón de los webhooks de reclamos: POST con Header Auth y
// best-effort (un fallo aquí nunca debe tumbar la mutación).
//
// Es OPT-IN: si `IT_MANAGER_WEBHOOK_URL` no está configurada, no hace nada. El
// workflow de n8n que lo consuma se construye aparte.

export interface EventoTicket {
  evento: 'ticket_creado' | 'ticket_escalado'
  numero: number
  titulo: string
  prioridad: string
  tipo: string
  sede: string
  reportado_por: string
  url: string
}

const PRIORIDADES_URGENTES = new Set(['critica', 'alta'])

/** Un escalado siempre avisa; una creación, solo si es crítica o alta. */
export function debeNotificar(prioridad: string, evento: EventoTicket['evento']): boolean {
  if (evento === 'ticket_escalado') return true
  return PRIORIDADES_URGENTES.has(prioridad)
}

export async function notificarTicket(evento: EventoTicket): Promise<void> {
  const url = process.env.IT_MANAGER_WEBHOOK_URL
  if (!url) return

  const token = process.env.IT_MANAGER_WEBHOOK_TOKEN
  try {
    await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: token } : {}),
      },
      body: JSON.stringify(evento),
      cache: 'no-store',
    })
  } catch (e) {
    console.error('[it-manager] no se pudo notificar el ticket', e)
  }
}
