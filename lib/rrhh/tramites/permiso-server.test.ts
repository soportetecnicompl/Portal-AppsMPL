import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { doble } from './doble-supabase'
import { ANA, BETO, EMP, EMP_AISA, fila, T1, T2 } from './fixtures'

const m = vi.hoisted(() => ({
  aniosConMoviles: new Set([2026]),
  feriados: new Set<string>(),
  politicas: [] as { clave: string; valor: number | null; unidad: string; etiqueta: string }[],
}))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/lib/rrhh/solicitudes', () => ({ getFeriados: async () => ({ fechas: m.feriados, aniosConMoviles: m.aniosConMoviles }) }))
vi.mock('@/lib/rrhh/politicas', () => ({ getPoliticas: async () => m.politicas }))

const s = await import('./permiso-server')
const DATOS = { permiso: 'duelo', etiqueta: 'Duelo', desde: '2026-10-16', hasta: '2026-10-20', dias: 3, unidad: 'dias_habiles' }
const FECHAS = ['2026-10-16', '2026-10-19', '2026-10-20']
// 2026-10-15 a media mañana en Honduras.
const AHORA = new Date('2026-10-15T15:00:00Z')
const CAMBIO = { ok: false, error: 'El trámite cambió mientras tanto: recarga la página' }
const NO_REGISTRO = { ok: false, error: 'No se pudieron registrar los días del permiso. Inténtalo de nuevo.' }

const aprobar = (extra: Partial<Parameters<typeof fila>[0]> = {}) => s.aprobarPermisoEn({
  ambito: ambitoUna(EMP), tramite: fila({ tipo: 'permiso_especial', datos: DATOS, ...extra }),
  email: 'rrhh@mpl.hn', resolucion: 'Que te vaya bien', ahora: AHORA,
})
const ausencia = (fecha: string, extra: Record<string, unknown> = {}) => ({
  id: `a-${fecha}`, employee_id: ANA, fecha, tipo: 'permiso_con_sueldo', origen: 'directa', tramite_id: T1, ...extra,
})
const resp = (filas: unknown[]) => ({ data: filas, error: null })
/**
 * Las lecturas de `rrhh_ausencias`, en orden: los choques (persona y fechas), las que el trámite ya tiene
 * de un intento anterior (por tramite_id) y las del trámite después del insert.
 */
const lecturasAusencias = (antes: unknown[], despues: unknown[], sobrantes: unknown[] = []) =>
  doble.colas.set('rrhh_ausencias', [resp(antes), resp(sobrantes), resp(despues)])
const persona = (extra: Record<string, unknown> = {}) =>
  doble.lecturas.set('employees', resp([{ id: ANA, empresa_id: EMP, status: 'active', end_date: null, ...extra }]))

let consola: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  doble.reiniciar()
  m.aniosConMoviles = new Set([2026])
  m.feriados = new Set()
  m.politicas = [{ clave: 'permiso_especial.duelo.dias', valor: 3, unidad: 'dias_habiles', etiqueta: 'Duelo' }]
  persona()
  consola = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => consola.mockRestore())

/** La consola recibe solo mensajes: ni la persona, ni el trámite, ni las fechas. */
function consolaLimpia() {
  const todo = JSON.stringify(consola.mock.calls)
  for (const dato of [ANA, T1, ...FECHAS, 'Duelo', 'rrhh@mpl.hn']) expect(todo).not.toContain(dato)
}

