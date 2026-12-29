import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { alcanceEquipo, alcanceTodos } from './alcance'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { MAX_FILAS_DOBLE } from './pulse/doble-supabase'

/**
 * El saldo de vacaciones sale de tres tablas (períodos, ausencias, solicitudes) y es el número con el
 * que alguien decide si pide días. Si cuenta ausencias de OTRA empresa, miente.
 *
 * ── Un doble que SÍ filtra ──
 * El doble de Supabase del repo ignora los filtros a propósito (para probar el doble cerrojo en
 * memoria). Acá no hay doble cerrojo en memoria —el filtro de empresa vive en la consulta—, así que
 * el doble tiene que aplicarlo de verdad: con uno que no filtra, este test pasaría aunque el saldo
 * contara las ausencias ajenas.
 */

type Fila = Record<string, unknown>
const e = vi.hoisted(() => ({
  tablas: {} as Record<string, Fila[]>,
  consultas: [] as { tabla: string; filtros: string[] }[],
  /** Tabla → mensaje: sus lecturas devuelven ese error y ninguna fila. */
  errores: {} as Record<string, string>,
}))

vi.mock('@/lib/supabase/server', () => {
  class Consulta {
    private filtros: ((f: Fila) => boolean)[] = []
    private nombres: string[] = []
    private orden: string | null = null
    private rango: [number, number] | null = null
    constructor(private readonly tabla: string) {}
    select() { return this }
    eq(c: string, v: unknown) { this.nombres.push(`eq:${c}=${String(v)}`); this.filtros.push(f => f[c] === v); return this }
    neq(c: string, v: unknown) { this.nombres.push(`neq:${c}=${String(v)}`); this.filtros.push(f => f[c] !== v); return this }
    in(c: string, v: unknown[]) { this.nombres.push(`in:${c}=[${v.join('|')}]`); this.filtros.push(f => v.includes(f[c])); return this }
    order(c?: string) { this.orden = c ?? null; return this }
    limit() { return this }
    /**
     * Como PostgREST: devuelve `desde..hasta` (inclusive) y DESPUÉS recorta en `max_rows`. Anota
     * el rango y, si lo hay, el orden — que es lo que distingue «paginada» de «paginada estable».
     */
    range(desde: number, hasta: number) { this.rango = [desde, hasta]; return this }
    private filas() {
      const nombres = [...this.nombres]
      if (this.rango) {
        nombres.push(`range:${this.rango[0]}-${this.rango[1]}`)
        if (this.orden !== null) nombres.push(`order:${this.orden}`)
      }
      e.consultas.push({ tabla: this.tabla, filtros: nombres })
      const todas = (e.tablas[this.tabla] ?? []).filter(f => this.filtros.every(p => p(f)))
      const pagina = this.rango ? todas.slice(this.rango[0], this.rango[1] + 1) : todas
      // EL TOPE, que es el bug que esta tarea cierra. Sin él, una lectura sin paginar devolvería
      // las 1001 filas igual y el test de paginación pasaría en verde sobre el código roto.
      return pagina.slice(0, MAX_FILAS_DOBLE)
    }
    private error() {
      const m = e.errores[this.tabla]
      return m ? { message: m } : null
    }
    maybeSingle() {
      const error = this.error()
      return Promise.resolve({ data: error ? null : (this.filas()[0] ?? null), error })
    }
    then(ok?: (r: unknown) => unknown, ko?: (x: unknown) => unknown) {
      const error = this.error()
      return Promise.resolve({ data: error ? null : this.filas(), error }).then(ok, ko)
    }
  }
  return { getSupabase: () => ({ from: (t: string) => new Consulta(t) }) }
})

const { getSaldo, getSaldosDelPadron } = await import('./saldo-server')

const A = 'empresa-a'
const B = 'empresa-b'
const ANA = 'ana'
const BETO = 'beto'
const HOY = '2026-06-01'

const vacacion = (empresa: string, employee: string, fecha: string, extra: Fila = {}): Fila => ({
  empresa_id: empresa, employee_id: employee, fecha, tipo: 'vacaciones', periodo_id: null, solicitud_id: null, ...extra,
})

beforeEach(() => {
  e.consultas.length = 0
  e.errores = {}
  e.tablas = {
    // Ana es de A desde 2020: tiene períodos derivados de sobra.
    employees: [
      { id: ANA, empresa_id: A, start_date: '2020-01-01', status: 'active' },
      { id: BETO, empresa_id: B, start_date: '2020-01-01', status: 'active' },
    ],
    rrhh_periodos_vacaciones: [],
    rrhh_ausencias: [],
    rrhh_solicitudes: [],
    rrhh_creditos_vacaciones: [],
  }
})

