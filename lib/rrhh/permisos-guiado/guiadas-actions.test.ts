import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { doble } from '../pulse/doble-supabase'
import { DATOS_INVALIDOS } from './esquemas'

const ANA = '11111111-1111-4111-8111-111111111111'
const BETO = '22222222-2222-4222-8222-222222222222'
const JEFA = '33333333-3333-4333-8333-333333333333'
const S1 = '44444444-4444-4444-8444-444444444444'
const EMP = '55555555-5555-4555-8555-555555555555'

const m = vi.hoisted(() => ({
  ErrorRrhh: class ErrorRrhh extends Error {
    constructor(public readonly motivo: string, mensaje: string) { super(mensaje) }
  },
  role: 'colaborador',
  email: 'ana@mpl.hn',
  employeeId: '11111111-1111-4111-8111-111111111111' as string | null,
  falloGuard: null as Error | null,
  disponible: 30,
  /** Con valor, el guard devuelve este ámbito en vez de la empresa EMP. */
  ambito: null as unknown,
  politica: { dias: null as number | null, unidad: 'dias_habiles' },
  aristas: [] as { id: string; jefe_id: string | null }[],
  notificar: vi.fn(),
  revalidatePath: vi.fn(),
  programados: [] as Promise<unknown>[],
  sincronizar: vi.fn(),
  /** Con `diferir`, `after()` guarda la tarea en vez de correrla: así se ve qué corre DESPUÉS. */
  diferir: false,
  diferidas: [] as (() => unknown)[],
  upserts: [] as { tabla: string; filas: unknown; opciones: unknown }[],
  lanzar: null as Error | null,
}))

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../pulse/doble-supabase')
  // El doble no conoce `upsert`: se anota como un insert más, con sus opciones a la vista.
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
  const { ambitoUna: una } = await import('@/lib/empresas/ambito')
  return {
    ErrorRrhh: m.ErrorRrhh,
    requireRrhhPerms: async () => {
      if (m.falloGuard) throw m.falloGuard
      return {
        email: m.email, perms: buildPerms(m.role as never), alcance: { tipo: 'propio', employeeId: ANA },
        ambito: m.ambito ?? una('55555555-5555-4555-8555-555555555555'), empresas: [], puedeVerConsolidado: false,
      }
    },
    miColaboradorId: async () => m.employeeId,
    getAristasMando: async () => m.aristas,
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
  getFeriados: async () => {
    if (m.lanzar) throw m.lanzar
    return { fechas: new Set<string>(), aniosConMoviles: new Set([2026, 2027]) }
  },
}))
vi.mock('@/lib/rrhh/saldo-server', () => ({
  getDisponible: async () => {
    if (m.lanzar) throw m.lanzar
    return m.disponible
  },
}))
vi.mock('@/lib/rrhh/politicas', () => ({ getPoliticaAnticipacion: async () => m.politica }))
vi.mock('./eventos-server', () => ({ sincronizarEventos: m.sincronizar }))

const { crearSolicitudGuiada, opcionesGuiadas } = await import('./guiadas-actions')

// 2026-10-21 (miércoles) a las 09:00 de Honduras.
const NUEVE_DE_LA_MANANA = new Date('2026-10-21T15:00:00Z')

const VACACIONES = { tipo: 'vacaciones', desde: '2026-11-02', hasta: '2026-11-06', nota: 'CONFIDENCIAL' }
const HOME_OFFICE = { tipo: 'home_office', desde: '2026-11-02', hasta: '2026-11-03', motivo: 'CONFIDENCIAL' }
const DILIGENCIA = { tipo: 'diligencia_personal', dia: 'hoy', horaDesde: '10:00', horaHasta: '12:00', motivo: 'CONFIDENCIAL' }
const SALIDA = { tipo: 'salida_trabajo', dia: 'hoy', horaDesde: '10:00', horaHasta: '12:00', destino: 'DESTINO-PRIVADO' }

const insertado = () => doble.de('rrhh_solicitudes', 'insert')[0]?.payload as Record<string, unknown> | undefined
const esperarAvisos = () => Promise.allSettled(m.programados)
const carga = (tabla: string, data: unknown[]) => doble.lecturas.set(tabla, { data, error: null })

