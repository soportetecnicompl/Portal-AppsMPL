import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ambitoUna } from '@/lib/empresas/ambito'
import { doble } from './pulse/doble-supabase'
import { ANA, BETO, EMP, EMP_AISA } from './tramites/fixtures'

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})

const m = vi.hoisted(() => ({
  enviar: vi.fn(),
  config: vi.fn(),
  aristas: vi.fn(),
  ids: vi.fn(),
}))
vi.mock('@/lib/correo', () => ({ enviarCorreo: m.enviar, validarConfigCorreo: m.config }))
vi.mock('./guard', () => ({
  getAristasMando: (...a: unknown[]) => m.aristas(...a),
  getEmployeeIdsPorEmails: (...a: unknown[]) => m.ids(...a),
}))

const {
  getCandidatosRrhh, notificar, listarNotificacionesDe, marcarLeidaDe, marcarTodasLeidasDe,
  purgarNotificacionesLeidas,
} = await import('./notificaciones-server')

const AMBITO = ambitoUna(EMP)
const carga = (tabla: string, data: unknown[]) => doble.lecturas.set(tabla, { data, error: null })

/** Fila de `portal_roles` con todo apagado salvo lo que se pida. */
const rolDb = (key: string, extra: Record<string, boolean | null> = {}) => ({
  portal_id: 'rrhh', key, can_create: false, can_edit: false, can_delete: false, can_ticket: false,
  can_approve: null, can_payroll: null, can_see_compensation: null, ...extra,
})
const usuario = (id: string, email: string, extra: Record<string, unknown> = {}) =>
  ({ id, email, active: true, is_super_admin: false, ...extra })

/** Dos analistas de MPL que resuelven incapacidades; la sujeto es Ana, de MPL. */
function cargarEscenarioNuevo() {
  carga('employees', [{ id: ANA, first_name: 'Ana', last_name: 'Pérez', empresa_id: EMP }])
  carga('user_portal_access', [
    { user_id: 'u1', role: 'analista_rrhh', portal_id: 'rrhh' },
    { user_id: 'u2', role: 'analista_rrhh', portal_id: 'rrhh' },
  ])
  carga('portal_users', [usuario('u1', 'Uno@mpl.hn'), usuario('u2', 'dos@mpl.hn')])
  carga('portal_roles', [])
  carga('user_empresa_access', [
    { user_id: 'u1', empresa_id: EMP },
    { user_id: 'u2', empresa_id: EMP },
  ])
}

const eventoNuevo = {
  aviso: { tipo: 'incapacidad_nueva' as const },
  referenciaId: '88888888-8888-4888-8888-888888888888',
  sujetoEmployeeId: ANA,
  actorEmail: 'ana@mpl.hn',
  ambito: AMBITO,
}

const eventoResuelto = (solicitanteEmail?: string, actorEmail = 'jefa@mpl.hn') => ({
  aviso: {
    tipo: 'solicitud_resuelta' as const, tipoAusencia: 'vacaciones', desde: '2026-11-02',
    hasta: '2026-11-06', resultado: 'aprobada' as const,
  },
  referenciaId: '99999999-9999-4999-8999-999999999999',
  sujetoEmployeeId: ANA,
  actorEmail,
  ambito: AMBITO,
  ...(solicitanteEmail !== undefined ? { solicitanteEmail } : {}),
})

const inserts = () => doble.de('rrhh_notificaciones', 'insert')
const updates = () => doble.de('rrhh_notificaciones', 'update')

let consola: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  doble.reiniciar()
  m.enviar.mockReset().mockResolvedValue({ success: true })
  m.config.mockReset().mockReturnValue({ apiKey: 'k', remitente: 'rrhh@mpl.hn' })
  m.aristas.mockReset().mockResolvedValue([])
  m.ids.mockReset().mockResolvedValue(new Map())
  consola = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => consola.mockRestore())

