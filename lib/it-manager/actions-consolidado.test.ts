import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ambitoUna, ambitoVarias, type Ambito } from '@/lib/empresas/ambito'

/**
 * Las acciones de IT Manager EJERCITADAS, en el ámbito consolidado.
 *
 * ── Por qué este archivo es de comportamiento y no de forma ──
 * `lib/it-manager/actions.test.ts` y `lib/rrhh/ambito-escrituras.test.ts` leen el fuente y fijan
 * propiedades estructurales. Eso alcanzaba mientras el hallazgo fuera "falta una línea", pero los
 * dos bugs que este archivo cubre NO se ven en la forma:
 *
 *   1. El renglón de bitácora se insertaba con la empresa del ÁMBITO. En el consolidado
 *      `empresaParaEscribir` LANZA, así que la mutación se aplicaba y la acción rechazaba después:
 *      fila modificada y error en pantalla. Un test de forma no distingue `db.insertar` de
 *      `db.insertarEnEmpresa` sin volverse una copia del código.
 *   2. Las validaciones de no-cruce comprobaban "está en mi ámbito", no "es de la misma empresa".
 *      Con `tipo: 'varias'` las dos lecturas se filtran con `in(empresa_id, [A,B])`, así que un
 *      empleado de A y un equipo de B pasan LAS DOS. El bug es exactamente que las dos líneas de
 *      validación existen y no sirven; verificar que existen no prueba nada.
 *
 * Y el consolidado no es un caso de borde: `elegirAmbito` lo devuelve por defecto a cualquiera con
 * `puede_ver_consolidado`, y `resolverContextoEmpresa` se lo da a todo super admin. Es lo que ve el
 * usuario principal en cada sesión, con tres empresas activas en producción.
 *
 * El doble de Supabase registra la cadena de llamadas y devuelve lo que se le diga. No se prueba
 * que PostgREST funcione: se prueba qué decide la acción con las filas que lee.
 */

// ── El doble de Supabase ────────────────────────────────────────────────────────

interface Respuesta {
  data: unknown[] | null
  error: { message: string; code?: string } | null
  count?: number
}

/** Lo que devuelve un SELECT sobre cada tabla. */
const lecturas = new Map<string, Respuesta>()
/**
 * Lecturas EN ORDEN sobre una misma tabla, para las acciones que la consultan dos veces con
 * filtros distintos (el padre y los hijos de `assets`, por ejemplo). Se consume una por SELECT y
 * al agotarse cae a `lecturas`.
 */
const colas = new Map<string, Respuesta[]>()
/** Lo que devuelve un INSERT/UPDATE/DELETE sobre cada tabla. Por defecto, una fila tocada. */
const escrituras = new Map<string, Respuesta>()

interface Anotacion {
  tabla: string
  op: 'select' | 'insert' | 'update' | 'delete'
  payload?: unknown
  filtros: string[]
}
let anotaciones: Anotacion[] = []
let rpcs: Array<{ nombre: string; params: unknown }> = []
let errorRpc: { message: string } | null = null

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
  getSupabase: () => ({
    from: (t: string) => new BuilderFalso(t),
    rpc: (nombre: string, params: unknown) => {
      rpcs.push({ nombre, params })
      return Promise.resolve({ data: null, error: errorRpc })
    },
  }),
}))

// El guard hace IO (sesión + permisos + ámbito): se reemplaza por el contexto que cada test pide.
let ambitoActual: Ambito = ambitoVarias(['e-A', 'e-B'])
vi.mock('./guard', () => ({
  requireITManagerPerms: () => Promise.resolve({
    email: 'soportetecnico@mpl.hn',
    perms: { role: 'admin', canCreate: true, canEdit: true, canDelete: true, canTicket: true },
    esAdmin: true,
    rolDB: null,
    ambito: ambitoActual,
    empresas: [],
    puedeVerConsolidado: true,
  }),
}))

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('./realtime', () => ({ notifyITManagerChange: () => Promise.resolve() }))

// La hoja de responsabilidad (Task 6) se sustituye: acá se mide qué DECIDE la acción, no la hoja.
// Por defecto no devuelve nada, así que el resto de los casos no ve `descargo`.
const { solicitarHojaEquipos, anularHojasPendientesDeEquipos, solicitarConstanciaDevolucion } = vi.hoisted(() => ({
  solicitarHojaEquipos: vi.fn(),
  anularHojasPendientesDeEquipos: vi.fn(),
  solicitarConstanciaDevolucion: vi.fn(),
}))
vi.mock('@/lib/firma/hoja-equipos-server', () => ({
  solicitarHojaEquipos, anularHojasPendientesDeEquipos, solicitarConstanciaDevolucion,
}))

const {
  assignAsset, assignLicense, revokeLicense, updateAsset, deleteAsset, deleteEmployee,
  asignarConVinculados, vincularEquipos, confirmOnboarding, confirmOffboarding,
} = await import('./actions')

