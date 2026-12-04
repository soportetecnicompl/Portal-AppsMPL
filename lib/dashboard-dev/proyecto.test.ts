import { describe, expect, it } from 'vitest'
import { analyzeProyecto, moduloDePR, parseDefinicion } from '@/lib/dashboard-dev/analysis/proyecto'
import type { RawPR, RawSnapshot } from '@/lib/dashboard-dev/types'

const NOW = Date.parse('2026-12-01T12:00:00Z')
const iso = (d: number) => new Date(NOW - d * 86_400_000).toISOString()

function pr(n: number, title: string, mergedDaysAgo: number | null): RawPR {
  return { number: n, title, url: `u/${n}`, state: mergedDaysAgo === null ? 'open' : 'closed', draft: false, createdAt: iso((mergedDaysAgo ?? 1) + 2), closedAt: null, mergedAt: mergedDaysAgo === null ? null : iso(mergedDaysAgo), author: 'a', headRef: 'x', labels: [] }
}

function snap(p: Partial<RawSnapshot>): RawSnapshot {
  return {
    repo: { fullName: 'o/r', description: null, htmlUrl: '', defaultBranch: 'main', language: null, stars: 0, isPrivate: true, createdAt: iso(100), pushedAt: iso(0), openIssuesCount: 0 },
    tree: [], treeTruncated: false, manifests: [], commits: [], commitsTruncated: false, prs: [], issues: [], milestones: [], branches: [], deployments: [],
    todos: [], docTasks: [], estadoProyectoRaw: null, sourceFiles: [], scanMode: 'tarball', npmLatest: {}, warnings: [], fetchedAt: iso(0), ...p,
  }
}

const DEF = JSON.stringify({
  proyecto: 'Portal',
  etapas: [
    { id: 'a', nombre: 'A', estado: 'hecho', scopes: ['reclamos'] },
    { id: 'b', nombre: 'B', estado: 'pendiente', depende: ['a'], estimacion: { o: 2, m: 4, p: 12 } },
    { id: 'c', nombre: 'C', estado: 'pendiente', depende: ['b'], estimacion: { o: 1, m: 2, p: 3 } },
    { id: 'd', nombre: 'D', estado: 'pendiente', depende: ['a'], estimacion: { o: 1, m: 1, p: 1 } },
  ],
})

describe('moduloDePR', () => {
  it('toma el ámbito, o el tipo si no hay', () => {
    expect(moduloDePR('feat(Reclamos): x')).toBe('reclamos')
    expect(moduloDePR('docs: x')).toBe('docs')
    expect(moduloDePR('algo suelto')).toBe('sin ámbito')
  })
})

describe('parseDefinicion', () => {
  it('JSON roto o sin etapas no revienta: avisa', () => {
    const av: string[] = []
    expect(parseDefinicion('{', av)).toBeNull()
    expect(parseDefinicion('{"x":1}', av)).toBeNull()
    expect(av).toHaveLength(2)
  })
  it('descarta etapas incompletas, repetidas y estimaciones incoherentes', () => {
    const av: string[] = []
    const d = parseDefinicion(JSON.stringify({ etapas: [{ id: 'a', nombre: 'A', estado: 'hecho' }, { id: 'a', nombre: 'A2', estado: 'hecho' }, { id: 'z' }, { id: 'b', nombre: 'B', estado: 'pendiente', estimacion: { o: 5, m: 2, p: 1 } }] }), av)
    expect(d?.etapas.map((e) => e.id)).toEqual(['a', 'b'])
    expect(d?.etapas[1].estimacion).toBeUndefined()
  })
})