describe('notificar', () => {
  it('crea una fila por destinatario y manda un correo a cada uno', async () => {
    cargarEscenarioNuevo()
    const r = await notificar(eventoNuevo)
    expect(r).toEqual({ filas: 2, enviados: 2, fallidos: 0, deshabilitado: false, errores: [] })
    expect(inserts().map(a => (a.payload as { destinatario_email: string }).destinatario_email))
      .toEqual(['dos@mpl.hn', 'uno@mpl.hn'])
    expect(m.enviar.mock.calls.map(c => c[0].to)).toEqual(['dos@mpl.hn', 'uno@mpl.hn'])
    expect(updates().map(a => (a.payload as { correo_estado: string }).correo_estado))
      .toEqual(['enviado', 'enviado'])
    expect(m.enviar.mock.calls[0]![0].subject).toBe('Nueva incapacidad pendiente')
  })

  it('si Resend falla, la fila queda y la función no lanza', async () => {
    cargarEscenarioNuevo()
    m.enviar.mockRejectedValueOnce(new Error('red caída')).mockResolvedValueOnce({ error: 'Resend rechazó' })
    const r = await notificar(eventoNuevo)
    expect(r.filas).toBe(2)
    expect(r.fallidos).toBe(2)
    expect(r.enviados).toBe(0)
    expect(inserts()).toHaveLength(2)
    const estados = updates().map(a => a.payload as { correo_estado: string; correo_error: string })
    expect(estados.map(e => e.correo_estado)).toEqual(['fallido', 'fallido'])
    expect(estados[1]!.correo_error).toBe('Resend rechazó')
    expect(consola).toHaveBeenCalled()
  })

  it('el error del correo se recorta a 500 caracteres', async () => {
    cargarEscenarioNuevo()
    m.enviar.mockResolvedValue({ error: 'x'.repeat(900) })
    await notificar(eventoNuevo)
    const e = updates()[0]!.payload as { correo_error: string }
    expect(e.correo_error).toHaveLength(500)
  })

  it('sin RESEND_API_KEY no se llama a Resend y la fila dice deshabilitado', async () => {
    cargarEscenarioNuevo()
    m.config.mockReturnValue({ error: 'Falta configurar RESEND_API_KEY en el entorno' })
    const r = await notificar(eventoNuevo)
    expect(m.enviar).not.toHaveBeenCalled()
    expect(r).toMatchObject({ filas: 2, enviados: 0, fallidos: 0, deshabilitado: true })
    expect(updates().map(a => a.payload)).toEqual([
      { correo_estado: 'deshabilitado', correo_error: 'Falta configurar RESEND_API_KEY en el entorno' },
      { correo_estado: 'deshabilitado', correo_error: 'Falta configurar RESEND_API_KEY en el entorno' },
    ])
  })

  it('sin correo configurado avisa UNA vez por llamada, con el motivo', async () => {
    cargarEscenarioNuevo()
    m.config.mockReturnValue({ error: 'Falta configurar RESEND_API_KEY en el entorno' })
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await notificar(eventoNuevo)
    expect(inserts()).toHaveLength(2)
    expect(aviso).toHaveBeenCalledTimes(1)
    expect(aviso).toHaveBeenCalledWith('[notificaciones] correo deshabilitado: Falta configurar RESEND_API_KEY en el entorno')
    aviso.mockRestore()
  })

  it('con el correo configurado no avisa nada', async () => {
    cargarEscenarioNuevo()
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await notificar(eventoNuevo)
    expect(aviso).not.toHaveBeenCalled()
    aviso.mockRestore()
  })

  it('si la fila ya existía (duplicado, 23505), no reenvía el correo y NO registra nada', async () => {
    cargarEscenarioNuevo()
    doble.escrituras.set('rrhh_notificaciones', {
      data: null, error: { message: 'duplicate key value violates unique constraint "rrhh_notificaciones_evento_key"' },
    })
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    const r = await notificar(eventoNuevo)
    expect(m.enviar).not.toHaveBeenCalled()
    expect(updates()).toHaveLength(0)
    expect(r.filas).toBe(0)
    // Un reintento del mismo evento es lo esperado, no un error.
    expect(r.errores).toEqual([])
    expect(consola).not.toHaveBeenCalled()
    // Antes esto imprimía un `console.info` con el correo del destinatario: un aviso de que todo
    // salió bien que dejaba una dirección en los logs de Vercel en cada reintento. Un reintento
    // esperado no se registra. Ver lib/rrhh/registro-avisos.ts.
    expect(info).not.toHaveBeenCalled()
    info.mockRestore()
  })

  it('otro fallo del alta sigue siendo error', async () => {
    cargarEscenarioNuevo()
    doble.escrituras.set('rrhh_notificaciones', { data: null, error: { message: 'relation does not exist' } })
    const r = await notificar(eventoNuevo)
    expect(r.errores).toHaveLength(2)
    expect(consola).toHaveBeenCalled()
  })

  it('una salida registrada se avisa a quien resuelve solicitudes, no a quien la registró', async () => {
    carga('employees', [{ id: ANA, first_name: 'Ana', last_name: 'Pérez', empresa_id: EMP }])
    carga('user_portal_access', [{ user_id: 'u1', role: 'admin_rrhh', portal_id: 'rrhh' }])
    carga('portal_users', [usuario('u1', 'rrhh@mpl.hn')])
    carga('portal_roles', [])
    carga('user_empresa_access', [{ user_id: 'u1', empresa_id: EMP }])
    const r = await notificar({
      aviso: { tipo: 'salida_registrada', dia: '2026-10-22' },
      referenciaId: '77777777-7777-4777-8777-777777777777',
      sujetoEmployeeId: ANA,
      actorEmail: 'ana@mpl.hn',
      ambito: AMBITO,
    })
    expect(r.filas).toBe(1)
    expect(inserts().map(a => (a.payload as { destinatario_email: string; tipo: string })))
      .toMatchObject([{ destinatario_email: 'rrhh@mpl.hn', tipo: 'salida_registrada' }])
  })

  it('el paso a RRHH va a quien resuelve solicitudes, no al solicitante ni a quien lo aprobó', async () => {
    carga('employees', [{ id: ANA, first_name: 'Ana', last_name: 'Pérez', empresa_id: EMP }])
    carga('user_portal_access', [
      { user_id: 'u1', role: 'admin_rrhh', portal_id: 'rrhh' },
      { user_id: 'u2', role: 'admin_rrhh', portal_id: 'rrhh' },
    ])
    carga('portal_users', [usuario('u1', 'rrhh@mpl.hn'), usuario('u2', 'jefa@mpl.hn')])
    carga('portal_roles', [])
    carga('user_empresa_access', [{ user_id: 'u1', empresa_id: EMP }, { user_id: 'u2', empresa_id: EMP }])
    const r = await notificar({
      aviso: { tipo: 'solicitud_paso_rrhh', tipoAusencia: 'vacaciones', desde: '2026-11-02', hasta: '2026-11-06' },
      referenciaId: '77777777-7777-4777-8777-777777777777',
      sujetoEmployeeId: ANA,
      actorEmail: 'jefa@mpl.hn',
      ambito: AMBITO,
      solicitanteEmail: 'ana@mpl.hn',
    })
    expect(r.filas).toBe(1)
    expect(inserts().map(a => (a.payload as { destinatario_email: string; tipo: string })))
      .toMatchObject([{ destinatario_email: 'rrhh@mpl.hn', tipo: 'solicitud_paso_rrhh' }])
  })

  it('el paso a RRHH no le llega a la jefatura de la cadena ni al admin que lo pidió', async () => {
    const JEFA = '55555555-5555-4555-8555-555555555555'
    carga('employees', [{ id: ANA, first_name: 'Ana', last_name: 'Pérez', empresa_id: EMP }])
    carga('user_portal_access', [
      { user_id: 'u1', role: 'admin_rrhh', portal_id: 'rrhh' },
      { user_id: 'u2', role: 'admin_rrhh', portal_id: 'rrhh' },
      { user_id: 'u3', role: 'jefatura', portal_id: 'rrhh' },
    ])
    carga('portal_users', [usuario('u1', 'rrhh@mpl.hn'), usuario('u2', 'ana@mpl.hn'), usuario('u3', 'jefa@mpl.hn')])
    carga('portal_roles', [])
    carga('user_empresa_access', [
      { user_id: 'u1', empresa_id: EMP }, { user_id: 'u2', empresa_id: EMP }, { user_id: 'u3', empresa_id: EMP },
    ])
    // La jefa (con canApprove) alcanza a Ana: con la regla de siempre recibiría el aviso.
    m.ids.mockResolvedValue(new Map([['jefa@mpl.hn', JEFA]]))
    m.aristas.mockResolvedValue([{ id: ANA, jefe_id: JEFA }, { id: JEFA, jefe_id: null }])
    const r = await notificar({
      aviso: { tipo: 'solicitud_paso_rrhh', tipoAusencia: 'vacaciones', desde: '2026-11-02', hasta: '2026-11-06' },
      referenciaId: '77777777-7777-4777-8777-777777777777',
      sujetoEmployeeId: ANA,
      actorEmail: 'otra@mpl.hn',
      ambito: AMBITO,
      solicitanteEmail: 'ana@mpl.hn',
    })
    expect(r.filas).toBe(1)
    expect(inserts().map(a => (a.payload as { destinatario_email: string }).destinatario_email)).toEqual(['rrhh@mpl.hn'])
  })

  it('una resolución le llega al solicitante, no a quien resolvió', async () => {
    carga('employees', [{ id: ANA, first_name: 'Ana', last_name: 'Pérez', empresa_id: EMP }])
    const r = await notificar(eventoResuelto(' Ana@MPL.hn '))
    expect(r.filas).toBe(1)
    expect(inserts().map(a => (a.payload as { destinatario_email: string }).destinatario_email))
      .toEqual(['ana@mpl.hn'])
    expect(m.enviar.mock.calls.map(c => c[0].to)).toEqual(['ana@mpl.hn'])
    // Los candidatos no se leen para una resolución.
    expect(doble.de('user_portal_access')).toHaveLength(0)
  })

  it('si el solicitante es quien resolvió, no hay aviso', async () => {
    carga('employees', [{ id: ANA, first_name: 'Ana', last_name: 'Pérez', empresa_id: EMP }])
    const r = await notificar(eventoResuelto('ana@mpl.hn', 'ANA@mpl.hn'))
    expect(r.filas).toBe(0)
    expect(inserts()).toHaveLength(0)
    expect(m.enviar).not.toHaveBeenCalled()
  })

  it('una resolución sin solicitante no avisa a nadie y lo registra', async () => {
    carga('employees', [{ id: ANA, first_name: 'Ana', last_name: 'Pérez', empresa_id: EMP }])
    const r = await notificar(eventoResuelto())
    expect(r.filas).toBe(0)
    expect(r.errores).toHaveLength(1)
    expect(consola).toHaveBeenCalled()
  })

  it('el insert y el correo nunca llevan texto libre', async () => {
    cargarEscenarioNuevo()
    // Las solicitudes las aprueba admin_rrhh (los analistas no tienen canApprove).
    carga('user_portal_access', [{ user_id: 'u1', role: 'admin_rrhh', portal_id: 'rrhh' }])
    await notificar({
      ...eventoNuevo,
      aviso: { tipo: 'solicitud_nueva', tipoAusencia: 'vacaciones', desde: '2026-11-02', hasta: '2026-11-06' },
    })
    expect(inserts().length).toBeGreaterThan(0)
    for (const a of inserts()) {
      expect(Object.keys(a.payload as object).sort()).toEqual(
        ['correo_estado', 'destinatario_email', 'empresa_id', 'href', 'referencia_id', 'tipo', 'titulo'],
      )
      expect(a.payload).toMatchObject({
        tipo: 'solicitud_nueva', referencia_id: eventoNuevo.referenciaId, href: '/portales/rrhh/vacaciones',
        correo_estado: 'pendiente', empresa_id: EMP,
      })
    }
    for (const a of updates()) {
      expect(Object.keys(a.payload as object).sort()).toEqual(['correo_error', 'correo_estado'])
    }
    // Solo se pidieron columnas de nombre y empresa del sujeto.
    expect(doble.de('employees', 'select')[0]!.columnas).toBe('id,first_name,last_name,empresa_id')
  })

  it('la empresa del evento manda sobre la del sujeto', async () => {
    cargarEscenarioNuevo()
    const r = await notificar({ ...eventoNuevo, ambito: ambitoUna(EMP_AISA), empresaId: EMP_AISA })
    // Los analistas son de MPL: no hay nadie de AISA, ni admin de respaldo.
    expect(r.filas).toBe(0)
    expect(inserts()).toHaveLength(0)
  })

  it('si la empresa queda fuera del ámbito del actor, no hay fila ni correo', async () => {
    cargarEscenarioNuevo()
    const r = await notificar({ ...eventoNuevo, ambito: ambitoUna(EMP_AISA) })
    expect(inserts()).toHaveLength(0)
    expect(m.enviar).not.toHaveBeenCalled()
    expect(r.errores.length).toBeGreaterThan(0)
  })

  it('nunca lanza aunque la base falle', async () => {
    doble.lecturas.set('employees', { data: null, error: { message: 'se cayó' } })
    const r = await notificar(eventoNuevo)
    expect(r.filas).toBe(0)
    expect(r.errores.length).toBeGreaterThan(0)

    doble.reiniciar()
    cargarEscenarioNuevo()
    m.ids.mockRejectedValue(new Error('vínculo caído'))
    m.aristas.mockRejectedValue(new Error('organigrama caído'))
    doble.lecturas.set('portal_roles', { data: null, error: { message: 'roles caídos' } })
    await expect(notificar(eventoNuevo)).resolves.toMatchObject({ filas: 0 })
  })
})