// uuids válidos de verdad: `idSchema` es `z.string().uuid()` y zod 4 comprueba el nibble de
// versión y el de variante, así que `1111…1111` NO pasa.
const ID_A = '11111111-1111-4111-8111-111111111111'
const ID_B = '22222222-2222-4222-8222-222222222222'
const ID_C = '33333333-3333-4333-8333-333333333333'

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
  rpcs = []
  errorRpc = null
  ambitoActual = ambitoVarias(['e-A', 'e-B'])
  solicitarHojaEquipos.mockReset().mockResolvedValue(undefined)
  anularHojasPendientesDeEquipos.mockReset().mockResolvedValue(undefined)
  solicitarConstanciaDevolucion.mockReset().mockResolvedValue(undefined)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

// ── El Critical: la bitácora en consolidado ─────────────────────────────────────

describe('la bitácora se escribe en la empresa de la FILA AFECTADA', () => {
  it('updateAsset funciona en consolidado y deja el renglón en la empresa del equipo', async () => {
    // Antes: `db.insertar` → `empresaParaEscribir({tipo:'varias'})` → throw. El equipo quedaba
    // actualizado y la acción rechazaba con una excepción cruda.
    lecturas.set('assets', { data: [{ empresa_id: 'e-B', brand: 'Dell', model: 'XPS' }], error: null })

    const res = await updateAsset(ID_A, { brand: 'HP' })

    expect(res).toEqual({ success: true })
    expect(bitacora()).toHaveLength(1)
    // `e-B` y no `e-A`: la empresa es la del equipo, no la primera del ámbito ni la activa.
    expect(bitacora()[0].empresa_id).toBe('e-B')
    expect(bitacora()[0].type).toBe('asset_update')
  })

  it('deleteEmployee conserva la empresa leída ANTES de borrar la fila', async () => {
    lecturas.set('employees', {
      data: [{ empresa_id: 'e-B', first_name: 'Ana', last_name: 'Prueba', email: 'ana@mpl.hn' }],
      error: null,
    })

    expect(await deleteEmployee(ID_A)).toEqual({ success: true })
    expect(bitacora()[0].empresa_id).toBe('e-B')
  })

  it('deleteEmployee de alguien con firmas dice por qué no se puede, sin el nombre del constraint', async () => {
    lecturas.set('employees', {
      data: [{ empresa_id: 'e-B', first_name: 'Ana', last_name: 'Prueba', email: 'ana@mpl.hn' }],
      error: null,
    })
    escrituras.set('employees', {
      data: null,
      error: {
        code: '23503',
        message: 'update or delete on table "employees" violates foreign key constraint ' +
          '"rrhh_solicitudes_firma_employee_id_fkey" on table "rrhh_solicitudes_firma"',
      },
    })

    const r = await deleteEmployee(ID_A)
    expect(r.error).toMatch(/firma/i)
    expect(r.error).not.toContain('rrhh_solicitudes_firma')
    expect(bitacora()).toEqual([])
  })

  it('deleteEmployee con otro 23503 conserva el mensaje genérico', async () => {
    lecturas.set('employees', {
      data: [{ empresa_id: 'e-B', first_name: 'Ana', last_name: 'Prueba', email: 'ana@mpl.hn' }],
      error: null,
    })
    escrituras.set('employees', {
      data: null,
      error: { code: '23503', message: 'violates foreign key constraint "otra_fkey" on table "otra"' },
    })

    expect((await deleteEmployee(ID_A)).error).not.toMatch(/firma/i)
  })

  it('con UNA empresa el renglón sigue siendo el de la fila, que es la misma', async () => {
    ambitoActual = ambitoUna('e-A')
    lecturas.set('assets', { data: [{ empresa_id: 'e-A', brand: 'Dell', model: 'XPS' }], error: null })

    expect(await updateAsset(ID_A, { brand: 'HP' })).toEqual({ success: true })
    expect(bitacora()[0].empresa_id).toBe('e-A')
  })

  it('una empresa FUERA del ámbito no se escribe, y no tumba la mutación', async () => {
    // No es alcanzable con datos sanos —la fila se leyó con ámbito—, pero es la garantía que
    // sostiene que `insertarEnEmpresa` no sea un agujero: la empresa la valida `alcanzaAEmpresa`.
    lecturas.set('assets', { data: [{ empresa_id: 'e-AJENA', brand: 'Dell', model: 'XPS' }], error: null })

    expect(await updateAsset(ID_A, { brand: 'HP' })).toEqual({ success: true })
    expect(escrituraSobre('activity_log')).toEqual([])
    expect(console.error).toHaveBeenCalled()
  })
})

// ── Important 1: el cruce del §2, que el ámbito no cierra ───────────────────────

