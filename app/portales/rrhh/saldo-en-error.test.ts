import { beforeEach, describe, expect, it, vi } from 'vitest'
import { alcanceTodos } from '@/lib/rrhh/alcance'
import { ambitoUna } from '@/lib/empresas/ambito'
import { buildPerms } from '@/lib/rrhh/permissions'

/**
 * Las tres páginas que muestran el saldo, con la lectura del saldo en error.
 *
 * `getSaldo` LANZA cuando falla una de sus lecturas (un saldo calculado sin las ausencias saldría
 * inflado). Pero eso no puede tumbar la página: el error se acota al bloque del saldo. Cada prueba
 * hace que `getSaldo` rechace y afirma que la página RESUELVE y que el componente que pinta el saldo
 * recibe el estado de error —nunca un número—, con el resto de la página armado.
 *
 * Las páginas son Server Components: se las llama como función y se mira el árbol de elementos que
 * devuelven, sin montarlos. Los componentes se reemplazan por funciones con nombre para poder
 * encontrarlos por tipo.
 */

const ANA = '11111111-1111-4111-8111-111111111111'

const m = vi.hoisted(() => ({
  /** Con valor, `getSaldo` rechaza con este mensaje; sin él, devuelve un saldo de 7 días. */
  saldoFalla: null as string | null,
  colaboradores: [] as { id: string; departamento_id: string | null }[],
}))

vi.mock('@/lib/rrhh/guard', () => ({
  requireRrhhPerms: async () => ({
    email: 'ana@mpl.hn', perms: buildPerms('colaborador'), alcance: alcanceTodos(),
    ambito: ambitoUna('emp-mpl'), empresas: [], puedeVerConsolidado: false,
  }),
  miColaboradorId: async () => ANA,
}))
vi.mock('@/lib/rrhh/saldo-server', () => ({
  getSaldo: async () => {
    if (m.saldoFalla) throw new Error(m.saldoFalla)
    return { saldo: { disponible: 7, detalle: [], movimientos: [] }, origen: 'derivados', start_date: '2020-01-01' }
  },
}))
vi.mock('@/lib/rrhh/queries', () => ({
  getColaborador: async () => ({ first_name: 'Ana', last_name: 'Pérez', start_date: '2020-01-01' }),
  getColaboradores: async () => m.colaboradores,
}))
vi.mock('@/lib/rrhh/pendientes-server', () => ({ getMisPendientes: async () => [] }))
vi.mock('@/lib/rrhh/solicitudes', () => ({
  getFeriados: async () => ({ fechas: new Set<string>(), aniosConMoviles: new Set([2026, 2027]) }),
  getAusenciasDelDepartamento: async () => [],
  getAusenciasDelRango: async () => [],
  getAusencias: async () => [],
  getSolicitudes: async () => [],
}))
vi.mock('@/lib/rrhh/comentarios-server', () => ({ getComentariosDeSolicitudes: async () => new Map() }))
vi.mock('@/lib/rrhh/politicas', () => ({ getPoliticaAnticipacion: async () => ({ dias: null, unidad: 'dias_habiles' }) }))
vi.mock('@/lib/rrhh/permisos-guiado/acciones-server', () => ({
  accionesDeSolicitudes: async () => ({ porId: {}, incompleto: false }),
}))
vi.mock('@/lib/rrhh/permisos-guiado/pendientes', () => ({ getConfirmacionesPendientes: async () => [] }))
vi.mock('@/components/migaja', () => ({ Migaja: function Migaja() { return null } }))
vi.mock('@/components/rrhh/tablero-view', () => ({ TableroView: function TableroView() { return null } }))
vi.mock('@/components/rrhh/mis-vacaciones-view', () => ({ MisVacacionesView: function MisVacacionesView() { return null } }))
vi.mock('@/components/rrhh/solicitudes-view', () => ({ SolicitudesView: function SolicitudesView() { return null } }))
vi.mock('@/components/rrhh/permisos/por-confirmar', () => ({ PorConfirmar: function PorConfirmar() { return null } }))

const { default: InicioPage } = await import('./inicio/page')
const { default: MisVacacionesPage } = await import('./mis-vacaciones/page')
const { default: VacacionesPage } = await import('./vacaciones/page')
const { TableroView } = await import('@/components/rrhh/tablero-view')
const { MisVacacionesView } = await import('@/components/rrhh/mis-vacaciones-view')
const { SolicitudesView } = await import('@/components/rrhh/solicitudes-view')

