import { describe, it, expect } from 'vitest'
import {
  correoDeNotificacion,
  destinatariosDe,
  hrefDe,
  claseDe,
  type AvisoNotificacion,
  type CandidatoRrhh,
} from './notificaciones'
import { buildPerms, type RrhhRole } from './permissions'
import { TIPO_TRAMITE_META } from './tramites/tipos'
import { ANA, BETO, EMP, EMP_AISA, RRHH_ID } from './tramites/fixtures'

const JEFA = '88888888-8888-4888-8888-888888888888'
const OTRA_JEFA = '99999999-9999-4999-8999-999999999999'

/** Ana reporta a JEFA; Beto reporta a OTRA_JEFA. */
const ARISTAS = [
  { id: ANA, jefe_id: JEFA },
  { id: BETO, jefe_id: OTRA_JEFA },
  { id: JEFA, jefe_id: null },
  { id: OTRA_JEFA, jefe_id: null },
]

function cand(extra: Partial<CandidatoRrhh> & { role: RrhhRole; email: string }): CandidatoRrhh {
  const perms = buildPerms(extra.role)
  return {
    perms: { canApprove: perms.canApprove, canEdit: perms.canEdit },
    employeeId: null,
    empresas: [EMP],
    activo: true,
    ...extra,
  }
}

const ADMIN = cand({ role: 'admin_rrhh', email: 'admin@mpl.hn', employeeId: RRHH_ID })
const ANALISTA = cand({ role: 'analista_rrhh', email: 'analista@mpl.hn' })
const AUDITOR = cand({ role: 'auditor', email: 'auditor@mpl.hn' })
const JEFATURA = cand({ role: 'jefatura', email: 'jefa@mpl.hn', employeeId: JEFA })
const OTRA = cand({ role: 'jefatura', email: 'otra@mpl.hn', employeeId: OTRA_JEFA })

function para(
  clase: 'solicitud' | 'incapacidad' | 'tramite',
  candidatos: CandidatoRrhh[],
  extra: { actorEmail?: string; sujetoEmployeeId?: string; empresaId?: string } = {},
) {
  return destinatariosDe({
    clase,
    empresaId: EMP,
    sujetoEmployeeId: ANA,
    actorEmail: 'ana@mpl.hn',
    candidatos,
    aristas: ARISTAS,
    ...extra,
  })
}

