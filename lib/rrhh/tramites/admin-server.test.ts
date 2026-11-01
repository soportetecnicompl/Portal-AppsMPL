import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ambitoUna } from '@/lib/empresas/ambito'
import { doble, supabaseFalso } from './doble-supabase'
import { MENSAJE_PROPIO, MENSAJE_SUELDO, type ActorTramite } from './estados'
import { ANA, BETO, EMP, EMP_AISA, fila, RRHH_ID, T1, T2 } from './fixtures'

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./doble-supabase')
  return { getSupabase: () => supabaseFalso }
})

const s = await import('./admin-server')
const AMBITO = ambitoUna(EMP)
const RRHH: ActorTramite = { email: 'rrhh@mpl.hn', employeeId: RRHH_ID, role: 'analista_rrhh', canSeeCompensation: true }

beforeEach(() => doble.reiniciar())

describe('getBandeja', () => {
  it('trae solicitante y antigüedad del pendiente, descarta otra empresa y no lleva el texto resuelto', async () => {
    doble.lecturas.set('rrhh_tramites', {
      data: [
        fila({ created_at: '2026-10-10T15:00:00Z' }),
        fila({ id: T2, employee_id: BETO, tipo: 'constancia_con_sueldo', estado: 'aprobada', datos: { texto: 'gana HNL 25,000.00', plantilla_id: 'p-1' } }),
        fila({ id: 'otra', empresa_id: EMP_AISA }),
      ],
      error: null,
    })
    doble.lecturas.set('employees', {
      data: [{ id: ANA, first_name: 'Ana', last_name: 'Pérez', empresa_id: EMP }, { id: BETO, first_name: 'Beto', last_name: 'Ruiz', empresa_id: EMP }],
      error: null,
    })
    const { tramites, truncada } = await s.getBandeja(AMBITO, RRHH, '2026-10-15')
    expect(truncada).toBe(false)
    expect(tramites.map(t => t.id)).toEqual([T1, T2])
    expect(tramites[0]).toMatchObject({ solicitante: 'Ana Pérez', diasPendiente: 5, noAprobar: null, noRechazar: null })
    expect(tramites[1]!.diasPendiente).toBeNull()
    expect(JSON.stringify(tramites)).not.toContain('25,000.00')
    for (const t of tramites) {
      expect(t).not.toHaveProperty('datos')
      expect(t).not.toHaveProperty('plantilla_id')
      expect(t).not.toHaveProperty('empresa_id')
    }
    for (const sel of doble.de('rrhh_tramites', 'select')) expect(sel.filtros).toContain(`eq:empresa_id=${EMP}`)
    expect(doble.de('employees', 'select')[0]!.filtros).toContain(`eq:empresa_id=${EMP}`)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('la antigüedad se cuenta en la fecha de Honduras que llega, no en UTC', async () => {
    // 03:00 UTC del 15 son las 9 p. m. del 14 en Honduras: lleva un día.
    doble.lecturas.set('rrhh_tramites', { data: [fila({ created_at: '2026-10-15T03:00:00Z' })], error: null })
    const { tramites } = await s.getBandeja(AMBITO, RRHH, '2026-10-15')
    expect(tramites[0]!.diasPendiente).toBe(1)
  })

  it('sin nombre en el padrón (o de otra empresa) muestra el correo con que se pidió', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    doble.lecturas.set('employees', { data: [{ id: ANA, first_name: 'Ana', last_name: 'Pérez', empresa_id: EMP_AISA }], error: null })
    const { tramites } = await s.getBandeja(AMBITO, RRHH, '2026-10-15')
    expect(tramites[0]!.solicitante).toBe('ana@mpl.hn')
  })

  it('el trámite propio de quien mira dice por qué no lo puede resolver', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ employee_id: RRHH_ID, solicitante_email: 'rrhh@mpl.hn' })], error: null })
    const { tramites } = await s.getBandeja(AMBITO, RRHH, '2026-10-15')
    expect(tramites[0]).toMatchObject({ noAprobar: MENSAJE_PROPIO, noRechazar: MENSAJE_PROPIO })
  })

  it.each(['constancia_sin_sueldo', 'constancia_con_sueldo', 'permiso_especial'] as const)('%s se puede aprobar y rechazar', async tipo => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo })], error: null })
    const { tramites } = await s.getBandeja(AMBITO, RRHH, '2026-10-15')
    expect(tramites[0]).toMatchObject({ noAprobar: null, noRechazar: null })
  })

  it('sin compensación, la constancia con sueldo dice el motivo real y se puede rechazar', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'constancia_con_sueldo' })], error: null })
    const { tramites } = await s.getBandeja(AMBITO, { ...RRHH, canSeeCompensation: false }, '2026-10-15')
    expect(tramites[0]).toMatchObject({ noAprobar: MENSAJE_SUELDO, noRechazar: null })
  })

  describe('la constancia emitida se puede descargar desde la bandeja', () => {
    const DOC = '00000000-0000-4000-8000-0000000000d1'
    const aprobada = (tipo: 'constancia_sin_sueldo' | 'constancia_con_sueldo', extra = {}) =>
      fila({ tipo, estado: 'aprobada', documento_id: DOC, ...extra })

    it('sin sueldo: sí, para quien resuelve', async () => {
      doble.lecturas.set('rrhh_tramites', { data: [aprobada('constancia_sin_sueldo')], error: null })
      const { tramites } = await s.getBandeja(AMBITO, { ...RRHH, canSeeCompensation: false }, '2026-10-15')
      expect(tramites[0]!.descargaConstancia).toBe(true)
    })

    it('con sueldo: solo con compensación (la misma regla que la acción de descarga)', async () => {
      doble.lecturas.set('rrhh_tramites', { data: [aprobada('constancia_con_sueldo')], error: null })
      expect((await s.getBandeja(AMBITO, RRHH, '2026-10-15')).tramites[0]!.descargaConstancia).toBe(true)
      const sin = await s.getBandeja(AMBITO, { ...RRHH, canSeeCompensation: false }, '2026-10-15')
      expect(sin.tramites[0]!.descargaConstancia).toBe(false)
    })

    it('sin documento, pendiente o de otro tipo: no', async () => {
      doble.lecturas.set('rrhh_tramites', {
        data: [
          aprobada('constancia_sin_sueldo', { documento_id: null }),
          fila({ id: T2, tipo: 'constancia_sin_sueldo', estado: 'pendiente' }),
          fila({ id: '00000000-0000-4000-8000-0000000000f3', tipo: 'libre', estado: 'aprobada', documento_id: DOC }),
        ],
        error: null,
      })
      const { tramites } = await s.getBandeja(AMBITO, RRHH, '2026-10-15')
      expect(tramites.map(t => t.descargaConstancia)).toEqual([false, false, false])
    })
  })

  it('avisa cuando la bandeja quedó truncada', async () => {
    doble.lecturas.set('rrhh_tramites', { data: Array.from({ length: s.LIMITE_BANDEJA + 1 }, () => fila()), error: null })
    const r = await s.getBandeja(AMBITO, RRHH, '2026-10-15')
    expect(r.truncada).toBe(true)
    expect(r.tramites).toHaveLength(s.LIMITE_BANDEJA)
  })

  it('un pendiente viejo no lo empujan fuera los resueltos recientes', async () => {
    doble.colas.set('rrhh_tramites', [
      { data: [fila({ created_at: '2026-01-05T15:00:00Z' })], error: null },
      { data: Array.from({ length: s.LIMITE_BANDEJA }, (_, i) => fila({ id: `r-${i}`, estado: 'rechazada', resolucion: 'no' })), error: null },
    ])
    const r = await s.getBandeja(AMBITO, RRHH, '2026-10-15')
    expect(r.tramites[0]!.id).toBe(T1)
    expect(r.tramites).toHaveLength(s.LIMITE_BANDEJA)
    expect(r.truncada).toBe(true)
  })

  it('los pendientes se leen del más viejo al más nuevo: si sobran, se cae el más reciente, no el más atrasado', async () => {
    const proto = Object.getPrototypeOf(supabaseFalso.from('rrhh_tramites')) as { order: (...a: unknown[]) => unknown }
    const espia = vi.spyOn(proto, 'order')
    let llamadas: unknown[][]
    try {
      await s.getBandeja(AMBITO, RRHH, '2026-10-15')
      llamadas = [...espia.mock.calls]
    } finally {
      espia.mockRestore()
    }
    expect(llamadas).toEqual([['created_at', { ascending: true }], ['created_at', { ascending: false }]])
  })

  it('el orden final: pendientes del más viejo al más nuevo, después los resueltos más nuevos', async () => {
    doble.colas.set('rrhh_tramites', [
      { data: [fila({ id: 'p-viejo', created_at: '2026-10-01T15:00:00Z' }), fila({ id: 'p-nuevo', created_at: '2026-10-12T15:00:00Z' })], error: null },
      { data: [fila({ id: 'r-1', estado: 'rechazada', resolucion: 'no' })], error: null },
    ])
    const { tramites } = await s.getBandeja(AMBITO, RRHH, '2026-10-15')
    expect(tramites.map(t => t.id)).toEqual(['p-viejo', 'p-nuevo', 'r-1'])
  })

  it('un trámite resuelto entre las dos lecturas sale una sola vez, con su estado resuelto', async () => {
    doble.colas.set('rrhh_tramites', [
      { data: [fila(), fila({ id: T2 })], error: null },
      { data: [fila({ estado: 'aprobada', resuelto_por_email: 'otra@mpl.hn', resuelto_el: '2026-10-15T16:00:00Z' })], error: null },
    ])
    const { tramites } = await s.getBandeja(AMBITO, RRHH, '2026-10-15')
    expect(tramites.map(t => [t.id, t.estado])).toEqual([[T2, 'pendiente'], [T1, 'aprobada']])
  })

  it('los nombres se leen por trozos: un in() con cientos de uuids no cabe en la URL', async () => {
    doble.lecturas.set('rrhh_tramites', {
      data: Array.from({ length: 200 }, (_, i) => fila({ id: `t-${i}`, employee_id: `e-${i}` })),
      error: null,
    })
    await s.getBandeja(AMBITO, RRHH, '2026-10-15')
    expect(doble.de('employees', 'select')).toHaveLength(3)
  })

  it('un error de lectura falla fuerte', async () => {
    doble.lecturas.set('rrhh_tramites', { data: null, error: { message: 'caída' } })
    await expect(s.getBandeja(AMBITO, RRHH, '2026-10-15')).rejects.toThrow('caída')
  })
})

