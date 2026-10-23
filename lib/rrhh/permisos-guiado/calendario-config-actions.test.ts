import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * La configuración del calendario compartido de ausencias (Task 15): solo un super admin activo la
 * guarda, el id se valida con mensajes fijos, el cambio queda en la bitácora y la empresa tiene que
 * estar activa y en el ámbito de quien guarda. "Reintentar" vuelve a 0 los intentos de las filas en
 * `error` de ESA empresa y de ninguna otra.
 *
 * El doble de Supabase guarda estado y aplica los `eq`: lo que se prueba es qué filas quedan.
 */

const EMPRESA_A = '33333333-3333-4333-8333-333333333333'
const EMPRESA_B = '44444444-4444-4444-8444-444444444444'
const SOL = '11111111-1111-4111-8111-111111111111'
const ID_OK = 'c_0a1b2c3d4e5f@group.calendar.google.com'
const SUPER = 'super@mpl.hn'

type Fila = Record<string, unknown>

const m = vi.hoisted(() => ({
  tablas: {} as Record<string, Record<string, unknown>[]>,
  fallas: new Set<string>(),
  escrituras: [] as { tabla: string; op: string; payload: unknown }[],
  sesion: null as null | { user: { email: string } },
  usuario: null as null | Record<string, unknown>,
  contexto: null as null | { ambito: unknown; empresas: { id: string; nombre: string }[] },
  revalidatePath: vi.fn(),
  /** Corre antes de cada update: simula a la corrida del cron que toma una fila en el medio. */
  antesDeUpdate: null as null | (() => void),
}))

vi.mock('@/auth', () => ({ auth: async () => m.sesion }))
vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }))
vi.mock('@/lib/portal-admin/queries', () => ({
  getPortalUserByEmail: async () => m.usuario,
}))
vi.mock('@/lib/empresas/guard', () => ({
  resolverContextoEmpresa: async () => {
    if (!m.contexto) throw new Error('secreto del contexto')
    return { ...m.contexto, puedeVerConsolidado: true }
  },
}))
vi.mock('@/lib/supabase/server', () => {
  class Consulta {
    private op: 'select' | 'insert' | 'update' | 'upsert' = 'select'
    private payload: Record<string, unknown> = {}
    private conflicto = ''
    private filtros: ((f: Record<string, unknown>) => boolean)[] = []
    private limite: number | null = null
    constructor(private readonly tabla: string) {}
    select() { return this }
    insert(fila: Record<string, unknown>) { this.op = 'insert'; this.payload = fila; return this }
    update(cambios: Record<string, unknown>) { this.op = 'update'; this.payload = cambios; return this }
    upsert(fila: Record<string, unknown>, o: { onConflict: string }) {
      this.op = 'upsert'; this.payload = fila; this.conflicto = o.onConflict; return this
    }
    eq(c: string, v: unknown) { this.filtros.push(f => String(f[c]) === String(v)); return this }
    in(c: string, vs: unknown[]) { this.filtros.push(f => vs.map(String).includes(String(f[c]))); return this }
    order() { return this }
    limit(n: number) { this.limite = n; return this }
    private correr(): { data: Record<string, unknown>[] | null; error: { message: string } | null } {
      if (this.op !== 'select') m.escrituras.push({ tabla: this.tabla, op: this.op, payload: this.payload })
      if (m.fallas.has(`${this.op}:${this.tabla}`)) return { data: null, error: { message: 'secreto de la base' } }
      const tabla = (m.tablas[this.tabla] ??= [])
      if (this.op === 'insert') {
        const nueva = { id: crypto.randomUUID(), ...this.payload }
        tabla.push(nueva)
        return { data: [{ id: nueva.id }], error: null }
      }
      if (this.op === 'upsert') {
        const existente = tabla.find(f => f[this.conflicto] === this.payload[this.conflicto])
        if (existente) Object.assign(existente, this.payload)
        else tabla.push({ ...this.payload })
        return { data: [this.payload], error: null }
      }
      if (this.op === 'update') m.antesDeUpdate?.()
      const coinciden = tabla.filter(f => this.filtros.every(p => p(f)))
      if (this.op === 'update') {
        for (const f of coinciden) Object.assign(f, this.payload)
        return { data: coinciden.map(f => ({ id: f.id })), error: null }
      }
      const r = this.limite === null ? coinciden : coinciden.slice(0, this.limite)
      return { data: r.map(f => ({ ...f })), error: null }
    }
    maybeSingle() {
      const r = this.correr()
      return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error })
    }
    then(ok?: (r: unknown) => unknown, ko?: (e: unknown) => unknown) {
      return Promise.resolve(this.correr()).then(ok, ko)
    }
  }
  const cliente = { from: (t: string) => new Consulta(t) }
  return { getSupabase: () => cliente }
})

