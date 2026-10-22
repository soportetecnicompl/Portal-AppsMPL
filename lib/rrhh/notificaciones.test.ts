import { describe, it, expect } from 'vitest'
import {
  correoDeNotificacion,
  destinatariosDe,
  hrefDe,
  claseDe,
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
