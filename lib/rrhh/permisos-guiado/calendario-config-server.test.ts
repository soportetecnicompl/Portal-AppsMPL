import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * La lectura de la configuración del calendario compartido (Task 15): el id guardado, si está
 * activo y el estado de la autorización, derivado de las filas en `error` de la cola de ESA empresa
 * cuyo `ultimo_error` es el texto fijo de "Calendar no autorizado" de `lib/google/calendario.ts`.
 */

const EMPRESA_A = '33333333-3333-4333-8333-333333333333'
const EMPRESA_B = '44444444-4444-4444-8444-444444444444'
const ID_OK = 'c_0a1b2c3d4e5f@group.calendar.google.com'

const m = vi.hoisted(() => ({
  tablas: {} as Record<string, Record<string, unknown>[]>,
  fallas: new Set<string>(),
  usuario: null as null | Record<string, unknown>,
  falloUsuario: false,
}))

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/portal-admin/queries', () => ({
  getPortalUserByEmail: async () => {
    if (m.falloUsuario) throw new Error('secreto del portal')
    return m.usuario
  },
}))
vi.mock('@/lib/supabase/server', () => {
  class Consulta {
    private filtros: ((f: Record<string, unknown>) => boolean)[] = []
    private estado = ''
    constructor(private readonly tabla: string) {}
    select() { return this }
    eq(c: string, v: unknown) {
      if (c === 'estado') this.estado = String(v)
      this.filtros.push(f => String(f[c]) === String(v))
      return this
    }
    in(c: string, vs: unknown[]) { this.filtros.push(f => vs.map(String).includes(String(f[c]))); return this }
    limit() { return this }
    private correr() {
      if (m.fallas.has(this.tabla) || m.fallas.has(`${this.tabla}@${this.estado}`)) {
        return { data: null, error: { message: 'secreto de la base' } }
      }
      const filas = (m.tablas[this.tabla] ?? []).filter(f => this.filtros.every(p => p(f)))
      return { data: filas.map(f => ({ ...f })), error: null }
    }
    maybeSingle() {
      const r = this.correr()
      return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error })
    }
    then(ok?: (r: unknown) => unknown, ko?: (e: unknown) => unknown) {
      return Promise.resolve(this.correr()).then(ok, ko)
    }
  }
  return { getSupabase: () => ({ from: (t: string) => new Consulta(t) }) }
})

const { SIN_PERMISO } = await import('@/lib/google/calendario')
const { ambitoUna, ambitoVarias } = await import('@/lib/empresas/ambito')
const { getCalendarioCompartido, leerCalendariosParaCatalogos } = await import('./calendario-config-server')

const error = (empresa: string, ultimo: string) => ({
  id: crypto.randomUUID(), empresa_id: empresa, estado: 'error', intentos: 8, ultimo_error: ultimo,
})

beforeEach(() => {
  m.tablas = { google_calendarios: [], rrhh_eventos_calendario: [] }
  m.fallas = new Set()
  m.usuario = { id: 'u', is_super_admin: true, active: true }
  m.falloUsuario = false
})

