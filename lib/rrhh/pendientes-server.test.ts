import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/rrhh/solicitudes', () => ({ getSolicitudes: vi.fn() }))
vi.mock('@/lib/rrhh/incapacidades-server', () => ({ getIncapacidadesDe: vi.fn() }))
vi.mock('@/lib/rrhh/contratos-documento-server', () => ({ getContratosPendientesDeFirma: vi.fn() }))
vi.mock('@/lib/rrhh/autoevaluacion-server', () => ({ getMisAutoevaluaciones: vi.fn() }))
vi.mock('@/lib/rrhh/pulse/pulse-server', () => ({ getRondasPendientes: vi.fn() }))
vi.mock('@/lib/rrhh/tramites/tramites-server', () => ({ getMisTramites: vi.fn() }))
// El retiro del flujo anterior: la constante real es `true`; los tests la mueven con este interruptor.
const retiro = vi.hoisted(() => ({ soloLectura: false }))
vi.mock('@/lib/rrhh/desempeno', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/rrhh/desempeno')>()),
  get EVALUACIONES_ANTERIORES_SOLO_LECTURA() { return retiro.soloLectura },
}))
// Los permisos guiados tienen su lectura propia (probada en permisos-guiado/pendientes.test.ts): acá
// se reemplaza solo la lectura, para que las demás tablas sigan contando sus consultas como siempre.
const guiadas = vi.hoisted(() => ({ filas: vi.fn(), jefe: vi.fn() }))
// El módulo real importa el guard (next-auth) para su lectura con sesión, que acá no se usa.
vi.mock('@/lib/rrhh/guard', () => ({}))
vi.mock('@/lib/rrhh/permisos-guiado/pendientes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/rrhh/permisos-guiado/pendientes')>()),
  leerFilasPorConfirmar: (...a: unknown[]) => guiadas.filas(...a),
  leerFilasEtapaJefe: (...a: unknown[]) => guiadas.jefe(...a),
}))
// Las lecturas por resolver (padrón, solicitudes, incapacidades, trámites) van al doble: ignora los
// filtros y los anota, así lo que separa una fila ajena es el filtro en memoria del código.
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./tramites/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})

import { ambitoUna } from '@/lib/empresas/ambito'
import { getSolicitudes } from '@/lib/rrhh/solicitudes'
import { getIncapacidadesDe } from '@/lib/rrhh/incapacidades-server'
import { getContratosPendientesDeFirma } from '@/lib/rrhh/contratos-documento-server'
import { getMisAutoevaluaciones } from '@/lib/rrhh/autoevaluacion-server'
import { getRondasPendientes } from '@/lib/rrhh/pulse/pulse-server'
import { getMisTramites } from '@/lib/rrhh/tramites/tramites-server'
import { alcanceEquipo, alcanceTodos, type Alcance } from './alcance'
import type { ContextoRrhh } from './guard'
import type { Perms } from './permissions'
import { contarPendientesDe, getLoMio, getMisPendientes, getPorResolver } from './pendientes-server'
import { doble } from './tramites/doble-supabase'
import { ANA, BETO, EMP, EMP_AISA, RRHH_ID, T1, T2, fila } from './tramites/fixtures'

const ctx = { ambito: { tipo: 'todas' }, alcance: { tipo: 'todos' } } as never
const EMPLEADO = '3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b'

beforeEach(() => {
  vi.clearAllMocks()
  retiro.soloLectura = false
  guiadas.filas.mockReset().mockResolvedValue([])
  guiadas.jefe.mockReset().mockResolvedValue({ filas: [], mandos: new Map() })
  vi.mocked(getSolicitudes).mockResolvedValue([
    { id: 's1', estado: 'pendiente', tipo: 'vacaciones', desde: '2026-10-20', hasta: '2026-10-22' },
  ] as never)
  vi.mocked(getIncapacidadesDe).mockResolvedValue([
    { id: 'i1', estado: 'reportada', desde: '2026-10-10', hasta: '2026-10-12' },
  ] as never)
  vi.mocked(getContratosPendientesDeFirma).mockResolvedValue([])
  vi.mocked(getMisAutoevaluaciones).mockResolvedValue({
    abiertas: [
      { evaluacionId: 'e1', periodo: '2026-S1', enviada: true },
      { evaluacionId: 'e2', periodo: '2026-S2', enviada: false },
    ],
  } as never)
  vi.mocked(getRondasPendientes).mockResolvedValue([
    { ronda: { id: 'r1', nombre: 'Clima', cierra: '2026-10-20' } },
  ] as never)
})