const { ambitoUna, ambitoVarias } = await import('@/lib/empresas/ambito')
const { guardarCalendarioCompartido, reintentarEventosDeEmpresa } = await import('./calendario-config-actions')

const SOLO_SUPER_ADMIN = { ok: false, error: 'Solo un super administrador configura el calendario de ausencias.' }
const EMPRESA_INVALIDA = { ok: false, error: 'La empresa no existe, está inactiva o no está a tu alcance.' }

const superAdmin = (extra: Fila = {}) => ({
  id: 'u-super', email: SUPER, is_super_admin: true, active: true, access: [], empresas: [], ...extra,
})
const conRol = (role: string) => ({
  id: `u-${role}`, email: `${role}@mpl.hn`, is_super_admin: false, active: true,
  access: [{ portal_id: 'rrhh', role }], empresas: [EMPRESA_A],
})

const evento = (empresa: string, estado: string, intentos: number, extra: Fila = {}): Fila => ({
  id: crypto.randomUUID(), solicitud_id: SOL, empresa_id: empresa, destino: 'compartido',
  estado, intentos, ultimo_error: estado === 'error' ? 'Google Calendar respondió 500.' : null, ...extra,
})

beforeEach(() => {
  m.tablas = { google_calendarios: [], activity_log: [], rrhh_eventos_calendario: [] }
  m.fallas = new Set()
  m.escrituras = []
  m.sesion = { user: { email: SUPER } }
  m.usuario = superAdmin()
  m.contexto = {
    ambito: ambitoVarias([EMPRESA_A, EMPRESA_B]),
    empresas: [{ id: EMPRESA_A, nombre: 'MPL' }, { id: EMPRESA_B, nombre: 'AISA' }],
  }
  m.revalidatePath.mockReset()
  m.antesDeUpdate = null
})

