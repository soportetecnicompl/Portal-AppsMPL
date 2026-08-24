import 'server-only'
import { cabecerasWebhook } from './webhook-auth'

export interface PolizaDependiente {
  nombre: string
  certificado: string
  id: string
  parentesco: string
  estatus: string
  /** true cuando este dependiente fue el que coincidió con la búsqueda */
  coincide?: boolean
}

/**
 * Reclamo que ya existe en Salesforce, tal como lo devuelve el flujo
 * `consultar-polizas` en el array `reclamos` de cada póliza.
 */
export interface ReclamoSalesforce {
  numero: string
  estado: string
  diagnostico: string
  monto: number
  total_reclamado: number
  valor_reclamado: number
  importe_pago: number
  deducible: number
  coaseguro: number
  fecha: string
  asegurado: string
}

function aNumero(v: unknown): number {
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : 0
}

function aTexto(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

/**
 * Normaliza el array `reclamos` del flujo. Todo campo se trata como opcional
 * a propósito: el flujo vive fuera del portal y puede cambiar sin avisar, y un
 * campo ausente no debe romper la pantalla de creación.
 */
export function normalizarReclamosSF(valor: unknown): ReclamoSalesforce[] {
  if (!Array.isArray(valor)) return []
  return valor
    .filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null)
    .map(r => ({
      numero:          aTexto(r.numero),
      estado:          aTexto(r.estado) || 'Sin estado',
      diagnostico:     aTexto(r.diagnostico),
      monto:           aNumero(r.monto),
      total_reclamado: aNumero(r.total_reclamado),
      valor_reclamado: aNumero(r.valor_reclamado),
      importe_pago:    aNumero(r.importe_pago),
      deducible:       aNumero(r.deducible),
      coaseguro:       aNumero(r.coaseguro),
      fecha:           aTexto(r.fecha),
      asegurado:       aTexto(r.asegurado),
    }))
}

export interface Poliza {
  detalle_id: string
  /** true cuando el titular del detalle (p. ej. el empleado de una colectiva) coincidió con la búsqueda */
  coincide_titular?: boolean
  numero_poliza: string
  poliza_maestra?: string
  certificado?: string
  cliente_principal?: string
  nombre_titular?: string
  identidad?: string
  aseguradora?: string
  ramo?: string
  estado?: string
  permite_reclamo?: boolean
  vigencia_desde?: string
  vencimiento?: string
  suma_asegurada?: string | number
  deducible?: string | number
  dependientes?: PolizaDependiente[]
  reclamos?: ReclamoSalesforce[]
}

type Resultado = { ok: true; polizas: Poliza[] } | { ok: false; error: string }

/**
 * Busca pólizas por identidad (de titular o dependiente), número de póliza o
 * nombre con similares. La detección del tipo de término vive en el flujo
 * consultar-polizas de n8n; aquí solo se exige un mínimo razonable.
 */
export async function buscarPolizas(termino: string): Promise<Resultado> {
  const url = process.env.CONSULTAR_POLIZAS_URL
  if (!url) return { ok: false, error: 'Configuración faltante: CONSULTAR_POLIZAS_URL' }
  const auth = cabecerasWebhook()
  if (!auth.ok) return auth
  const t = termino.trim()
  if (t.length < 3) {
    return { ok: false, error: 'Escribe al menos 3 caracteres: una identidad, un número de póliza o un nombre' }
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 30_000)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth.headers },
      body: JSON.stringify({ termino: t }),
      signal: controller.signal,
      cache: 'no-store',
    })
    if (!res.ok) return { ok: false, error: `El servicio de pólizas respondió ${res.status}` }

    const data: unknown = await res.json()
    if (!Array.isArray(data)) {
      const msg = (data as { message?: string })?.message
      return { ok: false, error: msg || 'Respuesta inesperada del servicio de pólizas' }
    }
    if (data.length === 0) return { ok: true, polizas: [] }
    const primero = data[0] as { mensaje?: string }
    if (primero && typeof primero.mensaje === 'string') {
      return { ok: false, error: primero.mensaje }
    }
    const polizas = (data as Record<string, unknown>[]).map(p => ({
      ...(p as unknown as Poliza),
      reclamos: normalizarReclamosSF(p.reclamos),
    }))
    return { ok: true, polizas }
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      return { ok: false, error: 'La búsqueda tardó demasiado. Intenta de nuevo.' }
    }
    return { ok: false, error: 'No se pudo conectar con el servicio de pólizas' }
  } finally {
    clearTimeout(timeout)
  }
}