describe('aprobarPermisoEn: el camino feliz', () => {
  it('crea un permiso con sueldo directo por día hábil, colgado del trámite, y después aprueba con el ancla', async () => {
    lecturasAusencias([], FECHAS.map(f => ausencia(f)))
    expect(await aprobar()).toEqual({ ok: true })

    const ins = doble.de('rrhh_ausencias', 'upsert')
    expect(ins).toHaveLength(1)
    const filas = ins[0]!.payload as Record<string, unknown>[]
    expect(filas.map(f => f.fecha)).toEqual(FECHAS)
    for (const f of filas) {
      expect(f).toEqual({
        empresa_id: EMP, employee_id: ANA, fecha: f.fecha, tipo: 'permiso_con_sueldo', origen: 'directa', tramite_id: T1,
        registrado_por_email: 'rrhh@mpl.hn', notas: 'Permiso especial: Duelo',
      })
    }

    const u = doble.de('rrhh_tramites', 'update')
    expect(u).toHaveLength(1)
    expect(u[0]!.payload).toEqual({
      estado: 'aprobada', resuelto_por_email: 'rrhh@mpl.hn', resuelto_el: AHORA.toISOString(), resolucion: 'Que te vaya bien',
      ausencia_id: 'a-2026-10-16', datos: DATOS,
    })
    expect(u[0]!.filtros).toContain('eq:estado=pendiente')
    expect(u[0]!.filtros).toContain('eq:tipo=permiso_especial')
    expect(u[0]!.filtros).toContain(`eq:id=${T1}`)
    // Las ausencias van ANTES de la aprobación (la base exige el ancla), y nada se borra.
    const ops = doble.escriturasHechas().map(a => `${a.tabla}:${a.op}`)
    expect(ops).toEqual(['rrhh_ausencias:upsert', 'rrhh_tramites:update'])
  })

  it('el ancla es el PRIMER día aunque la base devuelva las filas en otro orden', async () => {
    lecturasAusencias([], [ausencia('2026-10-20'), ausencia('2026-10-16'), ausencia('2026-10-19')])
    expect(await aprobar()).toEqual({ ok: true })
    expect(doble.de('rrhh_tramites', 'update')[0]!.payload).toMatchObject({ ausencia_id: 'a-2026-10-16' })
  })

  it('las ausencias se buscan por persona y por las fechas del rango', async () => {
    lecturasAusencias([], FECHAS.map(f => ausencia(f)))
    await aprobar()
    const lecturas = doble.de('rrhh_ausencias', 'select')
    expect(lecturas[0]!.filtros).toEqual([`eq:empresa_id=${EMP}`, `eq:employee_id=${ANA}`, `in:fecha=[${FECHAS.join('|')}]`])
    expect(lecturas[1]!.filtros).toEqual([`eq:empresa_id=${EMP}`, `eq:tramite_id=${T1}`])
    expect(lecturas[2]!.filtros).toEqual(expect.arrayContaining([`eq:empresa_id=${EMP}`, `eq:tramite_id=${T1}`]))
  })

  it('usa los días guardados en el trámite, no la política de hoy', async () => {
    m.politicas = [{ clave: 'permiso_especial.duelo.dias', valor: 5, unidad: 'dias_calendario', etiqueta: 'Duelo' }]
    lecturasAusencias([], FECHAS.map(f => ausencia(f)))
    expect(await aprobar()).toEqual({ ok: true })
    expect((doble.de('rrhh_ausencias', 'upsert')[0]!.payload as unknown[])).toHaveLength(3)
  })

  it('un feriado cargado después de pedirlo corre el fin: guarda el fin nuevo, conserva el pedido y lo avisa', async () => {
    m.feriados = new Set(['2026-10-19'])
    const nuevas = ['2026-10-16', '2026-10-20', '2026-10-21']
    lecturasAusencias([], nuevas.map(f => ausencia(f)))
    expect(await aprobar()).toEqual({
      ok: true, aviso: 'Las fechas se ajustaron por feriados: el permiso termina el 2026-10-21 y no el 2026-10-20.',
    })
    expect((doble.de('rrhh_ausencias', 'upsert')[0]!.payload as { fecha: string }[]).map(f => f.fecha)).toEqual(nuevas)
    expect((doble.de('rrhh_tramites', 'update')[0]!.payload as { datos: unknown }).datos)
      .toEqual({ ...DATOS, hasta: '2026-10-21', hastaPedido: '2026-10-20' })
  })

  it('sin cambio de fechas no hay aviso ni hastaPedido', async () => {
    lecturasAusencias([], FECHAS.map(f => ausencia(f)))
    const r = await aprobar()
    expect(r).toEqual({ ok: true })
    expect(r).not.toHaveProperty('aviso')
    expect((doble.de('rrhh_tramites', 'update')[0]!.payload as { datos: object }).datos).not.toHaveProperty('hastaPedido')
  })

  it('un reintento borra primero los días del intento anterior (aunque sean de otras fechas) y los vuelve a crear', async () => {
    lecturasAusencias(
      [ausencia('2026-10-16')],
      FECHAS.map(f => ausencia(f)),
      [ausencia('2026-10-16'), ausencia('2026-10-23')],
    )
    expect(await aprobar()).toEqual({ ok: true })
    expect(doble.escriturasHechas().map(x => `${x.tabla}:${x.op}`))
      .toEqual(['rrhh_ausencias:delete', 'rrhh_ausencias:upsert', 'rrhh_tramites:update'])
    expect(doble.de('rrhh_ausencias', 'delete')[0]!.filtros).toEqual([`eq:tramite_id=${T1}`, `eq:empresa_id=${EMP}`])
    expect((doble.de('rrhh_ausencias', 'upsert')[0]!.payload as { fecha: string }[]).map(f => f.fecha)).toEqual(FECHAS)
  })

  it('las sobrantes que no son de este trámite (el doble no filtra) no disparan el borrado', async () => {
    lecturasAusencias([], FECHAS.map(f => ausencia(f)), [ausencia('2026-10-23', { tramite_id: T2 })])
    expect(await aprobar()).toEqual({ ok: true })
    expect(doble.de('rrhh_ausencias', 'delete')).toEqual([])
  })

  it('si no se pueden borrar las del intento anterior, no inserta ni aprueba', async () => {
    lecturasAusencias([], FECHAS.map(f => ausencia(f)), [ausencia('2026-10-23')])
    doble.escrituras.set('rrhh_ausencias', { data: null, error: { message: 'timeout' } })
    expect(await aprobar()).toEqual(NO_REGISTRO)
    expect(doble.de('rrhh_ausencias', 'upsert')).toEqual([])
    expect(doble.de('rrhh_tramites', 'update')).toEqual([])
    consolaLimpia()
  })
})