describe('guardarCalendarioCompartido', () => {
  it('solo el super admin guarda: el super admin activo deja la fila activa en su empresa', async () => {
    expect(await guardarCalendarioCompartido(EMPRESA_A, ID_OK)).toEqual({ ok: true })
    expect(m.tablas.google_calendarios).toEqual([{ empresa_id: EMPRESA_A, calendar_id: ID_OK, activo: true }])
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh/catalogos')
  })

  it.each([
    ['sin sesión', () => { m.sesion = null }],
    ['admin_rrhh', () => { m.sesion = { user: { email: 'admin_rrhh@mpl.hn' } }; m.usuario = conRol('admin_rrhh') }],
    ['analista_rrhh', () => { m.sesion = { user: { email: 'analista_rrhh@mpl.hn' } }; m.usuario = conRol('analista_rrhh') }],
    ['colaborador', () => { m.sesion = { user: { email: 'colaborador@mpl.hn' } }; m.usuario = conRol('colaborador') }],
    ['sin fila en el portal', () => { m.usuario = null }],
    ['super admin desactivado', () => { m.usuario = superAdmin({ active: false }) }],
  ])('solo el super admin guarda: %s recibe el error fijo y no se escribe nada', async (_n, preparar) => {
    preparar()
    expect(await guardarCalendarioCompartido(EMPRESA_A, ID_OK)).toEqual(SOLO_SUPER_ADMIN)
    expect(m.escrituras).toEqual([])
    expect(m.revalidatePath).not.toHaveBeenCalled()
  })

  it('el guard va ANTES de leer la entrada: con datos inválidos, quien no es super admin recibe el error del guard', async () => {
    m.usuario = conRol('admin_rrhh')
    expect(await guardarCalendarioCompartido('no-es-uuid', '')).toEqual(SOLO_SUPER_ADMIN)
  })

  it.each([
    ['vacío', '', 'Escribe el ID del calendario.'],
    ['con espacios en el medio', 'c_abc @group.calendar.google.com', 'El ID del calendario no lleva espacios.'],
    ['con un espacio al final', `${ID_OK} `, 'El ID del calendario no lleva espacios.'],
    ['con un salto de línea', `${ID_OK}\n`, 'El ID del calendario no lleva espacios.'],
    ['muy corto', 'c_ab', 'El ID del calendario no tiene un formato válido: cópialo de la configuración del calendario en Google.'],
    ['con caracteres ajenos', 'c_abc#<script>@group.calendar.google.com', 'El ID del calendario no tiene un formato válido: cópialo de la configuración del calendario en Google.'],
    ['demasiado largo', `${'a'.repeat(257)}`, 'El ID del calendario no tiene un formato válido: cópialo de la configuración del calendario en Google.'],
  ])('un id %s falla con su mensaje fijo y no escribe', async (_n, id, mensaje) => {
    expect(await guardarCalendarioCompartido(EMPRESA_A, id)).toEqual({ ok: false, error: mensaje })
    expect(m.escrituras).toEqual([])
  })

  it.each([
    ['es "primary" (el calendario personal de la cuenta, no el compartido)', 'primary'],
    ['no tiene @', 'c_0a1b2c3d4e5f'],
  ])('un id que %s falla con el mensaje fijo y no escribe', async (_n, id) => {
    expect(await guardarCalendarioCompartido(EMPRESA_A, id)).toEqual({
      ok: false,
      error: 'Pega el ID del calendario «Ausencias MPL», que termina en @group.calendar.google.com.',
    })
    expect(m.escrituras).toEqual([])
  })

  it('un id que no es texto falla sin escribir', async () => {
    expect(await guardarCalendarioCompartido(EMPRESA_A, 42 as unknown as string))
      .toEqual({ ok: false, error: 'Escribe el ID del calendario.' })
    expect(m.escrituras).toEqual([])
  })

  it('acepta el correo de un calendario personal (5 a 256 caracteres de id de Google)', async () => {
    expect(await guardarCalendarioCompartido(EMPRESA_A, 'ausencias.mpl@mpl.hn')).toEqual({ ok: true })
  })

  it.each([
    ['no es un uuid', 'no-es-uuid'],
    ['es un uuid que no es v4', '33333333-3333-1333-8333-333333333333'],
  ])('una empresa que %s falla sin escribir', async (_n, empresa) => {
    // Aunque el ámbito la tuviera: el formato se rechaza antes de mirarlo.
    m.contexto = { ambito: ambitoUna(empresa), empresas: [{ id: empresa, nombre: 'Rara' }] }
    expect(await guardarCalendarioCompartido(empresa, ID_OK)).toEqual(EMPRESA_INVALIDA)
    expect(m.escrituras).toEqual([])
  })

  it('una empresa fuera del ámbito del actor se rechaza sin escribir', async () => {
    // El super admin ve las dos empresas activas, pero eligió AISA en el selector: MPL queda fuera.
    m.contexto = { ambito: ambitoUna(EMPRESA_B), empresas: [{ id: EMPRESA_A, nombre: 'MPL' }, { id: EMPRESA_B, nombre: 'AISA' }] }
    expect(await guardarCalendarioCompartido(EMPRESA_A, ID_OK)).toEqual(EMPRESA_INVALIDA)
    expect(m.escrituras).toEqual([])
  })

  it('una empresa del ámbito que ya no está activa se rechaza sin escribir', async () => {
    m.contexto = { ambito: ambitoVarias([EMPRESA_A, EMPRESA_B]), empresas: [{ id: EMPRESA_B, nombre: 'AISA' }] }
    expect(await guardarCalendarioCompartido(EMPRESA_A, ID_OK)).toEqual(EMPRESA_INVALIDA)
    expect(m.escrituras).toEqual([])
  })

  it('si no se puede resolver el ámbito, error fijo sin el mensaje interno', async () => {
    m.contexto = null
    const r = await guardarCalendarioCompartido(EMPRESA_A, ID_OK)
    expect(r).toEqual({ ok: false, error: 'No se pudo guardar la configuración. Inténtalo de nuevo.' })
    expect(JSON.stringify(r)).not.toContain('secreto')
    expect(m.escrituras).toEqual([])
  })

  it('el guardado queda en la bitácora: quién, en qué empresa y qué se cambió', async () => {
    await guardarCalendarioCompartido(EMPRESA_A, ID_OK)
    expect(m.tablas.activity_log).toEqual([expect.objectContaining({
      type: 'google_calendar_config',
      description: 'Calendario compartido de ausencias configurado para MPL',
      actor_email: SUPER,
      empresa_id: EMPRESA_A,
      employee_id: null,
    })])
  })

  it('reemplaza el calendario de la empresa y lo vuelve a activar, sin tocar el de otra', async () => {
    m.tablas.google_calendarios = [
      { empresa_id: EMPRESA_A, calendar_id: 'c_viejo@group.calendar.google.com', activo: false },
      { empresa_id: EMPRESA_B, calendar_id: 'c_aisa@group.calendar.google.com', activo: true },
    ]
    expect(await guardarCalendarioCompartido(EMPRESA_A, ID_OK)).toEqual({ ok: true })
    expect(m.tablas.google_calendarios).toEqual([
      { empresa_id: EMPRESA_A, calendar_id: ID_OK, activo: true },
      { empresa_id: EMPRESA_B, calendar_id: 'c_aisa@group.calendar.google.com', activo: true },
    ])
  })

  it('si la base falla, error fijo sin el mensaje de la base y sin bitácora', async () => {
    m.fallas.add('upsert:google_calendarios')
    const r = await guardarCalendarioCompartido(EMPRESA_A, ID_OK)
    expect(r).toEqual({ ok: false, error: 'No se pudo guardar la configuración. Inténtalo de nuevo.' })
    expect(JSON.stringify(r)).not.toContain('secreto')
    expect(m.tablas.activity_log).toEqual([])
    expect(m.revalidatePath).not.toHaveBeenCalled()
  })
})