describe('getCalendarioCompartido', () => {
  it('sin configuración: sin id, inactivo y al día', async () => {
    expect(await getCalendarioCompartido(EMPRESA_A))
      .toEqual({ calendarId: null, activo: false, estado: 'al_dia', errores: 0 })
  })

  it('devuelve el id y si está activo, solo de esa empresa', async () => {
    m.tablas.google_calendarios = [
      { empresa_id: EMPRESA_B, calendar_id: 'c_otra@group.calendar.google.com', activo: true },
      { empresa_id: EMPRESA_A, calendar_id: ID_OK, activo: false },
    ]
    expect(await getCalendarioCompartido(EMPRESA_A))
      .toEqual({ calendarId: ID_OK, activo: false, estado: 'al_dia', errores: 0 })
  })

  it('una fila en error con el texto de "no autorizado" marca la empresa sin permiso', async () => {
    m.tablas.rrhh_eventos_calendario = [
      error(EMPRESA_A, 'Google Calendar respondió 500.'),
      error(EMPRESA_A, SIN_PERMISO),
    ]
    expect(await getCalendarioCompartido(EMPRESA_A))
      .toMatchObject({ estado: 'sin_permiso', errores: 2 })
  })

  it('un borrado que agotó sus intentos cuenta como error; uno que todavía se intenta, no', async () => {
    m.tablas.rrhh_eventos_calendario = [
      { ...error(EMPRESA_A, 'Google Calendar respondió 503.'), estado: 'borrar', intentos: 8 },
      { ...error(EMPRESA_A, 'Google Calendar respondió 503.'), estado: 'borrar', intentos: 7 },
      { ...error(EMPRESA_B, 'Google Calendar respondió 503.'), estado: 'borrar', intentos: 8 },
    ]
    expect(await getCalendarioCompartido(EMPRESA_A)).toMatchObject({ estado: 'con_errores', errores: 1 })
  })

  it('un borrado rechazado por falta de permiso marca la empresa sin permiso', async () => {
    m.tablas.rrhh_eventos_calendario = [{ ...error(EMPRESA_A, SIN_PERMISO), estado: 'borrar', intentos: 2 }]
    expect(await getCalendarioCompartido(EMPRESA_A)).toMatchObject({ estado: 'sin_permiso' })
  })

  it('errores de otra clase no son falta de permiso', async () => {
    m.tablas.rrhh_eventos_calendario = [error(EMPRESA_A, 'Google Calendar respondió 500.')]
    expect(await getCalendarioCompartido(EMPRESA_A)).toMatchObject({ estado: 'con_errores', errores: 1 })
  })

  it('el texto de "no autorizado" en una fila que ya no está en error no cuenta', async () => {
    m.tablas.rrhh_eventos_calendario = [{ ...error(EMPRESA_A, SIN_PERMISO), estado: 'creado' }]
    expect(await getCalendarioCompartido(EMPRESA_A)).toMatchObject({ estado: 'al_dia', errores: 0 })
  })

  it('la falta de permiso de otra empresa no se cuenta en esta', async () => {
    m.tablas.rrhh_eventos_calendario = [error(EMPRESA_B, SIN_PERMISO)]
    expect(await getCalendarioCompartido(EMPRESA_A)).toMatchObject({ estado: 'al_dia', errores: 0 })
  })

  it.each(['google_calendarios', 'rrhh_eventos_calendario', 'rrhh_eventos_calendario@error', 'rrhh_eventos_calendario@borrar'])(
    'si la base falla al leer %s, lanza un error fijo sin el mensaje de la base', async tabla => {
      m.fallas.add(tabla)
      await expect(getCalendarioCompartido(EMPRESA_A)).rejects.toThrow('No se pudo leer la configuración del calendario.')
      await expect(getCalendarioCompartido(EMPRESA_A)).rejects.not.toThrow(/secreto/)
    })
})

describe('leerCalendariosParaCatalogos', () => {
  const empresas = [
    { id: EMPRESA_A, nombre: 'MPL' },
    { id: EMPRESA_B, nombre: 'AISA' },
  ]

  it('quien no es super admin activo no recibe nada (la sección no se monta)', async () => {
    for (const u of [
      { id: 'u', is_super_admin: false, active: true },
      { id: 'u', is_super_admin: true, active: false },
      null,
    ]) {
      m.usuario = u
      expect(await leerCalendariosParaCatalogos('x@mpl.hn', ambitoUna(EMPRESA_A), empresas)).toBeNull()
    }
  })

  it('si no se puede comprobar el super admin, tampoco se monta', async () => {
    m.falloUsuario = true
    expect(await leerCalendariosParaCatalogos('x@mpl.hn', ambitoUna(EMPRESA_A), empresas)).toBeNull()
  })

  it('el super admin recibe solo las empresas de su ámbito, cada una con su configuración', async () => {
    m.tablas.google_calendarios = [{ empresa_id: EMPRESA_A, calendar_id: ID_OK, activo: true }]
    expect(await leerCalendariosParaCatalogos('s@mpl.hn', ambitoUna(EMPRESA_A), empresas)).toEqual({
      ok: true,
      empresas: [{
        id: EMPRESA_A, nombre: 'MPL',
        config: { calendarId: ID_OK, activo: true, estado: 'al_dia', errores: 0 },
      }],
    })
    const todas = await leerCalendariosParaCatalogos('s@mpl.hn', ambitoVarias([EMPRESA_A, EMPRESA_B]), empresas)
    expect(todas && todas.ok && todas.empresas.map(e => e.nombre)).toEqual(['MPL', 'AISA'])
  })

  it('si la lectura falla, devuelve un fallo sin el mensaje de la base (Catálogos sigue)', async () => {
    m.fallas.add('google_calendarios')
    const r = await leerCalendariosParaCatalogos('s@mpl.hn', ambitoUna(EMPRESA_A), empresas)
    expect(r).toEqual({ ok: false })
  })
})