describe('no hay cruces entre empresas, tampoco en consolidado', () => {
  it('assignAsset rechaza un equipo de B para una persona de A', async () => {
    lecturas.set('employees', { data: [{ empresa_id: 'e-A', first_name: 'Ana', last_name: 'Prueba' }], error: null })
    lecturas.set('assets', { data: [{ empresa_id: 'e-B', brand: 'Dell', model: 'XPS', assigned_to_id: null }], error: null })

    const res = await assignAsset(ID_A, ID_B)

    expect(res.error).toMatch(/empresas distintas/i)
    expect(res.success).toBeUndefined()
    // Y lo corta ANTES de escribir: ni el equipo se movió ni quedó renglón de bitácora.
    expect(escrituraSobre('assets')).toEqual([])
    expect(bitacora()).toEqual([])
  })

  it('assignAsset sí asigna cuando las dos filas son de la misma empresa', async () => {
    lecturas.set('employees', { data: [{ empresa_id: 'e-B', first_name: 'Ana', last_name: 'Prueba' }], error: null })
    lecturas.set('assets', { data: [{ empresa_id: 'e-B', brand: 'Dell', model: 'XPS', assigned_to_id: null }], error: null })

    expect(await assignAsset(ID_A, ID_B)).toEqual({ success: true })
    expect(bitacora()[0].empresa_id).toBe('e-B')
    expect(bitacora()[0].type).toBe('asset_assign')
  })

  it('assignLicense rechaza una licencia de B para una persona de A', async () => {
    lecturas.set('employees', { data: [{ empresa_id: 'e-A', first_name: 'Ana', last_name: 'Prueba' }], error: null })
    lecturas.set('licenses', { data: [{ empresa_id: 'e-B', name: 'Office', total_units: 10 }], error: null })

    expect((await assignLicense(ID_A, ID_B)).error).toMatch(/empresas distintas/i)
    expect(escrituraSobre('license_assignments')).toEqual([])
  })

  it('assignLicense en consolidado escribe la asignación con la empresa de la LICENCIA', async () => {
    // Antes reventaba con `empresaParaEscribir(ambito)` en el propio insert, así que asignar una
    // licencia desde "Todas las empresas" era imposible: excepción cruda antes de insertar nada.
    lecturas.set('employees', { data: [{ empresa_id: 'e-B', first_name: 'Ana', last_name: 'Prueba' }], error: null })
    lecturas.set('licenses', { data: [{ empresa_id: 'e-B', name: 'Office', total_units: 10 }], error: null })
    lecturas.set('license_assignments', { data: [], error: null, count: 0 })

    expect(await assignLicense(ID_A, ID_B)).toEqual({ success: true })
    const insert = escrituraSobre('license_assignments')[0].payload as Record<string, unknown>
    expect(insert.empresa_id).toBe('e-B')
    expect(bitacora()[0].empresa_id).toBe('e-B')
  })

  it('vincularEquipos rechaza colgar un equipo de B de un padre de A', async () => {
    // Dos lecturas de `assets` en orden: primero el padre, después los hijos. El conteo de hijos
    // CUADRA (uno pedido, uno leído): lo que corta es la empresa, no el conteo.
    colas.set('assets', [
      { data: [{ empresa_id: 'e-A', brand: 'Dock', model: 'D6000', serie: 'S1' }], error: null },
      { data: [{ id: ID_C, empresa_id: 'e-B', brand: 'Monitor', model: 'U2720', serie: 'S2' }], error: null },
    ])

    const res = await vincularEquipos({ padre_id: ID_B, hijos: [ID_C] })

    expect(res.error).toMatch(/misma empresa/i)
    expect(escrituraSobre('assets')).toEqual([])
  })

  it('asignarConVinculados rechaza un conjunto repartido entre dos empresas', async () => {
    // El padre es de e-A y el hijo de e-B: el UPDATE es en bloque con `in`, así que asignaría el
    // equipo ajeno junto con el resto.
    lecturas.set('employees', { data: [{ empresa_id: 'e-A', first_name: 'Ana', last_name: 'Prueba' }], error: null })
    colas.set('assets', [
      { data: [{ id: ID_B, empresa_id: 'e-A', brand: 'Laptop', model: 'XPS', serie: 'S1', parent_id: null, assigned_to_id: null }], error: null },
      { data: [{ id: ID_C, empresa_id: 'e-B', brand: 'Monitor', model: 'U2720', serie: 'S2', parent_id: ID_B, assigned_to_id: null }], error: null },
    ])

    const res = await asignarConVinculados(ID_B, ID_A)

    expect(res.error).toMatch(/otra empresa/i)
    expect(escrituraSobre('assets')).toEqual([])
  })

  it('asignarConVinculados sí mueve el conjunto cuando todo es de la misma empresa', async () => {
    lecturas.set('employees', { data: [{ empresa_id: 'e-B', first_name: 'Ana', last_name: 'Prueba' }], error: null })
    colas.set('assets', [
      { data: [{ id: ID_B, empresa_id: 'e-B', brand: 'Laptop', model: 'XPS', serie: 'S1', parent_id: null, assigned_to_id: null }], error: null },
      { data: [{ id: ID_C, empresa_id: 'e-B', brand: 'Monitor', model: 'U2720', serie: 'S2', parent_id: ID_B, assigned_to_id: null }], error: null },
    ])

    expect(await asignarConVinculados(ID_B, ID_A)).toEqual({ success: true })
    // Un renglón por equipo del conjunto, los dos en la empresa de su propio equipo.
    expect(bitacora().map(r => r.empresa_id)).toEqual(['e-B', 'e-B'])
  })

  it('confirmOnboarding no llama al RPC si el equipo es de otra empresa', async () => {
    // Los RPC corren con la service role y no filtran por empresa: el corte es este.
    lecturas.set('employees', { data: [{ id: ID_A, empresa_id: 'e-A' }], error: null })
    lecturas.set('assets', { data: [{ id: ID_B, empresa_id: 'e-B' }], error: null })

    expect((await confirmOnboarding(ID_A, [ID_B], [])).error).toMatch(/empresas distintas/i)
    expect(rpcs).toEqual([])
  })
})