type Elemento = { type?: unknown; props?: Record<string, unknown> }

/** El primer elemento de ese tipo en el árbol que devolvió la página, o null. */
function buscar(nodo: unknown, tipo: unknown): Elemento | null {
  if (!nodo || typeof nodo !== 'object') return null
  if (Array.isArray(nodo)) {
    for (const h of nodo) {
      const r = buscar(h, tipo)
      if (r) return r
    }
    return null
  }
  const el = nodo as Elemento
  if (el.type === tipo) return el
  return buscar(el.props?.children, tipo)
}

beforeEach(() => {
  m.saldoFalla = null
  m.colaboradores = [{ id: ANA, departamento_id: null }]
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('inicio: el tablero', () => {
  it('con la lectura del saldo en error, la página se arma y la tarjeta del saldo queda en error', async () => {
    m.saldoFalla = 'SECRETO-DE-LA-BASE'
    const pagina = await InicioPage()
    const tablero = buscar(pagina, TableroView)
    expect(tablero, 'el tablero no se armó').not.toBeNull()
    expect(tablero!.props!.saldo).toBeNull()
    expect(tablero!.props!.vencimiento).toBeNull()
    // El resto del tablero sigue vivo.
    expect(tablero!.props!.pendientes).toEqual([])
    expect(tablero!.props!.semanas).toBeDefined()
  })

  it('con el saldo bien, lo muestra', async () => {
    const tablero = buscar(await InicioPage(), TableroView)
    expect((tablero!.props!.saldo as { disponible: number }).disponible).toBe(7)
  })
})

describe('mis-vacaciones: el autoservicio', () => {
  it('con la lectura del saldo en error, la página se arma y el bloque del saldo queda en error', async () => {
    m.saldoFalla = 'SECRETO-DE-LA-BASE'
    const pagina = await MisVacacionesPage({ searchParams: Promise.resolve({}) })
    const vista = buscar(pagina, MisVacacionesView)
    expect(vista, 'la vista no se armó').not.toBeNull()
    expect(vista!.props!.saldo).toBeNull()
    expect(vista!.props!.vencimiento).toBeNull()
    expect(vista!.props!.solicitudes).toEqual([])
  })

  it('con el saldo bien, se lo pasa a la vista', async () => {
    const vista = buscar(await MisVacacionesPage({ searchParams: Promise.resolve({}) }), MisVacacionesView)
    expect(vista!.props!.saldo).not.toBeNull()
  })
})

describe('vacaciones: la bandeja', () => {
  it('con la lectura del saldo en error, la bandeja se arma y lo dice en vez de dar un número', async () => {
    m.saldoFalla = 'SECRETO-DE-LA-BASE'
    const pagina = await VacacionesPage({ searchParams: Promise.resolve({}) })
    const vista = buscar(pagina, SolicitudesView)
    expect(vista, 'la bandeja no se armó').not.toBeNull()
    expect(vista!.props!.saldoPropio).toBeNull()
    expect(vista!.props!.saldoPropioFallo).toBe(true)
    expect(vista!.props!.solicitudes).toEqual([])
  })

  it('con el saldo bien, da el número y no marca fallo', async () => {
    const vista = buscar(await VacacionesPage({ searchParams: Promise.resolve({}) }), SolicitudesView)
    expect(vista!.props!.saldoPropio).toBe(7)
    expect(vista!.props!.saldoPropioFallo).toBe(false)
  })

  it('con más de una persona en la lista no hay saldo propio, y tampoco fallo', async () => {
    m.saldoFalla = 'SECRETO-DE-LA-BASE'
    m.colaboradores = [{ id: ANA, departamento_id: null }, { id: 'otra', departamento_id: null }]
    const vista = buscar(await VacacionesPage({ searchParams: Promise.resolve({}) }), SolicitudesView)
    expect(vista!.props!.saldoPropio).toBeNull()
    expect(vista!.props!.saldoPropioFallo).toBe(false)
  })
})

describe('el error del saldo no filtra el mensaje de la base', () => {
  it('se registra en el servidor y no viaja a la vista', async () => {
    m.saldoFalla = 'SECRETO-DE-LA-BASE'
    const pagina = await InicioPage()
    expect(JSON.stringify(buscar(pagina, TableroView)!.props)).not.toContain('SECRETO')
  })
})