describe('getMisPendientes', () => {
  it('pendientes-server no consulta las autoevaluaciones con la constante activa', async () => {
    retiro.soloLectura = true
    const r = await getMisPendientes(ctx, EMPLEADO, '2026-10-16')
    expect(getMisAutoevaluaciones).not.toHaveBeenCalled()
    expect(r.map(p => p.clave).sort()).toEqual(['incapacidad:i1', 'pulse:r1', 'solicitud:s1'])
  })

  it('arma los pendientes con las mismas reglas del Inicio', async () => {
    const r = await getMisPendientes(ctx, EMPLEADO, '2026-10-16')
    expect(r).toHaveLength(4)
    expect(r.map(p => p.clave)).toEqual(expect.arrayContaining([
      'solicitud:s1', 'incapacidad:i1', 'autoevaluacion:e2', 'pulse:r1',
    ]))
  })

  it('si el Pulse falla, devuelve el resto y registra el error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(getRondasPendientes).mockRejectedValue(new Error('sin migración'))
    const r = await getMisPendientes(ctx, EMPLEADO, '2026-10-16')
    expect(r.some(p => p.clave.startsWith('pulse:'))).toBe(false)
    expect(r).toHaveLength(3)
    expect(error).toHaveBeenCalledTimes(1)
    error.mockRestore()
  })
})

// ── Por resolver y el contador ──

const AMBITO = ambitoUna(EMP)
const PERMS: Record<string, Pick<Perms, 'role' | 'canApprove' | 'canEdit' | 'canSeeCompensation'>> = {
  admin_rrhh: { role: 'admin_rrhh', canApprove: true, canEdit: true, canSeeCompensation: true },
  jefatura: { role: 'jefatura', canApprove: true, canEdit: false, canSeeCompensation: false },
  auditor: { role: 'auditor', canApprove: false, canEdit: false, canSeeCompensation: false },
}
const ctxDe = (role: keyof typeof PERMS, alcance: Alcance = alcanceTodos()) =>
  ({ email: 'rrhh@mpl.hn', perms: PERMS[role], alcance, ambito: AMBITO } as unknown as ContextoRrhh)

const emp = (id: string, nombre: string, empresa = EMP) =>
  ({ id, first_name: nombre, last_name: 'Pérez', empresa_id: empresa, status: 'active' })
const sol = (id: string, employee_id: string) => ({
  id, employee_id, tipo: 'vacaciones', estado: 'pendiente', desde: '2026-11-02', hasta: '2026-11-06',
  solicitante_email: 'ana@mpl.hn', created_at: '2026-10-01T15:00:00Z',
})
const inc = (id: string, employee_id: string) => ({
  id, employee_id, estado: 'reportada', desde: '2026-11-02', hasta: '2026-11-06', created_at: '2026-10-02T15:00:00Z',
})
const carga = (tabla: string, data: unknown[]) => doble.lecturas.set(tabla, { data, error: null })
const TABLAS = ['rrhh_solicitudes', 'rrhh_incapacidades', 'rrhh_tramites'] as const