describe('aprobarPermisoEn: la empresa de los días', () => {
  it('los días son de la empresa del TRÁMITE y el borrado del intento anterior va acotado a ella', async () => {
    lecturasAusencias([], FECHAS.map(f => ausencia(f)), [ausencia('2026-10-23')])
    expect(await aprobar()).toEqual({ ok: true })
    const alta = doble.de('rrhh_ausencias', 'upsert')[0]!
    expect((alta.payload as { empresa_id: string }[]).every(f => f.empresa_id === EMP)).toBe(true)
    expect(alta.filtros).toEqual(['onConflict:employee_id,fecha,tipo,hora_desde', 'ignoreDuplicates'])
    expect(doble.de('rrhh_ausencias', 'delete')[0]!.filtros).toEqual([`eq:tramite_id=${T1}`, `eq:empresa_id=${EMP}`])
    // Todas las lecturas de ausencias de las que depende el resultado llevan filtro de empresa.
    for (const l of doble.de('rrhh_ausencias', 'select')) expect(l.filtros).toContain(`eq:empresa_id=${EMP}`)
  })

  it('en consolidado aprueba igual: lee con el ámbito del actor y escribe solo en la empresa del trámite', async () => {
    // OJO: esto NO quiere decir que desde la pantalla se pueda aprobar en consolidado. Desde el
    // 2026-11-21 `aprobarTramite` (admin-actions.ts) rechaza el consolidado antes de leer nada: el
    // cerrojo está en la ACCIÓN. Este test fija que la capa server es correcta igual, que es la red
    // por si ese cerrojo se quita alguna vez, y la razón por la que el cerrojo no se puso acá:
    // puesto abajo, `aprobarPermisoEn` lanzaría a mitad de camino sobre un trámite ya tocado.
    lecturasAusencias([], FECHAS.map(f => ausencia(f)), [ausencia('2026-10-23')])
    const r = await s.aprobarPermisoEn({
      ambito: ambitoVarias([EMP, EMP_AISA]), tramite: fila({ tipo: 'permiso_especial', datos: DATOS }),
      email: 'rrhh@mpl.hn', resolucion: '', ahora: AHORA,
    })
    expect(r).toEqual({ ok: true })
    // Los choques se miran en TODAS las empresas del actor; lo demás, solo en la del trámite.
    const [choques, previas, despues] = doble.de('rrhh_ausencias', 'select')
    expect(choques!.filtros[0]).toBe(`in:empresa_id=[${EMP}|${EMP_AISA}]`)
    expect(previas!.filtros).toContain(`eq:empresa_id=${EMP}`)
    expect(despues!.filtros).toContain(`eq:empresa_id=${EMP}`)
    expect(doble.de('rrhh_ausencias', 'delete')[0]!.filtros).toContain(`eq:empresa_id=${EMP}`)
    expect((doble.de('rrhh_ausencias', 'upsert')[0]!.payload as { empresa_id: string }[]).map(f => f.empresa_id))
      .toEqual([EMP, EMP, EMP])
  })

  it('un trámite de una empresa que el ámbito no alcanza no toca las ausencias', async () => {
    expect(await aprobar({ empresa_id: EMP_AISA })).toEqual({ ok: false, error: 'Ese trámite no existe' })
    expect(doble.de('rrhh_ausencias')).toEqual([])
  })
})

