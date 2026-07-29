import 'server-only'
import { IDENTIDAD_REGEX } from './schemas'

export interface PolizaDependiente {
  nombre: string
  certificado: string
  id: string
  parentesco: string
  estatus: string
}

export interface Poliza {
  detalle_id: string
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
}

type Resultado = { ok: true; polizas: Poliza[] } | { ok: false; error: string }

export async function buscarPolizas(identidad: string): Promise<Resultado> {
  const url = process.env.CONSULTAR_POLIZAS_URL
  if (!url) return { ok: false, error: 'Configuración faltante: CONSULTAR_POLIZAS_URL' }
  if (!IDENTIDAD_REGEX.test(identidad)) {
    return { ok: false, error: 'La identidad debe tener el formato 0000-0000-00000' }
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 30_000)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identidad }),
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
    return { ok: true, polizas: data as Poliza[] }
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      return { ok: false, error: 'La búsqueda tardó demasiado. Intenta de nuevo.' }
    }
    return { ok: false, error: 'No se pudo conectar con el servicio de pólizas' }
  } finally {
    clearTimeout(timeout)
  }
}
