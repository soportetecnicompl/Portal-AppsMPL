import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ambitoUna, type Ambito } from '@/lib/empresas/ambito'

/**
 * Completar una tarea de IT desde la tarjeta del onboarding.
 *
 * Lo que se fija acá: las reglas de rechazo (valor, carril, clase, ticket, estado, ámbito) NO
 * escriben nada, y el flujo feliz resuelve el ticket al final, porque el motor deriva la tarea
 * `ticket` del estado del ticket.
 */

interface Respuesta { data: unknown[] | null; error: { message: string } | null }
const colas = new Map<string, Respuesta[]>()
const lecturas = new Map<string, Respuesta>()
let escrituraRota: string | null = null

interface Anotacion { tabla: string; op: string; payload?: unknown; filtros: string[] }
let anotaciones: Anotacion[] = []

class BuilderFalso {
  private op = 'select'
  private payload: unknown
  private filtros: string[] = []
  constructor(private tabla: string) {}
  select() { return this }
  update(c: unknown) { this.op = 'update'; this.payload = c; return this }
  eq(c: string, v: unknown) { this.filtros.push(`eq:${c}=${String(v)}`); return this }
  in(c: string, v: string[]) { this.filtros.push(`in:${c}=[${v.join('|')}]`); return this }
  private resolver(): Respuesta {
    anotaciones.push({ tabla: this.tabla, op: this.op, payload: this.payload, filtros: this.filtros })
    if (this.op === 'select') {
      return colas.get(this.tabla)?.shift() ?? lecturas.get(this.tabla) ?? { data: [], error: null }
    }
    if (escrituraRota === this.tabla) return { data: null, error: { message: 'boom' } }
    return { data: [{ id: 'tocada' }], error: null }
  }
  maybeSingle() {
    const r = this.resolver()
    return Promise.resolve({ data: (r.data ?? [])[0] ?? null, error: r.error })
  }
  then(res: (r: unknown) => unknown) { return Promise.resolve(this.resolver()).then(res) }
}

vi.mock('@/lib/supabase/server', () => ({
  getSupabase: () => ({ from: (t: string) => new BuilderFalso(t) }),
}))

let ambitoActual: Ambito = ambitoUna('e-A')
let perms = { role: 'admin', canCreate: true, canEdit: true, canDelete: true, canTicket: true }
vi.mock('./guard', () => ({
  requireITManagerPerms: () => Promise.resolve({
    email: 'tecnico@mpl.hn', perms, esAdmin: true, rolDB: null,
    ambito: ambitoActual, empresas: [], puedeVerConsolidado: true,
  }),
}))

const addComment = vi.fn()
const updateTicket = vi.fn()
vi.mock('./ticket-actions', () => ({
  addComment: (...a: unknown[]) => addComment(...a),
  updateTicket: (...a: unknown[]) => updateTicket(...a),
}))

const asignarConVinculados = vi.fn()
const assignLicense = vi.fn()
vi.mock('./actions', () => ({
  asignarConVinculados: (...a: unknown[]) => asignarConVinculados(...a),
  assignLicense: (...a: unknown[]) => assignLicense(...a),
}))

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

const { completarTareaIt, asignarEquipoIt, asignarLicenciasIt } = await import('./onboarding-tarjeta-actions')

const T = '11111111-1111-4111-8111-111111111111'
const TK = '22222222-2222-4222-8222-222222222222'
const P = '33333333-3333-4333-8333-333333333333'

const tarea = (o: Record<string, unknown> = {}) => ({
  id: T, proceso_id: P, empresa_id: 'e-A', carril: 'it', clase: 'ticket', clave: 'correo', ticket_id: TK, ...o,
})
const ticket = (status = 'abierto', o: Record<string, unknown> = {}) => ({ id: TK, empresa_id: 'e-A', status, ...o })

function cola(tabla: string, fila: unknown | null) {
  colas.set(tabla, [{ data: fila ? [fila] : [], error: null }])
}
const escrituras = () => anotaciones.filter(a => a.op !== 'select')

