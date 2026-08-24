import type { Reclamo, EstadoReclamo } from './types'

export type Orden = 'reciente' | 'antiguo' | 'monto'
export type CampoFecha = 'reclamo' | 'gasto'

/** Valor del filtro de agente para "los que no tienen agente asignado". */
export const SIN_ASIGNAR = '__sin_asignar__'

export interface CriteriosFiltro {
  tipo: string | 'todos'
  estado: EstadoReclamo | 'todos'
  agente: string | 'todos'
  texto: string
  campoFecha: CampoFecha
  desde: string
  hasta: string
  orden: Orden
}

export const CRITERIOS_VACIOS: CriteriosFiltro = {
  tipo: 'todos',
  estado: 'todos',
  agente: 'todos',
  texto: '',
  campoFecha: 'reclamo',
  desde: '',
  hasta: '',
  orden: 'reciente',
}

/**
 * Agente efectivo del reclamo: el asignado, y si no hay, quien lo creó.
 * Es lo que muestra la columna Agente y lo que usa su filtro.
 */
export function agenteDe(r: Pick<Reclamo, 'agente_email' | 'creado_por_email'>): string | null {
  return r.agente_email || r.creado_por_email || null
}

/** Monto del reclamo. Vive en datos_tipo, que es jsonb y puede traer texto. */
export function montoDe(r: Reclamo): number {
  const v = (r.datos_tipo as { total?: unknown }).total
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : 0
}

/** Fecha por la que se filtra, en 'YYYY-MM-DD', o null si no aplica. */
function fechaDe(r: Reclamo, campo: CampoFecha): string | null {
  if (campo === 'gasto') return r.fecha_gasto
  return r.created_at.slice(0, 10)
}

export function filtrarReclamos(reclamos: Reclamo[], c: CriteriosFiltro): Reclamo[] {
  const texto = c.texto.trim().toLowerCase()

  const filtrados = reclamos.filter(r => {
    if (c.tipo !== 'todos' && r.tipo_id !== c.tipo) return false
    if (c.estado !== 'todos' && r.estado !== c.estado) return false

    if (c.agente !== 'todos') {
      const agente = agenteDe(r)
      if (c.agente === SIN_ASIGNAR) {
        if (agente) return false
      } else if (agente !== c.agente) return false
    }

    if (texto) {
      const campos = [r.numero, r.asegurado_nombre, r.asegurado_identidad, r.poliza_numero, r.afectado_nombre]
      if (!campos.some(v => (v ?? '').toLowerCase().includes(texto))) return false
    }

    if (c.desde || c.hasta) {
      const f = fechaDe(r, c.campoFecha)
      // Sin fecha no se puede afirmar que esté en el rango: se excluye
      if (!f) return false
      if (c.desde && f < c.desde) return false
      if (c.hasta && f > c.hasta) return false
    }

    return true
  })

  // Copia antes de ordenar: sort muta, y el arreglo viene de props
  return [...filtrados].sort((a, b) => {
    if (c.orden === 'monto') return montoDe(b) - montoDe(a)
    if (c.orden === 'antiguo') return a.created_at.localeCompare(b.created_at)
    return b.created_at.localeCompare(a.created_at)
  })
}

/**
 * Tope de reclamos que trae el tablero. El filtrado ocurre en el navegador
 * porque el volumen es bajo y así la respuesta es instantánea; el límite existe
 * para que el día que el volumen crezca haya un aviso visible en lugar de una
 * página que se arrastra.
 */
export const LIMITE_RECLAMOS = 500