describe('getSaldo: el saldo cuenta solo lo de la empresa del ámbito', () => {
  it('con ausencias de A y de B para la misma persona, el saldo de A ignora las de B', async () => {
    e.tablas.rrhh_ausencias = [
      vacacion(A, ANA, '2025-03-03'), vacacion(A, ANA, '2025-03-04'), vacacion(A, ANA, '2025-03-05'),
      // Las de B: días tomados en OTRA empresa (un traslado deja la historia donde ocurrió).
      vacacion(B, ANA, '2025-08-04'), vacacion(B, ANA, '2025-08-05'),
    ]
    const deA = await getSaldo(ambitoUna(A), alcanceTodos(), ANA, HOY)
    expect(deA!.saldo.tomado).toBe(3)

    // Con el ámbito de B, la misma persona no se encuentra: su ficha es de A. null, NO un saldo en cero.
    expect(await getSaldo(ambitoUna(B), alcanceTodos(), ANA, HOY)).toBeNull()
  })

  it('los períodos cargados de otra empresa tampoco cuentan: se derivan los de la antigüedad', async () => {
    e.tablas.rrhh_periodos_vacaciones = [
      { empresa_id: B, employee_id: ANA, id: 'p-b', numero: 1, desde: '2020-01-01', hasta: '2020-12-31', dias_derecho: 99, dias_iniciales: 0 },
    ]
    const s = await getSaldo(ambitoUna(A), alcanceTodos(), ANA, HOY)
    expect(s!.origen).toBe('derivados')
  })

  it('el motivo de la solicitud sale solo de las solicitudes de la empresa', async () => {
    e.tablas.rrhh_ausencias = [
      vacacion(A, ANA, '2025-03-03', { solicitud_id: 's-a' }),
      vacacion(A, ANA, '2025-03-10', { solicitud_id: 's-b' }),
    ]
    e.tablas.rrhh_solicitudes = [
      { id: 's-a', empresa_id: A, motivo: 'viaje familiar' },
      { id: 's-b', empresa_id: B, motivo: 'MOTIVO-DE-OTRA-EMPRESA' },
    ]
    const s = await getSaldo(ambitoUna(A), alcanceTodos(), ANA, HOY)
    const motivos = JSON.stringify(s!.saldo.movimientos)
    expect(motivos).toContain('viaje familiar')
    expect(motivos).not.toContain('MOTIVO-DE-OTRA-EMPRESA')
  })

  it('las tres lecturas llevan el filtro de empresa en la consulta', async () => {
    e.tablas.rrhh_ausencias = [vacacion(A, ANA, '2025-03-03', { solicitud_id: 's-a' })]
    await getSaldo(ambitoUna(A), alcanceTodos(), ANA, HOY)
    for (const tabla of ['employees', 'rrhh_periodos_vacaciones', 'rrhh_ausencias', 'rrhh_solicitudes']) {
      const consultas = e.consultas.filter(c => c.tabla === tabla)
      expect(consultas.length, tabla).toBeGreaterThan(0)
      for (const c of consultas) expect(c.filtros, tabla).toContain(`eq:empresa_id=${A}`)
    }
  })

  it('en consolidado cuenta las ausencias de las empresas del ámbito, y de ninguna otra', async () => {
    e.tablas.rrhh_ausencias = [
      vacacion(A, ANA, '2025-03-03'), vacacion(B, ANA, '2025-03-04'), vacacion('empresa-c', ANA, '2025-03-05'),
    ]
    const s = await getSaldo(ambitoVarias([A, B]), alcanceTodos(), ANA, HOY)
    expect(s!.saldo.tomado).toBe(2)
  })

  // Un saldo calculado con lo que llegó de una lectura fallida no es un saldo: el de ausencias saldría
  // inflado y la persona pediría días que no tiene.
  it.each([
    ['employees', /ficha/],
    ['rrhh_periodos_vacaciones', /períodos/],
    ['rrhh_ausencias', /ausencias/],
  ])('si falla la lectura de %s, lanza y no devuelve un número', async (tabla, mensaje) => {
    e.errores[tabla] = 'timeout'
    await expect(getSaldo(ambitoUna(A), alcanceTodos(), ANA, HOY)).rejects.toThrow(mensaje)
  })

  it('fuera del alcance no lee nada', async () => {
    expect(await getSaldo(ambitoUna(A), alcanceEquipo([BETO]), ANA, HOY)).toBeNull()
    expect(e.consultas).toEqual([])
  })
})

