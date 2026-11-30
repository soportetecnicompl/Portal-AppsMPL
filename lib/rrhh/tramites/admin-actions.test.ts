import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { almacen, doble } from './doble-supabase'
import { MENSAJE_PROPIO, MENSAJE_SUELDO } from './estados'
import { ANA, EMP, EMP_AISA, fila, RRHH_ID, T1 } from './fixtures'
import { NUMERO_AL_EMITIR } from './marcadores'

const m = vi.hoisted(() => ({
  ErrorRrhh: class ErrorRrhh extends Error {
    constructor(public readonly motivo: string, mensaje: string) { super(mensaje) }
  },
  role: 'analista_rrhh',
  canSeeCompensation: true,
  ambito: null as unknown,
  falloGuard: null as Error | null,
  revalidatePath: vi.fn(),
  notificar: vi.fn(),
  programados: [] as Promise<unknown>[],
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
      email: 'rrhh@mpl.hn', perms: { role: m.role, canSeeCompensation: m.canSeeCompensation },
      alcance: { tipo: 'todos' }, ambito: m.ambito, empresas: [], puedeVerConsolidado: false,
    }
  },
  miColaboradorId: async () => '66666666-6666-4666-8666-666666666666',
}))
vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }))
vi.mock('next/server', () => ({
  after: (fn: () => unknown) => { m.programados.push(Promise.resolve().then(fn)) },
}))
vi.mock('@/lib/rrhh/notificaciones-server', () => ({ notificar: m.notificar }))
vi.mock('@/lib/fechas', () => ({ fechaEnHonduras: () => '2026-10-15' }))

const a = await import('./admin-actions')
const s = await import('./admin-server')
const SIN_PERMISO = { ok: false, error: 'Solo RRHH resuelve trámites' }
const NO_EXISTE = { ok: false, error: 'Ese trámite no existe' }
const esperarAvisos = () => Promise.allSettled(m.programados)
const CAMBIO ={ ok: false, error: 'El trámite cambió mientras tanto: recarga la página' }
/** El evento que `notificar` recibe cuando se resuelve el trámite T1 de Ana. */
const resuelto = (tipoTramite: string, resultado: string) => ({
  aviso: { tipo: 'tramite_resuelto', tipoTramite, resultado },
  referenciaId: T1, sujetoEmployeeId: ANA, actorEmail: 'rrhh@mpl.hn', ambito: m.ambito,
  empresaId: EMP, solicitanteEmail: 'ana@mpl.hn',
})

beforeEach(() => {
  doble.reiniciar()
  almacen.reiniciar()
  m.role = 'analista_rrhh'
  m.canSeeCompensation = true
  m.ambito = ambitoUna(EMP)
  m.falloGuard = null
  m.revalidatePath.mockClear()
  m.programados.length = 0
  m.notificar.mockReset().mockResolvedValue({ filas: 0, enviados: 0, fallidos: 0, deshabilitado: false, errores: [] })
  doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
})

