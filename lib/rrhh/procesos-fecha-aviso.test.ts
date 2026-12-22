import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * `cambiarFechaProceso` e `iniciarProceso` frente al aviso a IT: se ejecutan contra dobles de la capa
 * de datos y del envío, y se afirma qué se escribió y qué aviso se pidió (con qué empresa).
 */

const g = vi.hoisted(() => ({ canEdit: true, canCreate: true }))
const db = vi.hoisted(() => ({
  escribir: vi.fn(),
  insertarEnEmpresa: vi.fn(),
  tabla: vi.fn(),
}))
const srv = vi.hoisted(() => ({
  getProceso: vi.fn(),
  getTareas: vi.fn(),
  getProcesoAbierto: vi.fn(),
  getPlantilla: vi.fn(),
  getRealidad: vi.fn(),
}))
const av = vi.hoisted(() => ({ fechaIt: vi.fn() }))

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('@/lib/supabase/server', () => ({ getSupabase: () => ({}) }))
vi.mock('@/lib/firma/actions', () => ({ crearSolicitudFirma: vi.fn() }))
vi.mock('./guard', async () => {
  const { alcanceTodos } = await import('./alcance')
  const { ambitoUna } = await import('@/lib/empresas/ambito')
  return {
    requireRrhhPerms: async () => ({
      email: 'rrhh@mpl.hn',
      perms: { canEdit: g.canEdit, canCreate: g.canCreate },
      alcance: alcanceTodos(),
      ambito: ambitoUna('e1'),
    }),
    miColaboradorId: async () => null,
  }
})
vi.mock('@/lib/empresas/cliente', async orig => ({
  ...(await orig<typeof import('@/lib/empresas/cliente')>()),
  clienteConAmbito: () => db,
}))
vi.mock('./procesos-server', async orig => ({
  ...(await orig<typeof import('./procesos-server')>()),
  getProceso: srv.getProceso,
  getTareas: srv.getTareas,
  getProcesoAbierto: srv.getProcesoAbierto,
  getPlantilla: srv.getPlantilla,
  getRealidad: srv.getRealidad,
}))
vi.mock('./avisos-server', () => ({
  avisarOnboardingARrhh: async () => ({ enviados: 0 }),
  avisarFechaDeProcesoAIt: av.fechaIt,
}))
vi.mock('./empresa-del-colaborador', () => ({
  empresaDelColaborador: async () => ({ ok: true, empresaId: 'e1' }),
}))

import { cambiarFechaProceso, iniciarProceso } from './procesos-actions'
import { faltanPorCarril, resolverTareas, type Realidad, type TareaProceso } from './procesos'

// ── Fixtures con la forma real de producción ──
// Para las tareas de IT la columna `completada` es SIEMPRE false: el motor deriva el estado del ticket
// o del inventario. Por eso los fixtures nunca marcan `completada` en una tarea de IT.

const SIN_NADA: Realidad = { equipos: [], licencias: [], tareasConDocumento: [], tareasFirmadas: [], expedienteCompleto: false, contrato: 'sin_contrato' }
const CON_EQUIPO_Y_LICENCIA: Realidad = {
  ...SIN_NADA,
  equipos: [{ id: 'a1', descripcion: 'Dell Latitude', serie: 'SN-1', valor_compra: 30000 }],
  licencias: [{ id: 'l1', nombre: 'Microsoft 365' }] as unknown as Realidad['licencias'],
}

let n = 0
const tarea = (c: Partial<TareaProceso>): TareaProceso => ({
  id: `t${++n}`, carril: 'it', clase: 'declarativa', clave: `k${n}`, titulo: `Tarea ${n}`, orden: n,
  obligatoria: true, bloquea_cierre: false, completada: false, completada_el: null,
  completada_por_email: '', ticket_id: null, tipoDocumento: '', ...c,
})
const ticketIt = (estado: 'abierto' | 'resuelto') =>
  tarea({ clase: 'ticket', clave: 'correo', ticket_id: 'tk1', ticket_estado: estado })
const derivadaIt = (clave: string) => tarea({ clase: 'derivada', clave })
const declarativaRrhh = () => tarea({ carril: 'rrhh', clase: 'declarativa' })

/** Lo que `getProceso` calcula: `faltan` sale del motor, no de ninguna columna. */
const faltanDe = (tareas: TareaProceso[], realidad: Realidad) => faltanPorCarril(resolverTareas(tareas, realidad))