describe('getCandidatosRrhh', () => {
  it('getCandidatosRrhh: el super admin entra como admin_rrhh de todas las empresas', async () => {
    carga('user_portal_access', [{ user_id: 'u1', role: 'colaborador', portal_id: 'rrhh' }])
    carga('portal_users', [
      usuario('u1', 'Root@mpl.hn', { is_super_admin: true }),
      usuario('u9', 'nadie@mpl.hn'),
    ])
    carga('portal_roles', [])
    carga('user_empresa_access', [])
    const c = await getCandidatosRrhh()
    expect(c).toEqual([
      {
        email: 'root@mpl.hn', role: 'admin_rrhh', perms: { canApprove: true, canEdit: true },
        employeeId: null, empresas: 'todas', activo: true,
      },
    ])
    expect(doble.de('user_portal_access')[0]!.filtros).toContain('eq:portal_id=rrhh')
    expect(doble.de('portal_roles')[0]!.filtros).toContain('eq:portal_id=rrhh')
  })

  it('portal_roles manda sobre la tabla de código', async () => {
    carga('user_portal_access', [{ user_id: 'u1', role: 'jefatura', portal_id: 'rrhh' }])
    carga('portal_users', [usuario('u1', 'jefa@mpl.hn')])
    carga('portal_roles', [rolDb('jefatura', { can_approve: false })])
    carga('user_empresa_access', [{ user_id: 'u1', empresa_id: EMP }, { user_id: 'u2', empresa_id: EMP_AISA }])
    m.ids.mockResolvedValue(new Map([['jefa@mpl.hn', BETO]]))
    const [c] = await getCandidatosRrhh()
    expect(c!.perms.canApprove).toBe(false)
    expect(c!.role).toBe('jefatura')
    expect(c!.employeeId).toBe(BETO)
    expect(c!.empresas).toEqual([EMP])
    expect(m.ids).toHaveBeenCalledWith(['jefa@mpl.hn'])
  })

  it('solo resuelve el vínculo de los de alcance equipo, y respeta active', async () => {
    carga('user_portal_access', [
      { user_id: 'u1', role: 'admin_rrhh', portal_id: 'rrhh' },
      { user_id: 'u2', role: 'rol-raro', portal_id: 'rrhh' },
    ])
    carga('portal_users', [usuario('u1', 'a@mpl.hn', { active: false }), usuario('u2', 'b@mpl.hn')])
    carga('portal_roles', [])
    carga('user_empresa_access', [])
    const c = await getCandidatosRrhh()
    expect(m.ids).not.toHaveBeenCalled()
    expect(c.map(x => [x.email, x.role, x.activo])).toEqual([
      ['a@mpl.hn', 'admin_rrhh', false],
      ['b@mpl.hn', 'colaborador', true],
    ])
  })

  it('lanza si una lectura falla', async () => {
    doble.lecturas.set('user_portal_access', { data: null, error: { message: 'caído' } })
    await expect(getCandidatosRrhh()).rejects.toThrow(/caído/)
  })
})