describe('quién resuelve', () => {
  it.each(['jefatura', 'colaborador', 'auditor'])('%s no aprueba ni rechaza, y no se lee ni escribe nada', async role => {
    m.role = role
    expect(await a.aprobarTramite(T1, '')).toEqual(SIN_PERMISO)
    expect(await a.rechazarTramite(T1, 'no')).toEqual(SIN_PERMISO)
    expect(doble.anotaciones).toEqual([])
    expect(m.revalidatePath).not.toHaveBeenCalled()
  })

  it('un rol que no se conoce no resuelve nada', async () => {
    m.role = 'super_jefe'
    expect(await a.aprobarTramite(T1, '')).toEqual(SIN_PERMISO)
    expect(await a.rechazarTramite(T1, 'no')).toEqual(SIN_PERMISO)
    expect(doble.anotaciones).toEqual([])
  })

  it('admin_rrhh aprueba la solicitud libre de otra persona', async () => {
    m.role = 'admin_rrhh'
    expect(await a.aprobarTramite(T1, 'Listo')).toEqual({ ok: true })
    expect(doble.escriturasHechas()).toHaveLength(1)
    expect(doble.de('rrhh_tramites', 'update')[0]!.payload).toMatchObject({
      estado: 'aprobada', resuelto_por_email: 'rrhh@mpl.hn', resolucion: 'Listo',
    })
  })

  it.each([
    ['no_autenticado', 'Tu sesión expiró: vuelve a iniciar sesión'],
    ['sin_acceso', 'Solo RRHH resuelve trámites'],
    ['sin_vinculo', 'Tu usuario no está vinculado a un colaborador del padrón'],
    ['padron_excedido', 'No se pudo comprobar tu acceso, inténtalo de nuevo'],
    ['sin_empresas', 'No se pudo comprobar tu acceso, inténtalo de nuevo'],
  ])('el motivo %s del guard se traduce', async (motivo, mensaje) => {
    m.falloGuard = new m.ErrorRrhh(motivo, 'detalle interno')
    expect(await a.aprobarTramite(T1, '')).toEqual({ ok: false, error: mensaje })
    expect(await a.rechazarTramite(T1, 'no')).toEqual({ ok: false, error: mensaje })
    expect(doble.anotaciones).toEqual([])
  })

  it('un error que no es del guard no se disfraza de permiso: se relanza', async () => {
    m.falloGuard = new Error('base en pausa')
    await expect(a.aprobarTramite(T1, '')).rejects.toThrow('base en pausa')
    await expect(a.rechazarTramite(T1, 'no')).rejects.toThrow('base en pausa')
  })

  it('nadie resuelve su propio trámite: no se escribe nada', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ employee_id: RRHH_ID, solicitante_email: 'rrhh@mpl.hn' })], error: null })
    expect(await a.aprobarTramite(T1, '')).toEqual({ ok: false, error: MENSAJE_PROPIO })
    expect(await a.rechazarTramite(T1, 'no')).toEqual({ ok: false, error: MENSAJE_PROPIO })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('el propio también por el correo con que se pidió, aunque la persona sea otra', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ solicitante_email: 'RRHH@mpl.hn ' })], error: null })
    expect(await a.rechazarTramite(T1, 'no')).toEqual({ ok: false, error: MENSAJE_PROPIO })
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('los avisos de la resolución', () => {
  it('aprobar una libre avisa al solicitante', async () => {
    expect(await a.aprobarTramite(T1, 'RESOLUCION-X')).toEqual({ ok: true })
    await esperarAvisos()
    expect(m.notificar).toHaveBeenCalledTimes(1)
    expect(m.notificar.mock.calls[0][0]).toEqual(resuelto('libre', 'aprobada'))
  })

  it('aprobar una constancia avisa y el evento no lleva el texto ni el sueldo', async () => {
    const cuerpo = 'Hacemos constar que {{nombre}} trabaja en {{empresa}}. Constancia {{numero}} del {{fecha_emision}}.'
    doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'constancia_sin_sueldo' })], error: null })
    doble.lecturas.set('rrhh_tramite_plantillas', {
      data: [{ id: 'pl1', modelo: 'constancia_sin_sueldo', nombre: 'v1', cuerpo, activa: true, creada_por_email: '', created_at: '' }], error: null,
    })
    doble.colas.set('employees', [
      { data: [{ id: ANA, first_name: 'Ana', last_name: 'Pérez', start_date: '2021-03-03', empresa_id: EMP, puesto_id: null, departamento_id: null, status: 'active', end_date: null }], error: null },
      { data: [{ first_name: 'Marta', last_name: 'Rivera', email: 'rrhh@mpl.hn' }], error: null },
    ])
    doble.lecturas.set('rrhh_empresas', { data: [{ id: EMP, nombre: 'MPL', razon_social: 'Mercadeo y Publicidad Latina, S.A.' }], error: null })
    doble.lecturas.set('rrhh_contratos', { data: [{ salario_base: 98765, moneda: 'HNL' }], error: null })
    doble.rpcRespuesta = { data: '2026-0001', error: null }
    almacen.listarSubidas = true
    expect(await a.aprobarTramite(T1, 'RESOLUCION-X')).toEqual({ ok: true })
    await esperarAvisos()
    expect(m.notificar).toHaveBeenCalledTimes(1)
    const evento = m.notificar.mock.calls[0][0]
    expect(evento).toEqual(resuelto('constancia_sin_sueldo', 'aprobada'))
    const texto = JSON.stringify(evento)
    for (const prohibido of ['Hacemos constar', 'Pérez', '98765', '98,765', '2026-0001', 'RESOLUCION-X']) {
      expect(texto).not.toContain(prohibido)
    }
  })

  it('si la emisión de la constancia falla, no hay aviso', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'constancia_sin_sueldo' })], error: null })
    expect((await a.aprobarTramite(T1, '')).ok).toBe(false)
    await esperarAvisos()
    expect(m.notificar).not.toHaveBeenCalled()
  })

  it('rechazar avisa sin el motivo', async () => {
    expect(await a.rechazarTramite(T1, 'MOTIVO-X')).toEqual({ ok: true })
    await esperarAvisos()
    expect(m.notificar).toHaveBeenCalledTimes(1)
    const evento = m.notificar.mock.calls[0][0]
    expect(evento).toEqual(resuelto('libre', 'rechazada'))
    expect(JSON.stringify(evento)).not.toContain('MOTIVO-X')
  })

  it('si puedeResolver lo niega, no hay aviso', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ employee_id: RRHH_ID, solicitante_email: 'rrhh@mpl.hn' })], error: null })
    expect(await a.aprobarTramite(T1, '')).toEqual({ ok: false, error: MENSAJE_PROPIO })
    expect(await a.rechazarTramite(T1, 'no')).toEqual({ ok: false, error: MENSAJE_PROPIO })
    await esperarAvisos()
    expect(m.notificar).not.toHaveBeenCalled()
  })

  it('si la escritura no se aplica, no hay aviso', async () => {
    doble.escrituras.set('rrhh_tramites', { data: [], error: null })
    expect(await a.aprobarTramite(T1, '')).toEqual(CAMBIO)
    expect(await a.rechazarTramite(T1, 'no')).toEqual(CAMBIO)
    await esperarAvisos()
    expect(m.notificar).not.toHaveBeenCalled()
  })

  it('si notificar falla, la acción igual sale bien', async () => {
    m.notificar.mockRejectedValue(new Error('correo caído'))
    expect(await a.aprobarTramite(T1, '')).toEqual({ ok: true })
    await esperarAvisos()
    expect(m.notificar).toHaveBeenCalledTimes(1)
  })
})

