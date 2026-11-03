import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * La cola de eventos de Google Calendar (Task 13; Review Focus 4).
 *
 * El doble de Supabase de este archivo GUARDA estado y APLICA los filtros (a diferencia del de Pulse):
 * la cola se trata de cómo cambian las filas entre llamadas —pendiente → creado → borrar → borrado— y
 * de que una fila tomada por otra corrida no se vuelva a mandar a Google.
 */

const SOL = '11111111-1111-4111-8111-111111111111'
const SOL2 = '12121212-1212-4121-8121-121212121212'
const SOL_B = '13131313-1313-4131-8131-131313131313'
const ANA = '22222222-2222-4222-8222-222222222222'
const LUIS = '23232323-2323-4232-8232-232323232323'
const EMPRESA_A = '33333333-3333-4333-8333-333333333333'
const EMPRESA_B = '44444444-4444-4444-8444-444444444444'
const COMPARTIDO = 'c_ausencias@group.calendar.google.com'

const AHORA = new Date('2026-10-21T15:00:00Z')
const ANTES = '2026-10-01T00:00:00.000Z'

type Fila = Record<string, unknown>

const m = vi.hoisted(() => ({
  tablas: {} as Record<string, Record<string, unknown>[]>,
  /** 'op:tabla' que responden con error de la base. */
  fallas: new Set<string>(),
  consultas: [] as {
    tabla: string; op: string; filtros: string[]; orden: string[]; limite: number | null; payload: Record<string, unknown>
  }[],
  /** Corre después de cada update de la cola: simula a otra corrida que escribe en el medio. */
  trasUpdate: null as null | ((n: number, tocadas: number) => void),
  updates: 0,
  tenantDeEmpresa: vi.fn(),
  getEmpresas: vi.fn(),
  crearEvento: vi.fn(),
  borrarEvento: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => {
  class Consulta {
    private op: 'select' | 'insert' | 'update' = 'select'
    private payload: Record<string, unknown> = {}
    private filtros: ((f: Record<string, unknown>) => boolean)[] = []
    private texto: string[] = []
    private orden: [string, boolean][] = []
    private limite: number | null = null
    constructor(private readonly tabla: string) {}
    select() { return this }
    insert(fila: Record<string, unknown>) { this.op = 'insert'; this.payload = fila; return this }
    update(cambios: Record<string, unknown>) { this.op = 'update'; this.payload = cambios; return this }
    eq(c: string, v: unknown) {
      this.texto.push(`eq:${c}=${String(v)}`)
      this.filtros.push(f => String(f[c]) === String(v))
      return this
    }
    in(c: string, vs: unknown[]) {
      this.texto.push(`in:${c}=[${vs.join('|')}]`)
      this.filtros.push(f => vs.map(String).includes(String(f[c])))
      return this
    }
    lt(c: string, v: number) {
      this.texto.push(`lt:${c}=${v}`)
      this.filtros.push(f => Number(f[c]) < v)
      return this
    }
    gte(c: string, v: string) {
      this.texto.push(`gte:${c}=${v}`)
      this.filtros.push(f => f[c] != null && String(f[c]) >= v)
      return this
    }
    order(c: string, o?: { ascending?: boolean }) { this.orden.push([c, o?.ascending !== false]); return this }
    limit(n: number) { this.limite = n; return this }
    private correr(): { data: Record<string, unknown>[] | null; error: { message: string } | null } {
      m.consultas.push({
        tabla: this.tabla, op: this.op, filtros: this.texto,
        orden: this.orden.map(([c, a]) => `${c}:${a ? 'asc' : 'desc'}`), limite: this.limite, payload: this.payload,
      })
      if (m.fallas.has(`${this.op}:${this.tabla}`)) return { data: null, error: { message: 'secreto de la base' } }
      const tabla = (m.tablas[this.tabla] ??= [])
      const coinciden = tabla.filter(f => this.filtros.every(p => p(f)))
      if (this.op === 'insert') {
        const nueva: Record<string, unknown> = {
          id: crypto.randomUUID(), google_event_id: null, calendar_id: null, estado: 'pendiente', intentos: 0,
          ultimo_error: null, actualizado_el: new Date().toISOString(), ...this.payload,
        }
        if (this.tabla === 'rrhh_eventos_calendario'
          && tabla.some(f => f.solicitud_id === nueva.solicitud_id && f.destino === nueva.destino)) {
          return { data: null, error: { message: 'duplicate key value violates unique constraint' } }
        }
        tabla.push(nueva)
        return { data: [{ id: nueva.id }], error: null }
      }
      if (this.op === 'update') {
        for (const f of coinciden) Object.assign(f, this.payload)
        if (this.tabla === 'rrhh_eventos_calendario') m.trasUpdate?.(++m.updates, coinciden.length)
        return { data: coinciden.map(f => ({ id: f.id })), error: null }
      }
      const ordenadas = [...coinciden].sort((a, b) => {
        for (const [c, asc] of this.orden) {
          const x = String(a[c]); const y = String(b[c])
          if (x !== y) return (x < y ? -1 : 1) * (asc ? 1 : -1)
        }
        return 0
      })
      const recortadas = this.limite === null ? ordenadas : ordenadas.slice(0, this.limite)
      return { data: recortadas.map(f => ({ ...f })), error: null }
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
vi.mock('@/lib/google/tenants', () => ({ tenantDeEmpresa: m.tenantDeEmpresa }))
// La cola corre sin sesión: su ámbito es el de las empresas ACTIVAS (getEmpresas no trae las inactivas).
vi.mock('@/lib/empresas/queries', () => ({ getEmpresas: m.getEmpresas }))
vi.mock('@/lib/google/calendario', () => ({
  crearEvento: m.crearEvento,
  borrarEvento: m.borrarEvento,
  SIN_PERMISO: 'Google Calendar no está autorizado (texto fijo de prueba).',
}))

const {
  sincronizarEventos, reintentarEventos, barrerSolicitudesSinEventos, MAX_INTENTOS, MAX_LOTE, SIN_DESTINO,
  SIN_SOLICITUD, VENTANA_BARRIDO_DIAS, SIN_EMPRESAS_ACTIVAS, EMPRESAS_ILEGIBLES,
} = await import('./eventos-server')
const { idClienteDe } = await import('./eventos')
const { SIN_PERMISO } = await import('@/lib/google/calendario')

const tenantDe = (empresa: string) => ({
  id: `t-${empresa}`, empresa_id: empresa, dominio: empresa === EMPRESA_B ? 'ACC.hn' : 'mpl.hn', admin_subject: 'admin@mpl.hn',
  ou_por_defecto: '/', activo: true,
})

const solicitud = (extra: Fila = {}): Fila => {
  const base = {
    id: SOL, employee_id: ANA, tipo: 'vacaciones', estado: 'aprobada', flujo: 2,
    desde: '2026-11-02', hasta: '2026-11-04', hora_desde: null, hora_hasta: null,
    motivo: 'Viaje familiar', destino: null, ...extra,
  }
  // La solicitud lleva la empresa de su persona (como la columna real): la lectura la filtra por ámbito.
  return { empresa_id: base.employee_id === LUIS ? EMPRESA_B : EMPRESA_A, ...base }
}

const eventos = () => m.tablas['rrhh_eventos_calendario'] ?? []
const eventoDe = (destino: string, sol = SOL) => eventos().find(f => f.destino === destino && f.solicitud_id === sol)
const SECRETOS = ['secreto de la base', 'Viaje familiar', 'ana@mpl.hn']

let consola: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(AHORA)
  m.tablas = {
    rrhh_solicitudes: [solicitud()],
    employees: [
      { id: ANA, empresa_id: EMPRESA_A, email: ' Ana@MPL.hn ', first_name: 'Ana', last_name: 'Pérez' },
      { id: LUIS, empresa_id: EMPRESA_B, email: 'luis@acc.hn', first_name: 'Luis', last_name: 'Mejía' },
    ],
    google_calendarios: [{ empresa_id: EMPRESA_A, calendar_id: COMPARTIDO, activo: true }],
    rrhh_eventos_calendario: [],
  }
  m.fallas.clear()
  m.consultas.length = 0
  m.trasUpdate = null
  m.updates = 0
  m.tenantDeEmpresa.mockReset().mockImplementation(async (empresa: string) => tenantDe(empresa))
  m.getEmpresas.mockReset().mockResolvedValue([{ id: EMPRESA_A }, { id: EMPRESA_B }])
  let n = 0
  m.crearEvento.mockReset().mockImplementation(async () => ({ ok: true, id: `evento${++n}` }))
  m.borrarEvento.mockReset().mockResolvedValue({ ok: true })
  consola = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  consola.mockRestore()
  vi.useRealTimers()
})

/** Nada de lo que se registró en la consola lleva datos de la base, de la persona ni del motivo. */
function consolaLimpia() {
  const texto = JSON.stringify(consola.mock.calls)
  for (const s of SECRETOS) expect(texto).not.toContain(s)
}

describe('sincronizarEventos: crear', () => {
  it('una solicitud aprobada crea el personal y el compartido y los deja creados', async () => {
    await sincronizarEventos(SOL)

    expect(m.crearEvento).toHaveBeenCalledTimes(2)
    const personal = eventoDe('personal')!
    const compartido = eventoDe('compartido')!
    expect(m.crearEvento).toHaveBeenCalledWith({
      tenant: tenantDe(EMPRESA_A),
      propietario: 'ana@mpl.hn',
      calendarId: 'primary',
      evento: {
        titulo: 'Vacaciones', descripcion: 'Viaje familiar', privado: true,
        diaCompleto: { desde: '2026-11-02', hasta: '2026-11-04' },
      },
      idCliente: idClienteDe(String(personal.id)),
    })
    expect(m.crearEvento).toHaveBeenCalledWith({
      tenant: tenantDe(EMPRESA_A),
      propietario: 'admin@mpl.hn',
      calendarId: COMPARTIDO,
      evento: { titulo: 'Ana Pérez, Vacaciones', diaCompleto: { desde: '2026-11-02', hasta: '2026-11-04' } },
      idCliente: idClienteDe(String(compartido.id)),
    })
    expect(personal).toMatchObject({
      empresa_id: EMPRESA_A, calendar_id: 'primary', estado: 'creado', intentos: 1, ultimo_error: null,
    })
    expect(compartido).toMatchObject({ empresa_id: EMPRESA_A, calendar_id: COMPARTIDO, estado: 'creado', intentos: 1 })
    expect([personal.google_event_id, compartido.google_event_id].sort()).toEqual(['evento1', 'evento2'])
    expect(m.tenantDeEmpresa).toHaveBeenCalledWith(EMPRESA_A)
  })

  it('la empresa del evento sale del empleado de la solicitud', async () => {
    m.tablas.rrhh_solicitudes = [solicitud({ employee_id: LUIS })]
    m.tablas.google_calendarios = [{ empresa_id: EMPRESA_B, calendar_id: 'c_acc@group.calendar.google.com', activo: true }]

    await sincronizarEventos(SOL)

    expect(m.tenantDeEmpresa).toHaveBeenCalledWith(EMPRESA_B)
    expect(eventos().map(f => f.empresa_id)).toEqual([EMPRESA_B, EMPRESA_B])
    expect(m.crearEvento.mock.calls.map(c => c[0].propietario).sort()).toEqual(['admin@mpl.hn', 'luis@acc.hn'])
    // Las lecturas y escrituras de la cola y del calendario van con el ámbito de esa empresa (el insert
    // la lleva en la fila: ver `empresa_id` arriba).
    const acotadas = m.consultas.filter(c =>
      ['rrhh_eventos_calendario', 'google_calendarios'].includes(c.tabla) && c.op !== 'insert')
    expect(acotadas.length).toBeGreaterThan(0)
    for (const c of acotadas) {
      expect(c.filtros).toContain(`eq:empresa_id=${EMPRESA_B}`)
    }
  })

  it('el compartido de una salida por trabajo lleva el destino y no el motivo', async () => {
    m.tablas.rrhh_solicitudes = [solicitud({
      tipo: 'salida_trabajo', estado: 'registrada', desde: '2026-10-21', hasta: '2026-10-21',
      hora_desde: '14:00:00', hora_hasta: '16:00:00', motivo: '', destino: 'Banco Atlántida',
    })]

    await sincronizarEventos(SOL)

    const compartido = m.crearEvento.mock.calls.find(c => c[0].calendarId === COMPARTIDO)![0]
    expect(compartido.evento).toEqual({
      titulo: 'Ana Pérez, Fuera: Banco Atlántida',
      conHora: { dia: '2026-10-21', horaDesde: '14:00:00', horaHasta: '16:00:00' },
    })
  })

  it('volver a sincronizar no duplica filas ni eventos', async () => {
    await sincronizarEventos(SOL)
    await sincronizarEventos(SOL)

    expect(eventos()).toHaveLength(2)
    expect(m.crearEvento).toHaveBeenCalledTimes(2)
    // La segunda ni siquiera intenta insertar: ve que las filas ya están.
    expect(m.consultas.filter(c => c.op === 'insert')).toHaveLength(2)
  })

  it('dos sincronizaciones simultáneas no mandan dos veces el mismo evento', async () => {
    await Promise.all([sincronizarEventos(SOL), sincronizarEventos(SOL)])

    expect(eventos()).toHaveLength(2)
    expect(m.crearEvento).toHaveBeenCalledTimes(2)
    expect(m.crearEvento.mock.calls.map(c => c[0].calendarId).sort()).toEqual([COMPARTIDO, 'primary'])
  })

  it('no hay eventos si la solicitud está pendiente o pendiente_rrhh', async () => {
    for (const estado of ['pendiente', 'pendiente_rrhh']) {
      m.tablas.rrhh_solicitudes = [solicitud({ estado })]
      await sincronizarEventos(SOL)
    }
    expect(eventos()).toEqual([])
    expect(m.crearEvento).not.toHaveBeenCalled()
  })

  it('una solicitud de la vía de siempre (flujo 1) o de otro tipo no va a Google', async () => {
    // El permiso de siempre con horas: si no se filtrara por tipo, armaría un evento.
    for (const extra of [{ flujo: 1 }, { tipo: 'permiso_con_sueldo', hora_desde: '10:00:00', hora_hasta: '12:00:00' }]) {
      m.tablas.rrhh_solicitudes = [solicitud(extra)]
      await sincronizarEventos(SOL)
    }
    expect(eventos()).toEqual([])
    expect(m.crearEvento).not.toHaveBeenCalled()
  })

  it('sin calendario compartido configurado solo se crea el personal', async () => {
    for (const config of [
      [],
      [{ empresa_id: EMPRESA_A, calendar_id: COMPARTIDO, activo: false }],
      [{ empresa_id: EMPRESA_A, calendar_id: '  ', activo: true }],
    ]) {
      m.tablas.google_calendarios = config
      m.tablas.rrhh_eventos_calendario = []
      m.crearEvento.mockClear()

      await sincronizarEventos(SOL)

      expect(eventos().map(f => f.destino)).toEqual(['personal'])
      expect(m.crearEvento).toHaveBeenCalledTimes(1)
      expect(m.crearEvento.mock.calls[0]![0].calendarId).toBe('primary')
    }
  })

  it('sin correo en el padrón no hay calendario personal: solo el compartido', async () => {
    m.tablas.employees[0]!.email = '  '

    await sincronizarEventos(SOL)

    expect(eventos().map(f => f.destino)).toEqual(['compartido'])
    expect(m.crearEvento).toHaveBeenCalledTimes(1)
    expect(m.crearEvento.mock.calls[0]![0].propietario).toBe('admin@mpl.hn')
  })

  it('una fila sin propietario gasta un intento con un error fijo: no queda pendiente para siempre', async () => {
    m.tablas.google_calendarios = []
    await sincronizarEventos(SOL)
    eventoDe('personal')!.estado = 'pendiente'
    m.tablas.employees[0]!.email = null
    m.crearEvento.mockClear()

    await sincronizarEventos(SOL)

    expect(m.crearEvento).not.toHaveBeenCalled()
    expect(eventoDe('personal')).toMatchObject({ estado: 'error', intentos: 2, ultimo_error: SIN_DESTINO })

    // Y si la solicitud se cancela, el borrado tampoco espera para siempre.
    m.tablas.rrhh_solicitudes = [solicitud({ estado: 'cancelada' })]
    await sincronizarEventos(SOL)
    expect(m.borrarEvento).not.toHaveBeenCalled()
    expect(eventoDe('personal')).toMatchObject({ estado: 'borrar', intentos: 1, ultimo_error: SIN_DESTINO })
  })

  it('un correo de otro dominio que el del tenant no tiene calendario personal: solo el compartido', async () => {
    for (const email of ['ana@gmail.com', 'ana@mpl.hn.evil.com', 'ana@xmpl.hn']) {
      m.tablas.employees[0]!.email = email
      m.tablas.rrhh_eventos_calendario = []
      m.crearEvento.mockClear()

      await sincronizarEventos(SOL)

      // Sin fila personal: no queda en error gastando intentos (Google no deja suplantar fuera del dominio).
      expect(eventos().map(f => f.destino), email).toEqual(['compartido'])
      expect(m.crearEvento.mock.calls.map(c => c[0].propietario), email).toEqual(['admin@mpl.hn'])
    }
  })

  it('sin tenant no hace nada y no lanza', async () => {
    m.tenantDeEmpresa.mockResolvedValue(null)

    await expect(sincronizarEventos(SOL)).resolves.toBeUndefined()

    expect(eventos()).toEqual([])
    expect(m.crearEvento).not.toHaveBeenCalled()
  })

  it('google apagado deja la fila en error con un texto fijo y no intenta el resto de la empresa', async () => {
    const SIN_PERMISO = 'Google Calendar no está autorizado: texto fijo de lib/google/calendario.ts'
    m.crearEvento.mockResolvedValue({ ok: false, error: SIN_PERMISO, sinPermiso: true })

    await expect(sincronizarEventos(SOL)).resolves.toBeUndefined()

    expect(m.crearEvento).toHaveBeenCalledTimes(1)
    const intentada = eventos().find(f => f.estado === 'error')!
    expect(intentada).toMatchObject({ intentos: 1, ultimo_error: SIN_PERMISO })
    // La otra queda en la cola sin gastar un intento.
    expect(eventos().find(f => f !== intentada)).toMatchObject({ estado: 'pendiente', intentos: 0 })
  })

  it('un error de Google que no es de permiso deja la fila en error y sigue con la otra', async () => {
    m.crearEvento
      .mockResolvedValueOnce({ ok: false, error: 'Google Calendar respondió 500.', sinPermiso: false })
      .mockResolvedValueOnce({ ok: true, id: 'evento2' })

    await sincronizarEventos(SOL)

    expect(m.crearEvento).toHaveBeenCalledTimes(2)
    expect(eventos().map(f => f.estado).sort()).toEqual(['creado', 'error'])
    expect(eventos().find(f => f.estado === 'error')).toMatchObject({
      intentos: 1, ultimo_error: 'Google Calendar respondió 500.', google_event_id: null,
    })
  })

  it('una fila en error se reintenta hasta el tope de intentos y no después', async () => {
    await sincronizarEventos(SOL)
    for (const f of eventos()) Object.assign(f, { estado: 'error', google_event_id: null, ultimo_error: 'Google Calendar respondió 500.' })
    eventoDe('personal')!.intentos = MAX_INTENTOS - 1
    eventoDe('compartido')!.intentos = MAX_INTENTOS
    m.crearEvento.mockClear()

    await sincronizarEventos(SOL)

    expect(m.crearEvento).toHaveBeenCalledTimes(1)
    expect(m.crearEvento.mock.calls[0]![0].calendarId).toBe('primary')
    expect(eventoDe('personal')).toMatchObject({ estado: 'creado', intentos: MAX_INTENTOS, ultimo_error: null })
    expect(eventoDe('compartido')).toMatchObject({ estado: 'error', intentos: MAX_INTENTOS })
  })

  it('una base que falla no lanza y registra solo la etapa, con un texto fijo', async () => {
    const MENSAJE = '[permisos-guiados] Google Calendar: la sincronización se cortó en la etapa'
    for (const [falla, etapa] of [
      ['select:rrhh_solicitudes', 'leer la solicitud'],
      ['select:employees', 'leer la persona'],
      ['select:google_calendarios', 'leer el calendario compartido'],
      ['select:rrhh_eventos_calendario', 'leer los eventos'],
    ] as const) {
      m.fallas.clear()
      m.fallas.add(falla)
      consola.mockClear()
      await expect(sincronizarEventos(SOL), falla).resolves.toBeUndefined()
      expect(consola.mock.calls, falla).toEqual([[MENSAJE, etapa]])
    }
    expect(m.crearEvento).not.toHaveBeenCalled()
    consolaLimpia()
  })

  it('la solicitud se lee con el ámbito de las empresas ACTIVAS, por la misma puerta que el resto', async () => {
    await sincronizarEventos(SOL)

    const lectura = m.consultas.find(c => c.tabla === 'rrhh_solicitudes' && c.op === 'select')!
    expect(lectura.filtros).toContain(`in:empresa_id=[${EMPRESA_A}|${EMPRESA_B}]`)
  })

  it('una solicitud de una empresa desactivada queda fuera: no se lee y la cola la trata como imposible', async () => {
    m.getEmpresas.mockResolvedValue([{ id: EMPRESA_B }])

    await sincronizarEventos(SOL)

    expect(m.crearEvento).not.toHaveBeenCalled()
    expect(eventos()).toEqual([])
  })

  it('sin empresas activas, o si no se pueden leer, no hace nada y registra solo la etapa', async () => {
    const MENSAJE = '[permisos-guiados] Google Calendar: la sincronización se cortó en la etapa'
    for (const preparar of [
      () => m.getEmpresas.mockResolvedValue([]),
      () => m.getEmpresas.mockRejectedValue(new Error('secreto de la base')),
    ]) {
      preparar()
      consola.mockClear()
      await expect(sincronizarEventos(SOL)).resolves.toBeUndefined()
      expect(consola.mock.calls).toEqual([[MENSAJE, 'leer las empresas activas']])
    }
    expect(m.crearEvento).not.toHaveBeenCalled()
    consolaLimpia()
  })

  it('una excepción inesperada tampoco sale', async () => {
    m.tenantDeEmpresa.mockRejectedValue(new Error('ana@mpl.hn secreto de la base'))

    await expect(sincronizarEventos(SOL)).resolves.toBeUndefined()

    expect(consola).toHaveBeenCalledTimes(1)
    consolaLimpia()
  })

  it('un id que no es uuid no consulta nada', async () => {
    await sincronizarEventos('no-es-un-uuid')
    expect(m.consultas).toEqual([])
  })
})

describe('sincronizarEventos: borrar', () => {
  it('cancelar tras crear borra de los dos calendarios', async () => {
    await sincronizarEventos(SOL)
    const personal = eventoDe('personal')!
    const compartido = eventoDe('compartido')!
    m.tablas.rrhh_solicitudes = [solicitud({ estado: 'cancelada' })]

    await sincronizarEventos(SOL)

    expect(m.borrarEvento).toHaveBeenCalledTimes(2)
    expect(m.borrarEvento).toHaveBeenCalledWith({
      tenant: tenantDe(EMPRESA_A), propietario: 'ana@mpl.hn', calendarId: 'primary', eventId: personal.google_event_id,
    })
    expect(m.borrarEvento).toHaveBeenCalledWith({
      tenant: tenantDe(EMPRESA_A), propietario: 'admin@mpl.hn', calendarId: COMPARTIDO, eventId: compartido.google_event_id,
    })
    expect(eventos().map(f => f.estado)).toEqual(['borrado', 'borrado'])
  })

  it('rechazar también borra, y una fila que nunca llegó a crearse se borra por su id determinista', async () => {
    await sincronizarEventos(SOL)
    const personal = eventoDe('personal')!
    // Pudo crearse en Google sin que se anotara: se pide borrar por el id que se le dio. Aunque haya
    // gastado sus intentos de crear, el borrado tiene los suyos.
    Object.assign(personal, { estado: 'error', google_event_id: null, intentos: MAX_INTENTOS })
    m.tablas.rrhh_solicitudes = [solicitud({ estado: 'rechazada' })]

    await sincronizarEventos(SOL)

    expect(m.borrarEvento.mock.calls.map(c => c[0].eventId)).toContain(idClienteDe(String(personal.id)))
    expect(eventos().map(f => f.estado)).toEqual(['borrado', 'borrado'])
  })

  it('si borrar falla queda en borrar y se reintenta', async () => {
    await sincronizarEventos(SOL)
    m.tablas.rrhh_solicitudes = [solicitud({ estado: 'cancelada' })]
    m.borrarEvento.mockImplementation(async (a: { calendarId: string }) => (
      a.calendarId === COMPARTIDO ? { ok: false, error: 'Google Calendar respondió 503.' } : { ok: true }
    ))

    await sincronizarEventos(SOL)

    expect(eventoDe('personal')).toMatchObject({ estado: 'borrado' })
    expect(eventoDe('compartido')).toMatchObject({
      estado: 'borrar', intentos: 1, ultimo_error: 'Google Calendar respondió 503.',
    })

    m.borrarEvento.mockReset().mockResolvedValue({ ok: true })
    expect(await reintentarEventos(10)).toEqual({ procesados: 1 })

    expect(m.borrarEvento).toHaveBeenCalledTimes(1)
    expect(m.borrarEvento.mock.calls[0]![0].calendarId).toBe(COMPARTIDO)
    expect(eventoDe('compartido')).toMatchObject({ estado: 'borrado', intentos: 2, ultimo_error: null })
  })

  it('una cancelación que llega mientras se crea el evento lo borra igual', async () => {
    // Mientras Google crea el personal, la solicitud se cancela y la sincronización de la cancelación
    // termina primero: marcó la fila borrada (Google respondió 404, todavía no existía).
    m.crearEvento.mockImplementationOnce(async () => {
      m.tablas.rrhh_solicitudes = [solicitud({ estado: 'cancelada' })]
      Object.assign(eventoDe('personal')!, { estado: 'borrado' })
      Object.assign(eventoDe('compartido')!, { estado: 'borrado' })
      return { ok: true, id: 'tarde1' }
    })

    await sincronizarEventos(SOL)

    expect(m.borrarEvento).toHaveBeenCalledTimes(1)
    expect(m.borrarEvento.mock.calls[0]![0].eventId).toBe('tarde1')
    expect(eventos().find(f => f.google_event_id === 'tarde1')).toMatchObject({ estado: 'borrado' })
    // La otra no se mandó a Google: ya estaba borrada cuando le tocaba.
    expect(m.crearEvento).toHaveBeenCalledTimes(1)
  })

  it('un borrado que gastó sus intentos ya no se intenta', async () => {
    await sincronizarEventos(SOL)
    eventoDe('personal')!.estado = 'borrar'
    eventoDe('personal')!.intentos = MAX_INTENTOS - 1
    eventoDe('compartido')!.estado = 'borrar'
    eventoDe('compartido')!.intentos = MAX_INTENTOS
    m.tablas.rrhh_solicitudes = [solicitud({ estado: 'cancelada' })]

    await sincronizarEventos(SOL)

    expect(m.borrarEvento).toHaveBeenCalledTimes(1)
    expect(m.borrarEvento.mock.calls[0]![0].calendarId).toBe('primary')
    expect(eventoDe('compartido')).toMatchObject({ estado: 'borrar', intentos: MAX_INTENTOS })
  })

  describe('creación en vuelo y cancelación a la vez', () => {
    // Solo el personal, para seguir el orden exacto de las escrituras de la cola.
    beforeEach(() => { m.tablas.google_calendarios = [] })

    /** B (la cancelación) toma la fila mientras Google crea el evento de A: la pasa a `borrar`. */
    const cancelarDuranteLaCreacion = () => {
      m.crearEvento.mockImplementationOnce(async () => {
        m.tablas.rrhh_solicitudes = [solicitud({ estado: 'cancelada' })]
        Object.assign(eventoDe('personal')!, { estado: 'borrar', intentos: 1 })
        return { ok: true, id: 'tarde1' }
      })
    }

    /**
     * B escribe `borrado` (su borrado dio 404: el evento todavía no existía) DESPUÉS de la escritura
     * siguiente de A, y con la condición de la fila que tomó: `borrar` con 1 intento.
     */
    const bTerminaDespuesDeA = () => {
      m.trasUpdate = n => {
        const f = eventoDe('personal')!
        if (n === 3 && f.estado === 'borrar' && f.intentos === 1) f.estado = 'borrado'
      }
    }

    it('A no puede anotar y B termina después: A borra en el acto el evento que acaba de crear', async () => {
      cancelarDuranteLaCreacion()
      bTerminaDespuesDeA()

      await sincronizarEventos(SOL)

      expect(m.borrarEvento.mock.calls.map(c => c[0])).toEqual([{
        tenant: tenantDe(EMPRESA_A), propietario: 'ana@mpl.hn', calendarId: 'primary', eventId: 'tarde1',
      }])
      expect(eventoDe('personal')).toMatchObject({ estado: 'borrado', google_event_id: 'tarde1' })
    })

    it('si el borrado inmediato falla, queda en borrar con su id y B ya no la da por borrada', async () => {
      cancelarDuranteLaCreacion()
      m.borrarEvento.mockResolvedValueOnce({ ok: false, error: 'Google Calendar respondió 503.' })
      bTerminaDespuesDeA()

      await sincronizarEventos(SOL)

      // El segundo borrado lo hace la relectura final (la solicitud quedó cancelada), con el mismo id.
      expect(m.borrarEvento.mock.calls.map(c => c[0].eventId)).toEqual(['tarde1', 'tarde1'])
      expect(eventoDe('personal')).toMatchObject({ estado: 'borrado', google_event_id: 'tarde1' })
    })

    it('B termina antes de que A relea: A igual borra el suyo', async () => {
      cancelarDuranteLaCreacion()
      m.trasUpdate = (n, tocadas) => {
        if (n === 2 && tocadas === 0) eventoDe('personal')!.estado = 'borrado'
      }

      await sincronizarEventos(SOL)

      expect(m.borrarEvento.mock.calls.map(c => c[0].eventId)).toEqual(['tarde1'])
      expect(eventoDe('personal')).toMatchObject({ estado: 'borrado', google_event_id: 'tarde1' })
    })

    it('si anotar falla por la base (sin cancelación), el evento no se borra: el reintento lo anota', async () => {
      m.crearEvento.mockImplementationOnce(async () => {
        m.fallas.add('update:rrhh_eventos_calendario')
        return { ok: true, id: idClienteDe(String(eventoDe('personal')!.id)) }
      })

      await sincronizarEventos(SOL)

      expect(m.borrarEvento).not.toHaveBeenCalled()
      expect(eventoDe('personal')).toMatchObject({ estado: 'pendiente', intentos: 1 })

      m.fallas.clear()
      await sincronizarEventos(SOL)
      expect(eventoDe('personal')).toMatchObject({ estado: 'creado', intentos: 2 })
      expect(m.borrarEvento).not.toHaveBeenCalled()
    })
  })

  it('un borrado rechazado por falta de permiso apaga la empresa: no gasta los intentos del resto', async () => {
    await sincronizarEventos(SOL)
    m.tablas.rrhh_solicitudes = [solicitud({ estado: 'cancelada' })]
    m.borrarEvento.mockResolvedValue({ ok: false, error: SIN_PERMISO })

    await sincronizarEventos(SOL)

    expect(m.borrarEvento).toHaveBeenCalledTimes(1)
    const intentada = eventos().find(f => f.intentos === 1)!
    expect(intentada).toMatchObject({ estado: 'borrar', ultimo_error: SIN_PERMISO })
    expect(eventos().find(f => f !== intentada)).toMatchObject({ estado: 'borrar', intentos: 0 })
  })

  it('en el reintento, un borrado sin permiso deja a las demás solicitudes de esa empresa en espera', async () => {
    m.tablas.google_calendarios = []
    m.tablas.rrhh_solicitudes = [solicitud({ estado: 'cancelada' }), solicitud({ id: SOL2, estado: 'cancelada' })]
    m.tablas.rrhh_eventos_calendario = [
      { id: crypto.randomUUID(), solicitud_id: SOL, empresa_id: EMPRESA_A, destino: 'personal', google_event_id: 'e1',
        calendar_id: 'primary', estado: 'borrar', intentos: 0, ultimo_error: null, actualizado_el: ANTES },
      { id: crypto.randomUUID(), solicitud_id: SOL2, empresa_id: EMPRESA_A, destino: 'personal', google_event_id: 'e2',
        calendar_id: 'primary', estado: 'borrar', intentos: 0, ultimo_error: null, actualizado_el: '2026-10-02T00:00:00.000Z' },
    ]
    m.borrarEvento.mockResolvedValue({ ok: false, error: SIN_PERMISO })

    expect(await reintentarEventos(10)).toEqual({ procesados: 1 })

    expect(m.borrarEvento).toHaveBeenCalledTimes(1)
    expect(eventoDe('personal', SOL2)).toMatchObject({ estado: 'borrar', intentos: 0 })
  })

  it('una solicitud cancelada sin eventos no llama a Google', async () => {
    m.tablas.rrhh_solicitudes = [solicitud({ estado: 'cancelada' })]
    await sincronizarEventos(SOL)
    expect(m.borrarEvento).not.toHaveBeenCalled()
    expect(m.crearEvento).not.toHaveBeenCalled()
  })
})

describe('reintentarEventos', () => {
  const fila = (extra: Fila): Fila => ({
    id: crypto.randomUUID(), solicitud_id: SOL, empresa_id: EMPRESA_A, destino: 'personal',
    google_event_id: null, calendar_id: 'primary', estado: 'pendiente', intentos: 0,
    ultimo_error: null, actualizado_el: ANTES, ...extra,
  })

  it('el reintento respeta el tope de intentos', async () => {
    m.tablas.rrhh_eventos_calendario = [fila({ estado: 'error', intentos: MAX_INTENTOS })]

    expect(await reintentarEventos(10)).toEqual({ procesados: 0 })

    expect(m.crearEvento).not.toHaveBeenCalled()
    const lectura = m.consultas.find(c => c.tabla === 'rrhh_eventos_calendario')!
    expect(lectura.filtros).toEqual(['in:estado=[pendiente|borrar|error]', `lt:intentos=${MAX_INTENTOS}`])
    expect(MAX_INTENTOS).toBe(8)
  })

  it('crea lo pendiente, en orden estable y con un tope por debajo del max_rows', async () => {
    m.tablas.rrhh_eventos_calendario = [fila({})]

    expect(await reintentarEventos(5000)).toEqual({ procesados: 1 })

    expect(eventoDe('personal')).toMatchObject({ estado: 'creado', intentos: 1 })
    // El compartido que faltaba también se agrega: la sincronización mira la solicitud entera.
    expect(eventoDe('compartido')).toMatchObject({ estado: 'creado' })
    const lectura = m.consultas.find(c => c.tabla === 'rrhh_eventos_calendario' && c.op === 'select')!
    expect(lectura.orden).toEqual(['actualizado_el:asc', 'id:asc'])
    expect(lectura.limite).toBe(MAX_LOTE)
    expect(MAX_LOTE).toBeLessThan(1000)
  })

  it('toma de a `limite` y revisa cada solicitud una sola vez', async () => {
    m.tablas.rrhh_solicitudes = [solicitud(), solicitud({ id: SOL2 })]
    m.tablas.rrhh_eventos_calendario = [
      fila({ destino: 'personal' }), fila({ destino: 'compartido', calendar_id: COMPARTIDO }),
      fila({ solicitud_id: SOL2, actualizado_el: '2026-10-02T00:00:00.000Z' }),
    ]

    expect(await reintentarEventos(2)).toEqual({ procesados: 1 })

    expect(m.consultas.find(c => c.tabla === 'rrhh_eventos_calendario')!.limite).toBe(2)
    expect(m.crearEvento).toHaveBeenCalledTimes(2)
    expect(eventos().filter(f => f.solicitud_id === SOL2)).toMatchObject([{ estado: 'pendiente', intentos: 0 }])
  })

  it('un límite inválido no lee nada', async () => {
    for (const limite of [0, -1, 1.5, Number.NaN]) {
      expect(await reintentarEventos(limite)).toEqual({ procesados: 0 })
    }
    expect(m.consultas).toEqual([])
  })

  it('google apagado en una empresa no gasta los intentos del resto de esa empresa ni frena a las demás', async () => {
    m.tablas.rrhh_solicitudes = [
      solicitud(), solicitud({ id: SOL2 }), solicitud({ id: SOL_B, employee_id: LUIS }),
    ]
    m.tablas.google_calendarios = []
    m.tablas.rrhh_eventos_calendario = [
      fila({ actualizado_el: '2026-10-01T00:00:00.000Z' }),
      fila({ solicitud_id: SOL2, actualizado_el: '2026-10-02T00:00:00.000Z' }),
      fila({ solicitud_id: SOL_B, empresa_id: EMPRESA_B, actualizado_el: '2026-10-03T00:00:00.000Z' }),
    ]
    m.crearEvento.mockImplementation(async (a: { tenant: { empresa_id: string } }) => (
      a.tenant.empresa_id === EMPRESA_A
        ? { ok: false, error: 'Google Calendar no está autorizado.', sinPermiso: true }
        : { ok: true, id: 'eventoB' }
    ))

    expect(await reintentarEventos(10)).toEqual({ procesados: 2 })

    expect(m.crearEvento.mock.calls.map(c => c[0].tenant.empresa_id)).toEqual([EMPRESA_A, EMPRESA_B])
    expect(eventoDe('personal', SOL)).toMatchObject({ estado: 'error', intentos: 1 })
    // La segunda de la empresa apagada no se intentó, pero pasa al final de la cola.
    expect(eventoDe('personal', SOL2)).toMatchObject({ estado: 'pendiente', intentos: 0, actualizado_el: AHORA.toISOString() })
    expect(eventoDe('personal', SOL_B)).toMatchObject({ estado: 'creado', empresa_id: EMPRESA_B })
  })

  it('una fila cuya solicitud ya no existe o no es guiada gasta un intento: sale de la cola sola', async () => {
    const NADIE = '99999999-9999-4999-8999-999999999999'
    m.tablas.rrhh_solicitudes = [solicitud({ id: SOL2, flujo: 1 }), solicitud({ id: SOL_B, employee_id: NADIE })]
    m.tablas.rrhh_eventos_calendario = [
      fila({}), fila({ solicitud_id: SOL2, estado: 'borrar', intentos: MAX_INTENTOS - 1 }),
      fila({ solicitud_id: SOL_B, estado: 'error', intentos: 3 }),
    ]

    expect(await reintentarEventos(10)).toEqual({ procesados: 0 })

    // Sin persona en el padrón, igual.
    expect(eventoDe('personal', SOL_B)).toMatchObject({ estado: 'error', intentos: 4, ultimo_error: SIN_SOLICITUD })

    expect(eventoDe('personal', SOL)).toMatchObject({
      estado: 'pendiente', intentos: 1, ultimo_error: SIN_SOLICITUD, actualizado_el: AHORA.toISOString(),
    })
    expect(eventoDe('personal', SOL2)).toMatchObject({ estado: 'borrar', intentos: MAX_INTENTOS })
    expect(await reintentarEventos(10)).toEqual({ procesados: 0 })
    expect(eventoDe('personal', SOL2)).toMatchObject({ intentos: MAX_INTENTOS })
    expect(m.crearEvento).not.toHaveBeenCalled()
    expect(m.borrarEvento).not.toHaveBeenCalled()
  })

  it('una solicitud aprobada cuyos datos no arman evento (sin horas) también gasta el intento', async () => {
    m.tablas.rrhh_solicitudes = [solicitud({
      tipo: 'diligencia_personal', desde: '2026-10-21', hasta: '2026-10-21', hora_desde: null, hora_hasta: null,
    })]
    m.tablas.rrhh_eventos_calendario = [fila({})]

    expect(await reintentarEventos(10)).toEqual({ procesados: 0 })

    expect(eventoDe('personal')).toMatchObject({ estado: 'pendiente', intentos: 1, ultimo_error: SIN_SOLICITUD })
    expect(m.crearEvento).not.toHaveBeenCalled()
  })

  it('tras reconciliar, lo que la corrida no tocó del lote pasa al final, con condición', async () => {
    m.tablas.rrhh_eventos_calendario = [
      fila({ destino: 'personal' }), fila({ destino: 'compartido', calendar_id: COMPARTIDO }),
    ]
    m.crearEvento.mockResolvedValue({ ok: false, error: 'Google Calendar no está autorizado.', sinPermiso: true })

    expect(await reintentarEventos(10)).toEqual({ procesados: 1 })

    expect(m.crearEvento).toHaveBeenCalledTimes(1)
    const otra = eventos().find(f => f.intentos === 0)!
    expect(otra).toMatchObject({ estado: 'pendiente', actualizado_el: AHORA.toISOString() })
    // El toque se escribe solo si la fila sigue como se leyó del lote (estado e intentos).
    const toques = m.consultas.filter(c => c.op === 'update' && Object.keys(c.payload).join() === 'actualizado_el')
    const toqueDeLaOtra = toques.find(t => t.filtros.includes(`eq:id=${otra.id}`))!
    expect(toqueDeLaOtra.filtros).toEqual(expect.arrayContaining(['eq:estado=pendiente', 'eq:intentos=0']))
  })

  it('una empresa sin tenant no frena la cola: sus filas pasan al final', async () => {
    m.tenantDeEmpresa.mockResolvedValue(null)
    m.tablas.rrhh_eventos_calendario = [fila({})]

    expect(await reintentarEventos(10)).toEqual({ procesados: 0 })

    expect(m.crearEvento).not.toHaveBeenCalled()
    expect(eventoDe('personal')).toMatchObject({ estado: 'pendiente', intentos: 0, actualizado_el: AHORA.toISOString() })
    // Con condición: si otra corrida la cambió en el medio, el toque no la pisa.
    const toque = m.consultas.find(c => c.op === 'update' && Object.keys(c.payload).join() === 'actualizado_el')!
    expect(toque.filtros).toEqual(expect.arrayContaining(['eq:estado=pendiente', 'eq:intentos=0']))
  })

  it('una lectura de la cola que falla no lanza ni filtra el mensaje', async () => {
    m.fallas.add('select:rrhh_eventos_calendario')

    expect(await reintentarEventos(10)).toEqual({ procesados: 0 })

    expect(consola).toHaveBeenCalled()
    consolaLimpia()
  })

  it('una solicitud que falla no frena a las siguientes', async () => {
    m.tablas.rrhh_solicitudes = [solicitud(), solicitud({ id: SOL2 })]
    m.tablas.rrhh_eventos_calendario = [
      fila({}), fila({ solicitud_id: SOL2, actualizado_el: '2026-10-02T00:00:00.000Z' }),
    ]
    m.tenantDeEmpresa.mockRejectedValueOnce(new Error('secreto de la base'))

    expect(await reintentarEventos(10)).toEqual({ procesados: 1 })

    expect(eventoDe('personal', SOL2)).toMatchObject({ estado: 'creado' })
    // La que falló no gasta su intento: pasa al final de la cola.
    expect(eventoDe('personal', SOL)).toMatchObject({ estado: 'pendiente', intentos: 0, actualizado_el: AHORA.toISOString() })
    consolaLimpia()
  })
})

describe('el cron sin empresas activas: la corrida no puede empezar, y se ve', () => {
  const MENSAJE = '[permisos-guiados] Google Calendar: la sincronización se cortó en la etapa'
  const casos = [
    ['sin empresas activas', () => m.getEmpresas.mockResolvedValue([]), SIN_EMPRESAS_ACTIVAS],
    ['no se pueden leer las empresas', () => m.getEmpresas.mockRejectedValue(new Error('secreto de la base')), EMPRESAS_ILEGIBLES],
  ] as const

  it.each(casos)('reintentarEventos: %s => errorDeCorrida, y no lee la cola', async (_n, preparar, texto) => {
    preparar()
    m.tablas.rrhh_eventos_calendario = [{
      id: crypto.randomUUID(), solicitud_id: SOL, empresa_id: EMPRESA_A, destino: 'personal',
      estado: 'pendiente', intentos: 0, actualizado_el: ANTES,
    }]

    expect(await reintentarEventos(10)).toEqual({ procesados: 0, errorDeCorrida: texto })

    expect(m.consultas).toEqual([])
    expect(m.crearEvento).not.toHaveBeenCalled()
    expect(consola.mock.calls).toEqual([[MENSAJE, 'leer las empresas activas']])
    consolaLimpia()
  })

  it.each(casos)('barrerSolicitudesSinEventos: %s => errorDeCorrida, y no lee nada', async (_n, preparar, texto) => {
    preparar()

    expect(await barrerSolicitudesSinEventos(10)).toEqual({ barridas: 0, errorDeCorrida: texto })

    expect(m.consultas).toEqual([])
    expect(consola.mock.calls).toEqual([[MENSAJE, 'leer las empresas activas']])
  })

  it('el texto de configuración lo dice, y con empresas activas no hay marca', async () => {
    expect(SIN_EMPRESAS_ACTIVAS).toMatch(/configuración/)
    expect(await reintentarEventos(10)).toEqual({ procesados: 0 })
    expect(await barrerSolicitudesSinEventos(10)).toEqual({ barridas: 0 })
  })
})

describe('barrerSolicitudesSinEventos', () => {
  const RECIENTE = '2026-10-20T10:00:00.000Z'
  const DESDE = '2026-10-07T15:00:00.000Z'
  const lecturaDeSolicitudes = () => m.consultas.find(c => c.tabla === 'rrhh_solicitudes' && c.op === 'select')!

  it('sincroniza las aprobadas recientes que no tienen filas en la cola, y no las que ya tienen', async () => {
    m.tablas.rrhh_solicitudes = [
      solicitud({ updated_at: RECIENTE }),
      solicitud({ id: SOL2, updated_at: RECIENTE }),
    ]
    m.tablas.rrhh_eventos_calendario = [{
      id: crypto.randomUUID(), solicitud_id: SOL2, empresa_id: EMPRESA_A, destino: 'personal',
      google_event_id: 'ya', calendar_id: 'primary', estado: 'creado', intentos: 1, ultimo_error: null,
      actualizado_el: ANTES,
    }]

    expect(await barrerSolicitudesSinEventos(10)).toEqual({ barridas: 1 })

    expect(eventoDe('personal', SOL)).toMatchObject({ estado: 'creado', empresa_id: EMPRESA_A })
    expect(eventoDe('compartido', SOL)).toMatchObject({ estado: 'creado' })
    // La que ya tenía filas la atiende el reintento, no el barrido.
    expect(eventos().filter(f => f.solicitud_id === SOL2)).toHaveLength(1)
    expect(m.crearEvento).toHaveBeenCalledTimes(2)
    // La lectura de la cola pide solo las solicitudes del lote.
    const cola = m.consultas.find(c => c.tabla === 'rrhh_eventos_calendario' && c.op === 'select')!
    expect(cola.filtros).toEqual([`in:solicitud_id=[${SOL}|${SOL2}]`])
  })

  it('lee solo guiadas aprobadas o registradas de la ventana, las más recientes primero y con tope', async () => {
    expect(await barrerSolicitudesSinEventos(5000)).toEqual({ barridas: 0 })

    const lectura = lecturaDeSolicitudes()
    expect(lectura.filtros).toEqual([
      `in:empresa_id=[${EMPRESA_A}|${EMPRESA_B}]`, 'eq:flujo=2', 'in:estado=[aprobada|registrada]', `gte:updated_at=${DESDE}`,
    ])
    expect(lectura.orden).toEqual(['updated_at:desc', 'id:asc'])
    expect(lectura.limite).toBe(MAX_LOTE)
    expect(VENTANA_BARRIDO_DIAS).toBe(14)
  })

  it('respeta un límite menor que el lote', async () => {
    m.tablas.rrhh_solicitudes = [
      solicitud({ updated_at: '2026-10-19T00:00:00.000Z' }),
      solicitud({ id: SOL2, updated_at: RECIENTE }),
    ]

    expect(await barrerSolicitudesSinEventos(1)).toEqual({ barridas: 1 })

    expect(lecturaDeSolicitudes().limite).toBe(1)
    expect(eventos().every(f => f.solicitud_id === SOL2)).toBe(true)
  })

  it('fuera de la ventana, de la vía de siempre o sin aprobar no se barre', async () => {
    m.tablas.rrhh_solicitudes = [
      solicitud({ updated_at: '2026-10-07T14:59:59.000Z' }),
      solicitud({ id: SOL2, updated_at: RECIENTE, flujo: 1 }),
      solicitud({ id: SOL_B, updated_at: RECIENTE, estado: 'pendiente_rrhh' }),
    ]

    expect(await barrerSolicitudesSinEventos(10)).toEqual({ barridas: 0 })

    expect(m.crearEvento).not.toHaveBeenCalled()
    expect(eventos()).toEqual([])
  })

  it('una registrada (salida por trabajo) también se barre', async () => {
    m.tablas.rrhh_solicitudes = [solicitud({
      tipo: 'salida_trabajo', estado: 'registrada', desde: '2026-10-21', hasta: '2026-10-21',
      hora_desde: '09:00', hora_hasta: '11:00', destino: 'Banco', updated_at: RECIENTE,
    })]

    expect(await barrerSolicitudesSinEventos(10)).toEqual({ barridas: 1 })

    expect(eventoDe('personal')).toMatchObject({ estado: 'creado' })
  })

  it('cada evento barrido queda en la empresa del EMPLEADO de su solicitud', async () => {
    m.tablas.rrhh_solicitudes = [solicitud({ id: SOL_B, employee_id: LUIS, updated_at: RECIENTE })]

    expect(await barrerSolicitudesSinEventos(10)).toEqual({ barridas: 1 })

    expect(eventoDe('personal', SOL_B)).toMatchObject({ empresa_id: EMPRESA_B, estado: 'creado' })
    expect(m.crearEvento.mock.calls.map(c => c[0].tenant.empresa_id)).toEqual([EMPRESA_B])
  })

  it('un límite inválido no lee nada', async () => {
    for (const limite of [0, -1, 1.5, Number.NaN]) {
      expect(await barrerSolicitudesSinEventos(limite)).toEqual({ barridas: 0 })
    }
    expect(m.consultas).toEqual([])
  })

  it('una lectura que falla no lanza, no sincroniza nada y no filtra el mensaje', async () => {
    m.tablas.rrhh_solicitudes = [solicitud({ updated_at: RECIENTE })]
    for (const falla of ['select:rrhh_solicitudes', 'select:rrhh_eventos_calendario']) {
      m.fallas.clear()
      m.fallas.add(falla)
      consola.mockClear()

      expect(await barrerSolicitudesSinEventos(10)).toEqual({ barridas: 0 })

      expect(consola).toHaveBeenCalled()
      consolaLimpia()
    }
    expect(m.crearEvento).not.toHaveBeenCalled()
  })
})