describe('la campana', () => {
  const notif = (id: string, extra: Record<string, unknown> = {}) => ({
    id, empresa_id: EMP, destinatario_email: 'yo@mpl.hn', tipo: 'tramite_nuevo', titulo: 'Nuevo trámite',
    href: '/portales/rrhh/tramites', creada_el: '2026-10-17T15:00:00Z', leida_el: null, ...extra,
  })

  it('la lista no devuelve notificaciones ajenas ni de otra empresa', async () => {
    carga('rrhh_notificaciones', [
      notif('n1'),
      notif('n2', { destinatario_email: 'otro@mpl.hn' }),
      notif('n3', { empresa_id: EMP_AISA }),
      notif('n4', { leida_el: '2026-10-17T16:00:00Z' }),
    ])
    const l = await listarNotificacionesDe(AMBITO, ' Yo@MPL.hn', 20)
    expect(l).toEqual([
      { id: 'n1', tipo: 'tramite_nuevo', titulo: 'Nuevo trámite', href: '/portales/rrhh/tramites', creada: '2026-10-17T15:00:00Z', leida: false },
      { id: 'n4', tipo: 'tramite_nuevo', titulo: 'Nuevo trámite', href: '/portales/rrhh/tramites', creada: '2026-10-17T15:00:00Z', leida: true },
    ])
    const a = doble.de('rrhh_notificaciones', 'select')[0]!
    expect(a.columnas).toBe('id,empresa_id,destinatario_email,tipo,titulo,href,creada_el,leida_el')
    expect(a.filtros).toContain('eq:destinatario_email=yo@mpl.hn')
    expect(a.filtros).toContain(`eq:empresa_id=${EMP}`)
  })

  it('marcar leída exige ser el destinatario', async () => {
    const r = await marcarLeidaDe(AMBITO, 'YO@mpl.hn', 'n1')
    expect(r).toBeNull()
    const u = updates()[0]!
    expect(u.filtros).toContain('eq:destinatario_email=yo@mpl.hn')
    expect(u.filtros).toContain('eq:id=n1')
    expect(Object.keys(u.payload as object)).toEqual(['leida_el'])
  })

  it('marcar todas marca solo las no leídas propias', async () => {
    carga('rrhh_notificaciones', [
      notif('n1'),
      notif('n2', { leida_el: '2026-10-17T16:00:00Z' }),
      notif('n3', { destinatario_email: 'otro@mpl.hn' }),
      notif('n4'),
    ])
    const n = await marcarTodasLeidasDe(AMBITO, 'yo@mpl.hn')
    expect(n).toBe(2)
    expect(updates().map(u => u.filtros.find(f => f.startsWith('eq:id=')))).toEqual(['eq:id=n1', 'eq:id=n4'])
  })

  it('la purga conserva 90 días', async () => {
    doble.rpcRespuesta = { data: 7, error: null }
    expect(await purgarNotificacionesLeidas()).toEqual({ borradas: 7 })
    expect(doble.rpcs).toEqual([{ nombre: 'rrhh_notificaciones_purgar', params: { p_dias: 90 } }])
    doble.rpcRespuesta = { data: null, error: { message: 'no' } }
    expect(await purgarNotificacionesLeidas()).toEqual({ error: 'no' })
  })
})