describe('destinatariosDe', () => {
  it('una solicitud de Ana le llega a su jefa y a admin_rrhh, no a analista ni a auditor', () => {
    expect(para('solicitud', [ADMIN, ANALISTA, AUDITOR, JEFATURA, OTRA])).toEqual([
      'admin@mpl.hn',
      'jefa@mpl.hn',
    ])
  })

  it('una incapacidad le llega a admin y analista, no a la jefatura', () => {
    expect(para('incapacidad', [ADMIN, ANALISTA, AUDITOR, JEFATURA])).toEqual([
      'admin@mpl.hn',
      'analista@mpl.hn',
    ])
  })

  it('un trámite, a admin y analista', () => {
    expect(para('tramite', [ADMIN, ANALISTA, AUDITOR, JEFATURA])).toEqual([
      'admin@mpl.hn',
      'analista@mpl.hn',
    ])
  })

  it('quien pide no se avisa a sí mismo aunque pueda resolver (Review Focus 3)', () => {
    expect(para('solicitud', [ADMIN, JEFATURA], { actorEmail: 'jefa@mpl.hn' })).toEqual(['admin@mpl.hn'])
    expect(
      para('solicitud', [ADMIN, JEFATURA], { actorEmail: 'ADMIN@mpl.hn ', sujetoEmployeeId: RRHH_ID }),
    ).toEqual([])
  })

  it('si nadie en alcance puede, va a admin_rrhh de esa empresa (Review Focus 3)', () => {
    // Solo hay una jefatura de otra rama y el analista no resuelve solicitudes.
    expect(para('solicitud', [OTRA, ANALISTA, ADMIN])).toEqual(['admin@mpl.hn'])
    expect(para('solicitud', [OTRA, ANALISTA, ADMIN], { actorEmail: 'admin@mpl.hn' })).toEqual([])
  })

  it('no cruza empresas', () => {
    const adminAisa = cand({ role: 'admin_rrhh', email: 'admin@mpl.hn', empresas: [EMP_AISA] })
    const adminTodas = cand({ role: 'admin_rrhh', email: 'todas@mpl.hn', empresas: 'todas' })
    expect(para('incapacidad', [adminAisa, adminTodas])).toEqual(['todas@mpl.hn'])
    expect(para('incapacidad', [adminAisa, adminTodas], { empresaId: EMP_AISA })).toEqual([
      'admin@mpl.hn',
      'todas@mpl.hn',
    ])
  })

  it('inactivos fuera', () => {
    const inactivo = cand({ role: 'admin_rrhh', email: 'viejo@mpl.hn', activo: false })
    expect(para('incapacidad', [inactivo, ANALISTA])).toEqual(['analista@mpl.hn'])
    // Y tampoco entra por el respaldo de admin.
    expect(para('solicitud', [inactivo])).toEqual([])
  })

  it('el mismo correo por dos caminos sale una vez (Review Focus 2)', () => {
    const a = cand({ role: 'admin_rrhh', email: 'ADMIN@mpl.hn' })
    const b = cand({ role: 'admin_rrhh', email: 'admin@mpl.hn ' })
    expect(para('incapacidad', [a, b])).toEqual(['admin@mpl.hn'])
  })

  it('un correo vacío no es destinatario ni anula el respaldo a admin', () => {
    const vacia = cand({ role: 'jefatura', email: ' ', employeeId: JEFA })
    expect(para('solicitud', [vacia, ADMIN])).toEqual(['admin@mpl.hn'])
    expect(para('solicitud', [vacia])).toEqual([])
  })

  it('una jefatura con canApprove en falso no recibe y cae al admin', () => {
    const sinAprobar = cand({
      role: 'jefatura',
      email: 'jefa@mpl.hn',
      employeeId: JEFA,
      perms: { canApprove: false, canEdit: false },
    })
    expect(para('solicitud', [sinAprobar, ADMIN])).toEqual(['admin@mpl.hn'])
  })

  it('una jefatura sin vínculo a empleado no alcanza a nadie', () => {
    const sinVinculo = cand({ role: 'jefatura', email: 'sin@mpl.hn', employeeId: null })
    expect(para('solicitud', [sinVinculo, ADMIN])).toEqual(['admin@mpl.hn'])
  })
})

