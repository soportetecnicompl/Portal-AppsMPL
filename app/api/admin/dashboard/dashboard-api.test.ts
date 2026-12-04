import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Las APIs del dashboard de desarrollo gastan el GITHUB_TOKEN y el crédito del LLM del portal, y
 * `proxy.ts` no cubre `/api`. Estas pruebas fijan que sin sesión de super admin no hacen NADA.
 */
const auth = vi.fn()
const getPortalUserByEmail = vi.fn()
const analizarRepo = vi.fn()

vi.mock('@/auth', () => ({ auth: () => auth() }))
vi.mock('@/lib/portal-admin/queries', () => ({ getPortalUserByEmail: (e: string) => getPortalUserByEmail(e) }))
vi.mock('@/lib/dashboard-dev/servicio', () => ({
  analizarRepo: (...a: unknown[]) => analizarRepo(...a),
  repoPorDefecto: () => 'o/r',
}))

import { POST as analyze } from './analyze/route'
import { POST as report } from './report/route'

const req = (body: unknown) =>
  new Request('http://localhost/api/admin/dashboard/x', { method: 'POST', body: JSON.stringify(body) })

beforeEach(() => {
  vi.clearAllMocks()
  delete process.env.AI_API_KEY
})

describe.each([
  ['analyze', analyze],
  ['report', report],
])('/api/admin/dashboard/%s', (_n, handler) => {
  it('sin sesión: 401 y no consulta nada', async () => {
    auth.mockResolvedValue(null)
    const res = await handler(req({}))
    expect(res.status).toBe(401)
    expect(getPortalUserByEmail).not.toHaveBeenCalled()
    expect(analizarRepo).not.toHaveBeenCalled()
  })

  it('con sesión pero sin ser super admin: 403', async () => {
    auth.mockResolvedValue({ user: { email: 'a@mpl.hn' } })
    getPortalUserByEmail.mockResolvedValue({ is_super_admin: false })
    expect((await handler(req({}))).status).toBe(403)
    expect(analizarRepo).not.toHaveBeenCalled()
  })

  it('si no se puede consultar quién es, no deja pasar', async () => {
    auth.mockResolvedValue({ user: { email: 'a@mpl.hn' } })
    getPortalUserByEmail.mockRejectedValue(new Error('base caída'))
    expect((await handler(req({}))).status).toBe(403)
  })
})

describe('con super admin', () => {
  beforeEach(() => {
    auth.mockResolvedValue({ user: { email: 'admin@mpl.hn' } })
    getPortalUserByEmail.mockResolvedValue({ is_super_admin: true })
  })

  it('analyze usa el repositorio por defecto si el formulario viene vacío', async () => {
    analizarRepo.mockResolvedValue({ analysis: { ok: true }, cached: false })
    const res = await analyze(req({}))
    expect(res.status).toBe(200)
    expect(analizarRepo).toHaveBeenCalledWith('o/r', false)
  })

  it('report sin AI_API_KEY devuelve el reporte local con aviso', async () => {
    const analysis = {
      repo: { fullName: 'o/r' },
      kpis: { commitsPerWeekAvg: 1, deploysPerWeekAvg: 1, cycleTimeHoursAvg: 2, authors: [], fixFeatRatio: null, projection: { remaining: 0, weeksToFinish: 0, netPerWeek: 0, closedPerWeek: 0, openedPerWeek: 0, etaDate: null, confidence: 'alta', workUnit: 'PRs' } },
      health: { light: 'healthy', reasons: [] },
      progress: { globalPct: 50, modulesSkeleton: 0, modulesCompleted: 1, modulesInProgress: 0 },
      modules: [],
      debt: { alerts: [], outdated: [], criticalTodos: 0 },
      roadmap: { totals: { now: 0, next: 0, backlog: 0 } },
    }
    const res = await report(req({ analysis }))
    const data = (await res.json()) as { report: { generatedBy: string; riesgos: unknown[]; pasos: unknown[] }; warning: string }
    expect(data.report.generatedBy).toBe('heuristic')
    expect(data.report.riesgos).toHaveLength(3)
    expect(data.report.pasos).toHaveLength(5)
    expect(data.warning).toMatch(/AI_API_KEY/)
  })

  it('report rechaza un cuerpo sin análisis', async () => {
    expect((await report(req({}))).status).toBe(400)
  })
})