beforeEach(() => {
  colas.clear(); lecturas.clear(); anotaciones = []; escrituraRota = null
  ambitoActual = ambitoUna('e-A')
  perms = { role: 'admin', canCreate: true, canEdit: true, canDelete: true, canTicket: true }
  addComment.mockReset().mockResolvedValue({ success: true })
  updateTicket.mockReset().mockResolvedValue({ success: true })
  asignarConVinculados.mockReset().mockResolvedValue({ success: true })
  assignLicense.mockReset().mockResolvedValue({ success: true })
})

describe('completarTareaIt: rechazos sin escribir', () => {
  it.each(['', '   ', '\n\t'])('valor vacío (%j) → error', async v => {
    cola('rrhh_proceso_tareas', tarea()); cola('tickets', ticket())
    const r = await completarTareaIt(T, v)
    expect(r.ok).toBe(false)
    expect(escrituras()).toEqual([])
    expect(addComment).not.toHaveBeenCalled()
    expect(updateTicket).not.toHaveBeenCalled()
  })

  it('valor de más de 500 caracteres → error', async () => {
    cola('rrhh_proceso_tareas', tarea()); cola('tickets', ticket())
    const r = await completarTareaIt(T, 'x'.repeat(501))
    expect(r).toMatchObject({ ok: false })
    expect(escrituras()).toEqual([])
  })

  it.each(['resuelto', 'cancelado'])('ticket %s → error y cero escrituras', async estado => {
    cola('rrhh_proceso_tareas', tarea()); cola('tickets', ticket(estado))
    const r = await completarTareaIt(T, 'ana@mpl.hn')
    expect(r.ok).toBe(false)
    expect(escrituras()).toEqual([])
    expect(addComment).not.toHaveBeenCalled()
    expect(updateTicket).not.toHaveBeenCalled()
  })

  it('tarea de otra empresa (fuera del ámbito) → error', async () => {
    colas.set('rrhh_proceso_tareas', [{ data: [], error: null }]) // el ámbito no la deja ver
    const r = await completarTareaIt(T, 'ana@mpl.hn')
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/ámbito/) })
    expect(escrituras()).toEqual([])
    expect(anotaciones[0].tabla).toBe('rrhh_proceso_tareas')
  })

  it('tarea del carril rrhh → rechazada', async () => {
    cola('rrhh_proceso_tareas', tarea({ carril: 'rrhh' }))
    const r = await completarTareaIt(T, 'x')
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/IT/) })
    expect(escrituras()).toEqual([])
  })

  it('clase distinta de ticket → rechazada', async () => {
    cola('rrhh_proceso_tareas', tarea({ clase: 'derivada' }))
    const r = await completarTareaIt(T, 'x')
    expect(r.ok).toBe(false)
    expect(escrituras()).toEqual([])
  })

  it('sin ticket_id → mensaje claro', async () => {
    cola('rrhh_proceso_tareas', tarea({ ticket_id: null }))
    const r = await completarTareaIt(T, 'x')
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/ticket/i) })
    expect(escrituras()).toEqual([])
  })

  it('sin permiso de tickets → error', async () => {
    perms = { ...perms, canTicket: false }
    const r = await completarTareaIt(T, 'x')
    expect(r.ok).toBe(false)
    expect(anotaciones).toEqual([])
  })

  it('ticket de otra empresa que la tarea → error', async () => {
    cola('rrhh_proceso_tareas', tarea()); cola('tickets', ticket('abierto', { empresa_id: 'e-B' }))
    const r = await completarTareaIt(T, 'x')
    expect(r.ok).toBe(false)
    expect(escrituras()).toEqual([])
  })
})