describe('destinatariosDe en los permisos guiados', () => {
  const ADMIN2 = cand({ role: 'admin_rrhh', email: 'admin2@mpl.hn' })
  // Un analista al que la base le otorgó canApprove: sigue sin ser jefe ni administración de RRHH.
  const ANALISTA_APRUEBA = cand({
    role: 'analista_rrhh', email: 'analista@mpl.hn', perms: { canApprove: true, canEdit: true },
  })

  function paraTipo(
    tipo: 'solicitud_paso_rrhh' | 'salida_registrada',
    candidatos: CandidatoRrhh[],
    extra: { actorEmail?: string; solicitanteEmail?: string; sujetoEmployeeId?: string; empresaId?: string } = {},
  ) {
    return destinatariosDe({
      clase: claseDe(tipo),
      tipo,
      empresaId: EMP,
      sujetoEmployeeId: ANA,
      actorEmail: 'ana@mpl.hn',
      candidatos,
      aristas: ARISTAS,
      ...extra,
    })
  }

  it('el aviso de paso a RRHH solo llega a admin_rrhh', () => {
    const todos = [ADMIN, ADMIN2, ANALISTA_APRUEBA, AUDITOR, JEFATURA, OTRA]
    // La jefa de Ana resolvió la etapa del jefe: ni ella ni otra jefatura reciben el paso a RRHH.
    expect(paraTipo('solicitud_paso_rrhh', todos, { actorEmail: 'jefa@mpl.hn', solicitanteEmail: 'ana@mpl.hn' }))
      .toEqual(['admin2@mpl.hn', 'admin@mpl.hn'])
    // Tampoco una jefatura que no actuó y alcanza a Ana.
    expect(paraTipo('solicitud_paso_rrhh', [JEFATURA, ADMIN], { actorEmail: 'otra@mpl.hn' })).toEqual(['admin@mpl.hn'])
    // Sin admin_rrhh en la empresa no cae a nadie más.
    const adminAisa = cand({ role: 'admin_rrhh', email: 'aisa@mpl.hn', empresas: [EMP_AISA] })
    expect(paraTipo('solicitud_paso_rrhh', [JEFATURA, ANALISTA_APRUEBA, adminAisa])).toEqual([])
  })

  it('el paso a RRHH nunca le llega al propio solicitante ni a quien resolvió la etapa del jefe', () => {
    // Un admin_rrhh que pidió vacaciones: el aviso va al otro admin.
    expect(paraTipo('solicitud_paso_rrhh', [ADMIN, ADMIN2], {
      actorEmail: 'jefa@mpl.hn', solicitanteEmail: ' ADMIN@mpl.hn', sujetoEmployeeId: RRHH_ID,
    })).toEqual(['admin2@mpl.hn'])
    // admin2 resolvió la etapa del jefe (sin jefe vigente): no se avisa a sí mismo.
    expect(paraTipo('solicitud_paso_rrhh', [ADMIN, ADMIN2], { actorEmail: 'Admin2@mpl.hn' })).toEqual(['admin@mpl.hn'])
  })

  it('la salida registrada llega al jefe y a RRHH y nunca lleva el destino', () => {
    // El admin de respaldo recibe aunque haya jefe en la cadena, y aunque su canApprove esté apagado.
    const adminSinAprobar = cand({
      role: 'admin_rrhh', email: 'admin@mpl.hn', employeeId: RRHH_ID, perms: { canApprove: false, canEdit: true },
    })
    expect(paraTipo('salida_registrada', [adminSinAprobar, ANALISTA_APRUEBA, AUDITOR, JEFATURA, OTRA], {
      solicitanteEmail: 'ana@mpl.hn',
    })).toEqual(['admin@mpl.hn', 'jefa@mpl.hn'])
    // La jefa recibe aunque no pueda aprobar: es su jefa, y la salida no espera aprobación.
    const jefaSinAprobar = cand({
      role: 'jefatura', email: 'jefa@mpl.hn', employeeId: JEFA, perms: { canApprove: false, canEdit: false },
    })
    expect(paraTipo('salida_registrada', [jefaSinAprobar, ADMIN])).toEqual(['admin@mpl.hn', 'jefa@mpl.hn'])

    // El aviso no tiene dónde llevar el destino: solo el día.
    // @ts-expect-error una salida registrada no lleva destino
    const conDestino: AvisoNotificacion = { tipo: 'salida_registrada', dia: '2026-10-22', destino: 'Banco' }
    expect(conDestino.tipo).toBe('salida_registrada')
    const c = correoDeNotificacion({ tipo: 'salida_registrada', dia: '2026-10-22' }, 'Ana Pérez', null)
    expect(c.texto).toBe('Ana Pérez registró una salida por trabajo el 2026-10-22.\n\nEntrá al portal, en Recursos Humanos.')
  })

  it('la salida registrada sin jefe en la cadena llega solo a admin_rrhh', () => {
    // La única jefatura es de otra rama.
    expect(paraTipo('salida_registrada', [OTRA, ANALISTA_APRUEBA, AUDITOR, ADMIN])).toEqual(['admin@mpl.hn'])
    // Y sin admin_rrhh de la empresa, nadie.
    const adminAisa = cand({ role: 'admin_rrhh', email: 'aisa@mpl.hn', empresas: [EMP_AISA] })
    expect(paraTipo('salida_registrada', [OTRA, adminAisa])).toEqual([])
  })

  it('la salida registrada nunca vuelve a quien la registró', () => {
    // La jefa registra su propia salida: el aviso va a RRHH, no a ella.
    expect(paraTipo('salida_registrada', [JEFATURA, ADMIN], {
      actorEmail: 'JEFA@mpl.hn', solicitanteEmail: 'jefa@mpl.hn', sujetoEmployeeId: JEFA,
    })).toEqual(['admin@mpl.hn'])
    // Un admin_rrhh registra la suya: el aviso va al otro admin.
    expect(paraTipo('salida_registrada', [ADMIN, ADMIN2], {
      actorEmail: 'admin@mpl.hn', sujetoEmployeeId: RRHH_ID,
    })).toEqual(['admin2@mpl.hn'])
  })

  it('la salida registrada no cruza empresas ni avisa a inactivos', () => {
    const jefaAisa = cand({ role: 'jefatura', email: 'jefa@mpl.hn', employeeId: JEFA, empresas: [EMP_AISA] })
    const adminInactivo = cand({ role: 'admin_rrhh', email: 'viejo@mpl.hn', activo: false })
    expect(paraTipo('salida_registrada', [jefaAisa, adminInactivo, ADMIN2])).toEqual(['admin2@mpl.hn'])
  })
})

