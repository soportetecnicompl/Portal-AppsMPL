import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { ambitoUna, ambitoVarias, type Ambito } from '@/lib/empresas/ambito'
import { doble } from './doble-supabase'

const m = vi.hoisted(() => ({
  ErrorRrhh: class ErrorRrhh extends Error {
    constructor(public readonly motivo: string, mensaje: string) { super(mensaje) }
  },
  role: 'admin_rrhh',
  ambito: null as unknown,
  falloGuard: null as Error | null,
  revalidatePath: vi.fn(),
  DEP: '44444444-4444-4444-8444-444444444444',
  DEP_AISA: '77777777-7777-4777-8777-777777777777',
}))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/lib/rrhh/guard', () => ({
  ErrorRrhh: m.ErrorRrhh,
  requireRrhhPerms: async () => {
    if (m.falloGuard) throw m.falloGuard
    return {
      email: 'rrhh@mpl.hn', perms: { role: m.role }, alcance: { tipo: 'todos' }, ambito: m.ambito,
      empresas: [], puedeVerConsolidado: false,
    }
  },
}))
vi.mock('@/lib/rrhh/catalogos', () => ({
  // Los departamentos dependen del ámbito, como en la base: el de AISA solo aparece con AISA dentro.
  getDepartamentos: async (amb: { tipo: string; empresaId?: string; empresaIds?: string[] }) => {
    const empresas = amb.tipo === 'una' ? [amb.empresaId] : amb.empresaIds ?? []
    return [
      ...(empresas.includes('emp-mpl') ? [{ id: m.DEP, nombre: 'Operaciones', activo: true }] : []),
      ...(empresas.includes('emp-aisa') ? [{ id: m.DEP_AISA, nombre: 'Bodega AISA', activo: true }] : []),
    ]
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }))
vi.mock('@/lib/fechas', () => ({ fechaEnHonduras: () => '2026-10-15' }))

const a = await import('./admin-actions')
const servidor = await import('./admin-server')

const EMP = 'emp-mpl'
const P1 = '11111111-1111-4111-8111-111111111111'
const P2 = '22222222-2222-4222-8222-222222222222'
const R = '33333333-3333-4333-8333-333333333333'
const OTRA_RONDA = '66666666-6666-4666-8666-666666666666'
const DEP_AJENO = '55555555-5555-4555-8555-555555555555'
const CONTACTO = '77777777-7777-4777-8777-777777777777'
const SIN_PERMISO = { ok: false, error: 'Solo RRHH administra el Pulse' }
const GENERICO = 'No se pudo guardar la ronda. Inténtalo de nuevo en un momento.'

const CATALOGO = [
  { id: P1, texto: 'Me siento parte de mi equipo', tipo: 'escala', categoria: 'Equipo', orden: 1, activo: true },
  { id: P2, texto: '¿Qué cambiarías?', tipo: 'abierta', categoria: 'Comentarios', orden: 2, activo: true },
]
const PREGUNTAS_RONDA = [
  { ronda_id: R, orden: 1, texto: 'Me siento parte de mi equipo', tipo: 'escala' },
  { ronda_id: R, orden: 2, texto: '¿Qué cambiarías?', tipo: 'abierta' },
]
const NUEVA = {
  nombre: 'Clima de noviembre', abre: '', cierra: '', departamentoId: '', sede: '', corte: 'departamento',
  preguntaIds: [P2, P1],
}

function cargarRonda(estado: string, preguntas: unknown[] = PREGUNTAS_RONDA, extra: Record<string, unknown> = {}) {
  doble.lecturas.set('rrhh_pulse_rondas', {
    data: [{
      id: R, nombre: 'Clima de octubre', estado, abre: '2026-10-16', cierra: '2026-10-31', empresa_id: EMP,
      departamento_id: null, sede: null, corte: 'departamento', creada_por: 'rrhh@mpl.hn',
      created_at: '2026-10-01T12:00:00Z', mezclada_el: null, ...extra,
    }],
    error: null,
  })
  doble.lecturas.set('rrhh_pulse_ronda_preguntas', { data: preguntas, error: null })
}

function todasLasAcciones() {
  return Promise.all([
    a.guardarPreguntaPulse(null, { texto: 'x', tipo: 'escala', categoria: '', orden: 1 }),
    a.activarPreguntaPulse(P1, false),
    a.crearRonda(NUEVA),
    a.editarRonda(R, NUEVA),
    a.duplicarRonda(R),
    a.abrirRonda(R),
    a.cerrarRonda(R),
    a.eliminarRonda(R),
    a.atenderContactoPulse(CONTACTO),
  ])
}

beforeEach(() => {
  doble.reiniciar()
  m.role = 'admin_rrhh'
  m.ambito = ambitoUna(EMP) as Ambito
  m.falloGuard = null
  m.revalidatePath.mockClear()
})

describe('quién administra', () => {
  it.each(['colaborador', 'jefatura', 'auditor'])('%s no administra nada y no se escribe nada', async role => {
    m.role = role
    cargarRonda('borrador')
    doble.lecturas.set('rrhh_pulse_preguntas', { data: CATALOGO, error: null })
    const resultados = await todasLasAcciones()
    for (const r of resultados) expect(r).toEqual(SIN_PERMISO)
    expect(doble.anotaciones).toEqual([])
    expect(doble.rpcs).toEqual([])
    expect(m.revalidatePath).not.toHaveBeenCalled()
  })

  it.each([
    ['no_autenticado', 'Tu sesión expiró: vuelve a iniciar sesión'],
    ['sin_acceso', 'Solo RRHH administra el Pulse'],
    ['sin_vinculo', 'Tu usuario no está vinculado a un colaborador del padrón'],
    ['padron_excedido', 'No se pudo comprobar tu acceso, inténtalo de nuevo'],
    ['sin_empresas', 'No se pudo comprobar tu acceso, inténtalo de nuevo'],
  ])('el motivo %s del guard se traduce, sin filtrar el detalle interno', async (motivo, mensaje) => {
    m.falloGuard = new m.ErrorRrhh(motivo, 'detalle interno')
    for (const r of await todasLasAcciones()) expect(r).toEqual({ ok: false, error: mensaje })
    expect(doble.anotaciones).toEqual([])
  })

  it('un error que no es del guard se relanza, no se disfraza de falta de permiso', async () => {
    m.falloGuard = new Error('fetch failed')
    await expect(a.abrirRonda(R)).rejects.toThrow('fetch failed')
    await expect(a.guardarPreguntaPulse(null, {})).rejects.toThrow('fetch failed')
    expect(doble.anotaciones).toEqual([])
  })
})

describe('crearRonda', () => {
  it('copia texto y tipo del catálogo en el orden elegido, en la empresa del ámbito y en borrador', async () => {
    doble.lecturas.set('rrhh_pulse_preguntas', { data: CATALOGO, error: null })
    expect(await a.crearRonda(NUEVA)).toEqual({ ok: true, id: 'nuevo' })
    expect(doble.de('rrhh_pulse_rondas', 'insert')[0]!.payload).toEqual({
      nombre: 'Clima de noviembre', estado: 'borrador', abre: null, cierra: null, departamento_id: null,
      sede: null, corte: 'departamento', creada_por: 'rrhh@mpl.hn', empresa_id: EMP,
    })
    expect(doble.de('rrhh_pulse_ronda_preguntas', 'insert')[0]!.payload).toEqual([
      { ronda_id: 'nuevo', orden: 1, texto: '¿Qué cambiarías?', tipo: 'abierta' },
      { ronda_id: 'nuevo', orden: 2, texto: 'Me siento parte de mi equipo', tipo: 'escala' },
    ])
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('guarda el corte elegido', async () => {
    doble.lecturas.set('rrhh_pulse_preguntas', { data: CATALOGO, error: null })
    await a.crearRonda({ ...NUEVA, corte: 'sede' })
    expect(doble.de('rrhh_pulse_rondas', 'insert')[0]!.payload).toMatchObject({ corte: 'sede' })
  })

  it('sin corte no se crea: no hay default silencioso', async () => {
    doble.lecturas.set('rrhh_pulse_preguntas', { data: CATALOGO, error: null })
    const { corte: _corte, ...sinCorte } = NUEVA
    expect(await a.crearRonda(sinCorte)).toEqual({ ok: false, error: 'El corte de resultados no es válido' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('en el consolidado no se crea nada', async () => {
    m.ambito = ambitoVarias([EMP, 'emp-aisa'])
    const r = await a.crearRonda(NUEVA)
    expect(r).toEqual({ ok: false, error: 'Elige una empresa antes de crear una ronda: en el consolidado no se crea nada' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un departamento de otra empresa no es destino', async () => {
    doble.lecturas.set('rrhh_pulse_preguntas', { data: CATALOGO, error: null })
    const r = await a.crearRonda({ ...NUEVA, departamentoId: DEP_AJENO })
    expect(r).toEqual({ ok: false, error: 'Ese departamento no es de esta empresa' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('una pregunta desactivada no se copia', async () => {
    doble.lecturas.set('rrhh_pulse_preguntas', { data: CATALOGO.map(p => ({ ...p, activo: p.id !== P1 })), error: null })
    expect((await a.crearRonda(NUEVA)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('si fallan las preguntas, no queda una ronda vacía y no se filtra el error de la base', async () => {
    doble.lecturas.set('rrhh_pulse_preguntas', { data: CATALOGO, error: null })
    doble.escrituras.set('rrhh_pulse_ronda_preguntas', { data: null, error: { message: 'boom interno' } })
    const espia = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const r = await a.crearRonda(NUEVA)
      expect(r).toEqual({ ok: false, error: GENERICO })
    } finally {
      espia.mockRestore()
    }
    expect(doble.de('rrhh_pulse_rondas', 'delete')).toHaveLength(1)
    expect(m.revalidatePath).not.toHaveBeenCalled()
  })
})

describe('el ciclo de una ronda', () => {
  it('abrir un borrador completo lo pasa a abierta, acotado por id, empresa y estado', async () => {
    cargarRonda('borrador')
    expect(await a.abrirRonda(R)).toEqual({ ok: true })
    const [cambio] = doble.de('rrhh_pulse_rondas', 'update')
    expect(cambio!.payload).toEqual({ estado: 'abierta' })
    expect(cambio!.filtros).toEqual(expect.arrayContaining([`eq:id=${R}`, `eq:empresa_id=${EMP}`, 'eq:estado=borrador']))
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('una ronda sin escala ni eNPS no se abre', async () => {
    cargarRonda('borrador', [{ ronda_id: R, orden: 1, texto: '¿Qué cambiarías?', tipo: 'abierta' }])
    expect(await a.abrirRonda(R)).toEqual({ ok: false, error: 'La ronda necesita al menos una pregunta de escala o de eNPS' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('las preguntas de OTRA ronda que trajera la consulta no cuentan para abrir (doble cerrojo)', async () => {
    cargarRonda('borrador', [
      { ronda_id: R, orden: 1, texto: '¿Qué cambiarías?', tipo: 'abierta' },
      { ronda_id: OTRA_RONDA, orden: 1, texto: 'Ajena', tipo: 'escala' },
    ])
    expect(await a.abrirRonda(R)).toEqual({ ok: false, error: 'La ronda necesita al menos una pregunta de escala o de eNPS' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un borrador sin fechas no se abre', async () => {
    cargarRonda('borrador', PREGUNTAS_RONDA, { abre: null, cierra: null })
    expect((await a.abrirRonda(R)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un borrador cuyo departamento ya no es de la empresa (o se desactivó) no se abre', async () => {
    cargarRonda('borrador', PREGUNTAS_RONDA, { departamento_id: DEP_AJENO })
    expect(await a.abrirRonda(R)).toEqual({ ok: false, error: 'Ese departamento no es de esta empresa' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it.each(['cerrada', 'abierta'])('una %s no se (re)abre', async estado => {
    cargarRonda(estado)
    expect(await a.abrirRonda(R)).toEqual({ ok: false, error: 'Solo se abre una ronda en borrador' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('si el estado cambió entre la lectura y la escritura (cero filas), lo dice', async () => {
    cargarRonda('borrador')
    doble.escrituras.set('rrhh_pulse_rondas', { data: [], error: null })
    expect(await a.abrirRonda(R)).toEqual({
      ok: false, error: 'La ronda cambió mientras tanto: recarga la página e inténtalo de nuevo',
    })
    expect(m.revalidatePath).not.toHaveBeenCalled()
  })

  it.each([
    ['El corte de una encuesta no se cambia una vez publicada', 'El corte de una encuesta no se cambia una vez publicada'],
    ['Una encuesta publicada no vuelve a borrador', 'Una encuesta publicada no vuelve a borrador'],
    ['new row for relation "rrhh_pulse_rondas" violates check constraint "rrhh_pulse_rondas_fechas"',
      'Una ronda abierta o cerrada necesita fechas de apertura y de cierre, en orden'],
    ['new row for relation "rrhh_pulse_rondas" violates check constraint "rrhh_pulse_rondas_nombre_check"',
      'Algún dato de la ronda no es válido'],
    ['connection reset by peer at 10.0.0.1', GENERICO],
  ])('un error de la base "%s" llega limpio', async (sql, limpio) => {
    cargarRonda('borrador')
    doble.escrituras.set('rrhh_pulse_rondas', { data: null, error: { message: sql } })
    const espia = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(await a.abrirRonda(R)).toEqual({ ok: false, error: limpio })
    } finally {
      espia.mockRestore()
    }
  })

  it('una ronda de otra empresa se comporta como inexistente', async () => {
    cargarRonda('borrador', PREGUNTAS_RONDA, { empresa_id: 'emp-aisa' })
    for (const r of [await a.abrirRonda(R), await a.cerrarRonda(R), await a.editarRonda(R, NUEVA),
      await a.eliminarRonda(R), await a.duplicarRonda(R)]) {
      expect(r).toEqual({ ok: false, error: 'Esa ronda no existe' })
    }
    expect(doble.escriturasHechas()).toEqual([])
    expect(doble.rpcs).toEqual([])
  })

  it('la ronda se lee con el ámbito', async () => {
    cargarRonda('borrador')
    await a.abrirRonda(R)
    expect(doble.de('rrhh_pulse_rondas', 'select')[0]!.filtros).toEqual(
      expect.arrayContaining([`eq:id=${R}`, `eq:empresa_id=${EMP}`]),
    )
  })

  it('una abierta no se edita', async () => {
    cargarRonda('abierta')
    expect(await a.editarRonda(R, NUEVA)).toEqual({ ok: false, error: 'Solo se edita una ronda en borrador' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it.each(['abierta', 'cerrada'])('cambiarle el corte a una %s se rechaza antes de tocar la base', async estado => {
    cargarRonda(estado)
    expect(await a.editarRonda(R, { ...NUEVA, corte: 'sede' })).toEqual({
      ok: false, error: 'El corte de una encuesta no se cambia una vez publicada',
    })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('editar un borrador cambia solo nombre, fechas, destino y corte, y solo si sigue en borrador', async () => {
    cargarRonda('borrador')
    const r = await a.editarRonda(R, {
      nombre: 'Nuevo nombre', abre: '2026-10-20', cierra: '2026-10-30', departamentoId: m.DEP, sede: 'TGU',
      corte: 'sede', estado: 'cerrada', empresa_id: 'otra', preguntaIds: [P1], mezclada_el: '2026-01-01',
    })
    expect(r).toEqual({ ok: true })
    const [cambio] = doble.de('rrhh_pulse_rondas', 'update')
    expect(cambio!.payload).toEqual({
      nombre: 'Nuevo nombre', abre: '2026-10-20', cierra: '2026-10-30', departamento_id: m.DEP, sede: 'TGU',
      corte: 'sede',
    })
    expect(cambio!.filtros).toEqual(expect.arrayContaining([`eq:id=${R}`, `eq:empresa_id=${EMP}`, 'eq:estado=borrador']))
    expect(doble.de('rrhh_pulse_ronda_preguntas', 'insert')).toEqual([])
  })

  it('solo se elimina un borrador, y el estado va en el WHERE', async () => {
    cargarRonda('abierta')
    expect((await a.eliminarRonda(R)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
    doble.reiniciar()
    cargarRonda('borrador')
    expect(await a.eliminarRonda(R)).toEqual({ ok: true })
    expect(doble.de('rrhh_pulse_rondas', 'delete')[0]!.filtros).toEqual(
      expect.arrayContaining([`eq:id=${R}`, `eq:empresa_id=${EMP}`, 'eq:estado=borrador']),
    )
  })

  it('un id que no es uuid no consulta nada', async () => {
    for (const r of [await a.abrirRonda('x'), await a.cerrarRonda('x'), await a.editarRonda('x', NUEVA),
      await a.eliminarRonda('x'), await a.duplicarRonda('x')]) {
      expect(r).toEqual({ ok: false, error: 'La ronda no es válida' })
    }
    expect(doble.anotaciones).toEqual([])
  })
})

describe('cerrar y mezclar', () => {
  it('cerrar una abierta la deja cerrada (solo si sigue abierta) y mezcla sus respuestas', async () => {
    cargarRonda('abierta')
    expect(await a.cerrarRonda(R)).toEqual({ ok: true })
    const [cambio] = doble.de('rrhh_pulse_rondas', 'update')
    expect(cambio!.payload).toEqual({ estado: 'cerrada' })
    expect(cambio!.filtros).toEqual(expect.arrayContaining([`eq:id=${R}`, `eq:empresa_id=${EMP}`, 'eq:estado=abierta']))
    expect(doble.rpcs).toEqual([{ nombre: 'rrhh_pulse_mezclar', params: { p_ronda: R } }])
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('si mezclar falla, el cierre se mantiene, se avisa y solo se registra el mensaje', async () => {
    cargarRonda('abierta')
    doble.rpcRespuesta = { data: null, error: { message: 'deadlock detected' } }
    const espias = (['log', 'info', 'warn', 'error', 'debug'] as const).map(k => vi.spyOn(console, k).mockImplementation(() => {}))
    try {
      expect(await a.cerrarRonda(R)).toEqual({
        ok: true, aviso: 'La encuesta se cerró, pero las respuestas aún no se mezclaron: usa «Reintentar mezcla» en la lista de rondas',
      })
      expect(doble.de('rrhh_pulse_rondas', 'update')).toHaveLength(1)
      expect(doble.de('rrhh_pulse_rondas', 'delete')).toEqual([])
      const registrado = JSON.stringify(espias.flatMap(e => e.mock.calls))
      expect(registrado).toContain('deadlock detected')
      expect(registrado).not.toContain(R)
      expect(registrado).not.toContain('rrhh@mpl.hn')
    } finally {
      espias.forEach(e => e.mockRestore())
    }
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('volver a cerrar una cerrada sin mezclar solo reintenta la mezcla', async () => {
    cargarRonda('cerrada')
    expect(await a.cerrarRonda(R)).toEqual({ ok: true })
    expect(doble.escriturasHechas()).toEqual([])
    expect(doble.rpcs).toEqual([{ nombre: 'rrhh_pulse_mezclar', params: { p_ronda: R } }])
  })

  it('si el reintento de la mezcla vuelve a fallar, no es un éxito', async () => {
    cargarRonda('cerrada')
    doble.rpcRespuesta = { data: null, error: { message: 'deadlock detected' } }
    const espia = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(await a.cerrarRonda(R)).toEqual({
        ok: false, error: 'Las respuestas de la encuesta aún no se mezclaron: inténtalo de nuevo en un momento',
      })
    } finally {
      espia.mockRestore()
    }
  })

  it('cerrar una cerrada ya mezclada no hace nada y no falla', async () => {
    cargarRonda('cerrada', PREGUNTAS_RONDA, { mezclada_el: '2026-10-20T00:00:00Z' })
    expect(await a.cerrarRonda(R)).toEqual({ ok: true })
    expect(doble.escriturasHechas()).toEqual([])
    expect(doble.rpcs).toEqual([])
  })

  it('un borrador no se cierra', async () => {
    cargarRonda('borrador')
    expect(await a.cerrarRonda(R)).toEqual({ ok: false, error: 'Solo se cierra una ronda abierta' })
    expect(doble.escriturasHechas()).toEqual([])
    expect(doble.rpcs).toEqual([])
  })

  it('si el cierre no se escribe, no se mezcla', async () => {
    cargarRonda('abierta')
    doble.escrituras.set('rrhh_pulse_rondas', { data: [], error: null })
    expect((await a.cerrarRonda(R)).ok).toBe(false)
    expect(doble.rpcs).toEqual([])
  })
})

describe('el destino es de la empresa de la RONDA, no del ámbito', () => {
  beforeEach(() => { m.ambito = ambitoVarias([EMP, 'emp-aisa']) })

  it('en el consolidado no se le pone a un borrador de MPL un departamento de AISA', async () => {
    cargarRonda('borrador')
    expect(await a.editarRonda(R, { ...NUEVA, departamentoId: m.DEP_AISA })).toEqual({
      ok: false, error: 'Ese departamento no es de esta empresa',
    })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('en el consolidado sí se le pone uno de su propia empresa', async () => {
    cargarRonda('borrador')
    expect(await a.editarRonda(R, { ...NUEVA, departamentoId: m.DEP })).toEqual({ ok: true })
  })

  it('al abrir, un departamento de otra empresa en el borrador lo frena aunque el ámbito lo alcance', async () => {
    cargarRonda('borrador', PREGUNTAS_RONDA, { departamento_id: m.DEP_AISA })
    expect(await a.abrirRonda(R)).toEqual({ ok: false, error: 'Ese departamento no es de esta empresa' })
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('getRondas cuenta sin traer filas', () => {
  const AMB = ambitoUna(EMP)

  it('1500 participaciones de una ronda son 1500 (max_rows de PostgREST no recorta un conteo)', async () => {
    cargarRonda('abierta')
    doble.lecturas.set('rrhh_pulse_participacion', {
      data: Array.from({ length: 1500 }, () => ({ ronda_id: R })), error: null,
    })
    const [ronda] = await servidor.getRondas(AMB)
    expect(ronda).toMatchObject({ id: R, preguntas: 2, participaciones: 1500 })
    for (const t of ['rrhh_pulse_participacion', 'rrhh_pulse_ronda_preguntas']) {
      const [consulta] = doble.de(t, 'select')
      expect(consulta!.opciones).toEqual({ count: 'exact', head: true })
      expect(consulta!.filtros).toEqual([`eq:ronda_id=${R}`])
    }
  })

  it('una ronda de otra empresa que trajera la consulta ni se devuelve ni se cuenta', async () => {
    cargarRonda('abierta', PREGUNTAS_RONDA, { empresa_id: 'emp-aisa' })
    expect(await servidor.getRondas(AMB)).toEqual([])
    expect(doble.de('rrhh_pulse_participacion')).toEqual([])
    expect(doble.de('rrhh_pulse_ronda_preguntas')).toEqual([])
  })

  it('un error al contar no se disfraza de cero', async () => {
    cargarRonda('abierta')
    doble.lecturas.set('rrhh_pulse_participacion', { data: null, error: { message: 'boom' } })
    await expect(servidor.getRondas(AMB)).rejects.toThrow(/participación/)
  })
})

describe('cambiarEstadoRondaEn', () => {
  const AMB = ambitoUna(EMP)

  it.each([['cerrada', 'abierta'], ['abierta', 'borrador'], ['cerrada', 'borrador'], ['borrador', 'cerrada']] as const)(
    '%s → %s no se escribe aunque la llame otro código', async (de, aEstado) => {
      expect(await servidor.cambiarEstadoRondaEn(AMB, R, de, aEstado)).toBe('Ese cambio de estado no está permitido')
      expect(doble.escriturasHechas()).toEqual([])
    },
  )
})

describe('mezclarSiTerminada (para la lectura de resultados)', () => {
  const AMB = ambitoUna(EMP)

  it('una abierta cuyo cierre ya pasó se mezcla', async () => {
    cargarRonda('abierta', PREGUNTAS_RONDA, { cierra: '2026-10-14' })
    expect(await servidor.mezclarSiTerminada(AMB, R, '2026-10-15')).toEqual({ ok: true, mezclo: true })
    expect(doble.rpcs).toEqual([{ nombre: 'rrhh_pulse_mezclar', params: { p_ronda: R } }])
  })

  it('una abierta en fechas, un borrador o una ya mezclada no se tocan', async () => {
    cargarRonda('abierta', PREGUNTAS_RONDA, { cierra: '2026-10-15' })
    expect(await servidor.mezclarSiTerminada(AMB, R, '2026-10-15')).toEqual({ ok: true, mezclo: false })
    cargarRonda('borrador', PREGUNTAS_RONDA, { cierra: '2026-10-01' })
    expect(await servidor.mezclarSiTerminada(AMB, R, '2026-10-15')).toEqual({ ok: true, mezclo: false })
    cargarRonda('cerrada', PREGUNTAS_RONDA, { mezclada_el: '2026-10-20T00:00:00Z' })
    expect(await servidor.mezclarSiTerminada(AMB, R, '2026-10-15')).toEqual({ ok: true, mezclo: false })
    expect(doble.rpcs).toEqual([])
  })

  it('una ronda de otra empresa no se mezcla', async () => {
    cargarRonda('cerrada', PREGUNTAS_RONDA, { empresa_id: 'emp-aisa' })
    expect(await servidor.mezclarSiTerminada(AMB, R, '2026-10-15')).toEqual({ ok: false, error: 'Esa ronda no existe' })
    expect(doble.rpcs).toEqual([])
  })

  it('un fallo de la mezcla se devuelve como valor, sin lanzar', async () => {
    cargarRonda('cerrada')
    doble.rpcRespuesta = { data: null, error: { message: 'boom' } }
    const espia = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect((await servidor.mezclarSiTerminada(AMB, R, '2026-10-15')).ok).toBe(false)
    } finally {
      espia.mockRestore()
    }
  })
})

describe('mezclarTerminadasDelAmbito (antes de listar las rondas)', () => {
  const AMB = ambitoUna(EMP)
  const fila = (id: string, extra: Record<string, unknown>) => ({
    id, nombre: `Ronda ${id}`, estado: 'abierta', abre: '2026-09-01', cierra: '2026-09-30', empresa_id: EMP,
    departamento_id: null, sede: null, corte: 'departamento', creada_por: 'rrhh@mpl.hn',
    created_at: '2026-09-01T12:00:00Z', mezclada_el: null, ...extra,
  })
  const TERMINADA_POR_FECHA = fila('t-fecha', { cierra: '2026-10-14' })
  const CERRADA_SIN_MEZCLA = fila('t-cerrada', { estado: 'cerrada' })
  const LISTA = [
    TERMINADA_POR_FECHA,
    CERRADA_SIN_MEZCLA,
    fila('ya-mezclada', { estado: 'cerrada', mezclada_el: '2026-10-01T06:00:00Z' }),
    fila('en-fechas', { cierra: '2026-10-15' }),
    fila('borrador', { estado: 'borrador', cierra: '2026-10-01' }),
    fila('ajena', { estado: 'cerrada', empresa_id: 'emp-aisa' }),
  ]

  it('mezcla solo las terminadas (cerradas o abiertas con el cierre ya pasado) sin mezclar, de su empresa', async () => {
    doble.colas.set('rrhh_pulse_rondas', [
      { data: LISTA, error: null },
      { data: [TERMINADA_POR_FECHA], error: null },
      { data: [CERRADA_SIN_MEZCLA], error: null },
    ])
    await servidor.mezclarTerminadasDelAmbito(AMB, '2026-10-15')
    expect(doble.rpcs).toEqual([
      { nombre: 'rrhh_pulse_mezclar', params: { p_ronda: 't-fecha' } },
      { nombre: 'rrhh_pulse_mezclar', params: { p_ronda: 't-cerrada' } },
    ])
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('si la mezcla falla, sigue con las demás, no lanza y registra solo el mensaje', async () => {
    doble.colas.set('rrhh_pulse_rondas', [
      { data: [TERMINADA_POR_FECHA, CERRADA_SIN_MEZCLA], error: null },
      { data: [TERMINADA_POR_FECHA], error: null },
      { data: [CERRADA_SIN_MEZCLA], error: null },
    ])
    doble.rpcRespuesta = { data: null, error: { message: 'boom' } }
    const espia = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await expect(servidor.mezclarTerminadasDelAmbito(AMB, '2026-10-15')).resolves.toBeUndefined()
      expect(doble.rpcs).toHaveLength(2)
      const registrado = espia.mock.calls.flat().map(String).join(' ')
      expect(registrado).not.toContain('t-fecha')
      expect(registrado).not.toContain('t-cerrada')
    } finally {
      espia.mockRestore()
    }
  })

  it('si no se pueden leer las rondas, no lanza ni mezcla nada', async () => {
    doble.lecturas.set('rrhh_pulse_rondas', { data: null, error: { message: 'base en pausa' } })
    const espia = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await expect(servidor.mezclarTerminadasDelAmbito(AMB, '2026-10-15')).resolves.toBeUndefined()
      expect(doble.rpcs).toEqual([])
      expect(espia).toHaveBeenCalledWith(expect.any(String), 'base en pausa')
    } finally {
      espia.mockRestore()
    }
  })
})

describe('duplicarRonda', () => {
  it('copia las preguntas CONGELADAS de la ronda, no las del catálogo, en un borrador sin fechas', async () => {
    cargarRonda('cerrada')
    expect(await a.duplicarRonda(R)).toEqual({ ok: true, id: 'nuevo' })
    expect(doble.de('rrhh_pulse_rondas', 'insert')[0]!.payload).toMatchObject({
      nombre: 'Clima de octubre (copia)', estado: 'borrador', abre: null, cierra: null, empresa_id: EMP,
    })
    expect(doble.de('rrhh_pulse_ronda_preguntas', 'insert')[0]!.payload).toEqual(
      PREGUNTAS_RONDA.map(p => ({ ...p, ronda_id: 'nuevo' })),
    )
    expect(doble.de('rrhh_pulse_preguntas')).toEqual([])
  })

  it('aunque el catálogo ya no tenga esas preguntas o estén desactivadas', async () => {
    cargarRonda('cerrada')
    doble.lecturas.set('rrhh_pulse_preguntas', { data: CATALOGO.map(p => ({ ...p, activo: false, texto: 'cambiado' })), error: null })
    expect(await a.duplicarRonda(R)).toEqual({ ok: true, id: 'nuevo' })
    expect(doble.de('rrhh_pulse_ronda_preguntas', 'insert')[0]!.payload).toEqual(
      PREGUNTAS_RONDA.map(p => ({ ...p, ronda_id: 'nuevo' })),
    )
  })

  it('mismo destino y corte; nada de respuestas, participación ni mezcla; la original no se toca', async () => {
    cargarRonda('cerrada', PREGUNTAS_RONDA, {
      departamento_id: m.DEP, sede: 'SPS', corte: 'sede', mezclada_el: '2026-10-20T00:00:00Z',
    })
    await a.duplicarRonda(R)
    const payload = doble.de('rrhh_pulse_rondas', 'insert')[0]!.payload as Record<string, unknown>
    expect(payload).toEqual({
      nombre: 'Clima de octubre (copia)', estado: 'borrador', abre: null, cierra: null, departamento_id: m.DEP,
      sede: 'SPS', corte: 'sede', creada_por: 'rrhh@mpl.hn', empresa_id: EMP,
    })
    expect(doble.de('rrhh_pulse_rondas', 'update')).toEqual([])
    expect(doble.de('rrhh_pulse_rondas', 'delete')).toEqual([])
    for (const t of ['rrhh_pulse_respuestas', 'rrhh_pulse_participacion', 'rrhh_pulse_contactos']) {
      expect(doble.de(t)).toEqual([])
    }
    expect(doble.rpcs).toEqual([])
  })

  it('las preguntas de otra ronda que trajera la consulta no se copian', async () => {
    cargarRonda('cerrada', [...PREGUNTAS_RONDA, { ronda_id: OTRA_RONDA, orden: 3, texto: 'Ajena', tipo: 'escala' }])
    await a.duplicarRonda(R)
    expect(doble.de('rrhh_pulse_ronda_preguntas', 'insert')[0]!.payload).toEqual(
      PREGUNTAS_RONDA.map(p => ({ ...p, ronda_id: 'nuevo' })),
    )
  })

  it('una ronda sin preguntas no se duplica, con el mensaje de la regla', async () => {
    cargarRonda('borrador', [])
    expect(await a.duplicarRonda(R)).toEqual({ ok: false, error: 'La ronda de origen no tiene preguntas que copiar' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('en el consolidado no se duplica', async () => {
    m.ambito = ambitoVarias([EMP, 'emp-aisa'])
    cargarRonda('cerrada')
    expect(await a.duplicarRonda(R)).toEqual({
      ok: false, error: 'Elige una empresa antes de crear una ronda: en el consolidado no se crea nada',
    })
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('el catálogo', () => {
  it('crear una pregunta guarda los cuatro campos, con el texto recortado', async () => {
    const r = await a.guardarPreguntaPulse(null, { texto: '  ¿Te sientes escuchado?  ', tipo: 'escala', categoria: 'Jefatura', orden: 3 })
    expect(r).toEqual({ ok: true })
    expect(doble.de('rrhh_pulse_preguntas', 'insert')[0]!.payload).toEqual({
      texto: '¿Te sientes escuchado?', tipo: 'escala', categoria: 'Jefatura', orden: 3,
    })
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('una categoría que solo cambia en mayúsculas, tildes o espacios se guarda con la forma existente', async () => {
    doble.lecturas.set('rrhh_pulse_preguntas', {
      data: [{ ...CATALOGO[0], categoria: 'Por sede' }, { ...CATALOGO[1], categoria: 'Comunicación' }], error: null,
    })
    await a.guardarPreguntaPulse(null, { texto: 'a', tipo: 'escala', categoria: '  por   SEDE ', orden: 1 })
    await a.guardarPreguntaPulse(null, { texto: 'b', tipo: 'escala', categoria: 'comunicacion', orden: 2 })
    await a.guardarPreguntaPulse(null, { texto: 'c', tipo: 'escala', categoria: 'Liderazgo', orden: 3 })
    expect(doble.de('rrhh_pulse_preguntas', 'insert').map(x => (x.payload as { categoria: string }).categoria))
      .toEqual(['Por sede', 'Comunicación', 'Liderazgo'])
  })

  it('al editar, la categoría de la misma pregunta no cuenta: se puede corregir su escritura', async () => {
    doble.lecturas.set('rrhh_pulse_preguntas', { data: [{ ...CATALOGO[0], categoria: 'por sede' }], error: null })
    await a.guardarPreguntaPulse(P1, { texto: 'Otra', tipo: 'escala', categoria: 'Por sede', orden: 1 })
    expect(doble.de('rrhh_pulse_preguntas', 'update')[0]!.payload).toMatchObject({ categoria: 'Por sede' })
  })

  it('un tipo que no existe se rechaza sin escribir', async () => {
    const r = await a.guardarPreguntaPulse(null, { texto: 'x', tipo: 'multiple', categoria: '', orden: 1 })
    expect(r).toEqual({ ok: false, error: 'El tipo de pregunta no es válido' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('una entrada sin forma no filtra el inglés de zod', async () => {
    const r = await a.guardarPreguntaPulse(null, null)
    expect(r).toEqual({ ok: false, error: 'Los datos no son válidos' })
  })

  it('editar y desactivar escriben sobre esa pregunta', async () => {
    await a.guardarPreguntaPulse(P1, { texto: 'Otra', tipo: 'escala', categoria: '', orden: 1 })
    await a.activarPreguntaPulse(P1, false)
    const [editar, desactivar] = doble.de('rrhh_pulse_preguntas', 'update')
    expect(editar!.filtros).toContain(`eq:id=${P1}`)
    expect(desactivar!.payload).toEqual({ activo: false })
    expect(desactivar!.filtros).toContain(`eq:id=${P1}`)
  })

  it('una pregunta que no existe (cero filas) no es un éxito', async () => {
    doble.escrituras.set('rrhh_pulse_preguntas', { data: [], error: null })
    expect(await a.activarPreguntaPulse(P1, true)).toEqual({ ok: false, error: 'Esa pregunta no existe' })
    expect(m.revalidatePath).not.toHaveBeenCalled()
  })

  it.each(['true', 1, null, undefined])('activo = %s no es booleano: se rechaza, no se convierte en false', async valor => {
    expect(await a.activarPreguntaPulse(P1, valor as unknown as boolean)).toEqual({
      ok: false, error: 'El estado de la pregunta no es válido',
    })
    expect(doble.anotaciones).toEqual([])
  })

  it('un id de pregunta que no es uuid no consulta nada', async () => {
    expect(await a.activarPreguntaPulse('x', true)).toEqual({ ok: false, error: 'La pregunta no es válida' })
    expect(await a.guardarPreguntaPulse('x', { texto: 'a', tipo: 'escala', categoria: '', orden: 1 }))
      .toEqual({ ok: false, error: 'La pregunta no es válida' })
    expect(doble.anotaciones).toEqual([])
  })

  it('un error de la base no se filtra tal cual', async () => {
    doble.escrituras.set('rrhh_pulse_preguntas', { data: null, error: { message: 'violates check constraint "x"' } })
    const espia = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(await a.guardarPreguntaPulse(null, { texto: 'a', tipo: 'escala', categoria: '', orden: 1 }))
        .toEqual({ ok: false, error: 'No se pudo guardar la pregunta. Inténtalo de nuevo en un momento.' })
    } finally {
      espia.mockRestore()
    }
  })
})

describe('atenderContactoPulse', () => {
  it('marca atendida una solicitud de una ronda de la empresa, con quién la atendió', async () => {
    doble.lecturas.set('rrhh_pulse_contactos', { data: [{ id: CONTACTO, ronda_id: R, estado: 'nuevo' }], error: null })
    doble.lecturas.set('rrhh_pulse_rondas', { data: [{ id: R, empresa_id: EMP }], error: null })
    expect(await a.atenderContactoPulse(CONTACTO)).toEqual({ ok: true })
    expect(doble.de('rrhh_pulse_contactos', 'update')[0]!.payload).toEqual({ estado: 'atendido', atendido_por: 'rrhh@mpl.hn' })
    expect(doble.de('rrhh_pulse_rondas', 'select')[0]!.filtros).toContain(`eq:empresa_id=${EMP}`)
    expect(doble.de('rrhh_pulse_respuestas')).toEqual([])
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('una solicitud de otra empresa no se escribe', async () => {
    doble.lecturas.set('rrhh_pulse_contactos', { data: [{ id: CONTACTO, ronda_id: OTRA_RONDA, estado: 'nuevo' }], error: null })
    doble.lecturas.set('rrhh_pulse_rondas', { data: [{ id: OTRA_RONDA, empresa_id: 'emp-aisa' }], error: null })
    expect(await a.atenderContactoPulse(CONTACTO)).toEqual({ ok: false, error: 'Esa solicitud no existe' })
    expect(doble.escriturasHechas()).toEqual([])
    expect(m.revalidatePath).not.toHaveBeenCalled()
  })

  it('un id que no es uuid no consulta nada', async () => {
    for (const id of ['x', '', null, 42] as unknown as string[]) {
      expect(await a.atenderContactoPulse(id)).toEqual({ ok: false, error: 'La solicitud no es válida' })
    }
    expect(doble.anotaciones).toEqual([])
  })
})

describe('el archivo de acciones', () => {
  const fuente = readFileSync('lib/rrhh/pulse/admin-actions.ts', 'utf8')

  it("es 'use server' y solo exporta funciones async", () => {
    expect(fuente.trimStart().startsWith("'use server'")).toBe(true)
    const exportadas = fuente.split(/\r?\n/).filter(x => x.startsWith('export '))
    expect(exportadas.length).toBeGreaterThan(0)
    for (const l of exportadas) {
      expect(l).toMatch(/^export (async function|type|interface) /)
    }
  })

  it('cada acción empieza por exigirAdministrador: una acción nueva no puede saltarse el guard', () => {
    const bloques = fuente.split(/\r?\nexport async function /).slice(1)
    expect(bloques.length).toBeGreaterThanOrEqual(9)
    for (const b of bloques) {
      const nombre = b.slice(0, b.indexOf('('))
      expect(b.indexOf('await exigirAdministrador()'), nombre).toBeGreaterThan(-1)
      expect(b.indexOf('await exigirAdministrador()'), nombre).toBe(b.indexOf('await '))
    }
  })
})