describe('getSaldosDelPadron: el cron y el botón', () => {
  beforeEach(() => {
    e.tablas.rrhh_ausencias = [
      vacacion(A, ANA, '2025-03-03'), vacacion(A, ANA, '2025-03-04'), vacacion(B, ANA, '2025-08-04'),
      vacacion(B, BETO, '2025-03-03'),
    ]
  })

  it('con ámbito, solo cuenta lo de esa empresa y solo devuelve a su padrón', async () => {
    const saldos = await getSaldosDelPadron(HOY, ambitoUna(A))
    expect([...saldos.keys()]).toEqual([ANA])
    expect(saldos.get(ANA)!.saldo.tomado).toBe(2)
    for (const tabla of ['rrhh_periodos_vacaciones', 'rrhh_ausencias']) {
      for (const c of e.consultas.filter(x => x.tabla === tabla)) expect(c.filtros, tabla).toContain(`eq:empresa_id=${A}`)
    }
  })

  it('el cron pasa el ámbito del grupo: cuenta a las empresas de la lista y a nadie más', async () => {
    const saldos = await getSaldosDelPadron(HOY, ambitoVarias([A, B]))
    expect([...saldos.keys()].sort()).toEqual([ANA, BETO])
    for (const tabla of ['employees', 'rrhh_periodos_vacaciones', 'rrhh_ausencias']) {
      const consultas = e.consultas.filter(x => x.tabla === tabla)
      expect(consultas.length, tabla).toBeGreaterThan(0)
      for (const c of consultas) expect(c.filtros.some(f => f.startsWith('in:empresa_id=')), tabla).toBe(true)
    }
  })

  it('las ausencias de una empresa fuera del ámbito no entran en la cuenta', async () => {
    e.tablas.rrhh_ausencias = [vacacion(A, ANA, '2025-03-03'), vacacion('empresa-inactiva', ANA, '2025-03-04')]
    const saldos = await getSaldosDelPadron(HOY, ambitoVarias([A, B]))
    expect(saldos.get(ANA)!.saldo.tomado).toBe(1)
  })

  it('sin nadie en el padrón no lee las otras tablas', async () => {
    e.tablas.employees = []
    expect((await getSaldosDelPadron(HOY, ambitoVarias([A, B]))).size).toBe(0)
    expect(e.consultas.map(c => c.tabla)).toEqual(['employees'])
  })
})

/**
 * El tope de 1000 filas de PostgREST, que es el bug H17.
 *
 * El disparador no es que el grupo crezca: es el PASO DEL TIEMPO. `rrhh_ausencias` lleva una fila
 * por día tomado, la lectura no tiene filtro de fecha, y con 44 personas tomando ~15 días al año
 * las 1000 filas se cruzan solas. Cuando se cruzan, el saldo sale INFLADO —faltan días que
 * descontar— y `error` viene en `null`: una lista corta se ve igual que una lista completa.
 *
 * El doble de este archivo simula el tope (ver su clase `Consulta`), así que estos tests FALLAN
 * sobre el código sin paginar. Sin el tope simulado probarían nada.
 */
