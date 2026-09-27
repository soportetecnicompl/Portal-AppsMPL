import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ambitoUna, ambitoVarias, type Ambito } from '@/lib/empresas/ambito'

/**
 * Los tickets EJERCITADOS, con el mismo molde que lib/it-manager/actions-consolidado.test.ts.
 *
 * Fija dos cosas que un test de forma no prueba:
 *
 *   1. `logTicket` estaba ROTO: no ponía NINGÚN `empresa_id` en `activity_log`, así que con la
 *      columna NOT NULL desde la Task 3 ese insert fallaba con 23502 en CUALQUIER ámbito —crear,
 *      editar, borrar y comentar tickets, y también el alta pública de Soporte—. Los tests de
 *      "la bitácora" comprueban que el insert de `activity_log` lleva la empresa correcta.
 *   2. Un comentario no puede colgarse de un ticket de otra empresa: `ticket_comments` tiene su
 *      PROPIA `empresa_id` (Task 3, no derivada de `tickets` por FK), así que sin leer el ticket
 *      primero no hay de dónde sacarla.
 *
 * El doble de Supabase registra la cadena de llamadas y devuelve lo que se le diga.
 */

// ── El doble de Supabase (mismo molde que actions-consolidado.test.ts) ──────────

interface Respuesta {
  data: unknown[] | null
  error: { message: string; code?: string } | null
  count?: number
}

const lecturas = new Map<string, Respuesta>()
const colas = new Map<string, Respuesta[]>()
const escrituras = new Map<string, Respuesta>()

interface Anotacion {
  tabla: string
  op: 'select' | 'insert' | 'update' | 'delete'
  payload?: unknown
  filtros: string[]
}
let anotaciones: Anotacion[] = []

const OK_ESCRITURA: Respuesta = { data: [{ id: 'tocada' }], error: null }

class BuilderFalso {
  private op: Anotacion['op'] = 'select'
  private payload: unknown
  private filtros: string[] = []
  private anotado = false

  constructor(private tabla: string) {}

  select(_columnas: string, _opciones?: { count?: 'exact'; head?: boolean }) { return this }
  insert(fila: unknown) { this.op = 'insert'; this.payload = fila; return this }
  update(cambios: unknown) { this.op = 'update'; this.payload = cambios; return this }
  delete() { this.op = 'delete'; return this }
  eq(c: string, v: string) { this.filtros.push(`eq:${c}=${v}`); return this }
  neq(c: string, v: string) { this.filtros.push(`neq:${c}=${v}`); return this }
  in(c: string, v: string[]) { this.filtros.push(`in:${c}=[${v.join('|')}]`); return this }
  order() { return this }
  limit() { return this }

  private resolver(): Respuesta {
    if (!this.anotado) {
      this.anotado = true
      anotaciones.push({ tabla: this.tabla, op: this.op, payload: this.payload, filtros: this.filtros })
    }
    if (this.op === 'select') {
      const r = colas.get(this.tabla)?.shift() ?? lecturas.get(this.tabla) ?? { data: [], error: null }
      return { ...r, count: r.count ?? (r.data?.length ?? 0) }
    }
    return escrituras.get(this.tabla) ?? OK_ESCRITURA
  }

  maybeSingle() {
    const r = this.resolver()
    return Promise.resolve({ data: (r.data ?? [])[0] ?? null, error: r.error })
  }

  then(resolver: (r: unknown) => unknown) {
    return Promise.resolve(this.resolver()).then(resolver)
  }
}

vi.mock('@/lib/supabase/server', () => ({
  getSupabase: () => ({ from: (t: string) => new BuilderFalso(t) }),
}))

let ambitoActual: Ambito = ambitoUna('e-A')
vi.mock('./guard', () => ({
  requireITManagerPerms: () => Promise.resolve({
    email: 'tecnico@mpl.hn',
    perms: { role: 'admin', canCreate: true, canEdit: true, canDelete: true, canTicket: true },
    esAdmin: true,
    rolDB: null,
    ambito: ambitoActual,
    empresas: [],
    puedeVerConsolidado: true,
  }),
}))