describe('getPorResolver y contarPendientesDe', () => {
  let consola: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    doble.reiniciar()
    consola = vi.spyOn(console, 'error').mockImplementation(() => {})
    carga('employees', [emp(ANA, 'Ana')])
    carga('rrhh_solicitudes', [sol('s1', ANA)])
    carga('rrhh_incapacidades', [inc('i1', ANA)])
    carga('rrhh_tramites', [fila({ id: T1 })])
  })
  afterEach(() => consola.mockRestore())

  it('RRHH ve las tres clases, con las columnas acordadas', async () => {
    const r = await getPorResolver(ctxDe('admin_rrhh'), RRHH_ID)
    expect(r.errores).toEqual([])
    expect(r.items.map(i => i.clave)).toEqual(['solicitud:s1', 'incapacidad:i1', `tramite:${T1}`])
    const col = (t: string) => doble.de(t, 'select')[0]!.columnas
    expect(col('rrhh_solicitudes')).toBe('id,employee_id,tipo,estado,desde,hasta,solicitante_email,created_at')
    expect(col('rrhh_incapacidades')).toBe('id,employee_id,estado,desde,hasta,created_at')
    // Ninguna columna sensible del trámite (asunto, descripción, datos, resolución).
    expect(col('rrhh_tramites')).toBe('id,empresa_id,employee_id,tipo,estado,solicitante_email,created_at')
  })

  it('solicitudes e incapacidades por resolver llevan el filtro de empresa en la consulta', async () => {
    await getPorResolver(ctxDe('admin_rrhh'), RRHH_ID)
    for (const t of ['rrhh_solicitudes', 'rrhh_incapacidades', 'rrhh_tramites']) {
      expect(doble.de(t, 'select')[0]!.filtros, t).toContain(`eq:empresa_id=${EMP}`)
    }
  })

  it('con las tres tablas vacías no se pide el padrón', async () => {
    for (const t of TABLAS) carga(t, [])
    expect(await getPorResolver(ctxDe('admin_rrhh'), RRHH_ID)).toEqual({ items: [], errores: [] })
    expect(await contarPendientesDe(ctxDe('admin_rrhh'), null, '2026-10-16')).toBe(0)
    for (const t of TABLAS) expect(doble.de(t, 'select')).toHaveLength(2)
    expect(doble.de('employees', 'select')).toEqual([])
  })

  it('si una tabla falla y las otras vienen vacías, tampoco se pide el padrón', async () => {
    carga('rrhh_solicitudes', [])
    carga('rrhh_incapacidades', [])
    doble.lecturas.set('rrhh_tramites', { data: null, error: { message: 'timeout' } })
    const r = await getPorResolver(ctxDe('admin_rrhh'), RRHH_ID)
    expect(r.items).toEqual([])
    expect(r.errores).toHaveLength(1)
    expect(doble.de('employees', 'select')).toEqual([])
  })

  it('el auditor no lee ninguna tabla por resolver, ni el padrón', async () => {
    const r = await getPorResolver(ctxDe('auditor'), null)
    expect(r).toEqual({ items: [], errores: [] })
    for (const t of [...TABLAS, 'employees']) expect(doble.de(t, 'select')).toEqual([])
  })

  it('la jefatura no lee trámites ni incapacidades', async () => {
    const r = await getPorResolver(ctxDe('jefatura', alcanceEquipo([ANA])), BETO)
    expect(r.items.map(i => i.clave)).toEqual(['solicitud:s1'])
    expect(doble.de('rrhh_solicitudes', 'select')).toHaveLength(1)
    expect(doble.de('rrhh_incapacidades', 'select')).toEqual([])
    expect(doble.de('rrhh_tramites', 'select')).toEqual([])
  })

  it('si una lectura falla, el resto se cuenta y el error se registra (Review Focus 4)', async () => {
    doble.lecturas.set('rrhh_tramites', { data: null, error: { message: 'relation does not exist' } })
    const r = await getPorResolver(ctxDe('admin_rrhh'), RRHH_ID)
    expect(r.items.map(i => i.clave)).toEqual(['solicitud:s1', 'incapacidad:i1'])
    expect(r.errores).toHaveLength(1)
    expect(r.errores[0]).toContain('trámites')
    expect(consola).toHaveBeenCalled()
  })

  it('contarPendientesDe suma Pulse y no lanza si el Pulse falla (Review Focus 4)', async () => {
    expect(await contarPendientesDe(ctxDe('admin_rrhh'), RRHH_ID, '2026-10-16')).toBe(4)
    expect(getRondasPendientes).toHaveBeenCalledWith(AMBITO, RRHH_ID, '2026-10-16')

    vi.mocked(getRondasPendientes).mockRejectedValue(new Error('sin migración'))
    doble.lecturas.set('rrhh_solicitudes', { data: null, error: { message: 'timeout' } })
    expect(await contarPendientesDe(ctxDe('admin_rrhh'), RRHH_ID, '2026-10-16')).toBe(2)
    expect(consola).toHaveBeenCalledTimes(2)
  })

  it('sin colaborador propio no se pide el Pulse', async () => {
    expect(await contarPendientesDe(ctxDe('admin_rrhh'), null, '2026-10-16')).toBe(3)
    expect(getRondasPendientes).not.toHaveBeenCalled()
  })

  it('una fila de otra empresa no cuenta', async () => {
    carga('employees', [emp(ANA, 'Ana'), emp(BETO, 'Beto', EMP_AISA)])
    carga('rrhh_solicitudes', [sol('s1', ANA), sol('s2', BETO)])
    carga('rrhh_incapacidades', [inc('i2', BETO)])
    carga('rrhh_tramites', [fila({ id: T1 }), fila({ id: T2, employee_id: BETO, empresa_id: EMP_AISA })])
    const r = await getPorResolver(ctxDe('admin_rrhh'), RRHH_ID)
    expect(r.items.map(i => i.clave)).toEqual(['solicitud:s1', `tramite:${T1}`])
  })

  it('un trámite de otra empresa no cuenta aunque la persona esté en el padrón visible', async () => {
    // Ana es de MPL y está en el padrón; la fila del trámite dice AISA (el doble ignora el filtro de
    // la consulta): lo que la deja fuera es `alcanzaAEmpresa` en memoria.
    carga('rrhh_solicitudes', [])
    carga('rrhh_incapacidades', [])
    carga('rrhh_tramites', [fila({ id: T1 }), fila({ id: T2, employee_id: ANA, empresa_id: EMP_AISA })])
    const r = await getPorResolver(ctxDe('admin_rrhh'), RRHH_ID)
    expect(r.items.map(i => i.clave)).toEqual([`tramite:${T1}`])
  })

  it('si el padrón no se lee, no cuenta nada y lo registra', async () => {
    doble.lecturas.set('employees', { data: null, error: { message: 'pausado' } })
    const r = await getPorResolver(ctxDe('admin_rrhh'), RRHH_ID)
    expect(r.items).toEqual([])
    expect(r.errores).toHaveLength(1)
    expect(consola).toHaveBeenCalled()
  })
})