// ── Important 2: revocar sin haber borrado nada ─────────────────────────────────

describe('revokeLicense', () => {
  const prepararMismaEmpresa = () => {
    lecturas.set('employees', { data: [{ empresa_id: 'e-B', first_name: 'Ana', last_name: 'Prueba' }], error: null })
    lecturas.set('licenses', { data: [{ empresa_id: 'e-B', name: 'Office' }], error: null })
  }

  it('devuelve error cuando la pareja (licencia, persona) no existía', async () => {
    // PostgREST devuelve `error: null` con cero filas borradas: sin contar filas, la acción
    // contestaba éxito y la bitácora afirmaba una revocación que nunca pasó.
    prepararMismaEmpresa()
    escrituras.set('license_assignments', { data: [], error: null })

    const res = await revokeLicense(ID_A, ID_B)

    expect(res.error).toMatch(/no existe o está fuera de tu ámbito/i)
    expect(res.success).toBeUndefined()
    expect(bitacora()).toEqual([])
  })

  it('revoca y deja el renglón cuando sí borró la fila', async () => {
    prepararMismaEmpresa()
    escrituras.set('license_assignments', { data: [{ id: 'la-1' }], error: null })

    expect(await revokeLicense(ID_A, ID_B)).toEqual({ success: true })
    expect(bitacora()[0].type).toBe('license_revoke')
    expect(bitacora()[0].empresa_id).toBe('e-B')
  })

  it('rechaza revocar cruzando empresas', async () => {
    lecturas.set('employees', { data: [{ empresa_id: 'e-A', first_name: 'Ana', last_name: 'Prueba' }], error: null })
    lecturas.set('licenses', { data: [{ empresa_id: 'e-B', name: 'Office' }], error: null })

    expect((await revokeLicense(ID_A, ID_B)).error).toMatch(/empresas distintas/i)
    expect(escrituraSobre('license_assignments')).toEqual([])
  })
})

// ── La hoja de responsabilidad de equipos (spec 2026-12-04-descargos-equipo §5.7) ──