let sesionActual: { email: string; name?: string } | null = { email: 'ana@mpl.hn', name: 'Ana Prueba' }
vi.mock('@/auth', () => ({
  auth: () => Promise.resolve(sesionActual ? { user: sesionActual } : null),
}))

let empresaSolicitante: string | null = 'e-A'
vi.mock('@/lib/empresas/guard', () => ({
  empresaDelSolicitante: () => Promise.resolve(empresaSolicitante),
}))

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('./realtime', () => ({ notifyITManagerChange: () => Promise.resolve() }))

const { createTicket, createTicketPublic, updateTicket, deleteTicket, addComment } =
  await import('./ticket-actions')

const ID_A = '11111111-1111-4111-8111-111111111111'
const ID_B = '22222222-2222-4222-8222-222222222222'

/** Los renglones de bitácora que la acción llegó a insertar. */
function bitacora() {
  return anotaciones
    .filter(a => a.tabla === 'activity_log' && a.op === 'insert')
    .map(a => a.payload as Record<string, unknown>)
}

const escrituraSobre = (tabla: string) =>
  anotaciones.filter(a => a.tabla === tabla && a.op !== 'select')

beforeEach(() => {
  lecturas.clear()
  colas.clear()
  escrituras.clear()
  anotaciones = []
  ambitoActual = ambitoUna('e-A')
  sesionActual = { email: 'ana@mpl.hn', name: 'Ana Prueba' }
  empresaSolicitante = 'e-A'
  // `numeroDe` lee `tickets` después del insert: por defecto un ticket con número.
  lecturas.set('tickets', { data: [{ number: 42 }], error: null })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

// ── El Critical: logTicket funciona ─────────────────────────────────────────────

describe('logTicket ya no está roto: pone empresa_id en activity_log', () => {
  it('createTicket deja el renglón de bitácora con la empresa del ámbito activo', async () => {
    ambitoActual = ambitoUna('e-A')

    const res = await createTicket({ title: 'Impresora atascada', type: 'soporte' })

    expect(res.success).toBe(true)
    expect(res.number).toBe(42)
    expect(bitacora()).toHaveLength(1)
    expect(bitacora()[0].empresa_id).toBe('e-A')
    expect(bitacora()[0].type).toBe('ticket_create')
  })

  it('createTicketPublic (alta desde Soporte, sin ámbito) deja el renglón con la empresa del SOLICITANTE', async () => {
    // Nadie llamó a requireITManagerPerms acá: la empresa sale de empresaDelSolicitante, resuelta
    // por correo ANTES de que exista ningún ámbito.
    empresaSolicitante = 'e-B'

    const res = await createTicketPublic({ title: 'No entro a mi correo', type: 'acceso', sede: 'TGU' })

    expect(res.number).toBe(42)
    expect(bitacora()).toHaveLength(1)
    expect(bitacora()[0].empresa_id).toBe('e-B')
    // El ticket en sí también lleva la empresa del solicitante, no una adivinada.
    const insertTicket = anotaciones.find(a => a.tabla === 'tickets' && a.op === 'insert')
    expect((insertTicket?.payload as Record<string, unknown>).empresa_id).toBe('e-B')
  })

  it('createTicketPublic sin fila en employees no inventa una empresa', async () => {
    empresaSolicitante = null

    const res = await createTicketPublic({ title: 'Algo', type: 'soporte', sede: 'TGU' })

    expect(res.error).toMatch(/padrón/i)
    expect(anotaciones.filter(a => a.tabla === 'tickets')).toEqual([])
    expect(bitacora()).toEqual([])
  })

  it('updateTicket deja el renglón con la empresa del TICKET leído, no la del ámbito', async () => {
    ambitoActual = ambitoVarias(['e-A', 'e-B'])
    lecturas.set('tickets', {
      data: [{ empresa_id: 'e-B', number: 7, title: 'x', status: 'abierto', priority: 'media', type: 'soporte', employee_id: null }],
      error: null,
    })

    const res = await updateTicket(ID_A, { status: 'en_progreso' })

    expect(res).toEqual({ success: true })
    expect(bitacora()[0].empresa_id).toBe('e-B')
  })

  it('deleteTicket deja el renglón con la empresa del ticket leído ANTES de borrar', async () => {
    lecturas.set('tickets', { data: [{ empresa_id: 'e-A', number: 9, title: 'Viejo' }], error: null })

    expect(await deleteTicket(ID_A)).toEqual({ success: true })
    expect(bitacora()[0].empresa_id).toBe('e-A')
    expect(bitacora()[0].type).toBe('ticket_delete')
  })

  it('un ticket fuera del ámbito no se borra y no deja renglón de bitácora', async () => {
    lecturas.set('tickets', { data: [], error: null })

    const res = await deleteTicket(ID_A)

    expect(res.error).toMatch(/no existe o está fuera de tu ámbito/i)
    expect(escrituraSobre('tickets')).toEqual([])
    expect(bitacora()).toEqual([])
  })
})

// ── Important: un comentario no puede colgarse de un ticket de otra empresa ─────

describe('addComment', () => {
  it('rechaza un ticket_id que no existe en el ámbito, y no inserta nada', async () => {
    ambitoActual = ambitoUna('e-A')
    lecturas.set('tickets', { data: [], error: null }) // fuera de ámbito o inexistente

    const res = await addComment({ ticket_id: ID_A, message: 'hola' })

    expect(res.error).toMatch(/no existe o está fuera de tu ámbito/i)
    expect(escrituraSobre('ticket_comments')).toEqual([])
    expect(bitacora()).toEqual([])
  })

  it('el comentario hereda la empresa del TICKET, no la del ámbito activo (consolidado)', async () => {
    ambitoActual = ambitoVarias(['e-A', 'e-B'])
    lecturas.set('tickets', {
      data: [{ empresa_id: 'e-B', number: 3, employee_id: null }],
      error: null,
    })

    const res = await addComment({ ticket_id: ID_A, message: 'Reviso mañana' })

    expect(res).toEqual({ success: true })
    const insertComentario = anotaciones.find(a => a.tabla === 'ticket_comments' && a.op === 'insert')
    expect((insertComentario?.payload as Record<string, unknown>).empresa_id).toBe('e-B')
    expect(bitacora()[0].empresa_id).toBe('e-B')
    expect(bitacora()[0].type).toBe('ticket_comment')
  })
})

// ── El cruce del §2, mirado desde el ticket y su empleado ───────────────────────

describe('no hay cruces entre empresas en el ticket y su empleado', () => {
  it('createTicket rechaza un employee_id de otra empresa', async () => {
    ambitoActual = ambitoUna('e-A')
    lecturas.set('employees', { data: [{ empresa_id: 'e-B' }], error: null })

    const res = await createTicket({ title: 'Onboarding', type: 'acceso', employee_id: ID_B })

    expect(res.error).toMatch(/empresas distintas/i)
    expect(anotaciones.filter(a => a.tabla === 'tickets' && a.op === 'insert')).toEqual([])
    expect(bitacora()).toEqual([])
  })

  it('updateTicket rechaza reasignar a un employee_id de otra empresa', async () => {
    ambitoActual = ambitoVarias(['e-A', 'e-B'])
    lecturas.set('tickets', {
      data: [{ empresa_id: 'e-A', number: 5, title: 'x', status: 'abierto', priority: 'media', type: 'soporte', employee_id: null }],
      error: null,
    })
    lecturas.set('employees', { data: [{ empresa_id: 'e-B' }], error: null })

    const res = await updateTicket(ID_A, { employee_id: ID_B })

    expect(res.error).toMatch(/empresas distintas/i)
    expect(escrituraSobre('tickets')).toEqual([])
    expect(bitacora()).toEqual([])
  })
})