describe('aprobarTramite', () => {
  it('una solicitud libre se aprueba con el estado y el tipo en el WHERE', async () => {
    expect(await a.aprobarTramite(T1, ' Te escribo por correo ')).toEqual({ ok: true })
    expect(doble.escriturasHechas()).toHaveLength(1)
    const u = doble.de('rrhh_tramites', 'update')[0]!
    expect(u.payload).toMatchObject({ estado: 'aprobada', resuelto_por_email: 'rrhh@mpl.hn', resolucion: 'Te escribo por correo' })
    expect(typeof (u.payload as { resuelto_el: unknown }).resuelto_el).toBe('string')
    expect(u.filtros).toEqual(expect.arrayContaining(['eq:estado=pendiente', 'eq:tipo=libre', `eq:empresa_id=${EMP}`]))
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('en consolidado no se aprueba: rechaza antes de leer nada', async () => {
    // Era el agujero de H7: hasta el 2026-11-21 esto aprobaba. Y aprobar es lo más irreversible
    // del módulo —materializa días en rrhh_ausencias, gasta un número de constancia, emite un
    // PDF— mientras la franja de arriba decía «solo lectura». Comentar, en cambio, ya se negaba.
    m.ambito = ambitoVarias([EMP, EMP_AISA])
    expect(await a.aprobarTramite(T1, 'Te escribo por correo')).toEqual({ ok: false, error: 'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar' })
    expect(doble.anotaciones).toEqual([])
  })

  it('sin resolución se aprueba con resolución vacía', async () => {
    expect(await a.aprobarTramite(T1, undefined)).toEqual({ ok: true })
    expect(doble.de('rrhh_tramites', 'update')[0]!.payload).toMatchObject({ resolucion: '' })
  })

  it('una resolución demasiado larga o que no es texto no se escribe', async () => {
    expect(await a.aprobarTramite(T1, 'x'.repeat(1001))).toEqual({ ok: false, error: 'La respuesta no puede pasar de 1000 caracteres' })
    expect(await a.aprobarTramite(T1, 42)).toEqual({ ok: false, error: 'Los datos no son válidos' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('la segunda aprobación toca cero filas y lo dice', async () => {
    doble.escrituras.set('rrhh_tramites', { data: [], error: null })
    expect(await a.aprobarTramite(T1, '')).toEqual(CAMBIO)
    expect(m.revalidatePath).not.toHaveBeenCalled()
  })

  it('dos de RRHH aprueban a la vez: gana uno, el otro se entera', async () => {
    // Como la base: el primer UPDATE con estado = 'pendiente' en el WHERE toca la fila; el segundo, cero.
    let tocadas = 0
    const original = doble.escrituras.get.bind(doble.escrituras)
    const espia = vi.spyOn(doble.escrituras, 'get').mockImplementation(t =>
      t === 'rrhh_tramites' ? { data: tocadas++ === 0 ? [{ id: T1 }] : [], error: null } : original(t))
    let r: unknown[]
    try {
      r = await Promise.all([a.aprobarTramite(T1, ''), a.aprobarTramite(T1, '')])
    } finally {
      espia.mockRestore()
    }
    expect(r).toEqual(expect.arrayContaining([{ ok: true }, CAMBIO]))
    expect(r.filter(x => (x as { ok: boolean }).ok)).toHaveLength(1)
    expect(doble.de('rrhh_tramites', 'update')).toHaveLength(2)
    for (const u of doble.de('rrhh_tramites', 'update')) expect(u.filtros).toContain('eq:estado=pendiente')
  })

  it('uno ya resuelto, uno de otra empresa o un id inválido no se tocan', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ estado: 'rechazada' })], error: null })
    expect(await a.aprobarTramite(T1, '')).toEqual({ ok: false, error: 'Este trámite ya está rechazado: no cambia de estado.' })
    doble.lecturas.set('rrhh_tramites', { data: [fila({ empresa_id: EMP_AISA })], error: null })
    expect(await a.aprobarTramite(T1, '')).toEqual(NO_EXISTE)
    doble.lecturas.set('rrhh_tramites', { data: [], error: null })
    expect(await a.aprobarTramite(T1, '')).toEqual(NO_EXISTE)
    expect(await a.aprobarTramite('x', '')).toEqual(NO_EXISTE)
    expect(doble.escriturasHechas()).toEqual([])
  })

  describe('un permiso especial', () => {
    const DATOS = { permiso: 'duelo', etiqueta: 'Duelo', desde: '2026-10-16', hasta: '2026-10-20', dias: 3, unidad: 'dias_habiles' }
    const ANA_ID = '11111111-1111-4111-8111-111111111111'
    const dia = (fecha: string) => ({ id: `a-${fecha}`, employee_id: ANA_ID, fecha, tipo: 'permiso_con_sueldo', origen: 'directa', tramite_id: T1 })
    beforeEach(() => {
      doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'permiso_especial', datos: DATOS })], error: null })
      doble.lecturas.set('rrhh_feriados', { data: [{ fecha: '2026-04-02', tipo: 'movil' }], error: null })
      doble.lecturas.set('employees', { data: [{ id: ANA_ID, empresa_id: EMP, status: 'active', end_date: null }], error: null })
    })

    it('se aprueba creando sus días en el calendario y después el update con el estado en el WHERE', async () => {
      doble.colas.set('rrhh_ausencias', [
        { data: [], error: null },
        { data: [], error: null },
        { data: ['2026-10-16', '2026-10-19', '2026-10-20'].map(dia), error: null },
      ])
      expect(await a.aprobarTramite(T1, 'Lo siento mucho')).toEqual({ ok: true })
      expect(doble.escriturasHechas().map(x => `${x.tabla}:${x.op}`)).toEqual(['rrhh_ausencias:upsert', 'rrhh_tramites:update'])
      const u = doble.de('rrhh_tramites', 'update')[0]!
      expect(u.payload).toMatchObject({ estado: 'aprobada', ausencia_id: 'a-2026-10-16', resuelto_por_email: 'rrhh@mpl.hn', resolucion: 'Lo siento mucho' })
      expect(u.filtros).toContain('eq:estado=pendiente')
      expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
    })

    it('aprobarlo avisa al solicitante, una vez y solo con el resultado', async () => {
      doble.colas.set('rrhh_ausencias', [
        { data: [], error: null },
        { data: [], error: null },
        { data: ['2026-10-16', '2026-10-19', '2026-10-20'].map(dia), error: null },
      ])
      expect(await a.aprobarTramite(T1, 'Lo siento mucho')).toEqual({ ok: true })
      await esperarAvisos()
      expect(m.notificar).toHaveBeenCalledTimes(1)
      expect(m.notificar.mock.calls[0][0]).toEqual(resuelto('permiso_especial', 'aprobada'))
      expect(JSON.stringify(m.notificar.mock.calls[0][0])).not.toContain('Lo siento mucho')
    })

    it('si los feriados corrieron el fin, la aprobación lo avisa a quien aprueba', async () => {
      doble.lecturas.set('rrhh_feriados', { data: [{ fecha: '2026-04-02', tipo: 'movil' }, { fecha: '2026-10-19', tipo: 'fijo' }], error: null })
      doble.colas.set('rrhh_ausencias', [
        { data: [], error: null },
        { data: [], error: null },
        { data: ['2026-10-16', '2026-10-20', '2026-10-21'].map(dia), error: null },
      ])
      expect(await a.aprobarTramite(T1, '')).toEqual({
        ok: true, aviso: 'Las fechas se ajustaron por feriados: el permiso termina el 2026-10-21 y no el 2026-10-20.',
      })
    })

    it('el propio no se aprueba, y no se lee ni el calendario ni los feriados', async () => {
      doble.lecturas.set('rrhh_tramites', {
        data: [fila({ tipo: 'permiso_especial', datos: DATOS, employee_id: RRHH_ID, solicitante_email: 'otro@mpl.hn' })], error: null,
      })
      expect(await a.aprobarTramite(T1, '')).toEqual({ ok: false, error: MENSAJE_PROPIO })
      expect(doble.de('rrhh_ausencias')).toEqual([])
      expect(doble.de('rrhh_feriados')).toEqual([])
      expect(doble.escriturasHechas()).toEqual([])
    })

    it('un choque con el calendario se dice y no se escribe nada ni se revalida', async () => {
      doble.colas.set('rrhh_ausencias', [{ data: [{ ...dia('2026-10-19'), tipo: 'vacaciones', tramite_id: null }], error: null }])
      expect(await a.aprobarTramite(T1, '')).toEqual({
        ok: false, error: 'La persona ya tiene ausencias registradas el 2026-10-19: revisa el calendario antes de aprobar.',
      })
      expect(doble.escriturasHechas()).toEqual([])
      expect(m.revalidatePath).not.toHaveBeenCalled()
    })
  })

  it('todos los tipos se aprueban desde el portal', () => {
    expect([...s.TIPOS_APROBABLES].sort()).toEqual(['constancia_con_sueldo', 'constancia_sin_sueldo', 'libre', 'permiso_especial'])
  })

  it('sin compensación, la constancia con sueldo da el motivo real', async () => {
    m.canSeeCompensation = false
    doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'constancia_con_sueldo' })], error: null })
    expect(await a.aprobarTramite(T1, '')).toEqual({ ok: false, error: MENSAJE_SUELDO })
  })

  it('la constancia con sueldo sin acceso a compensación se niega sin pedir número', async () => {
    m.canSeeCompensation = false
    doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'constancia_con_sueldo' })], error: null })
    expect(await a.aprobarTramite(T1, '')).toEqual({
      ok: false, error: 'Esta constancia lleva el sueldo: la aprueba alguien de RRHH con acceso a compensación.',
    })
    expect(doble.rpcs).toEqual([])
    expect(doble.de('rrhh_contratos')).toEqual([])
    expect(doble.de('rrhh_tramite_plantillas')).toEqual([])
  })

  describe('una constancia', () => {
    const CUERPO = 'Hacemos constar que {{nombre}} trabaja en {{empresa}}. Constancia {{numero}} del {{fecha_emision}}.'
    const cargarConstancia = (cuerpo = CUERPO) => {
      doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'constancia_sin_sueldo' })], error: null })
      doble.lecturas.set('rrhh_tramite_plantillas', {
        data: [{ id: 'pl1', modelo: 'constancia_sin_sueldo', nombre: 'v1', cuerpo, activa: true, creada_por_email: '', created_at: '' }], error: null,
      })
      doble.colas.set('employees', [
        { data: [{ id: fila().employee_id, first_name: 'Ana', last_name: 'Pérez', start_date: '2021-03-03', empresa_id: EMP, puesto_id: null, departamento_id: null, status: 'active', end_date: null }], error: null },
        { data: [{ first_name: 'Marta', last_name: 'Rivera', email: 'rrhh@mpl.hn' }], error: null },
      ])
      doble.lecturas.set('rrhh_empresas', { data: [{ id: EMP, nombre: 'MPL', razon_social: 'Mercadeo y Publicidad Latina, S.A.' }], error: null })
      doble.rpcRespuesta = { data: '2026-0001', error: null }
      almacen.listarSubidas = true
    }

    it('aprobarla la emite: número, PDF, documento y aprobación; al navegador solo vuelve ok', async () => {
      cargarConstancia()
      expect(await a.aprobarTramite(T1, 'Lista para retirar')).toEqual({ ok: true })
      expect(doble.rpcs).toEqual([{ nombre: 'rrhh_tramite_siguiente_numero', params: { p_empresa_id: EMP } }])
      expect(almacen.subidas).toHaveLength(1)
      expect(doble.de('rrhh_documentos', 'insert')).toHaveLength(1)
      const u = doble.de('rrhh_tramites', 'update')[0]!
      expect(u.payload).toMatchObject({
        estado: 'aprobada', numero: '2026-0001', documento_id: 'nuevo', resuelto_por_email: 'rrhh@mpl.hn', resolucion: 'Lista para retirar',
      })
      expect(doble.de('rrhh_documentos', 'insert')[0]!.payload).toMatchObject({ fecha_emision: '2026-10-15' })
      expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
    })

    it('si otra persona la resolvió antes (el update final no toca filas), no hay aviso', async () => {
      cargarConstancia()
      doble.escrituras.set('rrhh_tramites', { data: [], error: null })
      expect((await a.aprobarTramite(T1, '')).ok).toBe(false)
      await esperarAvisos()
      expect(m.notificar).not.toHaveBeenCalled()
      expect(m.revalidatePath).not.toHaveBeenCalled()
    })

    it('si le falta un dato lo dice, sin número ni escritura ni revalidar', async () => {
      cargarConstancia('{{nombre}} con identidad {{identidad}}')
      expect(await a.aprobarTramite(T1, '')).toEqual({ ok: false, error: 'No se puede emitir la constancia: faltan datos: identidad.' })
      expect(doble.rpcs).toEqual([])
      expect(doble.escriturasHechas()).toEqual([])
      expect(m.revalidatePath).not.toHaveBeenCalled()
    })

    it('la vista previa no gasta número, enmascara el número y no escribe', async () => {
      cargarConstancia()
      const r = await a.vistaPreviaConstancia(T1)
      expect(r).toMatchObject({ ok: true, plantilla: 'v1', faltantes: [], desconocidos: [] })
      if (r.ok) expect(r.cuerpo).toContain(NUMERO_AL_EMITIR)
      expect(doble.rpcs).toEqual([])
      expect(doble.escriturasHechas()).toEqual([])
    })

    it('la vista previa: solo RRHH que resuelve, ni la propia, ni un id inválido', async () => {
      cargarConstancia()
      m.role = 'jefatura'
      expect(await a.vistaPreviaConstancia(T1)).toEqual(SIN_PERMISO)
      m.role = 'analista_rrhh'
      expect(await a.vistaPreviaConstancia('x')).toEqual(NO_EXISTE)
      doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'constancia_sin_sueldo', employee_id: RRHH_ID })], error: null })
      expect(await a.vistaPreviaConstancia(T1)).toEqual({ ok: false, error: MENSAJE_PROPIO })
      m.canSeeCompensation = false
      doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'constancia_con_sueldo' })], error: null })
      expect(await a.vistaPreviaConstancia(T1)).toEqual({ ok: false, error: MENSAJE_SUELDO })
      expect(doble.de('rrhh_contratos')).toEqual([])
    })
  })
})