describe('el tope de 1000 filas de PostgREST', () => {
  /** 2001 días distintos: fuerza TRES páginas, que es lo que atrapa un off-by-one de borde. */
  const DIAS = 2001
  const diasSeguidos = (desde: string, cuantos: number) => {
    const fechas: string[] = []
    const d = new Date(`${desde}T00:00:00Z`)
    for (let i = 0; i < cuantos; i++) {
      fechas.push(d.toISOString().slice(0, 10))
      d.setUTCDate(d.getUTCDate() + 1)
    }
    return fechas
  }

  it('con 2001 ausencias las cuenta TODAS, no las primeras 1000', async () => {
    e.tablas.rrhh_ausencias = diasSeguidos('2020-01-02', DIAS).map((f, i) =>
      vacacion(A, ANA, f, { id: `au-${String(i).padStart(5, '0')}` }))

    const saldos = await getSaldosDelPadron(HOY, ambitoUna(A))
    expect(saldos.get(ANA)!.saldo.tomado).toBe(DIAS)
  })

  it('pide las tres páginas, y todas con orden por la llave', async () => {
    // Sin `order` por una columna ÚNICA dos páginas se solapan o se saltan filas, y entonces el
    // conteo sale mal para el otro lado (de más) sin avisar tampoco. Que el conteo dé bien con un
    // doble que no reordena no prueba la estabilidad: eso lo prueba esta afirmación.
    e.tablas.rrhh_ausencias = diasSeguidos('2020-01-02', DIAS).map((f, i) =>
      vacacion(A, ANA, f, { id: `au-${String(i).padStart(5, '0')}` }))

    await getSaldosDelPadron(HOY, ambitoUna(A))
    const paginas = e.consultas.filter(c => c.tabla === 'rrhh_ausencias')
    expect(paginas.map(c => c.filtros.find(f => f.startsWith('range:')))).toEqual([
      'range:0-999', 'range:1000-1999', 'range:2000-2999',
    ])
    for (const p of paginas) expect(p.filtros).toContain('order:id')
  })

  it('el padrón y los períodos también van paginados y ordenados', async () => {
    await getSaldosDelPadron(HOY, ambitoUna(A))
    for (const tabla of ['employees', 'rrhh_periodos_vacaciones']) {
      const paginas = e.consultas.filter(c => c.tabla === tabla)
      expect(paginas.length, tabla).toBeGreaterThan(0)
      for (const p of paginas) {
        expect(p.filtros, tabla).toContain('order:id')
        expect(p.filtros.some(f => f.startsWith('range:')), tabla).toBe(true)
      }
    }
  })

  it('una página EXACTA de 1000 no se da por terminada', async () => {
    // El off-by-one que se come la cola: con 1000 filas justas, `filas.length < PAGINA` es falso y
    // hay que pedir una página más. Quien corte en `<=` pierde todo lo que venga después.
    e.tablas.rrhh_ausencias = diasSeguidos('2020-01-02', 1000).map((f, i) =>
      vacacion(A, ANA, f, { id: `au-${String(i).padStart(5, '0')}` }))

    await getSaldosDelPadron(HOY, ambitoUna(A))
    expect(e.consultas.filter(c => c.tabla === 'rrhh_ausencias')).toHaveLength(2)
  })
})

describe('la pantalla de carga inicial de saldos', () => {
  it('lee «ya cargados» por el cliente con el ámbito de la sesión, no directo', () => {
    // Es un Server Component: no se puede ejercitar sin sesión, así que se fija la forma. Sin el
    // ámbito, un admin de AISA vería «ya cargado» para alguien que solo tiene períodos en MPL.
    const pagina = readFileSync('app/portales/rrhh/vacaciones/carga/page.tsx', 'utf8')
    expect(pagina).toContain('clienteConAmbito(ambito)')
    expect(pagina).toContain("'rrhh_periodos_vacaciones'")
    expect(pagina).not.toContain('getSupabase')
    expect(pagina).toContain('requireRrhhPerms()')
  })
})

describe('los días por compensación en el saldo', () => {
  const credito = (extra: Fila = {}): Fila => ({
    id: 'c1', empresa_id: A, employee_id: ANA, fecha: '2026-05-02', dias: '1.5', motivo: 'inventario', estado: 'aprobada', ...extra,
  })

  it('solo suman los aprobados de su empresa, y las dos lecturas dan el mismo saldo', async () => {
    const antes = (await getSaldo(ambitoUna(A), alcanceTodos(), ANA, HOY))!.saldo.disponible
    e.tablas.rrhh_creditos_vacaciones = [
      credito(),
      credito({ id: 'c2', estado: 'pendiente' }), credito({ id: 'c3', estado: 'rechazada' }),
      credito({ id: 'c4', estado: 'anulada' }), credito({ id: 'c5', empresa_id: B }), credito({ id: 'c6', employee_id: 'otra' }),
    ]
    const uno = (await getSaldo(ambitoUna(A), alcanceTodos(), ANA, HOY))!.saldo
    expect(uno.disponible).toBe(antes + 1.5)
    expect(uno.creditos).toEqual({ otorgado: 1.5, tomado: 0, disponible: 1.5 })
    const padron = (await getSaldosDelPadron(HOY, ambitoUna(A))).get(ANA)!.saldo
    expect(padron.disponible).toBe(uno.disponible)
    expect(padron.creditos).toEqual(uno.creditos)
  })

  it('sinCredito calcula como si ese no existiera', async () => {
    e.tablas.rrhh_creditos_vacaciones = [credito()]
    const s = await getSaldo(ambitoUna(A), alcanceTodos(), ANA, HOY, { sinCredito: 'c1' })
    expect(s!.saldo.creditos.otorgado).toBe(0)
  })

  it('si no se pueden leer, las dos lecturas lanzan en vez de dar un saldo menor', async () => {
    e.errores = { rrhh_creditos_vacaciones: 'caída' }
    await expect(getSaldo(ambitoUna(A), alcanceTodos(), ANA, HOY)).rejects.toThrow('compensación')
    await expect(getSaldosDelPadron(HOY, ambitoUna(A))).rejects.toThrow('compensación')
  })
})