describe('la asignación pide y anula la hoja de responsabilidad', () => {
  const CTX = { email: 'soportetecnico@mpl.hn', ambito: expect.anything() }
  const empleado = (empresa = 'e-A') => ({ data: [{ empresa_id: empresa, first_name: 'Ana', last_name: 'Prueba' }], error: null })
  const equipo = (asignado: string | null = null) =>
    ({ data: [{ empresa_id: 'e-A', brand: 'Dell', model: 'XPS', assigned_to_id: asignado }], error: null })

  it('assignAsset pide la hoja con el equipo y devuelve el descargo, sin cambiar success', async () => {
    lecturas.set('employees', empleado())
    lecturas.set('assets', equipo())
    solicitarHojaEquipos.mockResolvedValue({ estado: 'solicitado', solicitudId: 's1' })

    const res = await assignAsset(ID_A, ID_B)

    expect(res).toEqual({ success: true, descargo: { estado: 'solicitado', solicitudId: 's1' } })
    expect(solicitarHojaEquipos).toHaveBeenCalledWith(CTX, ID_B, [ID_A])
    expect(anularHojasPendientesDeEquipos).not.toHaveBeenCalled()
    // La asignación quedó escrita.
    expect(escrituraSobre('assets')).toHaveLength(1)
  })

  it('si la hoja lanza, la asignación sigue en success y no se revierte', async () => {
    lecturas.set('employees', empleado())
    lecturas.set('assets', equipo())
    solicitarHojaEquipos.mockRejectedValue(new Error('boom'))

    const res = await assignAsset(ID_A, ID_B)

    expect(res).toEqual({ success: true })
    expect(escrituraSobre('assets')).toHaveLength(1)
  })

  it('si la hoja devuelve error, success sigue y el estado viaja en descargo', async () => {
    lecturas.set('employees', empleado())
    lecturas.set('assets', equipo())
    solicitarHojaEquipos.mockResolvedValue({ estado: 'error', mensaje: 'no se pudo' })

    const res = await assignAsset(ID_A, ID_B)

    expect(res.success).toBe(true)
    expect(res.error).toBeUndefined()
    expect(res.descargo).toEqual({ estado: 'error', mensaje: 'no se pudo' })
  })

  it('assignAsset(id, null) anula las pendientes y no pide hoja', async () => {
    lecturas.set('assets', equipo(ID_B))

    const res = await assignAsset(ID_A, null)

    expect(res).toEqual({ success: true })
    expect(anularHojasPendientesDeEquipos).toHaveBeenCalledWith(CTX, [ID_A])
    expect(solicitarHojaEquipos).not.toHaveBeenCalled()
  })

  it('si anular lanza, la devolución sigue en success', async () => {
    lecturas.set('assets', equipo(ID_B))
    anularHojasPendientesDeEquipos.mockRejectedValue(new Error('boom'))

    expect(await assignAsset(ID_A, null)).toEqual({ success: true })
  })

  it('reasignar de A a B anula ANTES de pedir la nueva', async () => {
    lecturas.set('employees', empleado())
    lecturas.set('assets', equipo(ID_C))
    const orden: string[] = []
    anularHojasPendientesDeEquipos.mockImplementation(async () => { orden.push('anular') })
    solicitarHojaEquipos.mockImplementation(async () => { orden.push('pedir'); return { estado: 'solicitado' } })

    await assignAsset(ID_A, ID_B)

    expect(orden).toEqual(['anular', 'pedir'])
    expect(anularHojasPendientesDeEquipos).toHaveBeenCalledWith(CTX, [ID_A])
  })

  it('una asignación rechazada no toca la hoja', async () => {
    lecturas.set('employees', empleado('e-A'))
    lecturas.set('assets', { data: [{ empresa_id: 'e-B', brand: 'Dell', model: 'XPS', assigned_to_id: null }], error: null })

    expect((await assignAsset(ID_A, ID_B)).error).toMatch(/empresas distintas/i)
    expect(solicitarHojaEquipos).not.toHaveBeenCalled()
    expect(anularHojasPendientesDeEquipos).not.toHaveBeenCalled()
  })

  it('asignarConVinculados pide la hoja con todo el conjunto', async () => {
    lecturas.set('employees', empleado('e-B'))
    colas.set('assets', [
      { data: [{ id: ID_B, empresa_id: 'e-B', brand: 'L', model: 'X', serie: 'S1', parent_id: null, assigned_to_id: null }], error: null },
      { data: [{ id: ID_C, empresa_id: 'e-B', brand: 'M', model: 'U', serie: 'S2', parent_id: ID_B, assigned_to_id: null }], error: null },
    ])
    solicitarHojaEquipos.mockResolvedValue({ estado: 'solicitado' })

    const res = await asignarConVinculados(ID_B, ID_A)

    expect(res).toEqual({ success: true, descargo: { estado: 'solicitado' } })
    expect(solicitarHojaEquipos).toHaveBeenCalledWith(CTX, ID_A, [ID_B, ID_C])
    expect(anularHojasPendientesDeEquipos).not.toHaveBeenCalled()
  })

  it('asignarConVinculados a null anula el conjunto; si cambia de persona, anula y pide', async () => {
    colas.set('assets', [
      { data: [{ id: ID_B, empresa_id: 'e-B', brand: 'L', model: 'X', serie: 'S1', parent_id: null, assigned_to_id: ID_A }], error: null },
      { data: [{ id: ID_C, empresa_id: 'e-B', brand: 'M', model: 'U', serie: 'S2', parent_id: ID_B, assigned_to_id: ID_A }], error: null },
    ])
    expect(await asignarConVinculados(ID_B, null)).toEqual({ success: true })
    expect(anularHojasPendientesDeEquipos).toHaveBeenCalledWith(CTX, [ID_B, ID_C])
    expect(solicitarHojaEquipos).not.toHaveBeenCalled()

    anularHojasPendientesDeEquipos.mockClear()
    lecturas.set('employees', empleado('e-B'))
    colas.set('assets', [
      { data: [{ id: ID_B, empresa_id: 'e-B', brand: 'L', model: 'X', serie: 'S1', parent_id: null, assigned_to_id: ID_C }], error: null },
      { data: [], error: null },
    ])
    await asignarConVinculados(ID_B, ID_A)
    expect(anularHojasPendientesDeEquipos).toHaveBeenCalledWith(CTX, [ID_B])
    expect(solicitarHojaEquipos).toHaveBeenCalledWith(CTX, ID_A, [ID_B])
  })

  it('confirmOnboarding pide la hoja para sus equipos', async () => {
    lecturas.set('employees', { data: [{ id: ID_A, empresa_id: 'e-A' }], error: null })
    lecturas.set('assets', { data: [{ id: ID_B, empresa_id: 'e-A' }], error: null })
    solicitarHojaEquipos.mockResolvedValue({ estado: 'solicitado' })

    const res = await confirmOnboarding(ID_A, [ID_B], [])

    expect(res).toEqual({ success: true, descargo: { estado: 'solicitado' } })
    expect(solicitarHojaEquipos).toHaveBeenCalledWith(CTX, ID_A, [ID_B])
  })

  it('confirmOnboarding sin equipos no pide hoja', async () => {
    lecturas.set('employees', { data: [{ id: ID_A, empresa_id: 'e-A' }], error: null })

    expect(await confirmOnboarding(ID_A, [], [])).toEqual({ success: true })
    expect(solicitarHojaEquipos).not.toHaveBeenCalled()
  })

  it('confirmOffboarding anula las hojas de sus equipos', async () => {
    lecturas.set('employees', { data: [{ id: ID_A, empresa_id: 'e-A' }], error: null })
    lecturas.set('assets', { data: [{ id: ID_B, empresa_id: 'e-A' }], error: null })

    expect(await confirmOffboarding(ID_A, [ID_B], [])).toEqual({ success: true })
    expect(anularHojasPendientesDeEquipos).toHaveBeenCalledWith(CTX, [ID_B])
    expect(solicitarHojaEquipos).not.toHaveBeenCalled()
  })
})