let consola: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NUEVE_DE_LA_MANANA)
  doble.reiniciar()
  doble.escrituras.set('rrhh_solicitudes', { data: [{ id: S1 }], error: null })
  // La ficha de la sesión es de la empresa activa: de ahí sale la empresa de la solicitud.
  carga('employees', [{ empresa_id: EMP }])
  m.role = 'colaborador'
  m.email = 'ana@mpl.hn'
  m.employeeId = ANA
  m.falloGuard = null
  m.disponible = 30
  m.ambito = null
  m.politica = { dias: null, unidad: 'dias_habiles' }
  m.aristas = []
  m.programados.length = 0
  m.upserts.length = 0
  m.sincronizar.mockReset().mockResolvedValue(undefined)
  m.diferir = false
  m.diferidas.length = 0
  m.lanzar = null
  m.revalidatePath.mockClear()
  m.notificar.mockReset().mockResolvedValue({ filas: 0, enviados: 0, fallidos: 0, deshabilitado: false, errores: [] })
  consola = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  consola.mockRestore()
  vi.useRealTimers()
})

describe('crearSolicitudGuiada: la empresa', () => {
  it('en consolidado no escribe, y no lee nada antes de decirlo', async () => {
    m.ambito = ambitoVarias([EMP, 'otra-empresa'])
    const r = await crearSolicitudGuiada(HOME_OFFICE)
    expect(r).toEqual({ ok: false, error: expect.stringContaining('consolidado') })
    expect(doble.anotaciones).toEqual([])
    await esperarAvisos()
    expect(m.notificar).not.toHaveBeenCalled()
  })

  it('con una ficha que no es de la empresa activa, no crea nada', async () => {
    // La ficha se lee POR el ámbito: la de otra empresa no vuelve.
    carga('employees', [])
    const r = await crearSolicitudGuiada(SALIDA)
    expect(r).toEqual({ ok: false, error: expect.stringContaining('franja') })
    expect(doble.de('employees', 'select')[0]!.filtros).toContain(`eq:empresa_id=${EMP}`)
    expect(doble.escriturasHechas()).toEqual([])
    expect(m.upserts).toEqual([])
  })

  it('las lecturas del cruce y de las vacaciones van acotadas a la empresa', async () => {
    await crearSolicitudGuiada(DILIGENCIA)
    for (const tabla of ['rrhh_solicitudes', 'rrhh_ausencias']) {
      const lectura = doble.de(tabla, 'select')
      expect(lectura, tabla).toHaveLength(1)
      expect(lectura[0]!.filtros, tabla).toContain(`eq:empresa_id=${EMP}`)
    }
  })

  it('la ausencia de la salida lleva la empresa de la ficha de la persona', async () => {
    await crearSolicitudGuiada(SALIDA)
    const filas = m.upserts[0]!.filas as { empresa_id: string }[]
    expect(filas.map(f => f.empresa_id)).toEqual([EMP])
  })
})

