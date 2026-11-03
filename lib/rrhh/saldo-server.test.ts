import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { alcanceEquipo, alcanceTodos } from './alcance'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'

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
    constructor(private readonly tabla: string) {}
    select() { return this }
    eq(c: string, v: unknown) { this.nombres.push(`eq:${c}=${String(v)}`); this.filtros.push(f => f[c] === v); return this }
    neq(c: string, v: unknown) { this.nombres.push(`neq:${c}=${String(v)}`); this.filtros.push(f => f[c] !== v); return this }
    in(c: string, v: unknown[]) { this.nombres.push(`in:${c}=[${v.join('|')}]`); this.filtros.push(f => v.includes(f[c])); return this }
    order() { return this }
    limit() { return this }
    private filas() {
      e.consultas.push({ tabla: this.tabla, filtros: this.nombres })
      return (e.tablas[this.tabla] ?? []).filter(f => this.filtros.every(p => p(f)))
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