// ── La constancia de devolución al liberar equipos (spec 2026-12-10-devolucion-equipos) ──

describe('liberar equipos pide la constancia de devolución', () => {
  const CTX = { email: 'soportetecnico@mpl.hn', ambito: expect.anything() }
  const FECHA = '2026-03-01'
  const equipoDe = (titular: string | null, fecha: string | null = FECHA) =>
    ({ data: [{ empresa_id: 'e-A', brand: 'Dell', model: 'XPS', assigned_to_id: titular, assigned_date: fecha }], error: null })
  const fila = (id: string, titular: string | null, fecha: string | null, parent: string | null = null) =>
    ({ id, empresa_id: 'e-B', brand: 'L', model: 'X', serie: id.slice(0, 2), parent_id: parent, assigned_to_id: titular, assigned_date: fecha })

  it('assignAsset(id, null) pide la constancia con el titular y la fecha leídos ANTES de escribir', async () => {
    lecturas.set('assets', equipoDe(ID_B))
    solicitarConstanciaDevolucion.mockResolvedValue({ estado: 'solicitado', solicitudId: 'd1' })

    const res = await assignAsset(ID_A, null)

    expect(res).toEqual({ success: true, devolucion: { estado: 'solicitado', solicitudId: 'd1' } })
    expect(solicitarConstanciaDevolucion).toHaveBeenCalledWith(CTX, ID_B, [{ id: ID_A, asignadoEl: FECHA }])
    expect(solicitarHojaEquipos).not.toHaveBeenCalled()
  })

  it('assignAsset(id, null) pide la constancia DESPUÉS de escribir y de anular', async () => {
    lecturas.set('assets', equipoDe(ID_B))
    const orden: string[] = []
    anularHojasPendientesDeEquipos.mockImplementation(async () => { orden.push('anular') })
    solicitarConstanciaDevolucion.mockImplementation(async () => {
      orden.push(`pedir tras ${escrituraSobre('assets').length} escritura`)
      return { estado: 'solicitado' }
    })

    await assignAsset(ID_A, null)

    expect(orden).toEqual(['anular', 'pedir tras 1 escritura'])
  })

  it('assignAsset(id, null) de un equipo sin titular no pide constancia', async () => {
    lecturas.set('assets', equipoDe(null, null))

    expect(await assignAsset(ID_A, null)).toEqual({ success: true })
    expect(solicitarConstanciaDevolucion).not.toHaveBeenCalled()
  })

  it('assignAsset sin assigned_date pide la constancia con asignadoEl null', async () => {
    lecturas.set('assets', equipoDe(ID_B, null))

    await assignAsset(ID_A, null)

    expect(solicitarConstanciaDevolucion).toHaveBeenCalledWith(CTX, ID_B, [{ id: ID_A, asignadoEl: null }])
  })

  it('cambiar de titular NO pide constancia y sigue anulando la hoja del anterior', async () => {
    lecturas.set('employees', { data: [{ empresa_id: 'e-A', first_name: 'Ana', last_name: 'Prueba' }], error: null })
    lecturas.set('assets', equipoDe(ID_C))

    await assignAsset(ID_A, ID_B)

    expect(solicitarConstanciaDevolucion).not.toHaveBeenCalled()
    expect(anularHojasPendientesDeEquipos).toHaveBeenCalledWith(CTX, [ID_A])
  })

  it('si la constancia lanza, la liberación sigue en success y se registra el error', async () => {
    lecturas.set('assets', equipoDe(ID_B))
    solicitarConstanciaDevolucion.mockRejectedValue(new Error('boom'))

    expect(await assignAsset(ID_A, null)).toEqual({ success: true })
    expect(escrituraSobre('assets')).toHaveLength(1)
    expect(console.error).toHaveBeenCalled()
  })

  it('si la constancia devuelve error, success sigue y el estado viaja en devolucion', async () => {
    lecturas.set('assets', equipoDe(ID_B))
    solicitarConstanciaDevolucion.mockResolvedValue({ estado: 'error', mensaje: 'no se pudo' })

    const res = await assignAsset(ID_A, null)

    expect(res.success).toBe(true)
    expect(res.error).toBeUndefined()
    expect(res.devolucion).toEqual({ estado: 'error', mensaje: 'no se pudo' })
    expect(res.descargo).toBeUndefined()
  })

  it('una liberación que falla al escribir no pide constancia', async () => {
    lecturas.set('assets', equipoDe(ID_B))
    escrituras.set('assets', { data: null, error: { message: 'x' } })

    expect((await assignAsset(ID_A, null)).error).toBeTruthy()
    expect(solicitarConstanciaDevolucion).not.toHaveBeenCalled()
  })

  it('asignarConVinculados(id, null): una llamada por titular previo con SUS equipos', async () => {
    // padre y un hijo de P, otro hijo de Q, otro sin titular.
    colas.set('assets', [
      { data: [fila(ID_B, ID_A, '2026-01-01')], error: null },
      { data: [fila(ID_C, ID_A, '2026-02-02', ID_B), fila('44444444-4444-4444-8444-444444444444', ID_C, '2026-03-03', ID_B),
        fila('55555555-5555-4555-8555-555555555555', null, null, ID_B)], error: null },
    ])
    solicitarConstanciaDevolucion.mockResolvedValue({ estado: 'solicitado' })

    const res = await asignarConVinculados(ID_B, null)

    expect(res.success).toBe(true)
    expect(solicitarConstanciaDevolucion).toHaveBeenCalledTimes(2)
    expect(solicitarConstanciaDevolucion).toHaveBeenCalledWith(CTX, ID_A, [
      { id: ID_B, asignadoEl: '2026-01-01' }, { id: ID_C, asignadoEl: '2026-02-02' },
    ])
    expect(solicitarConstanciaDevolucion).toHaveBeenCalledWith(CTX, ID_C, [
      { id: '44444444-4444-4444-8444-444444444444', asignadoEl: '2026-03-03' },
    ])
    expect(res.devolucion).toEqual({ estado: 'solicitado' })
  })

  it('asignarConVinculados(id, null) sin ningún titular previo no pide constancia', async () => {
    colas.set('assets', [{ data: [fila(ID_B, null, null)], error: null }, { data: [], error: null }])

    expect(await asignarConVinculados(ID_B, null)).toEqual({ success: true })
    expect(solicitarConstanciaDevolucion).not.toHaveBeenCalled()
  })

  it('asignarConVinculados a una persona NO pide constancia', async () => {
    lecturas.set('employees', { data: [{ empresa_id: 'e-B', first_name: 'Ana', last_name: 'Prueba' }], error: null })
    colas.set('assets', [{ data: [fila(ID_B, ID_C, '2026-01-01')], error: null }, { data: [], error: null }])

    await asignarConVinculados(ID_B, ID_A)

    expect(solicitarConstanciaDevolucion).not.toHaveBeenCalled()
  })

  it('asignarConVinculados: si la constancia lanza, sigue en success', async () => {
    colas.set('assets', [{ data: [fila(ID_B, ID_A, '2026-01-01')], error: null }, { data: [], error: null }])
    solicitarConstanciaDevolucion.mockRejectedValue(new Error('boom'))

    expect(await asignarConVinculados(ID_B, null)).toEqual({ success: true })
  })

  it('confirmOffboarding lee ANTES de la RPC los equipos del titular y pide la constancia tras ella', async () => {
    lecturas.set('employees', { data: [{ id: ID_A, empresa_id: 'e-A' }], error: null })
    colas.set('assets', [
      { data: [{ id: ID_B, empresa_id: 'e-A' }], error: null }, // fueraDeAmbito
      { data: [{ id: ID_B, assigned_date: FECHA }], error: null }, // lectura previa
    ])
    solicitarConstanciaDevolucion.mockResolvedValue({ estado: 'solicitado' })

    const res = await confirmOffboarding(ID_A, [ID_B], [])

    expect(res).toEqual({ success: true, devolucion: { estado: 'solicitado' } })
    expect(solicitarConstanciaDevolucion).toHaveBeenCalledWith(CTX, ID_A, [{ id: ID_B, asignadoEl: FECHA }])
    const lectura = anotaciones.filter(a => a.tabla === 'assets' && a.op === 'select')[1]
    expect(lectura.filtros).toContain(`eq:assigned_to_id=${ID_A}`)
    expect(lectura.filtros).toContain(`in:id=[${ID_B}]`)
    expect(rpcs).toHaveLength(1)
  })

  it('confirmOffboarding sin equipos asignados al titular no pide constancia', async () => {
    lecturas.set('employees', { data: [{ id: ID_A, empresa_id: 'e-A' }], error: null })
    colas.set('assets', [
      { data: [{ id: ID_B, empresa_id: 'e-A' }], error: null },
      { data: [], error: null },
    ])

    expect(await confirmOffboarding(ID_A, [ID_B], [])).toEqual({ success: true })
    expect(solicitarConstanciaDevolucion).not.toHaveBeenCalled()
  })

  it('confirmOffboarding sin equipos no pide constancia', async () => {
    lecturas.set('employees', { data: [{ id: ID_A, empresa_id: 'e-A' }], error: null })

    expect(await confirmOffboarding(ID_A, [], [])).toEqual({ success: true })
    expect(solicitarConstanciaDevolucion).not.toHaveBeenCalled()
  })

  it('si la RPC del offboarding falla no se pide la constancia', async () => {
    lecturas.set('employees', { data: [{ id: ID_A, empresa_id: 'e-A' }], error: null })
    lecturas.set('assets', { data: [{ id: ID_B, empresa_id: 'e-A', assigned_date: FECHA }], error: null })
    errorRpc = { message: 'rpc caída' }

    expect((await confirmOffboarding(ID_A, [ID_B], [])).error).toBeTruthy()
    expect(solicitarConstanciaDevolucion).not.toHaveBeenCalled()
    expect(anularHojasPendientesDeEquipos).not.toHaveBeenCalled()
  })

  it('si confirmOffboarding lanza la constancia, la acción sigue en success', async () => {
    lecturas.set('employees', { data: [{ id: ID_A, empresa_id: 'e-A' }], error: null })
    lecturas.set('assets', { data: [{ id: ID_B, empresa_id: 'e-A', assigned_date: FECHA }], error: null })
    solicitarConstanciaDevolucion.mockRejectedValue(new Error('boom'))

    expect(await confirmOffboarding(ID_A, [ID_B], [])).toEqual({ success: true })
  })
})

