import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { ambitoVarias } from '@/lib/empresas/ambito'
import { doble } from '../pulse/doble-supabase'

/**
 * Resolver por etapas, confirmar sueldo y cancelar (Task 5; Review Focus 3 y 5).
 *
 * El doble de Supabase ignora los filtros: lo que separa una fila ajena de un resultado es el
 * filtro en memoria de la acción, y los filtros pedidos quedan anotados para afirmarlos.
 */

const ANA = '11111111-1111-4111-8111-111111111111'
const JEFA = '22222222-2222-4222-8222-222222222222'
const OTRO = '33333333-3333-4333-8333-333333333333'
const R1 = '44444444-4444-4444-8444-444444444444'
const R2 = '55555555-5555-4555-8555-555555555555'
const S1 = '66666666-6666-4666-8666-666666666666'
const S_NO = '77777777-7777-4777-8777-777777777777'
/** La empresa activa del guard simulado. */
const EMP = '88888888-8888-4888-8888-888888888888'

const m = vi.hoisted(() => ({
  ErrorRrhh: class ErrorRrhh extends Error {
    constructor(public readonly motivo: string, mensaje: string) { super(mensaje) }
  },
  email: 'jefa@mpl.hn',
  role: 'jefatura',
  canApprove: null as boolean | null,
  equipo: [] as string[],
  propio: '',
  ids: {} as Record<string, string>,
  aristas: [] as { id: string; jefe_id: string | null }[],
  aristasLanzan: null as Error | null,
  falloGuard: null as Error | null,
  disponible: 30,
  /** Con valor, el guard devuelve este ámbito en vez de la empresa EMP. */
  ambito: null as unknown,
  getDisponible: vi.fn(),
  notificar: vi.fn(),
  revalidatePath: vi.fn(),
  programados: [] as Promise<unknown>[],
  sincronizar: vi.fn(),
  /** Con `diferir`, `after()` guarda la tarea en vez de correrla: así se ve qué corre DESPUÉS. */
  diferir: false,
  diferidas: [] as (() => unknown)[],
  upserts: [] as { tabla: string; filas: unknown; opciones: unknown }[],
}))

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../pulse/doble-supabase')
  const conUpsert = {
    ...supabaseFalso,
    from: (tabla: string) => {
      const b = supabaseFalso.from(tabla)
      return Object.assign(b, {
        upsert: (filas: unknown, opciones: unknown) => {
          m.upserts.push({ tabla, filas, opciones })
          return b.insert(filas)
        },
      })
    },
  }
  return { getSupabase: () => conUpsert }
})
vi.mock('@/lib/rrhh/guard', async () => {
  const { buildPerms } = await import('@/lib/rrhh/permissions')
  const { ambitoUna } = await import('@/lib/empresas/ambito')
  const { alcanceTodos, alcanceEquipo, alcancePropio } = await import('@/lib/rrhh/alcance')
  return {
    ErrorRrhh: m.ErrorRrhh,
    requireRrhhPerms: async () => {
      if (m.falloGuard) throw m.falloGuard
      const perms = buildPerms(m.role as never)
      if (m.canApprove !== null) perms.canApprove = m.canApprove
      const alcance = ['admin_rrhh', 'analista_rrhh', 'auditor'].includes(m.role)
        ? alcanceTodos()
        : m.role === 'jefatura' ? alcanceEquipo(m.equipo) : alcancePropio(m.propio)
      return {
        email: m.email, perms, alcance, ambito: m.ambito ?? ambitoUna('88888888-8888-4888-8888-888888888888'),
        empresas: [], puedeVerConsolidado: false,
      }
    },
    miColaboradorId: async (email: string) => m.ids[email.trim().toLowerCase()] ?? null,
    getAristasMando: async () => {
      if (m.aristasLanzan) throw m.aristasLanzan
      return m.aristas
    },
  }
})
vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }))
vi.mock('next/server', () => ({
  after: (fn: () => unknown) => {
    if (m.diferir) m.diferidas.push(fn)
    else m.programados.push(Promise.resolve().then(fn))
  },
}))
vi.mock('@/lib/rrhh/notificaciones-server', () => ({ notificar: m.notificar }))
vi.mock('@/lib/rrhh/solicitudes', () => ({
  getFeriados: async () => ({ fechas: new Set<string>(), aniosConMoviles: new Set([2026, 2027]) }),
}))
vi.mock('@/lib/rrhh/saldo-server', () => ({ getDisponible: m.getDisponible }))
vi.mock('./eventos-server', () => ({ sincronizarEventos: m.sincronizar }))

const {
  aprobarComoJefe, aprobarComoRrhh, confirmarSueldo, rechazarGuiada, cancelarGuiada,
} = await import('./etapas-actions')
const { NO_EXISTE, NO_SE_PUDO, YA_CAMBIO, POR_UNA_ETAPA } = await import('./etapas-server')

// 2026-10-21 (miércoles), 09:00 en Honduras.
const AHORA = new Date('2026-10-21T15:00:00Z')

type Fila = Record<string, unknown>
const fila = (extra: Fila = {}): Fila => ({
  id: S1, empresa_id: EMP, employee_id: ANA, tipo: 'vacaciones', estado: 'pendiente', flujo: 2,
  desde: '2026-11-02', hasta: '2026-11-04', dias_habiles: 3, hora_desde: null, hora_hasta: null,
  solicitante_email: 'ana@mpl.hn', sueldo_propuesto: null, sueldo_confirmado: null,
  jefe_aprobo_email: null, ...extra,
})
const DILIGENCIA = {
  tipo: 'diligencia_personal', desde: '2026-10-21', hasta: '2026-10-21', dias_habiles: 0,
  hora_desde: '10:00:00', hora_hasta: '12:00:00',
}

const EMPLEADOS = [
  { id: ANA, email: 'ana@mpl.hn', status: 'active' },
  { id: JEFA, email: 'jefa@mpl.hn', status: 'active' },
  { id: OTRO, email: 'otro@mpl.hn', status: 'active' },
  { id: R1, email: 'rrhh1@mpl.hn', status: 'active' },
  { id: R2, email: 'rrhh2@mpl.hn', status: 'active' },
]
const USUARIOS = EMPLEADOS.map(e => ({ email: e.email, active: true }))

const carga = (tabla: string, data: unknown[]) => doble.lecturas.set(tabla, { data, error: null })
const conFila = (extra: Fila = {}) => carga('rrhh_solicitudes', [fila(extra)])
const updates = () => doble.de('rrhh_solicitudes', 'update')
const ausencias = () => doble.anotaciones.filter(a => a.tabla === 'rrhh_ausencias' && a.op !== 'select')
const esperarAvisos = () => Promise.allSettled(m.programados)

/** El actor de cada prueba. */
function como(quien: 'jefa' | 'otro' | 'rrhh1' | 'rrhh2' | 'analista' | 'ana') {
  const tabla = {
    jefa: { email: 'jefa@mpl.hn', role: 'jefatura', equipo: [JEFA, ANA] },
    otro: { email: 'otro@mpl.hn', role: 'jefatura', equipo: [OTRO] },
    rrhh1: { email: 'rrhh1@mpl.hn', role: 'admin_rrhh', equipo: [] },
    rrhh2: { email: 'rrhh2@mpl.hn', role: 'admin_rrhh', equipo: [] },
    analista: { email: 'analista@mpl.hn', role: 'analista_rrhh', equipo: [] },
    ana: { email: 'ana@mpl.hn', role: 'colaborador', equipo: [] },
  }[quien]
  m.email = tabla.email
  m.role = tabla.role
  m.equipo = tabla.equipo
  m.propio = ANA
}