describe('claseDe y hrefDe', () => {
  it('cada tipo apunta a su pantalla', () => {
    expect(hrefDe('solicitud_nueva')).toBe('/portales/rrhh/vacaciones')
    expect(hrefDe('solicitud_resuelta')).toBe('/portales/rrhh/mis-vacaciones')
    expect(hrefDe('incapacidad_nueva')).toBe('/portales/rrhh/incapacidades')
    expect(hrefDe('incapacidad_resuelta')).toBe('/portales/rrhh/incapacidades')
    expect(hrefDe('tramite_nuevo')).toBe('/portales/rrhh/tramites')
    expect(hrefDe('tramite_resuelto')).toBe('/portales/rrhh/mis-tramites')
    expect(hrefDe('solicitud_paso_rrhh')).toBe('/portales/rrhh/vacaciones')
    expect(hrefDe('salida_registrada')).toBe('/portales/rrhh/vacaciones')
    expect(hrefDe('caso_novedad')).toBe('/portales/rrhh/casos')
  })

  it('cada tipo tiene su clase', () => {
    expect(claseDe('solicitud_resuelta')).toBe('solicitud')
    expect(claseDe('incapacidad_nueva')).toBe('incapacidad')
    expect(claseDe('tramite_resuelto')).toBe('tramite')
    expect(claseDe('solicitud_paso_rrhh')).toBe('solicitud')
    // No empieza con «solicitud», pero es una solicitud: la resuelve quien resuelve solicitudes.
    expect(claseDe('salida_registrada')).toBe('solicitud')
  })
})