// ── Cierre de ciclo al editar o borrar un equipo (revisión final: I1, I2) ──

describe('editar o borrar un equipo y la hoja de responsabilidad', () => {
  const CTX = { email: 'soportetecnico@mpl.hn', ambito: expect.anything() }
  const conTitular = (status = 'assigned', titular: string | null = ID_B) =>
    ({ data: [{ empresa_id: 'e-A', brand: 'Dell', model: 'XPS', status, assigned_to_id: titular }], error: null })

  it('dar de baja un equipo con titular anula sus hojas pendientes', async () => {
    lecturas.set('assets', conTitular())
    expect(await updateAsset(ID_A, { status: 'retired' })).toEqual({ success: true })
    expect(anularHojasPendientesDeEquipos).toHaveBeenCalledWith(CTX, [ID_A])
  })

  it('cambiar el titular anula las hojas pendientes del anterior', async () => {
    lecturas.set('assets', conTitular())
    await updateAsset(ID_A, { assigned_to_id: ID_C })
    expect(anularHojasPendientesDeEquipos).toHaveBeenCalledWith(CTX, [ID_A])
  })

  it('una edición que no cambia titular ni estado no toca las hojas', async () => {
    lecturas.set('assets', conTitular())
    await updateAsset(ID_A, { brand: 'HP' })
    await updateAsset(ID_A, { assigned_to_id: ID_B })
    expect(anularHojasPendientesDeEquipos).not.toHaveBeenCalled()
  })

  it('si la escritura falla no se anula nada', async () => {
    lecturas.set('assets', conTitular())
    escrituras.set('assets', { data: null, error: { message: 'boom' } })
    expect((await updateAsset(ID_A, { status: 'retired' })).error).toBeTruthy()
    expect(anularHojasPendientesDeEquipos).not.toHaveBeenCalled()
  })

  it('si anular lanza, la edición sigue en success', async () => {
    lecturas.set('assets', conTitular())
    anularHojasPendientesDeEquipos.mockRejectedValue(new Error('boom'))
    expect(await updateAsset(ID_A, { status: 'retired' })).toEqual({ success: true })
  })

  it('deleteAsset de un equipo con hojas explica por qué no se puede, sin el constraint', async () => {
    lecturas.set('assets', { data: [{ empresa_id: 'e-A', brand: 'Dell', model: 'XPS', serie: 'S1' }], error: null })
    escrituras.set('assets', {
      data: null,
      error: {
        code: '23503',
        message: 'update or delete on table "assets" violates foreign key constraint ' +
          '"rrhh_solicitud_equipos_asset_id_fkey" on table "rrhh_solicitud_equipos"',
      },
    })
    const r = await deleteAsset(ID_A)
    expect(r.error).toMatch(/hojas de responsabilidad/i)
    expect(r.error).toMatch(/dalo de baja/i)
    expect(r.error).not.toContain('rrhh_solicitud_equipos')
    expect(bitacora()).toEqual([])
  })

  it('deleteAsset de un equipo sin hojas sigue funcionando', async () => {
    lecturas.set('assets', { data: [{ empresa_id: 'e-A', brand: 'Dell', model: 'XPS', serie: '' }], error: null })
    expect(await deleteAsset(ID_A)).toEqual({ success: true })
  })
})