let consola: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(AHORA)
  doble.reiniciar()
  como('jefa')
  m.canApprove = null
  m.ambito = null
  m.ids = { 'ana@mpl.hn': ANA, 'jefa@mpl.hn': JEFA, 'otro@mpl.hn': OTRO, 'rrhh1@mpl.hn': R1, 'rrhh2@mpl.hn': R2 }
  // Ana depende de Jefa; Otro, R1 y R2 no tienen jefe.
  m.aristas = [
    { id: ANA, jefe_id: JEFA }, { id: JEFA, jefe_id: null }, { id: OTRO, jefe_id: null },
    { id: R1, jefe_id: null }, { id: R2, jefe_id: null },
  ]
  m.aristasLanzan = null
  m.falloGuard = null
  m.disponible = 30
  m.getDisponible.mockReset().mockImplementation(async () => m.disponible)
  m.programados.length = 0
  m.upserts.length = 0
  m.sincronizar.mockReset().mockResolvedValue(undefined)
  m.diferir = false
  m.diferidas.length = 0
  m.revalidatePath.mockClear()
  m.notificar.mockReset().mockResolvedValue({ filas: 0, enviados: 0, fallidos: 0, deshabilitado: false, errores: [] })
  carga('employees', EMPLEADOS)
  carga('portal_users', USUARIOS)
  conFila()
  doble.escrituras.set('rrhh_solicitudes', { data: [{ id: S1 }], error: null })
  consola = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  consola.mockRestore()
  vi.useRealTimers()
})