describe('correoDeNotificacion', () => {
  it('el correo de incapacidad dice solo eso, el nombre y el enlace', () => {
    const c = correoDeNotificacion({ tipo: 'incapacidad_nueva' }, 'Ana Pérez', 'https://portal')
    expect(c.asunto).toBe('Nueva incapacidad pendiente')
    expect(c.texto).toContain('Nueva incapacidad pendiente de Ana Pérez.')
    expect(c.texto).toContain('https://portal/portales/rrhh/incapacidades')
    expect(c.texto).not.toMatch(/enfermedad|maternidad/)
    expect(c.texto).not.toMatch(/\d{4}-\d{2}-\d{2}/)
  })

  it('la resolución de una incapacidad no dice más que el resultado', () => {
    const c = correoDeNotificacion({ tipo: 'incapacidad_resuelta', resultado: 'confirmada' }, 'Ana', 'https://p')
    expect(c.asunto).toBe('Tu incapacidad fue confirmada')
    expect(c.texto).toContain('Recursos Humanos revisó tu incapacidad: fue confirmada.')
  })

  it('la incapacidad anulada dice anulada', () => {
    const c = correoDeNotificacion({ tipo: 'incapacidad_resuelta', resultado: 'anulada' }, 'Ana', 'https://p')
    expect(c.asunto).toBe('Tu incapacidad fue anulada')
    expect(c.texto).toContain('fue anulada.')
  })

  it('el nombre se sanea: sin saltos de línea en el asunto', () => {
    const c = correoDeNotificacion({ tipo: 'incapacidad_nueva' }, ' Ana\r\nBcc: x\t Pérez ', 'https://p')
    expect(c.texto).toContain('Nueva incapacidad pendiente de Ana Bcc: x Pérez.')
    expect(c.asunto).not.toMatch(/[\r\n]/)
    const n = correoDeNotificacion(
      { tipo: 'solicitud_nueva', tipoAusencia: 'vacaciones', desde: '2026-11-02', hasta: '2026-11-06' },
      'Ana\r\nPérez',
      'https://p',
    )
    expect(n.asunto).toBe('Nueva solicitud pendiente: Vacaciones de Ana Pérez')
  })

  it('una barra final en la URL del portal no duplica la barra', () => {
    const c = correoDeNotificacion({ tipo: 'incapacidad_nueva' }, 'Ana', 'https://portal//')
    expect(c.texto).toContain('https://portal/portales/rrhh/incapacidades')
    expect(c.texto).not.toContain('//portales')
  })

  it('el href del html se escapa', () => {
    const c = correoDeNotificacion({ tipo: 'incapacidad_nueva' }, 'Ana', 'https://p"x')
    expect(c.html).toContain('https://p&quot;x/portales/rrhh/incapacidades')
    expect(c.html).not.toContain('p"x')
  })

  it('el de solicitud lleva tipo y fechas', () => {
    const nueva = correoDeNotificacion(
      { tipo: 'solicitud_nueva', tipoAusencia: 'vacaciones', desde: '2026-11-02', hasta: '2026-11-06' },
      'Ana Pérez',
      'https://portal',
    )
    expect(nueva.asunto).toBe('Nueva solicitud pendiente: Vacaciones de Ana Pérez')
    expect(nueva.texto).toContain('Ana Pérez pidió Vacaciones del 2026-11-02 al 2026-11-06.')
    expect(nueva.texto).toContain('del 2026-11-02 al 2026-11-06.')
    expect(nueva.texto).toContain('https://portal/portales/rrhh/vacaciones')

    const resuelta = correoDeNotificacion(
      {
        tipo: 'solicitud_resuelta',
        tipoAusencia: 'vacaciones',
        desde: '2026-11-02',
        hasta: '2026-11-06',
        resultado: 'rechazada',
      },
      'Ana Pérez',
      'https://portal',
    )
    expect(resuelta.asunto).toBe('Tu solicitud de Vacaciones fue rechazada')
    expect(resuelta.texto).toContain('del 2026-11-02 al 2026-11-06 fue rechazada.')
    expect(resuelta.texto).toContain('https://portal/portales/rrhh/mis-vacaciones')
  })

  it('el del paso a RRHH dice quién, qué tipo y qué fechas, nada más', () => {
    const c = correoDeNotificacion(
      { tipo: 'solicitud_paso_rrhh', tipoAusencia: 'home_office', desde: '2026-11-02', hasta: '2026-11-03' },
      'Ana Pérez',
      'https://portal',
    )
    expect(c.asunto).toBe('Pendiente de RRHH: Home office de Ana Pérez')
    expect(c.texto).toBe(
      'La solicitud de Home office de Ana Pérez del 2026-11-02 al 2026-11-03 tiene un paso pendiente de RRHH.\n\n' +
      'Abrirlo en el portal: https://portal/portales/rrhh/vacaciones',
    )
    // Una diligencia ya aprobada también lo usa (RRHH confirma el sueldo): el texto no dice que
    // falte aprobarla.
    const d = correoDeNotificacion(
      { tipo: 'solicitud_paso_rrhh', tipoAusencia: 'diligencia_personal', desde: '2026-10-21', hasta: '2026-10-21' },
      'Ana Pérez',
      null,
    )
    expect(`${d.asunto} ${d.texto}`).not.toMatch(/aprob/i)
  })

  it('el de una salida registrada dice quién y qué día, nada más', () => {
    const c = correoDeNotificacion({ tipo: 'salida_registrada', dia: '2026-10-22' }, 'Ana Pérez', 'https://portal')
    expect(c.asunto).toBe('Salida por trabajo registrada: Ana Pérez')
    expect(c.texto).toBe(
      'Ana Pérez registró una salida por trabajo el 2026-10-22.\n\n' +
      'Abrirlo en el portal: https://portal/portales/rrhh/vacaciones',
    )
  })

  it('el de trámite lleva tipo, fecha y el rango del permiso', () => {
    const conRango = correoDeNotificacion(
      {
        tipo: 'tramite_nuevo',
        tipoTramite: 'permiso_especial',
        pedidoEl: '2026-10-16',
        rango: { desde: '2026-10-20', hasta: '2026-10-21' },
      },
      'Ana Pérez',
      'https://portal',
    )
    expect(conRango.asunto).toBe(`Nuevo trámite pendiente: ${TIPO_TRAMITE_META.permiso_especial.label} de Ana Pérez`)
    expect(conRango.texto).toContain(`Ana Pérez pidió ${TIPO_TRAMITE_META.permiso_especial.label} el 2026-10-16`)
    expect(conRango.texto).toContain(' el 2026-10-16 (del 2026-10-20 al 2026-10-21).')
    expect(conRango.texto).toContain('https://portal/portales/rrhh/tramites')

    const sinRango = correoDeNotificacion(
      { tipo: 'tramite_nuevo', tipoTramite: 'constancia_sin_sueldo', pedidoEl: '2026-10-16', rango: null },
      'Ana Pérez',
      'https://portal',
    )
    expect(sinRango.texto).toContain(' el 2026-10-16.')
    expect(sinRango.texto).not.toContain('(del')

    const aprobado = correoDeNotificacion(
      { tipo: 'tramite_resuelto', tipoTramite: 'constancia_sin_sueldo', resultado: 'aprobada' },
      'Ana',
      'https://portal',
    )
    expect(aprobado.asunto).toBe('Tu trámite «Constancia de trabajo» fue aprobado')
    expect(aprobado.texto).toContain('https://portal/portales/rrhh/mis-tramites')
    const rechazado = correoDeNotificacion(
      { tipo: 'tramite_resuelto', tipoTramite: 'constancia_sin_sueldo', resultado: 'rechazada' },
      'Ana',
      null,
    )
    expect(rechazado.asunto).toBe('Tu trámite «Constancia de trabajo» fue rechazado')
  })

  it('escapa el nombre en el html', () => {
    const c = correoDeNotificacion({ tipo: 'incapacidad_nueva' }, '<b>x</b>', 'https://portal')
    expect(c.html).toContain('&lt;b&gt;')
    expect(c.html).not.toContain('<b>x</b>')
  })

  it('sin URL del portal, sin enlace roto', () => {
    const c = correoDeNotificacion({ tipo: 'incapacidad_nueva' }, 'Ana', null)
    expect(c.texto).toContain('Entrá al portal, en Recursos Humanos.')
    expect(c.texto).not.toContain('null')
    expect(c.html).not.toContain('href')
  })
})