describe('getPorResolver con los permisos guiados', () => {
  const G1 = 'a1111111-1111-4111-8111-111111111111'
  const G2 = 'a2222222-2222-4222-8222-222222222222'
  const G3 = 'a3333333-3333-4333-8333-333333333333'
  const guiada = (id: string, extra: Record<string, unknown> = {}) => ({
    id, employee_id: ANA, tipo: 'vacaciones', estado: 'pendiente_rrhh', flujo: 2, desde: '2026-11-02',
    hasta: '2026-11-04', solicitante_email: 'ana@mpl.hn', jefe_aprobo_email: 'jefa@mpl.hn',
    sueldo_confirmado: null, created_at: '2026-10-03T15:00:00Z', ...extra,
  })
  const diligencia = (id: string, extra: Record<string, unknown> = {}) => guiada(id, {
    tipo: 'diligencia_personal', estado: 'aprobada', desde: '2026-10-21', hasta: '2026-10-21',
    created_at: '2026-10-04T15:00:00Z', ...extra,
  })

  let consola: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    doble.reiniciar()
    consola = vi.spyOn(console, 'error').mockImplementation(() => {})
    carga('employees', [emp(ANA, 'Ana'), emp(BETO, 'Beto', EMP_AISA)])
    carga('rrhh_solicitudes', [sol('s1', ANA)])
    carga('rrhh_incapacidades', [inc('i1', ANA)])
    carga('rrhh_tramites', [fila({ id: T1 })])
  })
  afterEach(() => consola.mockRestore())

  it('admin_rrhh cuenta la etapa de RRHH y el sueldo por confirmar, y la campana también', async () => {
    guiadas.filas.mockResolvedValue([guiada(G1), diligencia(G2), guiada(G3, { employee_id: BETO })])
    const r = await getPorResolver(ctxDe('admin_rrhh'), RRHH_ID)
    expect(r.errores).toEqual([])
    // La de Beto es de otra empresa: no está en el padrón del ámbito.
    expect(r.items.map(i => i.clave)).toEqual([
      'solicitud:s1', 'incapacidad:i1', `solicitud:${G1}`, `solicitud:${G2}`, `tramite:${T1}`,
    ])
    expect(r.items.find(i => i.clave === `solicitud:${G1}`)).toEqual({
      clave: `solicitud:${G1}`, clase: 'solicitud', etiqueta: 'Solicitud por aprobar en RRHH', persona: 'Ana Pérez',
      detalle: 'Vacaciones · 2026-11-02 al 2026-11-04', href: '/portales/rrhh/vacaciones', creada: '2026-10-03T15:00:00Z',
    })
    expect(r.items.find(i => i.clave === `solicitud:${G2}`)).toMatchObject({
      etiqueta: 'Sueldo por confirmar', detalle: 'Diligencia personal · 2026-10-21',
    })
    expect(guiadas.filas).toHaveBeenCalledWith(AMBITO, alcanceTodos())
    expect(await contarPendientesDe(ctxDe('admin_rrhh'), null, '2026-10-16')).toBe(5)
  })

  it('con solo permisos guiados también se pide el padrón', async () => {
    for (const t of TABLAS) carga(t, [])
    guiadas.filas.mockResolvedValue([diligencia(G2)])
    const r = await getPorResolver(ctxDe('admin_rrhh'), RRHH_ID)
    expect(r.items.map(i => i.clave)).toEqual([`solicitud:${G2}`])
  })

  it('la jefatura, el auditor y un admin sin canApprove no leen los permisos guiados', async () => {
    guiadas.filas.mockResolvedValue([guiada(G1)])
    const jefa = await getPorResolver(ctxDe('jefatura', alcanceEquipo([ANA])), BETO)
    expect(jefa.items.map(i => i.clave)).toEqual(['solicitud:s1'])
    expect(await getPorResolver(ctxDe('auditor'), null)).toEqual({ items: [], errores: [] })
    const sinAprobar = {
      ...ctxDe('admin_rrhh'), perms: { ...PERMS.admin_rrhh, canApprove: false },
    } as unknown as ContextoRrhh
    expect((await getPorResolver(sinAprobar, RRHH_ID)).items.map(i => i.clave)).toEqual(['incapacidad:i1', `tramite:${T1}`])
    expect(guiadas.filas).not.toHaveBeenCalled()
  })

  it('si los permisos guiados no se leen, el resto cuenta y el error se registra', async () => {
    guiadas.filas.mockRejectedValue(new Error('No se pudieron leer las confirmaciones pendientes.'))
    const r = await getPorResolver(ctxDe('admin_rrhh'), RRHH_ID)
    expect(r.items.map(i => i.clave)).toEqual(['solicitud:s1', 'incapacidad:i1', `tramite:${T1}`])
    expect(r.errores).toHaveLength(1)
    expect(r.errores[0]).toContain('permisos guiados')
    expect(consola).toHaveBeenCalled()
  })

  it('la vía de siempre solo lee solicitudes de flujo 1 (NOTA M1)', async () => {
    await getPorResolver(ctxDe('admin_rrhh'), RRHH_ID)
    expect(doble.de('rrhh_solicitudes', 'select')[0]!.filtros).toEqual(
      expect.arrayContaining(['eq:estado=pendiente', 'eq:flujo=1']),
    )
  })

  it('la jefatura cuenta la guiada en la etapa del jefe solo si le toca por la cadena', async () => {
    const jefa = ctxDe('jefatura', alcanceEquipo([ANA]))
    const pendiente = guiada(G1, { estado: 'pendiente', jefe_aprobo_email: null })
    guiadas.jefe.mockResolvedValue({
      filas: [pendiente], mandos: new Map([[ANA, { jefeVigente: true, enCadenaDeMando: true }]]),
    })
    const r = await getPorResolver(jefa, BETO)
    expect(r.items.map(i => i.clave)).toEqual(['solicitud:s1', `solicitud:${G1}`])
    expect(r.items[1]).toMatchObject({ etiqueta: 'Solicitud por resolver', persona: 'Ana Pérez' })
    expect(guiadas.jefe).toHaveBeenCalledWith(jefa)

    guiadas.jefe.mockResolvedValue({
      filas: [pendiente], mandos: new Map([[ANA, { jefeVigente: true, enCadenaDeMando: false }]]),
    })
    expect((await getPorResolver(jefa, BETO)).items.map(i => i.clave)).toEqual(['solicitud:s1'])
  })

  it('sin canApprove no se lee la etapa del jefe, y si falla el resto cuenta', async () => {
    // analista_rrhh: canEdit sí (lee incapacidades, así que no sale antes), canApprove no.
    const analista = {
      ...ctxDe('admin_rrhh'), perms: { role: 'analista_rrhh', canApprove: false, canEdit: true, canSeeCompensation: true },
    } as unknown as ContextoRrhh
    const r0 = await getPorResolver(analista, RRHH_ID)
    expect(r0.items.map(i => i.clave)).toEqual(['incapacidad:i1', `tramite:${T1}`])
    expect(guiadas.jefe).not.toHaveBeenCalled()

    guiadas.jefe.mockRejectedValue(new Error('No se pudieron leer las solicitudes por aprobar como jefe.'))
    const r = await getPorResolver(ctxDe('jefatura', alcanceEquipo([ANA])), BETO)
    expect(r.items.map(i => i.clave)).toEqual(['solicitud:s1'])
    expect(r.errores).toHaveLength(1)
  })

  it('una cadena sin comprobar no apaga la etapa del jefe: cuentan las demás y se registra', async () => {
    const jefa = ctxDe('jefatura', alcanceEquipo([ANA, BETO]))
    carga('employees', [emp(ANA, 'Ana'), emp(BETO, 'Beto')])
    guiadas.jefe.mockResolvedValue({
      filas: [guiada(G1, { estado: 'pendiente', jefe_aprobo_email: null }),
        guiada(G2, { estado: 'pendiente', jefe_aprobo_email: null, employee_id: BETO })],
      mandos: new Map([[ANA, { jefeVigente: true, enCadenaDeMando: true }]]),
      incompleto: true,
    })
    const r = await getPorResolver(jefa, null)
    expect(r.items.map(i => i.clave)).toEqual(['solicitud:s1', `solicitud:${G1}`])
    expect(r.errores).toHaveLength(1)
    expect(r.errores[0]).toContain('cadena de mando')
  })
})

describe('getLoMio', () => {
  it('junta lo propio de las tres clases, con el colaborador que recibe', async () => {
    vi.mocked(getSolicitudes).mockResolvedValue([sol('s1', ANA)] as never)
    vi.mocked(getIncapacidadesDe).mockResolvedValue([inc('i1', ANA)] as never)
    vi.mocked(getMisTramites).mockResolvedValue([fila({ id: T1 })])
    const c = ctxDe('admin_rrhh')
    const r = await getLoMio(c, ANA)
    expect(r.map(i => i.clave)).toEqual([`tramite:${T1}`, 'incapacidad:i1', 'solicitud:s1'])
    expect(getSolicitudes).toHaveBeenCalledWith(c.ambito, c.alcance, { employeeId: ANA })
    expect(getIncapacidadesDe).toHaveBeenCalledWith(c.ambito, c.alcance, ANA)
    expect(getMisTramites).toHaveBeenCalledWith(AMBITO, ANA)
  })
})