describe('el ámbito: de qué empresas', () => {
  const ACCIONES: [string, () => Promise<unknown>][] = [
    ['aprobarComoJefe', () => aprobarComoJefe(S1)],
    ['aprobarComoRrhh', () => aprobarComoRrhh(S1)],
    ['confirmarSueldo', () => confirmarSueldo(S1, 'con_sueldo')],
    ['rechazarGuiada', () => rechazarGuiada(S1, 'no')],
    ['cancelarGuiada', () => cancelarGuiada(S1)],
  ]

  it.each(ACCIONES)('%s en consolidado no lee ni escribe nada', async (_nombre, correr) => {
    m.ambito = ambitoVarias([EMP, 'otra-empresa'])
    como('rrhh1')
    const r = await correr()
    expect(r).toEqual({ ok: false, error: expect.stringContaining('consolidado') })
    expect(doble.anotaciones).toEqual([])
    expect(m.getDisponible).not.toHaveBeenCalled()
    expect(m.upserts).toEqual([])
  })

  it('el rechazo del consolidado va ANTES de leer la solicitud, en el fuente', () => {
    const fuente = readFileSync('lib/rrhh/permisos-guiado/etapas-actions.ts', 'utf8')
    const cuerpo = fuente.slice(fuente.indexOf('async function preparar('), fuente.indexOf('function decidirEtapa('))
    const rechazo = cuerpo.indexOf('motivoSinEmpresaActiva(ctx.ambito)')
    expect(rechazo).toBeGreaterThan(-1)
    expect(rechazo).toBeLessThan(cuerpo.indexOf('leerFilaGuiada('))
    expect(rechazo).toBeLessThan(cuerpo.indexOf('leerMando('))
    // Y las cinco acciones entran por ahí: ninguna lee ni escribe sin pasar por `preparar`.
    for (const [nombre] of ACCIONES) {
      const accion = fuente.slice(fuente.indexOf(`export async function ${nombre}(`))
      const hasta = accion.indexOf('export async function ', 10)
      const c = hasta > -1 ? accion.slice(0, hasta) : accion
      expect(c, nombre).toContain('await preparar(')
      expect(c.indexOf('await preparar('), nombre).toBeLessThan(
        Math.min(...['escribirSiSigue(', 'borrarAusencias(', 'materializarDias(', 'escribirAusenciasPorHoras(']
          .map(e => c.indexOf(e)).filter(i => i > -1).concat([Infinity])),
      )
    }
  })

  it('la solicitud se lee por el ámbito y por el alcance', async () => {
    await aprobarComoJefe(S1)
    const lectura = doble.de('rrhh_solicitudes', 'select')[0]!
    expect(lectura.filtros).toEqual(expect.arrayContaining([`eq:id=${S1}`, `eq:empresa_id=${EMP}`, `in:employee_id=[${JEFA}|${ANA}]`]))
  })

  it('una solicitud de otra empresa (el doble no filtra) es inexistente y no se escribe nada', async () => {
    conFila({ empresa_id: 'otra-empresa' })
    expect(await aprobarComoJefe(S1)).toEqual({ ok: false, error: NO_EXISTE })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('las ausencias de RRHH llevan la empresa de la solicitud y el borrado va acotado a ella', async () => {
    como('rrhh1')
    conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
    expect(await aprobarComoRrhh(S1)).toEqual({ ok: true })
    for (const u of m.upserts) {
      expect((u.filas as { empresa_id: string }[]).every(f => f.empresa_id === EMP)).toBe(true)
    }
    await cancelarGuiada(S1)
    for (const b of doble.de('rrhh_ausencias', 'delete')) {
      expect(b.filtros).toEqual([`eq:solicitud_id=${S1}`, `eq:empresa_id=${EMP}`])
    }
  })
})

describe('etapa del jefe', () => {
  it('jefe aprueba vacaciones y queda pendiente_rrhh', async () => {
    expect(await aprobarComoJefe(S1)).toEqual({ ok: true })

    expect(updates()).toHaveLength(1)
    expect(updates()[0]!.payload).toEqual({
      estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn', jefe_resolvio_el: AHORA.toISOString(),
    })
    // Escrito con condición: solo si sigue pendiente y es guiada.
    expect(updates()[0]!.filtros).toEqual([`eq:id=${S1}`, 'eq:estado=pendiente', 'eq:flujo=2', `eq:empresa_id=${EMP}`])
    // Sin ausencias todavía: la etapa de RRHH no pasó.
    expect(ausencias()).toEqual([])

    await esperarAvisos()
    expect(m.notificar).toHaveBeenCalledTimes(1)
    expect(m.notificar.mock.calls[0][0]).toMatchObject({
      aviso: { tipo: 'solicitud_paso_rrhh', tipoAusencia: 'vacaciones', desde: '2026-11-02', hasta: '2026-11-04' },
      referenciaId: S1, sujetoEmployeeId: ANA, actorEmail: 'jefa@mpl.hn',
      // Va para dejar fuera al solicitante (un admin_rrhh no recibe el paso de su propia solicitud).
      solicitanteEmail: 'ana@mpl.hn',
    })
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('el jefe propone el sueldo de un home office; admin_rrhh no lo propone', async () => {
    conFila({ tipo: 'home_office' })
    expect(await aprobarComoJefe(S1, 'sin_sueldo')).toEqual({ ok: true })
    expect(updates()[0]!.payload).toMatchObject({ estado: 'pendiente_rrhh', sueldo_propuesto: 'sin_sueldo' })

    doble.reiniciar()
    carga('employees', EMPLEADOS)
    carga('portal_users', USUARIOS)
    conFila({ tipo: 'home_office' })
    m.aristas = m.aristas.map(a => (a.id === ANA ? { id: ANA, jefe_id: null } : a))
    como('rrhh1')
    expect(await aprobarComoJefe(S1, 'con_sueldo'))
      .toEqual({ ok: false, error: 'No puedes proponer el sueldo de esta solicitud.' })
    // Las vacaciones no llevan sueldo: tampoco se propone.
    conFila()
    como('jefa')
    m.aristas = m.aristas.map(a => (a.id === ANA ? { id: ANA, jefe_id: JEFA } : a))
    expect(await aprobarComoJefe(S1, 'con_sueldo'))
      .toEqual({ ok: false, error: 'No puedes proponer el sueldo de esta solicitud.' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un valor de sueldo inventado se rechaza sin leer ni escribir', async () => {
    expect(await aprobarComoJefe(S1, 'gratis' as never)).toEqual({ ok: false, error: 'El valor del sueldo no es válido.' })
    expect(await aprobarComoRrhh(S1, 1 as never)).toEqual({ ok: false, error: 'El valor del sueldo no es válido.' })
    expect(await confirmarSueldo(S1, null as never)).toEqual({ ok: false, error: 'El valor del sueldo no es válido.' })
    expect(doble.anotaciones).toEqual([])
  })

  it('diligencia aprobada por el jefe materializa ausencias por horas sin consumir saldo', async () => {
    conFila(DILIGENCIA)
    expect(await aprobarComoJefe(S1, 'con_sueldo')).toEqual({ ok: true })

    const franja = {
      tabla: 'rrhh_ausencias',
      filas: [{
        empresa_id: EMP, employee_id: ANA, fecha: '2026-10-21', tipo: 'diligencia_personal', hora_desde: '10:00:00',
        hora_hasta: '12:00:00', origen: 'solicitud', solicitud_id: S1, periodo_id: null,
        registrado_por_email: 'jefa@mpl.hn',
      }],
      opciones: { onConflict: 'employee_id,fecha,tipo,hora_desde', ignoreDuplicates: true },
    }
    // Una vez antes del estado y, al ganar, otra vez (idempotente) después.
    expect(m.upserts).toEqual([franja, franja])
    expect(m.getDisponible).not.toHaveBeenCalled()
    expect(updates()[0]!.payload).toEqual({
      estado: 'aprobada', jefe_aprobo_email: 'jefa@mpl.hn', jefe_resolvio_el: AHORA.toISOString(),
      sueldo_propuesto: 'con_sueldo', aprobador_email: 'jefa@mpl.hn', resuelto_el: AHORA.toISOString(),
    })
    // Las ausencias van ANTES del estado, y se repiten después de ganarlo.
    const orden = doble.escriturasHechas().map(a => a.tabla)
    expect(orden).toEqual(['rrhh_ausencias', 'rrhh_solicitudes', 'rrhh_ausencias'])

    await esperarAvisos()
    const avisos = m.notificar.mock.calls.map(c => c[0])
    expect(avisos.map(a => a.aviso.tipo).sort()).toEqual(['solicitud_paso_rrhh', 'solicitud_resuelta'])
    expect(avisos.find(a => a.aviso.tipo === 'solicitud_resuelta')).toMatchObject({
      aviso: { resultado: 'aprobada' }, solicitanteEmail: 'ana@mpl.hn',
    })
  })

  it('si la ausencia de la diligencia no se escribe, el estado no cambia', async () => {
    conFila(DILIGENCIA)
    doble.escrituras.set('rrhh_ausencias', { data: null, error: { message: 'SECRETO-DE-LA-BASE' } })
    expect(await aprobarComoJefe(S1)).toEqual({ ok: false, error: NO_SE_PUDO })
    expect(updates()).toEqual([])
    expect(JSON.stringify(consola.mock.calls)).not.toContain('SECRETO')
  })

  it('una jefatura fuera de la cadena de mando no resuelve la etapa de jefe', async () => {
    como('otro')
    m.equipo = [OTRO, ANA] // aunque el alcance la alcanzara, no está en la cadena de mando
    expect(await aprobarComoJefe(S1)).toEqual({
      ok: false, error: 'Esta solicitud la aprueba un jefe de la cadena de mando de la persona.',
    })
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('etapa de RRHH', () => {
  it('rrhh aprueba y materializa las ausencias y no antes', async () => {
    // El jefe aprueba: ni una ausencia.
    expect(await aprobarComoJefe(S1)).toEqual({ ok: true })
    expect(m.upserts).toEqual([])

    // RRHH aprueba: un día por día hábil, sin horas, antes del estado.
    await esperarAvisos()
    m.notificar.mockClear()
    m.programados.length = 0
    doble.reiniciar()
    carga('employees', EMPLEADOS)
    carga('portal_users', USUARIOS)
    conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
    como('rrhh1')
    expect(await aprobarComoRrhh(S1)).toEqual({ ok: true })

    expect(m.upserts).toHaveLength(2)
    expect(m.upserts[1]).toEqual(m.upserts[0])
    expect(m.upserts[0]).toEqual({
      tabla: 'rrhh_ausencias',
      filas: ['2026-11-02', '2026-11-03', '2026-11-04'].map(fecha => ({
        empresa_id: EMP, employee_id: ANA, fecha, tipo: 'vacaciones', hora_desde: null, hora_hasta: null,
        origen: 'solicitud', solicitud_id: S1, periodo_id: null, registrado_por_email: 'rrhh1@mpl.hn',
      })),
      opciones: { onConflict: 'employee_id,fecha,tipo,hora_desde', ignoreDuplicates: true },
    })
    expect(doble.escriturasHechas().map(a => a.tabla)).toEqual(['rrhh_ausencias', 'rrhh_solicitudes', 'rrhh_ausencias'])
    expect(updates()[0]!.payload).toEqual({
      estado: 'aprobada', aprobador_email: 'rrhh1@mpl.hn', resuelto_el: AHORA.toISOString(),
    })
    expect(updates()[0]!.filtros).toEqual([`eq:id=${S1}`, 'eq:estado=pendiente_rrhh', 'eq:flujo=2', `eq:empresa_id=${EMP}`])
    // Revalida el saldo con el ámbito y el alcance del actor, a la fecha de Honduras.
    expect(m.getDisponible).toHaveBeenCalledTimes(1)
    expect(m.getDisponible.mock.calls[0]![2]).toBe(ANA)
    expect(m.getDisponible.mock.calls[0]![3]).toBe('2026-10-21')

    await esperarAvisos()
    expect(m.notificar.mock.calls.map(c => c[0])).toEqual([expect.objectContaining({
      aviso: {
        tipo: 'solicitud_resuelta', tipoAusencia: 'vacaciones', desde: '2026-11-02', hasta: '2026-11-04',
        resultado: 'aprobada',
      },
      solicitanteEmail: 'ana@mpl.hn',
    })])
  })

  it('si otra acción borró las ausencias antes de que ganara el estado, se vuelven a escribir', async () => {
    // Una mini-base: el upsert deja los días; justo antes del update del estado, una cancelación
    // (que después pierde la carrera) los borra.
    let diasEnBase = 0
    const original = doble.escrituras.get.bind(doble.escrituras)
    doble.escrituras.get = (tabla: string) => {
      if (tabla === 'rrhh_ausencias') diasEnBase = 3
      if (tabla === 'rrhh_solicitudes') diasEnBase = 0
      return original(tabla)
    }
    try {
      conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
      como('rrhh1')
      expect(await aprobarComoRrhh(S1)).toEqual({ ok: true })
      expect(diasEnBase).toBe(3)

      // Lo mismo con la franja de una diligencia que aprueba el jefe.
      doble.reiniciar()
      doble.escrituras.get = (tabla: string) => {
        if (tabla === 'rrhh_ausencias') diasEnBase = 1
        if (tabla === 'rrhh_solicitudes') diasEnBase = 0
        return original(tabla)
      }
      carga('employees', EMPLEADOS)
      carga('portal_users', USUARIOS)
      conFila(DILIGENCIA)
      como('jefa')
      expect(await aprobarComoJefe(S1)).toEqual({ ok: true })
      expect(diasEnBase).toBe(1)
    } finally {
      doble.escrituras.get = original
    }
  })

  it('si la segunda escritura de ausencias falla, la aprobación ya ganó: ok y log sin el mensaje', async () => {
    let escrituras = 0
    const original = doble.escrituras.get.bind(doble.escrituras)
    doble.escrituras.get = (tabla: string) => {
      if (tabla === 'rrhh_ausencias' && ++escrituras === 2) return { data: null, error: { message: 'SECRETO' } }
      return original(tabla)
    }
    try {
      conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
      como('rrhh1')
      expect(await aprobarComoRrhh(S1)).toEqual({ ok: true })
      expect(consola).toHaveBeenCalled()
      expect(JSON.stringify(consola.mock.calls)).not.toContain('SECRETO')
    } finally {
      doble.escrituras.get = original
    }
  })

  it('sin saldo al aprobar en RRHH no escribe nada (y el saldo se mira al día de Honduras)', async () => {
    conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
    como('rrhh1')
    m.disponible = 2
    // 23:00 del 21 en Honduras = 05:00 del 22 en UTC.
    vi.setSystemTime(new Date('2026-10-22T05:00:00Z'))
    await aprobarComoRrhh(S1)
    expect(m.getDisponible.mock.calls[0]![3]).toBe('2026-10-21')
    doble.reiniciar()
    carga('employees', EMPLEADOS)
    carga('portal_users', USUARIOS)
    conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
    const r = await aprobarComoRrhh(S1)
    expect(r).toEqual({
      ok: false,
      error: 'No se puede aprobar: son 3 días hábiles y el saldo disponible ahora es 2. ' +
        'Pudo haberse aprobado otra solicitud en el medio.',
    })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('home office: RRHH confirma lo propuesto, o con sueldo por defecto, o lo que elija', async () => {
    como('rrhh1')
    for (const [propuesto, elegido, esperado] of [
      ['sin_sueldo', undefined, 'sin_sueldo'],
      [null, undefined, 'con_sueldo'],
      ['sin_sueldo', 'con_sueldo', 'con_sueldo'],
    ] as const) {
      doble.reiniciar()
      carga('employees', EMPLEADOS)
      carga('portal_users', USUARIOS)
      conFila({ tipo: 'home_office', estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn', sueldo_propuesto: propuesto })
      expect(await aprobarComoRrhh(S1, elegido)).toEqual({ ok: true })
      expect(updates()[0]!.payload).toMatchObject({ estado: 'aprobada', sueldo_confirmado: esperado })
    }
    // Home office no consume saldo.
    expect(m.getDisponible).not.toHaveBeenCalled()
  })

  it('las vacaciones no llevan sueldo que confirmar', async () => {
    conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
    como('rrhh1')
    expect(await aprobarComoRrhh(S1, 'con_sueldo'))
      .toEqual({ ok: false, error: 'Esta solicitud no lleva sueldo que confirmar.' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('aprobarComoRrhh no resuelve una solicitud que todavía espera al jefe', async () => {
    m.aristas = m.aristas.map(a => (a.id === ANA ? { id: ANA, jefe_id: null } : a))
    como('rrhh1')
    expect(await aprobarComoRrhh(S1)).toEqual({ ok: false, error: 'Esta solicitud todavía espera la aprobación del jefe.' })
    // Y aprobarComoJefe no resuelve una que ya está en RRHH.
    conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
    como('rrhh2')
    expect(await aprobarComoJefe(S1)).toEqual({ ok: false, error: 'Esta solicitud ya pasó la etapa del jefe.' })
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('RRHH confirma el sueldo de una diligencia', () => {
  it('RRHH confirma el sueldo de una diligencia sin cambiar el estado', async () => {
    conFila({ ...DILIGENCIA, estado: 'aprobada', sueldo_propuesto: 'con_sueldo', jefe_aprobo_email: 'jefa@mpl.hn' })
    como('rrhh1')
    expect(await confirmarSueldo(S1, 'sin_sueldo')).toEqual({ ok: true })
    expect(updates()).toHaveLength(1)
    expect(updates()[0]!.payload).toEqual({ sueldo_confirmado: 'sin_sueldo' })
    expect(updates()[0]!.filtros).toEqual([`eq:id=${S1}`, 'eq:estado=aprobada', 'eq:flujo=2', `eq:empresa_id=${EMP}`])
    expect(ausencias()).toEqual([])
  })

  it('solo admin_rrhh con canApprove, solo diligencias aprobadas y nunca la propia', async () => {
    conFila({ ...DILIGENCIA, estado: 'aprobada', jefe_aprobo_email: 'jefa@mpl.hn' })
    for (const quien of ['jefa', 'analista', 'ana'] as const) {
      como(quien)
      expect(await confirmarSueldo(S1, 'con_sueldo'), quien)
        .toEqual({ ok: false, error: 'El sueldo lo confirma la administración de RRHH.' })
    }
    como('rrhh1')
    m.canApprove = false
    expect(await confirmarSueldo(S1, 'con_sueldo'))
      .toEqual({ ok: false, error: 'El sueldo lo confirma la administración de RRHH.' })
    m.canApprove = null

    conFila({ ...DILIGENCIA, estado: 'pendiente' })
    expect(await confirmarSueldo(S1, 'con_sueldo'))
      .toEqual({ ok: false, error: 'Solo se confirma el sueldo de una diligencia aprobada.' })
    conFila({ tipo: 'home_office', estado: 'aprobada' })
    expect(await confirmarSueldo(S1, 'con_sueldo'))
      .toEqual({ ok: false, error: 'Solo se confirma el sueldo de una diligencia aprobada.' })

    conFila({ ...DILIGENCIA, estado: 'aprobada', employee_id: R1, solicitante_email: 'rrhh1@mpl.hn' })
    expect(await confirmarSueldo(S1, 'con_sueldo'))
      .toEqual({ ok: false, error: 'No puedes confirmar el sueldo de tu propia solicitud.' })
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('quien aprobó como jefe no confirma el sueldo', () => {
  it('admin_rrhh que aprobó la diligencia como jefe no confirma su sueldo; otra sí', async () => {
    conFila({ ...DILIGENCIA, estado: 'aprobada', jefe_aprobo_email: ' RRHH1@mpl.hn ' })
    como('rrhh1')
    expect(await confirmarSueldo(S1, 'sin_sueldo')).toEqual({
      ok: false, error: 'Aprobaste esta diligencia como jefe: el sueldo lo confirma otra persona de RRHH.',
    })
    expect(doble.escriturasHechas()).toEqual([])
    como('rrhh2')
    expect(await confirmarSueldo(S1, 'sin_sueldo')).toEqual({ ok: true })
  })
})

describe('jefe vigente: se mira sin el ámbito del actor', () => {
  it('el jefe vive fuera del ámbito del actor y sigue siendo jefe vigente', async () => {
    como('rrhh1')
    // Lectura con el ámbito del actor: solo Ana. Lectura de los jefes (sin ámbito): la jefa.
    doble.colas.set('employees', [
      { data: [EMPLEADOS[0]], error: null },
      { data: [EMPLEADOS[1]], error: null },
    ])
    expect(await aprobarComoJefe(S1)).toEqual({
      ok: false, error: 'Esta solicitud la aprueba un jefe de la cadena de mando de la persona.',
    })
    const lecturas = doble.de('employees', 'select')
    const deAna = lecturas.find(a => a.filtros.includes(`eq:id=${ANA}`))
    const deJefes = lecturas.find(a => a.filtros.includes(`in:id=[${JEFA}]`))
    expect(deAna?.filtros.some(f => f.includes('empresa_id'))).toBe(true)
    expect(deJefes?.filtros.some(f => f.includes('empresa_id'))).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un jefe con el mismo correo que el solicitante no cuenta como jefe vigente', async () => {
    como('rrhh1')
    carga('employees', EMPLEADOS.map(e => (e.id === JEFA ? { ...e, email: ' ANA@mpl.hn ' } : e)))
    expect(await aprobarComoJefe(S1)).toEqual({ ok: true })
  })
})

describe('quién resuelve', () => {
  it('analista no resuelve', async () => {
    como('analista')
    expect((await aprobarComoJefe(S1)).ok).toBe(false)
    expect((await rechazarGuiada(S1, 'No corresponde')).ok).toBe(false)
    conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
    expect(await aprobarComoRrhh(S1)).toEqual({ ok: false, error: 'Esta etapa la resuelve la administración de RRHH.' })
    // Ni con canApprove encendido en la base: la etapa es por rol.
    m.canApprove = true
    expect(await aprobarComoRrhh(S1)).toEqual({ ok: false, error: 'Esta etapa la resuelve la administración de RRHH.' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('nadie resuelve la propia', async () => {
    const PROPIA = 'No puedes resolver tu propia solicitud. Tiene que aprobarla o rechazarla otra ' +
      'persona, incluso si tienes permiso para aprobar.'
    // La jefa, sin jefe, pide vacaciones: ni ella ni como admin la resuelven.
    conFila({ employee_id: JEFA, solicitante_email: 'jefa@mpl.hn' })
    como('jefa')
    expect(await aprobarComoJefe(S1)).toEqual({ ok: false, error: PROPIA })
    expect(await rechazarGuiada(S1, 'x')).toEqual({ ok: false, error: PROPIA })
    // Una admin_rrhh, en ninguna de las dos etapas.
    conFila({ employee_id: R1, solicitante_email: 'rrhh1@mpl.hn' })
    como('rrhh1')
    expect(await aprobarComoJefe(S1)).toEqual({ ok: false, error: PROPIA })
    conFila({ employee_id: R1, solicitante_email: 'rrhh1@mpl.hn', estado: 'pendiente_rrhh', jefe_aprobo_email: 'rrhh2@mpl.hn' })
    expect(await aprobarComoRrhh(S1)).toEqual({ ok: false, error: PROPIA })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('sin jefe vigente resuelve admin_rrhh y si el solicitante es admin_rrhh lo resuelve otro', async () => {
    // 1. Ana sin jefe: la jefatura no la resuelve, admin_rrhh sí, y queda anotada como quien aprobó la etapa.
    m.aristas = m.aristas.map(a => (a.id === ANA ? { id: ANA, jefe_id: null } : a))
    como('jefa')
    expect(await aprobarComoJefe(S1)).toEqual({
      ok: false, error: 'Esta persona no tiene un jefe vigente: la resuelve la administración de RRHH.',
    })
    como('rrhh1')
    expect(await aprobarComoJefe(S1)).toEqual({ ok: true })
    expect(updates()[0]!.payload).toEqual({
      estado: 'pendiente_rrhh', jefe_aprobo_email: 'rrhh1@mpl.hn', jefe_resolvio_el: AHORA.toISOString(),
    })

    // 2. La misma admin no resuelve la segunda etapa; otra sí.
    conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'rrhh1@mpl.hn' })
    expect(await aprobarComoRrhh(S1)).toEqual({
      ok: false, error: 'Ya aprobaste esta solicitud como jefe: la etapa de RRHH la resuelve otra persona.',
    })
    como('rrhh2')
    expect(await aprobarComoRrhh(S1)).toEqual({ ok: true })

    // 3. El solicitante es admin_rrhh y no tiene jefe: lo resuelve otra admin, no él.
    doble.reiniciar()
    carga('employees', EMPLEADOS)
    carga('portal_users', USUARIOS)
    conFila({ employee_id: R1, solicitante_email: 'rrhh1@mpl.hn' })
    como('rrhh1')
    expect((await aprobarComoJefe(S1)).ok).toBe(false)
    como('rrhh2')
    expect(await aprobarComoJefe(S1)).toEqual({ ok: true })
    expect(updates()[0]!.payload).toMatchObject({ jefe_aprobo_email: 'rrhh2@mpl.hn' })
  })

  it('un jefe inactivo o sin cuenta activa del portal no es jefe vigente', async () => {
    como('rrhh1')
    // Con jefa vigente, admin_rrhh fuera de la cadena no resuelve la etapa de jefe.
    expect(await aprobarComoJefe(S1)).toEqual({
      ok: false, error: 'Esta solicitud la aprueba un jefe de la cadena de mando de la persona.',
    })
    // Jefa inactiva en el padrón.
    carga('employees', EMPLEADOS.map(e => (e.id === JEFA ? { ...e, status: 'inactive' } : e)))
    expect(await aprobarComoJefe(S1)).toEqual({ ok: true })
    // Jefa activa pero con la cuenta del portal desactivada.
    carga('employees', EMPLEADOS)
    carga('portal_users', USUARIOS.map(u => (u.email === 'jefa@mpl.hn' ? { ...u, active: false } : u)))
    expect(await aprobarComoJefe(S1)).toEqual({ ok: true })
    // Sin cuenta del portal.
    carga('portal_users', USUARIOS.filter(u => u.email !== 'jefa@mpl.hn'))
    expect(await aprobarComoJefe(S1)).toEqual({ ok: true })
  })

  it('si no se puede comprobar la cadena de mando, falla cerrado', async () => {
    como('rrhh1')
    m.aristas = m.aristas.map(a => (a.id === ANA ? { id: ANA, jefe_id: null } : a))
    // Sin la lista entera (truncada al max_rows de PostgREST) un jefe podría quedar fuera.
    const relleno = Array.from({ length: 995 }, (_, i) => ({ id: `r${i}`, jefe_id: null }))
    m.aristas = [...m.aristas, ...relleno]
    expect(await aprobarComoJefe(S1)).toEqual({ ok: false, error: NO_SE_PUDO })
    // Vacía (la lectura falló en silencio): la persona tendría que estar.
    m.aristas = []
    expect(await aprobarComoJefe(S1)).toEqual({ ok: false, error: NO_SE_PUDO })
    // El padrón excedido lanza.
    m.aristas = [{ id: ANA, jefe_id: null }]
    m.aristasLanzan = new m.ErrorRrhh('padron_excedido', 'detalle')
    expect(await aprobarComoJefe(S1)).toEqual({ ok: false, error: NO_SE_PUDO })
    m.aristasLanzan = null
    // Las lecturas del padrón o de las cuentas fallan.
    doble.lecturas.set('employees', { data: null, error: { message: 'SECRETO-DE-LA-BASE' } })
    expect(await aprobarComoJefe(S1)).toEqual({ ok: false, error: NO_SE_PUDO })
    carga('employees', EMPLEADOS)
    m.aristas = [{ id: ANA, jefe_id: JEFA }, { id: JEFA, jefe_id: null }]
    // El solicitante se lee bien y la lectura de sus jefes falla.
    doble.colas.set('employees', [
      { data: [EMPLEADOS[0]], error: null },
      { data: null, error: { message: 'SECRETO-DE-LA-BASE' } },
    ])
    expect(await aprobarComoJefe(S1)).toEqual({ ok: false, error: NO_SE_PUDO })
    doble.lecturas.set('portal_users', { data: null, error: { message: 'SECRETO-DE-LA-BASE' } })
    expect(await aprobarComoJefe(S1)).toEqual({ ok: false, error: NO_SE_PUDO })
    expect(doble.escriturasHechas()).toEqual([])
    expect(JSON.stringify(consola.mock.calls)).not.toContain('SECRETO')
  })

  it('una solicitud flujo 1 se sigue resolviendo en una etapa (por la vía de siempre, no por esta)', async () => {
    // Una vieja pendiente (flujo 1) no entra a las etapas: si lo hiciera, quedaría en pendiente_rrhh.
    conFila({ flujo: 1 })
    expect(await aprobarComoJefe(S1)).toEqual({ ok: false, error: POR_UNA_ETAPA })
    como('rrhh1')
    expect(await aprobarComoRrhh(S1)).toEqual({ ok: false, error: POR_UNA_ETAPA })
    expect(await rechazarGuiada(S1, 'No')).toEqual({ ok: false, error: POR_UNA_ETAPA })
    expect(await cancelarGuiada(S1)).toEqual({ ok: false, error: POR_UNA_ETAPA })
    expect(await confirmarSueldo(S1, 'con_sueldo')).toEqual({ ok: false, error: POR_UNA_ETAPA })
    expect(doble.escriturasHechas()).toEqual([])
    // (Que la vía de siempre la resuelve en una etapa lo prueba lib/rrhh/solicitudes-flujo.test.ts.)
  })
})

describe('carreras y errores', () => {
  it('dos resoluciones simultáneas: solo una gana', async () => {
    conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
    como('rrhh1')
    // La otra resolución ya cambió el estado: el update condicionado no toca ninguna fila.
    doble.escrituras.set('rrhh_solicitudes', { data: [], error: null })
    // Al releer, la otra la había rechazado: las ausencias que esta escribió se revierten.
    doble.colas.set('rrhh_solicitudes', [
      { data: [fila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })], error: null },
      { data: [{ estado: 'rechazada' }], error: null },
    ])
    expect(await aprobarComoRrhh(S1)).toEqual({ ok: false, error: YA_CAMBIO })
    expect(updates()[0]!.filtros).toContain('eq:estado=pendiente_rrhh')
    // La perdedora no vuelve a escribir sus ausencias (eso es solo de la que gana).
    expect(m.upserts).toHaveLength(1)
    const borrados = doble.de('rrhh_ausencias', 'delete')
    expect(borrados).toHaveLength(1)
    expect(borrados[0]!.filtros).toEqual([`eq:solicitud_id=${S1}`, `eq:empresa_id=${EMP}`])
    await esperarAvisos()
    expect(m.notificar).not.toHaveBeenCalled()

    // Si la otra también la aprobó, sus ausencias (las mismas) se quedan.
    doble.reiniciar()
    carga('employees', EMPLEADOS)
    carga('portal_users', USUARIOS)
    doble.escrituras.set('rrhh_solicitudes', { data: [], error: null })
    doble.colas.set('rrhh_solicitudes', [
      { data: [fila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })], error: null },
      { data: [{ estado: 'aprobada' }], error: null },
    ])
    expect(await aprobarComoRrhh(S1)).toEqual({ ok: false, error: YA_CAMBIO })
    expect(doble.de('rrhh_ausencias', 'delete')).toEqual([])

    // Rechazar y cancelar también escriben con condición y pierden igual.
    for (const [quien, accion] of [
      ['jefa', () => rechazarGuiada(S1, 'No corresponde')],
      ['ana', () => cancelarGuiada(S1)],
    ] as const) {
      doble.reiniciar()
      carga('employees', EMPLEADOS)
      carga('portal_users', USUARIOS)
      conFila()
      doble.escrituras.set('rrhh_solicitudes', { data: [], error: null })
      como(quien)
      expect(await accion(), quien).toEqual({ ok: false, error: YA_CAMBIO })
      expect(updates()[0]!.filtros).toContain('eq:estado=pendiente')
    }
    await esperarAvisos()
    expect(m.notificar).not.toHaveBeenCalled()
  })

  it('un error de la base no sale al cliente ni a la consola', async () => {
    doble.escrituras.set('rrhh_solicitudes', { data: null, error: { message: 'SECRETO-DE-LA-BASE' } })
    expect(await aprobarComoJefe(S1)).toEqual({ ok: false, error: NO_SE_PUDO })
    // Con las ausencias ya escritas, el mensaje dice que reintentar no duplica (y no las borra).
    conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
    como('rrhh1')
    expect(await aprobarComoRrhh(S1)).toEqual({
      ok: false,
      error: 'Las ausencias se registraron pero la solicitud no cambió de estado. Vuelve a intentarlo: no se duplican.',
    })
    expect(doble.de('rrhh_ausencias', 'delete')).toEqual([])
    como('jefa')
    conFila()
    doble.lecturas.set('rrhh_solicitudes', { data: null, error: { message: 'SECRETO-DE-LA-BASE' } })
    expect(await rechazarGuiada(S1, 'x')).toEqual({ ok: false, error: NO_SE_PUDO })
    expect(JSON.stringify(consola.mock.calls)).not.toContain('SECRETO')
  })

  it('una solicitud ajena y una inexistente dan el mismo error', async () => {
    const acciones = [
      () => aprobarComoJefe(S1), () => aprobarComoRrhh(S1), () => confirmarSueldo(S1, 'con_sueldo'),
      () => rechazarGuiada(S1, 'No'), () => cancelarGuiada(S1),
    ]
    // Inexistente.
    carga('rrhh_solicitudes', [])
    for (const a of acciones) expect(await a()).toEqual({ ok: false, error: NO_EXISTE })
    // Ajena por alcance: Otro solo ve su equipo (el doble devuelve la fila igual).
    conFila()
    como('otro')
    for (const a of acciones) expect(await a()).toEqual({ ok: false, error: NO_EXISTE })
    // Ajena por alcance propio: Ana pide la de Jefa.
    conFila({ employee_id: JEFA, solicitante_email: 'jefa@mpl.hn' })
    como('ana')
    for (const a of acciones) expect(await a()).toEqual({ ok: false, error: NO_EXISTE })
    // Ajena por empresa: la persona no está en el ámbito del actor.
    conFila()
    como('rrhh1')
    carga('employees', EMPLEADOS.filter(e => e.id !== ANA))
    for (const a of acciones) expect(await a()).toEqual({ ok: false, error: NO_EXISTE })
    // Un id que no es uuid, sin ir a la base.
    doble.reiniciar()
    expect(await aprobarComoJefe('no-es-un-uuid')).toEqual({ ok: false, error: NO_EXISTE })
    expect(await cancelarGuiada(S_NO.slice(1))).toEqual({ ok: false, error: NO_EXISTE })
    expect(doble.anotaciones).toEqual([])
  })

  it('el guard se traduce sin filtrar su mensaje', async () => {
    m.falloGuard = new m.ErrorRrhh('no_autenticado', 'DETALLE-INTERNO')
    expect(await aprobarComoJefe(S1)).toEqual({ ok: false, error: 'Tu sesión expiró: vuelve a iniciar sesión' })
    m.falloGuard = new m.ErrorRrhh('sin_acceso', 'DETALLE-INTERNO')
    expect(await cancelarGuiada(S1)).toEqual({ ok: false, error: 'Tu rol no puede resolver solicitudes' })
    expect(doble.anotaciones).toEqual([])
  })
})

describe('rechazar', () => {
  it('rechazar exige motivo', async () => {
    for (const motivo of ['', '   ', undefined as never, 7 as never]) {
      expect(await rechazarGuiada(S1, motivo)).toEqual({ ok: false, error: 'Escribe el motivo del rechazo.' })
    }
    expect(await rechazarGuiada(S1, 'x'.repeat(501)))
      .toEqual({ ok: false, error: 'El motivo no puede pasar de 500 caracteres.' })
    expect(doble.escriturasHechas()).toEqual([])

    expect(await rechazarGuiada(S1, '  Hay cierre de mes  ')).toEqual({ ok: true })
    expect(updates()[0]!.payload).toEqual({
      estado: 'rechazada', aprobador_email: 'jefa@mpl.hn', resolucion: 'Hay cierre de mes',
      resuelto_el: AHORA.toISOString(),
    })
    expect(updates()[0]!.filtros).toEqual([`eq:id=${S1}`, 'eq:estado=pendiente', 'eq:flujo=2', `eq:empresa_id=${EMP}`])
    await esperarAvisos()
    const aviso = m.notificar.mock.calls[0][0]
    expect(aviso).toMatchObject({ aviso: { tipo: 'solicitud_resuelta', resultado: 'rechazada' }, solicitanteEmail: 'ana@mpl.hn' })
    expect(JSON.stringify(aviso)).not.toContain('cierre de mes')
  })

  it('RRHH rechaza en su etapa; una diligencia aprobada ya no se rechaza', async () => {
    conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
    como('rrhh1')
    expect(await rechazarGuiada(S1, 'Sin cobertura')).toEqual({ ok: true })
    expect(updates()[0]!.filtros).toContain('eq:estado=pendiente_rrhh')
    // Una aprobación de RRHH a medias pudo dejar ausencias: se borran ANTES del estado.
    const escrituras = doble.escriturasHechas()
    expect(escrituras.map(a => `${a.tabla}:${a.op}`)).toEqual(['rrhh_ausencias:delete', 'rrhh_solicitudes:update'])
    expect(escrituras[0]!.filtros).toEqual([`eq:solicitud_id=${S1}`, `eq:empresa_id=${EMP}`])

    doble.reiniciar()
    carga('employees', EMPLEADOS)
    carga('portal_users', USUARIOS)
    conFila({ ...DILIGENCIA, estado: 'aprobada', jefe_aprobo_email: 'jefa@mpl.hn' })
    expect(await rechazarGuiada(S1, 'No')).toEqual({ ok: false, error: 'Esta solicitud no está esperando una aprobación.' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('si no se pueden borrar las ausencias, no se rechaza', async () => {
    conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
    como('rrhh1')
    doble.escrituras.set('rrhh_ausencias', { data: null, error: { message: 'SECRETO-DE-LA-BASE' } })
    expect(await rechazarGuiada(S1, 'Sin cobertura')).toEqual({ ok: false, error: NO_SE_PUDO })
    expect(updates()).toEqual([])
    expect(JSON.stringify(consola.mock.calls)).not.toContain('SECRETO')
  })
})

describe('cancelar', () => {
  it('el solicitante cancela su pendiente o pendiente_rrhh: borra ausencias antes y después, sin avisar', async () => {
    como('ana')
    for (const estado of ['pendiente', 'pendiente_rrhh']) {
      doble.reiniciar()
      carga('employees', EMPLEADOS)
      carga('portal_users', USUARIOS)
      conFila({ estado })
      expect(await cancelarGuiada(S1)).toEqual({ ok: true })
      expect(updates()[0]!.payload).toEqual({ estado: 'cancelada' })
      expect(updates()[0]!.filtros).toEqual([`eq:id=${S1}`, `eq:estado=${estado}`, 'eq:flujo=2', `eq:empresa_id=${EMP}`])
      // Antes del estado (una aprobación a medias pudo dejarlas) y después (una que escribió en el medio).
      const escrituras = doble.escriturasHechas()
      expect(escrituras.map(a => `${a.tabla}:${a.op}`))
        .toEqual(['rrhh_ausencias:delete', 'rrhh_solicitudes:update', 'rrhh_ausencias:delete'])
      expect(escrituras[0]!.filtros).toEqual([`eq:solicitud_id=${S1}`, `eq:empresa_id=${EMP}`])
      expect(escrituras[2]!.filtros).toEqual([`eq:solicitud_id=${S1}`, `eq:empresa_id=${EMP}`])
    }
    // Si el segundo borrado falla, la cancelación ya quedó escrita: se informa ok.
    doble.reiniciar()
    carga('employees', EMPLEADOS)
    carga('portal_users', USUARIOS)
    conFila()
    let borrados = 0
    const original = doble.escrituras.get.bind(doble.escrituras)
    doble.escrituras.get = (tabla: string) => {
      if (tabla === 'rrhh_ausencias' && ++borrados === 2) return { data: null, error: { message: 'SECRETO' } }
      return original(tabla)
    }
    expect(await cancelarGuiada(S1)).toEqual({ ok: true })
    doble.escrituras.get = original
    expect(JSON.stringify(consola.mock.calls)).not.toContain('SECRETO')
    // El jefe no retira una pendiente ajena.
    como('jefa')
    conFila()
    expect(await cancelarGuiada(S1)).toEqual({ ok: false, error: 'No puedes cancelar esta solicitud.' })
    await esperarAvisos()
    expect(m.notificar).not.toHaveBeenCalled()
  })

  it('cancelar una aprobada revierte las ausencias', async () => {
    conFila({ estado: 'aprobada', jefe_aprobo_email: 'jefa@mpl.hn' })
    // El solicitante ya no la cancela; admin_rrhh sí.
    como('ana')
    expect(await cancelarGuiada(S1)).toEqual({ ok: false, error: 'No puedes cancelar esta solicitud.' })
    expect(doble.escriturasHechas()).toEqual([])

    // admin_rrhh con canApprove apagado en la base tampoco revierte lo aprobado.
    como('rrhh1')
    m.canApprove = false
    expect(await cancelarGuiada(S1)).toEqual({ ok: false, error: 'No puedes cancelar esta solicitud.' })
    expect(doble.escriturasHechas()).toEqual([])
    m.canApprove = null

    expect(await cancelarGuiada(S1)).toEqual({ ok: true })
    const escrituras = doble.escriturasHechas()
    expect(escrituras.map(a => `${a.tabla}:${a.op}`))
      .toEqual(['rrhh_ausencias:delete', 'rrhh_solicitudes:update', 'rrhh_ausencias:delete'])
    expect(escrituras[0]!.filtros).toEqual([`eq:solicitud_id=${S1}`, `eq:empresa_id=${EMP}`])
    expect(escrituras[1]!.filtros).toContain('eq:estado=aprobada')

    // El jefe que aprobó la diligencia también la cancela, con sus ausencias.
    doble.reiniciar()
    carga('employees', EMPLEADOS)
    carga('portal_users', USUARIOS)
    conFila({ ...DILIGENCIA, estado: 'aprobada', jefe_aprobo_email: 'jefa@mpl.hn' })
    como('jefa')
    expect(await cancelarGuiada(S1)).toEqual({ ok: true })
    expect(doble.de('rrhh_ausencias', 'delete')).toHaveLength(2)
  })

  it('si no se pueden revertir las ausencias, la solicitud no se cancela', async () => {
    conFila({ estado: 'aprobada', jefe_aprobo_email: 'jefa@mpl.hn' })
    como('rrhh1')
    doble.escrituras.set('rrhh_ausencias', { data: null, error: { message: 'SECRETO-DE-LA-BASE' } })
    expect(await cancelarGuiada(S1)).toEqual({ ok: false, error: NO_SE_PUDO })
    expect(updates()).toEqual([])
  })

  it('una salida registrada se cancela hoy o antes de su día (en Honduras), y borra su ausencia', async () => {
    const SALIDA = {
      tipo: 'salida_trabajo', estado: 'registrada', dias_habiles: 0, hora_desde: '10:00:00', hora_hasta: '12:00:00',
    }
    como('ana')
    // Ayer: ya no.
    conFila({ ...SALIDA, desde: '2026-10-20', hasta: '2026-10-20' })
    expect(await cancelarGuiada(S1)).toEqual({ ok: false, error: 'Una salida registrada de un día que ya pasó no se cancela.' })
    expect(doble.escriturasHechas()).toEqual([])
    // Mañana: sí, todavía no ocurrió.
    conFila({ ...SALIDA, desde: '2026-10-22', hasta: '2026-10-22' })
    expect(await cancelarGuiada(S1)).toEqual({ ok: true })
    doble.reiniciar()
    carga('employees', EMPLEADOS)
    carga('portal_users', USUARIOS)
    // A las 23:30 del 21 en Honduras ya es el 22 en UTC: la del 21 sigue siendo de hoy en Honduras.
    vi.setSystemTime(new Date('2026-10-22T05:30:00Z'))
    conFila({ ...SALIDA, desde: '2026-10-21', hasta: '2026-10-21' })
    expect(await cancelarGuiada(S1)).toEqual({ ok: true })
    expect(doble.escriturasHechas().map(a => `${a.tabla}:${a.op}`))
      .toEqual(['rrhh_ausencias:delete', 'rrhh_solicitudes:update', 'rrhh_ausencias:delete'])
    // Solo quien la registró.
    doble.reiniciar()
    carga('employees', EMPLEADOS)
    carga('portal_users', USUARIOS)
    conFila({ ...SALIDA, desde: '2026-10-21', hasta: '2026-10-21' })
    como('rrhh1')
    expect(await cancelarGuiada(S1)).toEqual({ ok: false, error: 'No puedes cancelar esta solicitud.' })
  })
})

describe('Google Calendar: se programa después de responder y solo cuando corresponde', () => {
  /** Las solicitudes cuya sincronización quedó programada con `after()`. */
  const programadas = async () => {
    await esperarAvisos()
    return m.sincronizar.mock.calls.map(c => c[0])
  }
  const reiniciar = () => {
    doble.reiniciar()
    carga('employees', EMPLEADOS)
    carga('portal_users', USUARIOS)
    doble.escrituras.set('rrhh_solicitudes', { data: [{ id: S1 }], error: null })
    m.programados.length = 0
    m.sincronizar.mockClear()
  }

  it('la sincronización corre con after(), no durante la acción', async () => {
    conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
    como('rrhh1')
    m.diferir = true
    expect((await aprobarComoRrhh(S1)).ok).toBe(true)
    expect(m.sincronizar).not.toHaveBeenCalled()
    for (const tarea of m.diferidas) await tarea()
    expect(m.sincronizar.mock.calls).toEqual([[S1]])
  })

  it('aprobarComoRrhh la programa al ganar', async () => {
    conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
    como('rrhh1')
    expect(await aprobarComoRrhh(S1)).toEqual({ ok: true })
    expect(await programadas()).toEqual([S1])
  })

  it('aprobarComoJefe solo la programa en la diligencia, que queda aprobada con el jefe', async () => {
    for (const [extra, esperado] of [
      [{}, []],
      [{ tipo: 'home_office' }, []],
      [DILIGENCIA, [S1]],
    ] as const) {
      reiniciar()
      conFila(extra)
      como('jefa')
      expect(await aprobarComoJefe(S1)).toEqual({ ok: true })
      expect(await programadas(), JSON.stringify(extra)).toEqual(esperado)
    }
  })

  it('rechazar y cancelar la programan para borrar lo que se haya creado', async () => {
    conFila()
    como('jefa')
    expect(await rechazarGuiada(S1, 'No corresponde')).toEqual({ ok: true })
    expect(await programadas()).toEqual([S1])

    reiniciar()
    conFila({ estado: 'aprobada', jefe_aprobo_email: 'jefa@mpl.hn' })
    como('rrhh1')
    expect(await cancelarGuiada(S1)).toEqual({ ok: true })
    expect(await programadas()).toEqual([S1])
  })

  it('no se programa si la acción no ganó o no pasó', async () => {
    // Perdió la carrera.
    conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
    como('rrhh1')
    doble.escrituras.set('rrhh_solicitudes', { data: [], error: null })
    doble.colas.set('rrhh_solicitudes', [
      { data: [fila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })], error: null },
      { data: [{ estado: 'rechazada' }], error: null },
    ])
    expect(await aprobarComoRrhh(S1)).toEqual({ ok: false, error: YA_CAMBIO })
    // Sin saldo.
    reiniciar()
    conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
    m.disponible = 0
    expect((await aprobarComoRrhh(S1)).ok).toBe(false)
    // Perdió la carrera de la diligencia.
    reiniciar()
    conFila(DILIGENCIA)
    como('jefa')
    doble.escrituras.set('rrhh_solicitudes', { data: [], error: null })
    expect(await aprobarComoJefe(S1)).toEqual({ ok: false, error: YA_CAMBIO })
    // Rechazo sin motivo, cancelación no permitida y rechazo que perdió.
    reiniciar()
    conFila()
    expect((await rechazarGuiada(S1, '  ')).ok).toBe(false)
    expect(await cancelarGuiada(S1)).toEqual({ ok: false, error: 'No puedes cancelar esta solicitud.' })
    doble.escrituras.set('rrhh_solicitudes', { data: [], error: null })
    expect(await rechazarGuiada(S1, 'No corresponde')).toEqual({ ok: false, error: YA_CAMBIO })

    expect(await programadas()).toEqual([])
  })

  it('nunca bloquea ni cambia la respuesta de la acción', async () => {
    // Una sincronización que no termina nunca: la acción responde igual, porque no la espera.
    m.sincronizar.mockImplementation(() => new Promise(() => {}))
    conFila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
    como('rrhh1')
    expect(await aprobarComoRrhh(S1)).toEqual({ ok: true })

    // Y una que falla tampoco cambia lo que ya se respondió.
    reiniciar()
    m.sincronizar.mockRejectedValue(new Error('Google caído'))
    conFila()
    como('jefa')
    expect(await rechazarGuiada(S1, 'No corresponde')).toEqual({ ok: true })
    expect(await programadas()).toEqual([S1])
  })
})