describe('analyzeProyecto', () => {
  it('sin archivo de etapas: no hay etapas pero sí tiempo y PRs por módulo', () => {
    const r = analyzeProyecto(snap({ prs: [pr(1, 'feat(x): a', 3), pr(2, 'fix(x): b', null)] }), NOW)
    expect(r.definido).toBe(false)
    expect(r.prsPorModulo).toEqual([expect.objectContaining({ modulo: 'x', total: 2, mergeados: 1, abiertos: 1 })])
  })

  it('PERT: esperado (o+4m+p)/6, ruta crítica por dependencias y holgura', () => {
    const r = analyzeProyecto(snap({ estadoProyectoRaw: DEF, prs: [pr(1, 'feat(reclamos): a', 20)] }), NOW)
    const b = r.etapas.find((e) => e.id === 'b')!
    expect(b.esperado).toBe(5) // (2+16+12)/6
    expect(r.pert?.rutaCritica).toEqual(['b', 'c'])
    expect(r.pert?.diasEsperados).toBe(7)
    expect(r.etapas.find((e) => e.id === 'd')!.holgura).toBe(6)
    expect(r.etapas.find((e) => e.id === 'd')!.critica).toBe(false)
    expect(r.ordenTrabajo[0]).not.toBe('c') // c depende de b
    expect(r.ordenTrabajo.indexOf('b')).toBeLessThan(r.ordenTrabajo.indexOf('c'))
  })

  it('la etapa hecha toma sus fechas de los PRs del ámbito; avance global es el promedio', () => {
    const r = analyzeProyecto(snap({ estadoProyectoRaw: DEF, prs: [pr(1, 'feat(reclamos): a', 20)] }), NOW)
    const a = r.etapas[0]
    expect(a.prsTotal).toBe(1)
    expect(a.fin).toBe(iso(20).slice(0, 10))
    expect(r.avancePct).toBe(25)
  })

  it('una dependencia circular no cuelga el cálculo y avisa', () => {
    const def = JSON.stringify({ etapas: [{ id: 'a', nombre: 'A', estado: 'pendiente', depende: ['b'], estimacion: { o: 1, m: 1, p: 1 } }, { id: 'b', nombre: 'B', estado: 'pendiente', depende: ['a'], estimacion: { o: 1, m: 1, p: 1 } }] })
    const r = analyzeProyecto(snap({ estadoProyectoRaw: def }), NOW)
    expect(r.avisos.some((a) => /circular/.test(a))).toBe(true)
    expect(r.etapas).toHaveLength(2)
  })

  it('producción: commits en main que aún no salieron y PRs recientes', () => {
    const commits = [
      { sha: 'c3333333', date: iso(0), author: 'a', message: 'fix: nuevo' },
      { sha: 'c2222222', date: iso(1), author: 'a', message: 'Merge pull request #2' },
      { sha: 'c1111111', date: iso(2), author: 'a', message: 'feat: ya salió' },
    ]
    const r = analyzeProyecto(
      snap({ commits, prs: [pr(2, 'fix: nuevo', 0.5), pr(1, 'feat: viejo', 3)], deployments: [{ id: 1, environment: 'Production', createdAt: iso(1.5), sha: 'c1111111' }, { id: 2, environment: 'Preview', createdAt: iso(0), sha: 'c3333333' }] }),
      NOW,
    )
    expect(r.produccion?.sha).toBe('c111111')
    expect(r.produccion?.pendientes.map((c) => c.message)).toEqual(['fix: nuevo'])
    expect(r.produccion?.prsRecientes.map((p) => [p.number, p.enProduccion])).toEqual([[2, false], [1, true]])
  })

  it('producción: sha ya fuera del historial leído = no conocido, sin inventar pendientes', () => {
    const r = analyzeProyecto(snap({ commits: [{ sha: 'x', date: iso(0), author: 'a', message: 'm' }], deployments: [{ id: 1, environment: 'Production', createdAt: iso(1), sha: 'zzzzzzzz' }] }), NOW)
    expect(r.produccion?.conocido).toBe(false)
    expect(r.produccion?.pendientes).toEqual([])
  })

  it('horas estimadas: agrupa commits cercanos en sesiones', () => {
    const t = (h: number) => new Date(NOW - h * 3_600_000).toISOString()
    const commits = [10, 9.5, 9, 2, 1.8].map((h, i) => ({ sha: `s${i}`, date: t(h), author: 'a', message: 'm' }))
    const r = analyzeProyecto(snap({ commits }), NOW)
    // sesión 1: 1h + 0.5; sesión 2: 0.2h + 0.5 → 2.2h ≈ 2
    expect(r.tiempo.horasEstimadas).toBe(2)
    expect(r.tiempo.commits).toBe(5)
  })
})