describe('crearSolicitudGuiada: la persona y lo que no se puede mandar (Review Focus 1)', () => {
  it('ignora el employeeId de la entrada y usa la sesión', async () => {
    // Con la clave en la entrada no se escribe nada: la llamada entera es inválida.
    expect(await crearSolicitudGuiada({ ...HOME_OFFICE, employeeId: BETO }))
      .toEqual({ ok: false, error: DATOS_INVALIDOS })
    expect(doble.escriturasHechas()).toEqual([])

    // Sin ella, la persona es la de la sesión.
    m.employeeId = JEFA
    m.email = 'jefa@mpl.hn'
    expect(await crearSolicitudGuiada(HOME_OFFICE)).toEqual({ ok: true, id: S1, estado: 'pendiente' })
    expect(insertado()).toMatchObject({ employee_id: JEFA, solicitante_email: 'jefa@mpl.hn' })
  })

  it('rechaza sueldoPropuesto/sueldoConfirmado enviados por el solicitante', async () => {
    for (const clave of ['sueldoPropuesto', 'sueldoConfirmado', 'sueldo_propuesto']) {
      for (const base of [HOME_OFFICE, DILIGENCIA]) {
        expect(await crearSolicitudGuiada({ ...base, [clave]: 'con_sueldo' }))
          .toEqual({ ok: false, error: DATOS_INVALIDOS })
      }
    }
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('home office y diligencia suben sin sueldo propuesto ni confirmado', async () => {
    await crearSolicitudGuiada(HOME_OFFICE)
    await crearSolicitudGuiada(DILIGENCIA)
    const filas = doble.de('rrhh_solicitudes', 'insert').map(a => a.payload as Record<string, unknown>)
    expect(filas).toHaveLength(2)
    for (const f of filas) {
      expect(f).toMatchObject({ sueldo_propuesto: null, sueldo_confirmado: null })
    }
  })

  it('rechaza un tipo permiso_con_sueldo', async () => {
    for (const tipo of ['permiso_con_sueldo', 'permiso_sin_sueldo']) {
      expect(await crearSolicitudGuiada({ ...HOME_OFFICE, tipo })).toEqual({ ok: false, error: DATOS_INVALIDOS })
    }
    expect(doble.anotaciones).toEqual([])
  })

  it('rechaza horas en vacaciones y fechas rango en diligencia', async () => {
    expect(await crearSolicitudGuiada({ ...VACACIONES, horaDesde: '08:00', horaHasta: '10:00' }))
      .toEqual({ ok: false, error: DATOS_INVALIDOS })
    expect(await crearSolicitudGuiada({ ...DILIGENCIA, desde: '2026-11-02', hasta: '2026-11-03' }))
      .toEqual({ ok: false, error: DATOS_INVALIDOS })
    expect(doble.anotaciones).toEqual([])
  })

  it('sin ficha en el padrón da un error claro', async () => {
    m.employeeId = null
    m.role = 'admin_rrhh'
    expect(await crearSolicitudGuiada(HOME_OFFICE))
      .toEqual({ ok: false, error: 'Tu usuario no está vinculado a un colaborador del padrón' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('el auditor no pide permisos y el guard se traduce', async () => {
    m.role = 'auditor'
    expect(await crearSolicitudGuiada(HOME_OFFICE))
      .toEqual({ ok: false, error: 'Tu rol no puede pedir vacaciones ni permisos' })
    m.role = 'colaborador'
    m.falloGuard = new m.ErrorRrhh('no_autenticado', 'detalle')
    expect(await crearSolicitudGuiada(HOME_OFFICE))
      .toEqual({ ok: false, error: 'Tu sesión expiró: vuelve a iniciar sesión' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un error de la base no sale al cliente', async () => {
    doble.escrituras.set('rrhh_solicitudes', { data: null, error: { message: 'SECRETO-DE-LA-BASE' } })
    const r = await crearSolicitudGuiada(HOME_OFFICE)
    expect(r).toEqual({ ok: false, error: 'No se pudo crear la solicitud. Inténtalo de nuevo.' })
    expect(JSON.stringify(consola.mock.calls)).not.toContain('SECRETO-DE-LA-BASE')
    await esperarAvisos()
    expect(m.notificar).not.toHaveBeenCalled()
  })

  it('un error al leer el cruce de horarios tampoco sale y no se escribe', async () => {
    doble.lecturas.set('rrhh_solicitudes', { data: null, error: { message: 'SECRETO-DE-LA-BASE' } })
    const r = await crearSolicitudGuiada(DILIGENCIA)
    expect(r).toEqual({ ok: false, error: 'No se pudo comprobar tu solicitud. Inténtalo de nuevo.' })
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('crearSolicitudGuiada: lo que nace', () => {
  it('nace con flujo 2 y estado pendiente', async () => {
    const r = await crearSolicitudGuiada(VACACIONES)
    expect(r).toEqual({ ok: true, id: S1, estado: 'pendiente' })
    expect(insertado()).toEqual({
      empresa_id: EMP,
      employee_id: ANA,
      solicitante_email: 'ana@mpl.hn',
      tipo: 'vacaciones',
      estado: 'pendiente',
      flujo: 2,
      desde: '2026-11-02',
      hasta: '2026-11-06',
      dias_habiles: 5,
      motivo: 'CONFIDENCIAL',
      excepcion_anticipacion: '',
      sueldo_propuesto: null,
      sueldo_confirmado: null,
    })
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('el aviso de una nueva es genérico: sin motivo', async () => {
    await crearSolicitudGuiada(VACACIONES)
    await esperarAvisos()
    expect(m.notificar).toHaveBeenCalledTimes(1)
    const arg = m.notificar.mock.calls[0]![0]
    expect(arg).toEqual({
      aviso: { tipo: 'solicitud_nueva', tipoAusencia: 'vacaciones', desde: '2026-11-02', hasta: '2026-11-06' },
      referenciaId: S1,
      sujetoEmployeeId: ANA,
      actorEmail: 'ana@mpl.hn',
      ambito: ambitoUna(EMP),
    })
    expect(JSON.stringify(arg)).not.toContain('CONFIDENCIAL')
  })

  it('una diligencia nace pendiente, de un solo día, con sus horas y sin días hábiles', async () => {
    expect(await crearSolicitudGuiada({ ...DILIGENCIA, dia: 'manana' })).toEqual({ ok: true, id: S1, estado: 'pendiente' })
    expect(insertado()).toEqual({
      empresa_id: EMP,
      employee_id: ANA,
      solicitante_email: 'ana@mpl.hn',
      tipo: 'diligencia_personal',
      estado: 'pendiente',
      flujo: 2,
      desde: '2026-10-22',
      hasta: '2026-10-22',
      dias_habiles: 0,
      hora_desde: '10:00',
      hora_hasta: '12:00',
      motivo: 'CONFIDENCIAL',
      sueldo_propuesto: null,
      sueldo_confirmado: null,
    })
  })

  it('salida_trabajo nace registrada y avisa al jefe y a RRHH', async () => {
    const r = await crearSolicitudGuiada(SALIDA)
    expect(r).toEqual({ ok: true, id: S1, estado: 'registrada' })
    expect(insertado()).toEqual({
      empresa_id: EMP,
      employee_id: ANA,
      solicitante_email: 'ana@mpl.hn',
      tipo: 'salida_trabajo',
      estado: 'registrada',
      flujo: 2,
      desde: '2026-10-21',
      hasta: '2026-10-21',
      dias_habiles: 0,
      hora_desde: '10:00',
      hora_hasta: '12:00',
      motivo: '',
      destino: 'DESTINO-PRIVADO',
      sueldo_propuesto: null,
      sueldo_confirmado: null,
    })
    await esperarAvisos()
    // `salida_registrada` va a quien resuelve solicitudes de la persona (su cadena de mando) y, si
    // no hay, a admin_rrhh: lo prueba notificaciones-server.test.ts. Acá, que el aviso no lleva el destino.
    expect(m.notificar).toHaveBeenCalledTimes(1)
    const arg = m.notificar.mock.calls[0]![0]
    expect(arg).toEqual({
      aviso: { tipo: 'salida_registrada', dia: '2026-10-21' },
      referenciaId: S1,
      sujetoEmployeeId: ANA,
      actorEmail: 'ana@mpl.hn',
      ambito: ambitoUna(EMP),
    })
    expect(JSON.stringify(arg)).not.toContain('DESTINO-PRIVADO')
  })

  it('la salida escribe su ausencia por horas, idempotente, después de la solicitud', async () => {
    await crearSolicitudGuiada(SALIDA)
    expect(m.upserts).toEqual([{
      tabla: 'rrhh_ausencias',
      filas: [{
        empresa_id: EMP,
        employee_id: ANA,
        fecha: '2026-10-21',
        tipo: 'salida_trabajo',
        hora_desde: '10:00',
        hora_hasta: '12:00',
        origen: 'solicitud',
        solicitud_id: S1,
        periodo_id: null,
        registrado_por_email: 'ana@mpl.hn',
      }],
      opciones: { onConflict: 'employee_id,fecha,tipo,hora_desde', ignoreDuplicates: true },
    }])
    const orden = doble.escriturasHechas().map(a => a.tabla)
    expect(orden).toEqual(['rrhh_solicitudes', 'rrhh_ausencias'])
  })

  it('si la ausencia de la salida no se escribe, la solicitud se revierte y no hay aviso', async () => {
    doble.escrituras.set('rrhh_ausencias', { data: null, error: { message: 'SECRETO-DE-LA-BASE' } })
    expect(await crearSolicitudGuiada(SALIDA))
      .toEqual({ ok: false, error: 'No se pudo registrar la salida. Inténtalo de nuevo.' })
    const borrado = doble.de('rrhh_solicitudes', 'delete')
    expect(borrado).toHaveLength(1)
    expect(borrado[0]!.filtros).toEqual([`eq:id=${S1}`, `eq:empresa_id=${EMP}`])
    await esperarAvisos()
    expect(m.notificar).not.toHaveBeenCalled()
    expect(m.revalidatePath).not.toHaveBeenCalled()
    expect(JSON.stringify(consola.mock.calls)).not.toContain('SECRETO-DE-LA-BASE')
  })

  it('solo la salida programa Google Calendar al crearse, y después de responder', async () => {
    for (const entrada of [VACACIONES, HOME_OFFICE, DILIGENCIA]) {
      expect((await crearSolicitudGuiada(entrada)).ok, entrada.tipo).toBe(true)
    }
    await esperarAvisos()
    expect(m.sincronizar).not.toHaveBeenCalled()

    // Una sincronización que no termina nunca no frena la respuesta: la acción no la espera.
    m.sincronizar.mockImplementation(() => new Promise(() => {}))
    expect(await crearSolicitudGuiada(SALIDA)).toEqual({ ok: true, id: S1, estado: 'registrada' })
    await Promise.race([esperarAvisos(), new Promise(r => setTimeout(r, 10))])
    expect(m.sincronizar.mock.calls).toEqual([[S1]])
  })

  it('la sincronización corre con after(), no durante la acción', async () => {
    m.diferir = true
    expect((await crearSolicitudGuiada(SALIDA)).ok).toBe(true)
    expect(m.sincronizar).not.toHaveBeenCalled()
    for (const tarea of m.diferidas) await tarea()
    expect(m.sincronizar.mock.calls).toEqual([[S1]])
  })

  it('una salida que no se pudo registrar no va a Google', async () => {
    doble.escrituras.set('rrhh_ausencias', { data: null, error: { message: 'SECRETO-DE-LA-BASE' } })
    expect((await crearSolicitudGuiada(SALIDA)).ok).toBe(false)
    await esperarAvisos()
    expect(m.sincronizar).not.toHaveBeenCalled()
  })

  it('diligencia, home office y vacaciones NO escriben ausencias al crearse', async () => {
    await crearSolicitudGuiada(DILIGENCIA)
    await crearSolicitudGuiada(HOME_OFFICE)
    await crearSolicitudGuiada(VACACIONES)
    expect(doble.de('rrhh_solicitudes', 'insert')).toHaveLength(3)
    expect(m.upserts).toEqual([])
    expect(doble.de('rrhh_ausencias').filter(a => a.op !== 'select')).toEqual([])
  })

  it('si una regla lanza (saldo, feriados), error fijo sin el texto de la excepción y sin escribir', async () => {
    m.lanzar = new Error('SECRETO-DE-LA-EXCEPCION')
    for (const caso of [VACACIONES, HOME_OFFICE]) {
      expect(await crearSolicitudGuiada(caso))
        .toEqual({ ok: false, error: 'No se pudo comprobar tu solicitud. Inténtalo de nuevo.' })
    }
    expect(doble.escriturasHechas()).toEqual([])
    expect(JSON.stringify(consola.mock.calls)).not.toContain('SECRETO-DE-LA-EXCEPCION')
  })

  it('home office cuenta días hábiles y no exige anticipación', async () => {
    m.politica = { dias: 5, unidad: 'dias_habiles' }
    expect(await crearSolicitudGuiada({ ...HOME_OFFICE, desde: '2026-10-22', hasta: '2026-10-26' }))
      .toEqual({ ok: true, id: S1, estado: 'pendiente' })
    expect(insertado()).toMatchObject({ dias_habiles: 3, motivo: 'CONFIDENCIAL' })
  })

  it('un rango sin días hábiles no se crea', async () => {
    expect(await crearSolicitudGuiada({ ...HOME_OFFICE, desde: '2026-10-24', hasta: '2026-10-25' }))
      .toEqual({ ok: false, error: 'El rango elegido no tiene ningún día hábil.' })
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('crearSolicitudGuiada: vacaciones como hoy', () => {
  it('vacaciones sin saldo falla con el mismo mensaje que hoy', async () => {
    m.disponible = 2
    expect(await crearSolicitudGuiada(VACACIONES))
      .toEqual({ ok: false, error: 'La solicitud son 5 días hábiles y el saldo disponible es 2.' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('el saldo justo alcanza y un día menos no', async () => {
    m.disponible = 4
    expect(await crearSolicitudGuiada(VACACIONES))
      .toEqual({ ok: false, error: 'La solicitud son 5 días hábiles y el saldo disponible es 4.' })
    m.disponible = 5
    expect((await crearSolicitudGuiada(VACACIONES)).ok).toBe(true)
  })

  it('la anticipación mínima se exige y nadie se la exceptúa a sí mismo, ni quien aprueba', async () => {
    m.politica = { dias: 2, unidad: 'dias_habiles' }
    for (const role of ['colaborador', 'jefatura', 'admin_rrhh']) {
      m.role = role
      const r = await crearSolicitudGuiada({ ...VACACIONES, desde: '2026-10-22', hasta: '2026-10-23' })
      expect(r.ok, role).toBe(false)
      expect(!r.ok && r.error, role).toMatch(/^Las vacaciones se piden con al menos 2 días hábiles de anticipación/)
      expect(!r.ok && r.error, role).not.toContain('autorizar')
    }
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('home office no consume saldo', async () => {
    m.disponible = 0
    expect((await crearSolicitudGuiada(HOME_OFFICE)).ok).toBe(true)
  })
})

describe('crearSolicitudGuiada: horas (Review Focus 2)', () => {
  it('diligencia de 4 h 1 min falla', async () => {
    expect(await crearSolicitudGuiada({ ...DILIGENCIA, horaDesde: '10:00', horaHasta: '14:01' }))
      .toEqual({ ok: false, error: 'Una diligencia personal puede durar como máximo 4 horas.' })
    expect(doble.escriturasHechas()).toEqual([])
    expect((await crearSolicitudGuiada({ ...DILIGENCIA, horaDesde: '10:00', horaHasta: '14:00' })).ok).toBe(true)
  })

  it('el máximo sale de rrhh_politicas cuando hay fila', async () => {
    carga('rrhh_politicas', [{ valor: 2 }])
    expect(await crearSolicitudGuiada({ ...DILIGENCIA, horaDesde: '10:00', horaHasta: '12:01' }))
      .toEqual({ ok: false, error: 'Una diligencia personal puede durar como máximo 2 horas.' })
    expect(doble.de('rrhh_politicas', 'select')[0]?.filtros).toContain('eq:clave=diligencia.max_horas')
  })

  it('si la política no se puede leer no se crea', async () => {
    doble.lecturas.set('rrhh_politicas', { data: null, error: { message: 'SECRETO' } })
    expect(await crearSolicitudGuiada(DILIGENCIA))
      .toEqual({ ok: false, error: 'No se pudo comprobar tu solicitud. Inténtalo de nuevo.' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('fin igual o anterior al inicio y cruce de medianoche fallan', async () => {
    for (const [desde, hasta] of [['10:00', '10:00'], ['11:00', '10:00'], ['22:00', '02:00']]) {
      expect(await crearSolicitudGuiada({ ...SALIDA, dia: 'manana', horaDesde: desde, horaHasta: hasta }))
        .toEqual({ ok: false, error: 'La hora de fin debe ser posterior a la de inicio.' })
    }
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('"mañana" a las 23:59 de Honduras es el día siguiente de Honduras, no de UTC', async () => {
    vi.setSystemTime(new Date('2026-10-22T05:59:00Z')) // 2026-10-21 23:59 en Honduras
    expect((await crearSolicitudGuiada({ ...DILIGENCIA, dia: 'manana', horaDesde: '08:00', horaHasta: '09:00' })).ok)
      .toBe(true)
    expect(insertado()).toMatchObject({ desde: '2026-10-22', hasta: '2026-10-22' })
  })

  it('una hora que ya pasó: la diligencia falla y la salida por trabajo pasa', async () => {
    expect(await crearSolicitudGuiada({ ...DILIGENCIA, horaDesde: '08:00', horaHasta: '10:00' }))
      .toEqual({ ok: false, error: 'La hora de inicio de una diligencia no puede haber pasado ya.' })
    expect(doble.escriturasHechas()).toEqual([])
    expect(await crearSolicitudGuiada({ ...SALIDA, horaDesde: '07:00', horaHasta: '08:30' }))
      .toEqual({ ok: true, id: S1, estado: 'registrada' })
  })

  it('el solapamiento de horas de la misma persona y día se rechaza', async () => {
    carga('rrhh_solicitudes', [{ hora_desde: '11:30:00', hora_hasta: '13:00:00' }])
    for (const caso of [DILIGENCIA, SALIDA]) {
      expect(await crearSolicitudGuiada(caso))
        .toEqual({ ok: false, error: 'Ya tienes una diligencia o una salida por trabajo que se cruza con ese horario.' })
    }
    expect(doble.escriturasHechas()).toEqual([])
    const lectura = doble.de('rrhh_solicitudes', 'select')[0]!
    expect(lectura.filtros).toEqual(expect.arrayContaining([
      `eq:employee_id=${ANA}`,
      'eq:desde=2026-10-21',
      'in:tipo=[diligencia_personal|salida_trabajo]',
      'in:estado=[pendiente|aprobada|registrada]',
    ]))
  })

  it('una franja contigua no es solapamiento', async () => {
    carga('rrhh_solicitudes', [{ hora_desde: '12:00:00', hora_hasta: '13:00:00' }, { hora_desde: '08:00:00', hora_hasta: '10:00:00' }])
    expect((await crearSolicitudGuiada(DILIGENCIA)).ok).toBe(true)
  })

  it('una diligencia no cae en un día de vacaciones aprobadas; una salida sí puede', async () => {
    carga('rrhh_ausencias', [{ id: 'a1' }])
    expect(await crearSolicitudGuiada(DILIGENCIA))
      .toEqual({ ok: false, error: 'Ese día tienes vacaciones aprobadas: no hace falta pedir una diligencia.' })
    expect(doble.escriturasHechas()).toEqual([])
    expect(doble.de('rrhh_ausencias', 'select')[0]?.filtros).toEqual(expect.arrayContaining([
      `eq:employee_id=${ANA}`, 'eq:fecha=2026-10-21', 'eq:tipo=vacaciones',
    ]))
    expect((await crearSolicitudGuiada(SALIDA)).ok).toBe(true)
  })
})

describe('opcionesGuiadas', () => {
  it('devuelve el saldo, los cuatro tipos, el máximo de horas y hoy/mañana de Honduras', async () => {
    m.disponible = 12
    carga('rrhh_politicas', [{ valor: 3 }])
    expect(await opcionesGuiadas()).toEqual({
      ok: true,
      saldo: 12,
      tiposDisponibles: ['vacaciones', 'home_office', 'diligencia_personal', 'salida_trabajo'],
      maxHorasDiligencia: 3,
      hoy: '2026-10-21',
      manana: '2026-10-22',
      tieneJefe: false,
    })
  })

  it('tieneJefe: alguien activo arriba en la cadena, con cuenta del portal activa', async () => {
    m.aristas = [{ id: ANA, jefe_id: BETO }, { id: BETO, jefe_id: JEFA }, { id: JEFA, jefe_id: null }]
    carga('employees', [
      { id: BETO, email: 'beto@mpl.hn', status: 'inactive' },
      { id: JEFA, email: 'Jefa@mpl.hn', status: 'active' },
    ])
    carga('portal_users', [{ email: 'jefa@mpl.hn', active: true }])
    expect(await opcionesGuiadas()).toMatchObject({ ok: true, tieneJefe: true })
    expect(doble.de('employees', 'select')[0]?.filtros).toContain(`in:id=[${BETO}|${JEFA}]`)
    expect(doble.de('portal_users', 'select')[0]?.filtros).toContain('in:email=[jefa@mpl.hn]')

    carga('portal_users', [{ email: 'jefa@mpl.hn', active: false }])
    expect(await opcionesGuiadas()).toMatchObject({ ok: true, tieneJefe: false })
  })

  it('tieneJefe: el correo se compara normalizado en los dos lados', async () => {
    m.aristas = [{ id: ANA, jefe_id: JEFA }]
    carga('employees', [{ id: JEFA, email: ' Jefa@MPL.hn ', status: 'active' }])
    carga('portal_users', [{ email: 'JEFA@mpl.hn ', active: true }])
    expect(await opcionesGuiadas()).toMatchObject({ ok: true, tieneJefe: true })

    // Una cuenta activa de OTRA persona no vuelve vigente al jefe.
    carga('portal_users', [{ email: 'otra@mpl.hn', active: true }, { email: 'jefa@mpl.hn', active: false }])
    expect(await opcionesGuiadas()).toMatchObject({ ok: true, tieneJefe: false })
  })

  it('tieneJefe: la misma regla que la etapa de jefe (sin ámbito y sin contarse a sí misma)', async () => {
    m.aristas = [{ id: ANA, jefe_id: JEFA }, { id: JEFA, jefe_id: null }]
    carga('employees', [{ id: JEFA, email: 'jefa@mpl.hn', status: 'active' }])
    carga('portal_users', [{ email: 'jefa@mpl.hn', active: true }, { email: 'ana@mpl.hn', active: true }])
    expect(await opcionesGuiadas()).toMatchObject({ ok: true, tieneJefe: true })
    // El jefe se lee sin el ámbito de quien pregunta: puede ser de otra empresa.
    expect(doble.de('employees', 'select')[0]?.filtros.some(f => f.includes('empresa_id'))).toBe(false)
    // Un "jefe" con el mismo correo que la persona no cuenta.
    carga('employees', [{ id: JEFA, email: ' ANA@mpl.hn ', status: 'active' }])
    expect(await opcionesGuiadas()).toMatchObject({ ok: true, tieneJefe: false })
  })

  it('si algo lanza al leer las opciones, error fijo sin el texto de la excepción', async () => {
    m.lanzar = new Error('SECRETO-DE-LA-EXCEPCION')
    const r = await opcionesGuiadas()
    expect(r).toEqual({ ok: false, error: 'No se pudieron cargar las opciones. Inténtalo de nuevo.' })
    expect(JSON.stringify(consola.mock.calls)).not.toContain('SECRETO-DE-LA-EXCEPCION')
  })

  it('tieneJefe: sin jefe, jefe inactivo o ciclo en el organigrama, no', async () => {
    m.aristas = [{ id: ANA, jefe_id: null }]
    expect(await opcionesGuiadas()).toMatchObject({ tieneJefe: false })
    expect(doble.de('employees')).toEqual([])

    m.aristas = [{ id: ANA, jefe_id: BETO }, { id: BETO, jefe_id: ANA }]
    carga('employees', [{ id: BETO, email: 'beto@mpl.hn', status: 'inactive' }])
    carga('portal_users', [{ email: 'beto@mpl.hn', active: true }])
    expect(await opcionesGuiadas()).toMatchObject({ tieneJefe: false })
  })

  it('sin ficha en el padrón da el mismo error claro', async () => {
    m.employeeId = null
    m.role = 'admin_rrhh'
    expect(await opcionesGuiadas())
      .toEqual({ ok: false, error: 'Tu usuario no está vinculado a un colaborador del padrón' })
  })

  it('el auditor no tiene opciones', async () => {
    m.role = 'auditor'
    expect(await opcionesGuiadas()).toEqual({ ok: false, error: 'Tu rol no puede pedir vacaciones ni permisos' })
  })

  it('si la política no se puede leer, error fijo', async () => {
    doble.lecturas.set('rrhh_politicas', { data: null, error: { message: 'SECRETO' } })
    expect(await opcionesGuiadas()).toEqual({ ok: false, error: 'No se pudieron cargar las opciones. Inténtalo de nuevo.' })
  })
})

describe('guiadas-actions.ts (fuente)', () => {
  const codigo = readFileSync('lib/rrhh/permisos-guiado/guiadas-actions.ts', 'utf8')
    .split(/\r?\n/)
    .filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join('\n')

  it("es 'use server' y solo exporta funciones async", () => {
    expect(codigo.trimStart().startsWith("'use server'")).toBe(true)
    const exports = codigo.match(/^export .*/gm) ?? []
    expect(exports.length).toBeGreaterThan(0)
    for (const e of exports) expect(e).toMatch(/^export (async function|type) /)
  })

  it('nunca devuelve ni registra el mensaje de la base', () => {
    expect(codigo).not.toMatch(/error\??\.message/)
    expect(codigo).not.toMatch(/\.details/)
  })
})