describe('reintentarEventosDeEmpresa', () => {
  const sembrar = () => {
    m.tablas.rrhh_eventos_calendario = [
      evento(EMPRESA_A, 'error', 8),
      evento(EMPRESA_A, 'error', 3),
      evento(EMPRESA_A, 'pendiente', 2),
      evento(EMPRESA_A, 'borrar', 8),
      evento(EMPRESA_B, 'error', 8),
      evento(EMPRESA_A, 'borrar', 3),
      evento(EMPRESA_B, 'borrar', 8),
    ]
  }
  const intentos = () => m.tablas.rrhh_eventos_calendario.map(f => [f.empresa_id, f.estado, f.intentos])

  it('reintentar vuelve intentos a 0 de las filas en error y de los borrados agotados, solo de esa empresa', async () => {
    sembrar()
    expect(await reintentarEventosDeEmpresa(EMPRESA_A)).toEqual({ ok: true, reintentados: 3 })
    expect(intentos()).toEqual([
      [EMPRESA_A, 'error', 0],
      [EMPRESA_A, 'error', 0],
      [EMPRESA_A, 'pendiente', 2],
      [EMPRESA_A, 'borrar', 0],
      [EMPRESA_B, 'error', 8],
      // Un borrado que todavía tiene intentos lo sigue llevando la cola.
      [EMPRESA_A, 'borrar', 3],
      [EMPRESA_B, 'borrar', 8],
    ])
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh/catalogos')
  })

  it.each([
    ['sin sesión', () => { m.sesion = null }],
    ['admin_rrhh', () => { m.usuario = conRol('admin_rrhh') }],
    ['analista_rrhh', () => { m.usuario = conRol('analista_rrhh') }],
    ['colaborador', () => { m.usuario = conRol('colaborador') }],
    ['super admin desactivado', () => { m.usuario = superAdmin({ active: false }) }],
  ])('%s no reintenta: error fijo y nada cambia', async (_n, preparar) => {
    sembrar()
    preparar()
    expect(await reintentarEventosDeEmpresa(EMPRESA_A)).toEqual(SOLO_SUPER_ADMIN)
    expect(m.escrituras).toEqual([])
  })

  it('una empresa fuera del ámbito del actor se rechaza y nada cambia', async () => {
    sembrar()
    // El super admin ve las dos empresas activas, pero eligió AISA en el selector: MPL queda fuera.
    m.contexto = { ambito: ambitoUna(EMPRESA_B), empresas: [{ id: EMPRESA_A, nombre: 'MPL' }, { id: EMPRESA_B, nombre: 'AISA' }] }
    expect(await reintentarEventosDeEmpresa(EMPRESA_A)).toEqual(EMPRESA_INVALIDA)
    expect(m.escrituras).toEqual([])
  })

  it('el guard va ANTES de leer la entrada: admin_rrhh con una empresa inválida recibe el error del guard', async () => {
    m.usuario = conRol('admin_rrhh')
    expect(await reintentarEventosDeEmpresa('x')).toEqual(SOLO_SUPER_ADMIN)
  })

  it('una fila que una corrida del cron tomó en el medio no se pisa', async () => {
    sembrar()
    const tomada = m.tablas.rrhh_eventos_calendario[1]!
    m.antesDeUpdate = () => { tomada.intentos = 4; m.antesDeUpdate = null }
    expect(await reintentarEventosDeEmpresa(EMPRESA_A)).toEqual({ ok: true, reintentados: 2 })
    expect(intentos().slice(0, 2)).toEqual([[EMPRESA_A, 'error', 0], [EMPRESA_A, 'error', 4]])

    // Un borrado agotado que una corrida tomó (o que pasó a borrado) tampoco se pisa.
    sembrar()
    const borrado = m.tablas.rrhh_eventos_calendario[3]!
    m.antesDeUpdate = () => { borrado.estado = 'borrado'; m.antesDeUpdate = null }
    await reintentarEventosDeEmpresa(EMPRESA_A)
    expect(borrado).toMatchObject({ estado: 'borrado', intentos: 8 })
  })

  it('una empresa que no es uuid v4 se rechaza', async () => {
    expect(await reintentarEventosDeEmpresa('x')).toEqual(EMPRESA_INVALIDA)
    expect(m.escrituras).toEqual([])
  })

  it('si la base falla al leer, error fijo sin el mensaje de la base', async () => {
    sembrar()
    m.fallas.add('select:rrhh_eventos_calendario')
    const r = await reintentarEventosDeEmpresa(EMPRESA_A)
    expect(r).toEqual({ ok: false, error: 'No se pudieron reintentar los eventos. Inténtalo de nuevo.' })
    expect(JSON.stringify(r)).not.toContain('secreto')
  })
})