describe('aprobarPermisoEn: lo que se niega sin escribir nada', () => {
  it.each([
    ['vacaciones aprobadas', { tipo: 'vacaciones', origen: 'solicitud', tramite_id: null }],
    ['una incapacidad', { tipo: 'incapacidad', tramite_id: null }],
    ['un permiso con sueldo de una solicitud', { origen: 'solicitud', tramite_id: null }],
    ['otro permiso especial', { tramite_id: T2 }],
    ['una fila del trámite con otro tipo', { tipo: 'permiso_sin_sueldo' }],
  ])('choca con %s: dice las fechas y no escribe nada', async (_n, extra) => {
    doble.colas.set('rrhh_ausencias', [resp([ausencia('2026-10-19', { id: 'v1', ...extra })])])
    expect(await aprobar()).toEqual({
      ok: false, error: 'La persona ya tiene ausencias registradas el 2026-10-19: revisa el calendario antes de aprobar.',
    })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('varias fechas en choque salen ordenadas y sin repetir', async () => {
    doble.colas.set('rrhh_ausencias', [resp([
      ausencia('2026-10-20', { id: 'x1', tipo: 'vacaciones', tramite_id: null }),
      ausencia('2026-10-16', { id: 'x2', tipo: 'home_office', tramite_id: null }),
      ausencia('2026-10-20', { id: 'x3', tipo: 'incapacidad', tramite_id: null }),
    ])])
    expect(await aprobar()).toEqual({
      ok: false, error: 'La persona ya tiene ausencias registradas el 2026-10-16, 2026-10-20: revisa el calendario antes de aprobar.',
    })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('una fila de OTRA persona o de otra fecha (el doble no filtra) no cuenta como choque', async () => {
    lecturasAusencias(
      [ausencia('2026-10-19', { id: 'b1', employee_id: BETO, tipo: 'vacaciones', tramite_id: null }),
        ausencia('2026-10-23', { id: 'b2', tipo: 'vacaciones', tramite_id: null })],
      FECHAS.map(f => ausencia(f)),
    )
    expect(await aprobar()).toEqual({ ok: true })
  })

  it('sin feriados móviles del año no se calcula', async () => {
    m.aniosConMoviles = new Set()
    expect(await aprobar()).toEqual({ ok: false, error: 'Faltan los feriados móviles de 2026: RRHH tiene que cargarlos antes de calcular el permiso.' })
    expect(doble.escriturasHechas()).toEqual([])
    expect(doble.de('rrhh_ausencias')).toEqual([])
  })

  it('si cruza a un año sin móviles, también se niega', async () => {
    const datos = { ...DATOS, desde: '2026-12-30', hasta: '2027-01-01' }
    expect(await s.aprobarPermisoEn({
      ambito: ambitoUna(EMP), tramite: fila({ tipo: 'permiso_especial', datos }), email: 'rrhh@mpl.hn', resolucion: '', ahora: AHORA,
    })).toEqual({ ok: false, error: 'Faltan los feriados móviles de 2027: RRHH tiene que cargarlos antes de calcular el permiso.' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it.each([
    ['inactiva', { status: 'inactive' }, 'La persona ya no está activa: rechaza el trámite o aclara con ella su situación.'],
    ['con salida pasada', { end_date: '2026-10-14' }, 'La persona ya no está activa: rechaza el trámite o aclara con ella su situación.'],
    ['que sale antes de que termine el permiso', { end_date: '2026-10-19' },
      'La persona sale de la empresa antes de que termine el permiso: rechaza el trámite o aclara con ella las fechas.'],
    ['de otra empresa', { empresa_id: EMP_AISA }, 'La persona ya no es de la empresa de este trámite: recházalo y que lo vuelva a pedir.'],
  ])('la persona %s: se niega sin escribir', async (_n, extra, error) => {
    persona(extra)
    expect(await aprobar()).toEqual({ ok: false, error })
    expect(doble.escriturasHechas()).toEqual([])
    expect(doble.de('rrhh_ausencias')).toEqual([])
  })

  it('una salida el último día del permiso todavía vale', async () => {
    persona({ end_date: '2026-10-20' })
    lecturasAusencias([], FECHAS.map(f => ausencia(f)))
    expect(await aprobar()).toEqual({ ok: true })
  })

  it('sin la persona en el ámbito, se niega', async () => {
    doble.lecturas.set('employees', resp([]))
    expect(await aprobar()).toEqual({ ok: false, error: 'La persona ya no es de la empresa de este trámite: recházalo y que lo vuelva a pedir.' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it.each([
    ['no es permiso', { tipo: 'libre' as const }, 'Ese trámite no es un permiso especial'],
    ['ya no está pendiente', { estado: 'cancelada' as const }, 'Este trámite ya no está pendiente: recarga la página'],
    ['es de otra empresa', { empresa_id: EMP_AISA }, 'Ese trámite no existe'],
    ['le faltan los datos', { datos: { permiso: 'duelo' } }, 'Al trámite le faltan los datos del permiso'],
    ['tiene una fecha que no existe', { datos: { ...DATOS, desde: '2026-02-31' } }, 'Al trámite le faltan los datos del permiso'],
    ['pasa del tope de días', { datos: { ...DATOS, dias: 61 } }, 'Al trámite le faltan los datos del permiso'],
  ])('un trámite que %s no se toca', async (_n, extra, error) => {
    expect(await aprobar(extra)).toEqual({ ok: false, error })
    expect(doble.anotaciones).toEqual([])
  })
})

describe('aprobarPermisoEn: cuando algo falla después de escribir', () => {
  it('si el insert falla, no aprueba ni borra (no escribió nada) y la consola no lleva datos', async () => {
    doble.colas.set('rrhh_ausencias', [resp([])])
    doble.escrituras.set('rrhh_ausencias', { data: null, error: { message: 'duplicate key value violates unique constraint' } })
    expect(await aprobar()).toEqual(NO_REGISTRO)
    expect(doble.de('rrhh_tramites', 'update')).toEqual([])
    expect(doble.de('rrhh_ausencias', 'delete')).toEqual([])
    consolaLimpia()
  })

  it('si después del insert no están exactamente los días, borra las del trámite y no aprueba', async () => {
    doble.lecturas.set('rrhh_tramites', resp([fila({ tipo: 'permiso_especial', datos: DATOS })]))
    lecturasAusencias([], [ausencia('2026-10-16'), ausencia('2026-10-19')])
    expect(await aprobar()).toEqual(NO_REGISTRO)
    expect(doble.de('rrhh_tramites', 'update')).toEqual([])
    expect(doble.de('rrhh_ausencias', 'delete')[0]!.filtros).toEqual([`eq:tramite_id=${T1}`, `eq:empresa_id=${EMP}`])
  })

  it('una fila de más (de un intento con otras fechas) también deshace', async () => {
    doble.lecturas.set('rrhh_tramites', resp([fila({ tipo: 'permiso_especial', datos: DATOS })]))
    lecturasAusencias([], [...FECHAS.map(f => ausencia(f)), ausencia('2026-10-21')])
    expect(await aprobar()).toEqual(NO_REGISTRO)
    expect(doble.de('rrhh_tramites', 'update')).toEqual([])
    expect(doble.de('rrhh_ausencias', 'delete')).toHaveLength(1)
  })

  it('si la aprobación final toca cero filas y el trámite ya no está aprobado, se borran las ausencias del trámite', async () => {
    lecturasAusencias([], FECHAS.map(f => ausencia(f)))
    doble.escrituras.set('rrhh_tramites', { data: [], error: null })
    doble.lecturas.set('rrhh_tramites', resp([fila({ tipo: 'permiso_especial', datos: DATOS, estado: 'cancelada', resuelto_el: 'x', resuelto_por_email: 'ana@mpl.hn' })]))
    expect(await aprobar()).toEqual(CAMBIO)
    const del = doble.de('rrhh_ausencias', 'delete')
    expect(del).toHaveLength(1)
    expect(del[0]!.filtros).toEqual([`eq:tramite_id=${T1}`, `eq:empresa_id=${EMP}`])
  })

  it('si otra persona de RRHH lo aprobó primero, NO borra: los días son los del permiso aprobado', async () => {
    lecturasAusencias([], FECHAS.map(f => ausencia(f)))
    doble.escrituras.set('rrhh_tramites', { data: [], error: null })
    doble.lecturas.set('rrhh_tramites', resp([fila({
      tipo: 'permiso_especial', datos: DATOS, estado: 'aprobada', ausencia_id: 'a-2026-10-16', resuelto_el: 'x', resuelto_por_email: 'otra@mpl.hn',
    })]))
    expect(await aprobar()).toEqual(CAMBIO)
    expect(doble.de('rrhh_ausencias', 'delete')).toEqual([])
  })

  it('si la aprobación final da error, se deshace y el mensaje sale traducido', async () => {
    lecturasAusencias([], FECHAS.map(f => ausencia(f)))
    doble.escrituras.set('rrhh_tramites', { data: null, error: { message: 'new row violates check constraint "rrhh_tramites_ausencia"' } })
    doble.lecturas.set('rrhh_tramites', resp([fila({ tipo: 'permiso_especial', datos: DATOS })]))
    expect(await aprobar()).toEqual({ ok: false, error: 'Algún dato del trámite no es válido' })
    expect(doble.de('rrhh_ausencias', 'delete')).toHaveLength(1)
  })

  it('si no se puede releer el trámite, igual intenta borrar (la base protege a uno aprobado)', async () => {
    lecturasAusencias([], FECHAS.map(f => ausencia(f)))
    doble.escrituras.set('rrhh_tramites', { data: [], error: null })
    doble.lecturas.set('rrhh_tramites', { data: null, error: { message: 'timeout' } })
    expect(await aprobar()).toEqual(CAMBIO)
    expect(doble.de('rrhh_ausencias', 'delete')).toHaveLength(1)
    consolaLimpia()
  })
})

describe('borrarDiasDePermiso', () => {
  it('borra solo por el tramite_id', async () => {
    await s.borrarDiasDePermiso(ambitoUna(EMP), { id: T1, empresa_id: EMP })
    expect(doble.escriturasHechas().map(x => ({ t: x.tabla, op: x.op, f: x.filtros })))
      .toEqual([{ t: 'rrhh_ausencias', op: 'delete', f: [`eq:tramite_id=${T1}`, `eq:empresa_id=${EMP}`] }])
  })

  it('un error de la base no se lanza y la consola lleva solo el mensaje', async () => {
    doble.escrituras.set('rrhh_ausencias', { data: null, error: { message: 'La ausencia de un trámite resuelto no se borra' } })
    await expect(s.borrarDiasDePermiso(ambitoUna(EMP), { id: T1, empresa_id: EMP })).resolves.toBeUndefined()
    expect(consola).toHaveBeenCalledTimes(1)
    consolaLimpia()
  })

  it('con un id que no es uuid no borra nada', async () => {
    await s.borrarDiasDePermiso(ambitoUna(EMP), { id: 'x', empresa_id: EMP })
    expect(doble.anotaciones).toEqual([])
  })

  it('con un trámite de una empresa fuera del ámbito no borra nada', async () => {
    await s.borrarDiasDePermiso(ambitoUna(EMP), { id: T1, empresa_id: EMP_AISA })
    expect(doble.anotaciones).toEqual([])
  })

  it('en consolidado borra, pero solo en la empresa del trámite', async () => {
    // `borrarDonde` lanza con un ámbito de varias empresas: el borrado va por el de la empresa del trámite.
    // Como el de arriba: desde la pantalla no se llega acá en consolidado —`cancelarTramite` y
    // `rechazarTramite` lo rechazan antes—, pero la capa server sigue siendo correcta por su cuenta.
    await s.borrarDiasDePermiso(ambitoVarias([EMP, EMP_AISA]), { id: T1, empresa_id: EMP_AISA })
    expect(doble.de('rrhh_ausencias', 'delete')[0]!.filtros).toEqual([`eq:tramite_id=${T1}`, `eq:empresa_id=${EMP_AISA}`])
    expect(consola).not.toHaveBeenCalled()
  })
})

describe('el permiso no descuenta vacaciones', () => {
  it('el saldo solo lee ausencias de tipo vacaciones, y el permiso es permiso_con_sueldo', () => {
    const saldo = readFileSync('lib/rrhh/saldo-server.ts', 'utf8')
    expect(saldo.match(/\.eq\('tipo', 'vacaciones'\)/g)?.length).toBeGreaterThanOrEqual(2)
    const fuente = readFileSync('lib/rrhh/tramites/permiso-server.ts', 'utf8')
    expect(fuente).not.toContain("'vacaciones'")
    expect(fuente).toContain("const TIPO_AUSENCIA = 'permiso_con_sueldo'")
  })
})

describe('getTiposPermisoEspecial', () => {
  it('sale de las políticas', async () => {
    expect(await s.getTiposPermisoEspecial()).toEqual([{ clave: 'duelo', etiqueta: 'Duelo', dias: 3, unidad: 'dias_habiles' }])
  })

  it('sin valores cargados no ofrece ninguno', async () => {
    m.politicas = [{ clave: 'permiso_especial.duelo.dias', valor: null, unidad: 'dias_habiles', etiqueta: 'Duelo' }]
    expect(await s.getTiposPermisoEspecial()).toEqual([])
  })
})

describe('calcularRango', () => {
  it('devuelve el rango con los feriados de la base', async () => {
    m.feriados = new Set(['2026-10-19'])
    expect(await s.calcularRango('2026-10-16', 2, 'dias_habiles')).toEqual({ ok: true, rango: { hasta: '2026-10-20', fechas: ['2026-10-16', '2026-10-20'] } })
  })

  it('sin móviles del año se niega con un mensaje claro', async () => {
    m.aniosConMoviles = new Set([2027])
    expect(await s.calcularRango('2026-10-16', 2, 'dias_habiles')).toEqual({
      ok: false, error: 'Faltan los feriados móviles de 2026: RRHH tiene que cargarlos antes de calcular el permiso.',
    })
  })

  it('un rango de días calendario sin ningún hábil se niega', async () => {
    expect(await s.calcularRango('2026-10-17', 2, 'dias_calendario')).toEqual({ ok: false, error: 'Ese rango no tiene ningún día hábil' })
  })

  it('una fecha imposible se niega', async () => {
    expect(await s.calcularRango('2026-02-31', 2, 'dias_habiles')).toEqual({ ok: false, error: 'Elige una fecha de inicio válida' })
  })
})