describe('completarTareaIt: flujo feliz y fallos a medias', () => {
  it('guarda el valor, comenta en el ticket y lo resuelve, en ese orden', async () => {
    cola('rrhh_proceso_tareas', tarea()); cola('tickets', ticket('en_progreso'))
    const orden: string[] = []
    addComment.mockImplementation(async () => { orden.push('comentario'); return { success: true } })
    updateTicket.mockImplementation(async () => { orden.push('resuelto'); return { success: true } })

    const r = await completarTareaIt(T, '  ana.perez@mpl.hn  ')

    expect(r).toEqual({ ok: true })
    const w = escrituras()
    expect(w).toHaveLength(1)
    expect(w[0]).toMatchObject({ tabla: 'rrhh_proceso_tareas', op: 'update' })
    expect((w[0].payload as Record<string, unknown>).valor).toBe('ana.perez@mpl.hn')
    expect(addComment).toHaveBeenCalledWith({ ticket_id: TK, message: expect.stringContaining('ana.perez@mpl.hn') })
    expect(updateTicket).toHaveBeenCalledWith(TK, { status: 'resuelto' })
    expect(orden).toEqual(['comentario', 'resuelto'])
  })

  it('no escribe `completada` en la tarea: el estado sale del ticket', async () => {
    cola('rrhh_proceso_tareas', tarea()); cola('tickets', ticket())
    await completarTareaIt(T, 'ok')
    for (const w of escrituras()) expect(w.payload).toEqual({ valor: 'ok' })
  })

  it('si falla guardar el valor, no comenta ni resuelve', async () => {
    cola('rrhh_proceso_tareas', tarea()); cola('tickets', ticket())
    escrituraRota = 'rrhh_proceso_tareas'
    const r = await completarTareaIt(T, 'ok')
    expect(r.ok).toBe(false)
    expect(addComment).not.toHaveBeenCalled()
    expect(updateTicket).not.toHaveBeenCalled()
  })

  it('si falla el comentario, no resuelve el ticket y no da éxito', async () => {
    cola('rrhh_proceso_tareas', tarea()); cola('tickets', ticket())
    addComment.mockResolvedValue({ error: 'no se pudo comentar' })
    const r = await completarTareaIt(T, 'ok')
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining('no se pudo comentar') })
    expect(updateTicket).not.toHaveBeenCalled()
  })

  it('si falla resolver el ticket, no da éxito', async () => {
    cola('rrhh_proceso_tareas', tarea()); cola('tickets', ticket())
    updateTicket.mockResolvedValue({ error: 'sin permiso' })
    const r = await completarTareaIt(T, 'ok')
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining('sin permiso') })
  })
})

describe('asignarEquipoIt / asignarLicenciasIt', () => {
  const proceso = (o: Record<string, unknown> = {}) => ({ id: P, employee_id: 'emp-1', tipo: 'onboarding', estado: 'abierto', ...o })

  it('delegan por cada id con el empleado del proceso y no escriben nada propio', async () => {
    cola('rrhh_procesos', proceso())
    expect(await asignarEquipoIt(P, ['a1', 'a2'])).toEqual({ ok: true })
    expect(asignarConVinculados.mock.calls).toEqual([['a1', 'emp-1'], ['a2', 'emp-1']])

    cola('rrhh_procesos', proceso())
    expect(await asignarLicenciasIt(P, ['l1'])).toEqual({ ok: true })
    expect(assignLicense.mock.calls).toEqual([['l1', 'emp-1']])
    expect(escrituras()).toEqual([])
  })

  it('proceso fuera del ámbito → error sin delegar', async () => {
    colas.set('rrhh_procesos', [{ data: [], error: null }])
    const r = await asignarEquipoIt(P, ['a1'])
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/ámbito/) })
    expect(asignarConVinculados).not.toHaveBeenCalled()
  })

  it.each([
    { tipo: 'offboarding' }, { estado: 'completado' }, { estado: 'cancelado' },
  ])('proceso %j → rechazado', async o => {
    cola('rrhh_procesos', proceso(o))
    expect((await asignarLicenciasIt(P, ['l1'])).ok).toBe(false)
    expect(assignLicense).not.toHaveBeenCalled()
  })

  it('lista vacía → error', async () => {
    cola('rrhh_procesos', proceso())
    expect((await asignarEquipoIt(P, [])).ok).toBe(false)
  })

  it('se detiene en el primer error y lo devuelve', async () => {
    cola('rrhh_procesos', proceso())
    asignarConVinculados.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ error: 'ya está asignado' })
    const r = await asignarEquipoIt(P, ['a1', 'a2', 'a3'])
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining('ya está asignado') })
    expect(asignarConVinculados).toHaveBeenCalledTimes(2)
  })

  it('sin permiso de edición → error', async () => {
    perms = { ...perms, canEdit: false }
    expect((await asignarEquipoIt(P, ['a1'])).ok).toBe(false)
    expect(anotaciones).toEqual([])
  })
})