const PENDIENTE = { tareas: [ticketIt('abierto'), derivadaIt('equipo_asignado'), declarativaRrhh()], realidad: SIN_NADA }
const TERMINADO = {
  tareas: [ticketIt('resuelto'), derivadaIt('equipo_asignado'), derivadaIt('licencias_asignadas'), declarativaRrhh()],
  realidad: CON_EQUIPO_Y_LICENCIA,
}

const abierto = (extra: Record<string, unknown> = {}, estado = PENDIENTE) => ({
  id: 'p1', empresaId: 'e1', employee_id: 'emp1', tipo: 'onboarding', estado: 'abierto',
  estadoReal: 'abierto', fecha_objetivo: '2026-09-01', faltan: faltanDe(estado.tareas, estado.realidad), ...extra,
})

const nombre = () => ({
  eq: () => ({ maybeSingle: async () => ({ data: { first_name: 'Ana', last_name: 'Pérez' }, error: null }) }),
})

beforeEach(() => {
  g.canEdit = true
  g.canCreate = true
  for (const f of [...Object.values(db), ...Object.values(srv), av.fechaIt]) f.mockReset()
  db.escribir.mockResolvedValue(null)
  db.insertarEnEmpresa.mockResolvedValue({ data: [{ id: 'p-nuevo' }], error: null })
  db.tabla.mockImplementation(() => nombre())
  srv.getProceso.mockResolvedValue(abierto())
  srv.getTareas.mockResolvedValue(PENDIENTE.tareas)
  srv.getRealidad.mockResolvedValue(PENDIENTE.realidad)
  av.fechaIt.mockResolvedValue({ enviados: 1 })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('cambiarFechaProceso', () => {
  it('sin canEdit se rechaza y no escribe', async () => {
    g.canEdit = false
    expect((await cambiarFechaProceso('p1', '2026-09-12')).ok).toBe(false)
    expect(db.escribir).not.toHaveBeenCalled()
  })

  it.each(['', '   ', '12/09/2026', '2026-13-45'])('la fecha %j se rechaza', async fecha => {
    const r = await cambiarFechaProceso('p1', fecha)
    expect(r.ok).toBe(false)
    expect(db.escribir).not.toHaveBeenCalled()
    expect(av.fechaIt).not.toHaveBeenCalled()
  })

  it('un proceso inexistente o fuera de alcance se rechaza', async () => {
    srv.getProceso.mockResolvedValue(null)
    expect((await cambiarFechaProceso('p1', '2026-09-12')).ok).toBe(false)
  })

  it.each(['completado', 'cancelado'])('un proceso %s se rechaza', async estadoReal => {
    srv.getProceso.mockResolvedValue(abierto({ estadoReal }))
    expect((await cambiarFechaProceso('p1', '2026-09-12')).ok).toBe(false)
    expect(db.escribir).not.toHaveBeenCalled()
  })

  it('camino feliz: guarda la fecha, deja bitácora y pide el aviso a IT con la empresa del proceso', async () => {
    const r = await cambiarFechaProceso('p1', ' 2026-09-12 ')
    expect(r).toEqual({ ok: true })
    expect(db.escribir).toHaveBeenCalledWith('rrhh_procesos', 'p1', { fecha_objetivo: '2026-09-12' }, 'El proceso')
    expect(db.insertarEnEmpresa).toHaveBeenCalledWith('activity_log', 'e1', expect.objectContaining({
      type: 'onboarding', employee_id: 'emp1',
      description: expect.stringContaining('2026-09-12'),
    }))
    expect(av.fechaIt).toHaveBeenCalledWith({
      empresaId: 'e1', colaborador: 'Ana Pérez', fechaObjetivo: '2026-09-12',
    })
  })

  it('si el aviso falla o lanza, la acción sigue siendo ok', async () => {
    av.fechaIt.mockResolvedValue({ error: 'Resend caído' })
    expect(await cambiarFechaProceso('p1', '2026-09-12')).toEqual({ ok: true })
    av.fechaIt.mockRejectedValue(new Error('boom'))
    expect(await cambiarFechaProceso('p1', '2026-09-13')).toEqual({ ok: true })
  })

  it('si falla la bitácora, la acción sigue siendo ok y el aviso sale igual', async () => {
    db.insertarEnEmpresa.mockResolvedValue({ data: [], error: 'sin bitácora' })
    expect(await cambiarFechaProceso('p1', '2026-09-12')).toEqual({ ok: true })
    expect(av.fechaIt).toHaveBeenCalledTimes(1)
  })

  it('misma fecha: no escribe ni avisa', async () => {
    expect(await cambiarFechaProceso('p1', '2026-09-01')).toEqual({ ok: true })
    expect(db.escribir).not.toHaveBeenCalled()
    expect(av.fechaIt).not.toHaveBeenCalled()
  })

  it('con tareas de IT pendientes (ticket abierto, equipo sin asignar) se le avisa', async () => {
    expect(PENDIENTE.tareas.every(t => t.carril !== 'it' || !t.completada)).toBe(true)
    expect(await cambiarFechaProceso('p1', '2026-09-12')).toEqual({ ok: true })
    expect(av.fechaIt).toHaveBeenCalledTimes(1)
  })

  it('si IT ya terminó (ticket resuelto, equipo y licencias asignados) no se le avisa', async () => {
    // `completada` sigue en false en las tareas de IT: lo que las cierra es el ticket y el inventario.
    srv.getProceso.mockResolvedValue(abierto({}, TERMINADO))
    expect(TERMINADO.tareas.filter(t => t.carril === 'it').every(t => t.completada === false)).toBe(true)
    expect(await cambiarFechaProceso('p1', '2026-09-12')).toEqual({ ok: true })
    expect(av.fechaIt).not.toHaveBeenCalled()
  })

  it('el ticket resuelto cierra su tarea pero una derivada sin satisfacer sigue pendiente: se avisa', async () => {
    const mixto = { tareas: [ticketIt('resuelto'), derivadaIt('licencias_asignadas')], realidad: SIN_NADA }
    srv.getProceso.mockResolvedValue(abierto({}, mixto))
    await cambiarFechaProceso('p1', '2026-09-12')
    expect(av.fechaIt).toHaveBeenCalledTimes(1)
  })

  it('una baja cambia de fecha pero no avisa a IT del ingreso', async () => {
    srv.getProceso.mockResolvedValue(abierto({ tipo: 'offboarding' }))
    expect(await cambiarFechaProceso('p1', '2026-09-12')).toEqual({ ok: true })
    expect(db.escribir).toHaveBeenCalled()
    expect(av.fechaIt).not.toHaveBeenCalled()
  })
})

describe('iniciarProceso y el aviso de la fecha a IT', () => {
  beforeEach(() => {
    srv.getProcesoAbierto.mockResolvedValue(null)
    srv.getPlantilla.mockResolvedValue([])
    srv.getRealidad.mockResolvedValue(SIN_NADA)
    // Lectura del correo corporativo del colaborador (y luego su nombre, ambas por `tabla`).
    db.tabla.mockImplementation((_t: string, cols: string) =>
      cols === 'email'
        ? { eq: () => ({ maybeSingle: async () => ({ data: { email: 'ana@mpl.hn' }, error: null }) }) }
        : nombre())
  })

  it('un onboarding nuevo con fecha pide el aviso a IT con la empresa del colaborador', async () => {
    const r = await iniciarProceso('emp1', 'onboarding', '2026-09-12', 'ana.personal@gmail.com')
    expect(r.ok).toBe(true)
    expect(av.fechaIt).toHaveBeenCalledWith({
      empresaId: 'e1', colaborador: 'Ana Pérez', fechaObjetivo: '2026-09-12',
    })
  })

  it('un onboarding nuevo con IT ya satisfecho (ticket resuelto e inventario listo) no avisa a IT', async () => {
    srv.getTareas.mockResolvedValue(TERMINADO.tareas)
    srv.getRealidad.mockResolvedValue(TERMINADO.realidad)
    const r = await iniciarProceso('emp1', 'onboarding', '2026-09-12', 'ana.personal@gmail.com')
    expect(r.ok).toBe(true)
    expect(av.fechaIt).not.toHaveBeenCalled()
  })

  it('sin fecha, o con una baja, no avisa', async () => {
    await iniciarProceso('emp1', 'onboarding', null, 'ana.personal@gmail.com')
    await iniciarProceso('emp1', 'offboarding', '2026-09-12')
    expect(av.fechaIt).not.toHaveBeenCalled()
  })

  it('si el aviso lanza, el alta no falla', async () => {
    av.fechaIt.mockRejectedValue(new Error('boom'))
    const r = await iniciarProceso('emp1', 'onboarding', '2026-09-12', 'ana.personal@gmail.com')
    expect(r.ok).toBe(true)
  })
})