describe('rechazarTramite', () => {
  it('exige motivo y lo guarda', async () => {
    expect(await a.rechazarTramite(T1, '  ')).toEqual({ ok: false, error: 'Escribe el motivo del rechazo: la persona lo va a leer' })
    expect(await a.rechazarTramite(T1, undefined)).toEqual({ ok: false, error: 'Escribe el motivo del rechazo: la persona lo va a leer' })
    expect(doble.escriturasHechas()).toEqual([])
    expect(await a.rechazarTramite(T1, 'Falta el contrato firmado')).toEqual({ ok: true })
    expect(doble.escriturasHechas()).toHaveLength(1)
    const u = doble.de('rrhh_tramites', 'update')[0]!
    expect(u.payload).toMatchObject({ estado: 'rechazada', resuelto_por_email: 'rrhh@mpl.hn', resolucion: 'Falta el contrato firmado' })
    expect(u.filtros).toEqual(expect.arrayContaining(['eq:estado=pendiente', `eq:empresa_id=${EMP}`]))
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('en consolidado no se rechaza: rechaza antes de leer nada', async () => {
    // Rechazar también escribe: el update y, en un permiso especial, el borrado de los días.
    m.ambito = ambitoVarias([EMP, EMP_AISA])
    expect(await a.rechazarTramite(T1, 'Falta el contrato firmado')).toEqual({ ok: false, error: 'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar' })
    expect(doble.anotaciones).toEqual([])
  })

  it.each(['constancia_sin_sueldo', 'permiso_especial'] as const)('%s se puede rechazar', async tipo => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo })], error: null })
    expect(await a.rechazarTramite(T1, 'No procede')).toEqual({ ok: true })
  })

  describe('un permiso especial rechazado limpia sus días sobrantes', () => {
    it('después del rechazo, borra las ausencias del trámite (solo por su tramite_id)', async () => {
      doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'permiso_especial' })], error: null })
      expect(await a.rechazarTramite(T1, 'No procede')).toEqual({ ok: true })
      expect(doble.escriturasHechas().map(x => `${x.tabla}:${x.op}`)).toEqual(['rrhh_tramites:update', 'rrhh_ausencias:delete'])
      expect(doble.de('rrhh_ausencias', 'delete')[0]!.filtros).toEqual([`eq:tramite_id=${T1}`, `eq:empresa_id=${EMP}`])
    })

    it('rechazarlo avisa al solicitante, una vez y sin el motivo', async () => {
      doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'permiso_especial' })], error: null })
      expect(await a.rechazarTramite(T1, 'MOTIVO-X')).toEqual({ ok: true })
      await esperarAvisos()
      expect(m.notificar).toHaveBeenCalledTimes(1)
      expect(m.notificar.mock.calls[0][0]).toEqual(resuelto('permiso_especial', 'rechazada'))
      expect(JSON.stringify(m.notificar.mock.calls[0][0])).not.toContain('MOTIVO-X')
    })

    it('si el rechazo no se aplicó, no se borra nada', async () => {
      doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'permiso_especial' })], error: null })
      doble.escrituras.set('rrhh_tramites', { data: [], error: null })
      expect(await a.rechazarTramite(T1, 'No procede')).toEqual(CAMBIO)
      expect(doble.de('rrhh_ausencias')).toEqual([])
      await esperarAvisos()
      expect(m.notificar).not.toHaveBeenCalled()
    })

    it('si el borrado falla, el rechazo igual vale y la consola lleva solo el mensaje', async () => {
      const consola = vi.spyOn(console, 'error').mockImplementation(() => {})
      try {
        doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'permiso_especial' })], error: null })
        doble.escrituras.set('rrhh_ausencias', { data: null, error: { message: 'La ausencia de un trámite resuelto no se borra' } })
        expect(await a.rechazarTramite(T1, 'No procede')).toEqual({ ok: true })
        expect(m.revalidatePath).toHaveBeenCalled()
        expect(JSON.stringify(consola.mock.calls)).not.toContain(T1)
      } finally {
        consola.mockRestore()
      }
    })

    it('otro tipo de trámite rechazado no toca el calendario', async () => {
      doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'libre' })], error: null })
      expect(await a.rechazarTramite(T1, 'No procede')).toEqual({ ok: true })
      expect(doble.de('rrhh_ausencias')).toEqual([])
    })
  })

  it('una constancia con sueldo se puede rechazar sin acceso a compensación', async () => {
    m.canSeeCompensation = false
    doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'constancia_con_sueldo' })], error: null })
    expect(await a.rechazarTramite(T1, 'Pídela sin sueldo')).toEqual({ ok: true })
  })

  it('uno de otra empresa, uno ya cancelado o cero filas tocadas', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ empresa_id: EMP_AISA })], error: null })
    expect(await a.rechazarTramite(T1, 'no')).toEqual(NO_EXISTE)
    doble.lecturas.set('rrhh_tramites', { data: [fila({ estado: 'cancelada' })], error: null })
    expect(await a.rechazarTramite(T1, 'no')).toEqual({ ok: false, error: 'Este trámite ya está cancelado: no cambia de estado.' })
    expect(doble.escriturasHechas()).toEqual([])
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    doble.escrituras.set('rrhh_tramites', { data: [], error: null })
    expect(await a.rechazarTramite(T1, 'no')).toEqual(CAMBIO)
  })
})

describe('el archivo de acciones', () => {
  const fuente = readFileSync('lib/rrhh/tramites/admin-actions.ts', 'utf8')

  it("es 'use server' y solo exporta funciones async", () => {
    expect(fuente.trimStart().startsWith("'use server'")).toBe(true)
    for (const l of fuente.split(/\r?\n/).filter(x => x.startsWith('export '))) {
      expect(l).toMatch(/^export (async function|type|interface) /)
    }
  })

  it('cada acción empieza por exigirResolutor', () => {
    const bloques = fuente.split(/\r?\nexport async function /).slice(1)
    expect(bloques.length).toBeGreaterThanOrEqual(2)
    for (const b of bloques) {
      const nombre = b.slice(0, b.indexOf('('))
      expect(b.indexOf('await '), nombre).toBe(b.indexOf('await exigirResolutor()'))
    }
  })

  it('la consola solo recibe mensajes', () => {
    for (const l of fuente.split(/\r?\n/).filter(x => x.includes('console.'))) {
      expect(l).toMatch(/console\.error\('[^']*'(, [a-zA-Z.?]+\.message)?\)/)
    }
  })
})