describe('aprobarLibreEn y rechazarTramiteEn', () => {
  it('una sola escritura con el estado en el WHERE y todos los campos de la resolución', async () => {
    expect(await s.aprobarLibreEn(AMBITO, T1, 'rrhh@mpl.hn', '')).toBeNull()
    expect(await s.rechazarTramiteEn(AMBITO, T1, 'rrhh@mpl.hn', 'No procede')).toBeNull()
    const [ap, re] = doble.escriturasHechas()
    expect(doble.escriturasHechas()).toHaveLength(2)
    expect(Object.keys(ap!.payload as object).sort()).toEqual(['estado', 'resolucion', 'resuelto_el', 'resuelto_por_email'])
    expect(ap!.filtros).toEqual(expect.arrayContaining(['eq:estado=pendiente', 'eq:tipo=libre', `eq:empresa_id=${EMP}`, `eq:id=${T1}`]))
    expect(Object.keys(re!.payload as object).sort()).toEqual(['estado', 'resolucion', 'resuelto_el', 'resuelto_por_email'])
    expect(re!.filtros).toEqual(expect.arrayContaining(['eq:estado=pendiente', `eq:empresa_id=${EMP}`]))
  })

  it('cero filas tocadas: el trámite cambió mientras tanto', async () => {
    doble.escrituras.set('rrhh_tramites', { data: [], error: null })
    expect(await s.rechazarTramiteEn(AMBITO, T1, 'rrhh@mpl.hn', 'No')).toBe('El trámite cambió mientras tanto: recarga la página')
  })
})
