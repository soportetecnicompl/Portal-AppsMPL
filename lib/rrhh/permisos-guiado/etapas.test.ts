import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import type { EstadoSolicitud } from '../estados-solicitud'
import { ESTADO_SOLICITUD_META, TIPOS_AUSENCIA, TIPOS_SOLICITABLES } from '../estados-solicitud'
import type { RrhhRole } from '../permissions'
import {
  TIPOS_GUIADOS, estadoInicial, puedeCancelar, puedeConfirmarSueldo, puedeResolverEtapa, reglasDe, siguienteTrasJefe,
  sueldoEditable,
} from './etapas'

const COLAB = 'colab@mpl.hn'
const JEFA = { email: 'jefa@mpl.hn', role: 'jefatura' as const, canApprove: true }
const ADMIN = { email: 'admin@mpl.hn', role: 'admin_rrhh' as const, canApprove: true }
const OTRO_ADMIN = { email: 'otra.admin@mpl.hn', role: 'admin_rrhh' as const, canApprove: true }
const ANALISTA = { email: 'analista@mpl.hn', role: 'analista_rrhh' as const, canApprove: false }

type ArgsResolver = Parameters<typeof puedeResolverEtapa>[0]

const resolver = (over: Partial<ArgsResolver>) => puedeResolverEtapa({
  tipo: 'vacaciones', flujo: 2, estado: 'pendiente', actor: JEFA,
  solicitanteEmail: COLAB, jefeVigente: true, enCadenaDeMando: true, ...over,
})

const ESTADOS = Object.keys(ESTADO_SOLICITUD_META) as EstadoSolicitud[]
const ROLES: RrhhRole[] = ['admin_rrhh', 'analista_rrhh', 'jefatura', 'colaborador', 'auditor']

describe('reglas por tipo guiado', () => {
  it('los cuatro tipos guiados, en el orden de la pantalla', () => {
    expect([...TIPOS_GUIADOS]).toEqual(['vacaciones', 'home_office', 'diligencia_personal', 'salida_trabajo'])
  })

  it('la tabla completa de reglas (spec §2)', () => {
    expect(reglasDe('vacaciones')).toEqual({
      aprueba: 'jefe_y_rrhh', porHoras: false, usaSueldo: false, consumeSaldo: true, exigeAnticipacion: true,
    })
    expect(reglasDe('home_office')).toEqual({
      aprueba: 'jefe_y_rrhh', porHoras: false, usaSueldo: true, consumeSaldo: false, exigeAnticipacion: false,
    })
    expect(reglasDe('diligencia_personal')).toEqual({
      aprueba: 'solo_jefe', porHoras: true, usaSueldo: true, consumeSaldo: false, exigeAnticipacion: false,
    })
    expect(reglasDe('salida_trabajo')).toEqual({
      aprueba: 'ninguno', porHoras: true, usaSueldo: false, consumeSaldo: false, exigeAnticipacion: false,
    })
  })

  it('solicitables y guiados son, juntos, exactamente el CHECK de tipo de rrhh_solicitudes', () => {
    const sql = readFileSync('supabase/migrations/20261023000000_rrhh_permisos_guiado.sql', 'utf8')
    const check = /rrhh_solicitudes_tipo_check check \(\s*tipo in \(([^)]+)\)/.exec(sql)
    expect(check).not.toBeNull()
    const enSql = [...check![1]!.matchAll(/'([a-z_]+)'/g)].map(m => m[1])
    const enTs = [...new Set<string>([...TIPOS_SOLICITABLES, ...TIPOS_GUIADOS])]
    expect([...enSql].sort()).toEqual(enTs.sort())
    for (const t of TIPOS_GUIADOS) expect(TIPOS_AUSENCIA).toContain(t)
  })

  it('reglasDe devuelve una copia: mutarla no cambia la tabla', () => {
    const r = reglasDe('vacaciones')
    r.consumeSaldo = false
    expect(reglasDe('vacaciones').consumeSaldo).toBe(true)
  })
})

describe('etapas por tipo', () => {
  it('vacaciones: pasa por jefe y luego rrhh', () => {
    expect(estadoInicial('vacaciones')).toBe('pendiente')
    expect(siguienteTrasJefe('vacaciones')).toBe('pendiente_rrhh')
    expect(resolver({ estado: 'pendiente', actor: JEFA })).toEqual({ ok: true, etapa: 'jefe' })
    expect(resolver({ estado: 'pendiente_rrhh', actor: ADMIN })).toEqual({ ok: true, etapa: 'rrhh' })
    // La segunda etapa no la resuelve el jefe aunque tenga canApprove.
    const r = resolver({ estado: 'pendiente_rrhh', actor: JEFA })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('RRHH')
    // Home office sigue el mismo camino.
    expect(estadoInicial('home_office')).toBe('pendiente')
    expect(siguienteTrasJefe('home_office')).toBe('pendiente_rrhh')
    expect(resolver({ tipo: 'home_office', estado: 'pendiente_rrhh', actor: ADMIN }).ok).toBe(true)
  })

  it('diligencia_personal: la aprueba solo el jefe y RRHH no la resuelve pero sí confirma el sueldo', () => {
    expect(estadoInicial('diligencia_personal')).toBe('pendiente')
    expect(siguienteTrasJefe('diligencia_personal')).toBe('aprobada')
    expect(resolver({ tipo: 'diligencia_personal', actor: JEFA })).toEqual({ ok: true, etapa: 'jefe' })
    // No existe una etapa de RRHH: una diligencia en pendiente_rrhh no se resuelve, ni por admin_rrhh.
    const r = resolver({ tipo: 'diligencia_personal', estado: 'pendiente_rrhh', actor: ADMIN })
    expect(r.ok).toBe(false)
    // Una vez aprobada, RRHH confirma el sueldo (y el jefe ya no).
    expect(sueldoEditable({ tipo: 'diligencia_personal', estado: 'aprobada', role: 'admin_rrhh', fase: 'confirmar' })).toBe(true)
    expect(sueldoEditable({ tipo: 'diligencia_personal', estado: 'aprobada', role: 'jefatura', fase: 'confirmar' })).toBe(false)
    // El jefe propone al aprobar, en la etapa jefe.
    expect(sueldoEditable({ tipo: 'diligencia_personal', estado: 'pendiente', role: 'jefatura', fase: 'proponer' })).toBe(true)
  })

  it('salida_trabajo nace registrada y no tiene etapas', () => {
    expect(estadoInicial('salida_trabajo')).toBe('registrada')
    expect(() => siguienteTrasJefe('salida_trabajo')).toThrow()
    for (const estado of ESTADOS) {
      for (const actor of [JEFA, ADMIN]) {
        expect(resolver({ tipo: 'salida_trabajo', estado, actor }).ok).toBe(false)
      }
    }
  })

  it('un tipo que no es guiado no se resuelve por etapas', () => {
    const r = resolver({ tipo: 'permiso_con_sueldo', actor: JEFA })
    expect(r.ok).toBe(false)
  })

  it('solo pendiente y pendiente_rrhh esperan resolución', () => {
    for (const estado of ['borrador', 'aprobada', 'rechazada', 'cancelada', 'registrada'] as const) {
      expect(resolver({ estado, actor: ADMIN }).ok).toBe(false)
    }
  })
})

describe('puedeResolverEtapa — quién resuelve', () => {
  it('flujo 1 se resuelve en una etapa como siempre', () => {
    // Una jefatura o admin_rrhh la resuelve desde pendiente, sin pasar por pendiente_rrhh, y sin
    // importar si hay jefe vigente: es la regla de puedeAccionar de siempre.
    expect(resolver({ flujo: 1, tipo: 'permiso_con_sueldo', actor: JEFA })).toEqual({ ok: true, etapa: 'jefe' })
    expect(resolver({ flujo: 1, actor: ADMIN, jefeVigente: true })).toEqual({ ok: true, etapa: 'jefe' })
    expect(resolver({ flujo: 1, actor: JEFA, jefeVigente: false, enCadenaDeMando: false }).ok).toBe(true)
    expect(resolver({ flujo: 1, actor: ANALISTA }).ok).toBe(false)
    expect(resolver({ flujo: 1, actor: JEFA, solicitanteEmail: JEFA.email }).ok).toBe(false)
    // Un flujo 1 nunca está en pendiente_rrhh: si aparece así, no se resuelve.
    expect(resolver({ flujo: 1, estado: 'pendiente_rrhh', actor: ADMIN }).ok).toBe(false)
    expect(resolver({ flujo: 1, estado: 'aprobada', actor: ADMIN }).ok).toBe(false)
  })

  it('nadie resuelve la propia ni en la primera etapa', () => {
    const primera = resolver({ estado: 'pendiente', actor: JEFA, solicitanteEmail: JEFA.email })
    expect(primera.ok).toBe(false)
    if (!primera.ok) expect(primera.error).toContain('propia')
    // Ni admin_rrhh en ninguna de las dos etapas, ni con el correo en mayúsculas.
    expect(resolver({ estado: 'pendiente', actor: ADMIN, solicitanteEmail: 'ADMIN@MPL.HN', jefeVigente: false }).ok).toBe(false)
    expect(resolver({ estado: 'pendiente_rrhh', actor: ADMIN, solicitanteEmail: ' admin@mpl.hn ' }).ok).toBe(false)
    expect(resolver({ tipo: 'diligencia_personal', actor: JEFA, solicitanteEmail: JEFA.email }).ok).toBe(false)
    // La de un admin_rrhh la resuelve OTRO admin_rrhh.
    expect(resolver({ estado: 'pendiente_rrhh', actor: OTRO_ADMIN, solicitanteEmail: ADMIN.email }).ok).toBe(true)
    expect(resolver({ estado: 'pendiente', actor: OTRO_ADMIN, solicitanteEmail: ADMIN.email, jefeVigente: false }).ok).toBe(true)
  })

  it('sin jefe vigente la primera etapa la resuelve admin_rrhh', () => {
    expect(resolver({ estado: 'pendiente', actor: ADMIN, jefeVigente: false })).toEqual({ ok: true, etapa: 'jefe' })
    const jefa = resolver({ estado: 'pendiente', actor: JEFA, jefeVigente: false })
    expect(jefa.ok).toBe(false)
    if (!jefa.ok) expect(jefa.error).toContain('RRHH')
    // admin_rrhh con canApprove apagado en la base no resuelve.
    expect(resolver({ estado: 'pendiente', actor: { ...ADMIN, canApprove: false }, jefeVigente: false }).ok).toBe(false)
    expect(resolver({ estado: 'pendiente_rrhh', actor: { ...ADMIN, canApprove: false } }).ok).toBe(false)
  })

  it('analista_rrhh no resuelve ninguna etapa', () => {
    for (const tipo of TIPOS_GUIADOS) {
      for (const estado of ESTADOS) {
        for (const jefeVigente of [true, false]) {
          for (const flujo of [1, 2] as const) {
            expect(resolver({ tipo, estado, flujo, jefeVigente, actor: ANALISTA }).ok).toBe(false)
          }
        }
      }
    }
    // Ni con canApprove otorgado en la base: las etapas son de jefatura y admin_rrhh por rol.
    const conPermiso = { ...ANALISTA, canApprove: true }
    expect(resolver({ estado: 'pendiente', actor: conPermiso }).ok).toBe(false)
    expect(resolver({ estado: 'pendiente_rrhh', actor: conPermiso }).ok).toBe(false)
    expect(resolver({ estado: 'pendiente', actor: conPermiso, jefeVigente: false }).ok).toBe(false)
  })

  it('admin_rrhh fuera de la cadena no resuelve la etapa jefe si hay jefe vigente', () => {
    const r = resolver({ estado: 'pendiente', actor: ADMIN, jefeVigente: true, enCadenaDeMando: false })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('cadena')
    // Dentro de la cadena, sí (p. ej. es el jefe de un analista de RRHH).
    expect(resolver({ estado: 'pendiente', actor: ADMIN, jefeVigente: true, enCadenaDeMando: true }))
      .toEqual({ ok: true, etapa: 'jefe' })
  })

  it('sin jefe vigente sí', () => {
    expect(resolver({ estado: 'pendiente', actor: ADMIN, jefeVigente: false, enCadenaDeMando: false }))
      .toEqual({ ok: true, etapa: 'jefe' })
    expect(resolver({
      tipo: 'diligencia_personal', estado: 'pendiente', actor: ADMIN, jefeVigente: false, enCadenaDeMando: false,
    }).ok).toBe(true)
    // Y una jefatura fuera de la cadena sigue sin poder.
    expect(resolver({ estado: 'pendiente', actor: JEFA, jefeVigente: false, enCadenaDeMando: false }).ok).toBe(false)
  })

  it('jefatura fuera de la cadena no resuelve', () => {
    for (const tipo of ['vacaciones', 'home_office', 'diligencia_personal']) {
      const r = resolver({ tipo, estado: 'pendiente', actor: JEFA, enCadenaDeMando: false })
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.error).toContain('cadena')
      expect(resolver({ tipo, estado: 'pendiente', actor: JEFA, enCadenaDeMando: true }).ok).toBe(true)
    }
  })

  it('quien aprobó como jefe no puede aprobar como RRHH la misma solicitud (aunque sea admin_rrhh)', () => {
    const r = resolver({ estado: 'pendiente_rrhh', actor: ADMIN, jefeAproboEmail: ' Admin@MPL.hn ' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('como jefe')
    // Otro admin_rrhh, sí; y sin jefe registrado, cualquier admin_rrhh.
    expect(resolver({ estado: 'pendiente_rrhh', actor: OTRO_ADMIN, jefeAproboEmail: ADMIN.email }))
      .toEqual({ ok: true, etapa: 'rrhh' })
    expect(resolver({ estado: 'pendiente_rrhh', actor: ADMIN, jefeAproboEmail: null }).ok).toBe(true)
    // La etapa rrhh no depende de la cadena.
    expect(resolver({ estado: 'pendiente_rrhh', actor: ADMIN, enCadenaDeMando: false }).ok).toBe(true)
  })

  it('quien no tiene canApprove no resuelve la etapa jefe', () => {
    const r = resolver({ estado: 'pendiente', actor: { email: 'c@mpl.hn', role: 'colaborador', canApprove: false } })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('permiso')
    // Ni con el rol y en la cadena: jefatura o admin_rrhh con canApprove apagado en la base.
    for (const actor of [{ ...JEFA, canApprove: false }, { ...ADMIN, canApprove: false }]) {
      const s = resolver({ estado: 'pendiente', actor, jefeVigente: true, enCadenaDeMando: true })
      expect(s.ok).toBe(false)
      if (!s.ok) expect(s.error).toContain('permiso')
    }
  })
})

describe('puedeCancelar', () => {
  type ArgsCancelar = Parameters<typeof puedeCancelar>[0]
  const cancelar = (over: Partial<ArgsCancelar>) => puedeCancelar({
    estado: 'pendiente', tipo: 'vacaciones', flujo: 2,
    actor: { email: COLAB, role: 'colaborador', canApprove: false }, solicitanteEmail: COLAB, ...over,
  })
  const COLAB_ACTOR = { email: COLAB, role: 'colaborador' as const, canApprove: false }

  it('cancelar una aprobada exige canApprove, también al admin_rrhh y al jefe resolutor', () => {
    expect(cancelar({ estado: 'aprobada', actor: { ...ADMIN, canApprove: false } })).toBe(false)
    expect(cancelar({
      estado: 'aprobada', tipo: 'diligencia_personal', actor: { ...JEFA, canApprove: false }, jefeAproboEmail: JEFA.email,
    })).toBe(false)
    // El solicitante cancela su pendiente sin canApprove: no es una cancelación de aprobada.
    expect(cancelar({ estado: 'pendiente', actor: COLAB_ACTOR })).toBe(true)
  })

  it('el solicitante cancela pendiente y pendiente_rrhh; una aprobada solo admin_rrhh', () => {
    expect(cancelar({ estado: 'pendiente' })).toBe(true)
    expect(cancelar({ estado: 'pendiente_rrhh' })).toBe(true)
    expect(cancelar({ estado: 'pendiente', tipo: 'diligencia_personal' })).toBe(true)
    // Una aprobada: ni el solicitante ni el jefe; sí admin_rrhh.
    expect(cancelar({ estado: 'aprobada' })).toBe(false)
    expect(cancelar({ estado: 'aprobada', actor: JEFA })).toBe(false)
    expect(cancelar({ estado: 'aprobada', actor: ADMIN })).toBe(true)
    expect(cancelar({ estado: 'aprobada', tipo: 'home_office', actor: ADMIN })).toBe(true)
    // El jefe no retira su aprobación ni cancela la pendiente de otro; RRHH tampoco (rechaza).
    expect(cancelar({ estado: 'pendiente_rrhh', actor: JEFA })).toBe(false)
    expect(cancelar({ estado: 'pendiente', actor: JEFA })).toBe(false)
    expect(cancelar({ estado: 'pendiente', actor: ADMIN })).toBe(false)
    // Terminales y borrador no se cancelan por esta vía.
    for (const estado of ['borrador', 'rechazada', 'cancelada'] as const) {
      expect(cancelar({ estado, actor: COLAB_ACTOR })).toBe(false)
      expect(cancelar({ estado, actor: ADMIN })).toBe(false)
    }
  })

  it('el correo del solicitante se compara normalizado', () => {
    expect(cancelar({ solicitanteEmail: ' COLAB@MPL.HN ' })).toBe(true)
  })

  it('una diligencia aprobada la cancela también el jefe que la resolvió, y solo ese', () => {
    const base = { estado: 'aprobada' as const, tipo: 'diligencia_personal' }
    expect(cancelar({ ...base, actor: JEFA, jefeAproboEmail: 'JEFA@mpl.hn' })).toBe(true)
    expect(cancelar({ ...base, actor: JEFA, jefeAproboEmail: 'otro.jefe@mpl.hn' })).toBe(false)
    expect(cancelar({ ...base, actor: JEFA })).toBe(false)
    expect(cancelar({ ...base, actor: JEFA, jefeAproboEmail: null })).toBe(false)
    // En vacaciones, haber resuelto la primera etapa no da derecho a cancelar la aprobada.
    expect(cancelar({ estado: 'aprobada', actor: JEFA, jefeAproboEmail: JEFA.email })).toBe(false)
    // El solicitante no cancela su diligencia aprobada.
    expect(cancelar({ ...base })).toBe(false)
  })

  it('una salida registrada la cancela solo quien la registró', () => {
    expect(cancelar({ estado: 'registrada', tipo: 'salida_trabajo' })).toBe(true)
    expect(cancelar({ estado: 'registrada', tipo: 'salida_trabajo', actor: ADMIN })).toBe(false)
    expect(cancelar({ estado: 'registrada', tipo: 'salida_trabajo', actor: JEFA })).toBe(false)
    // Una salida no tiene pendiente ni aprobada.
    expect(cancelar({ estado: 'pendiente', tipo: 'salida_trabajo' })).toBe(false)
    expect(cancelar({ estado: 'aprobada', tipo: 'salida_trabajo', actor: ADMIN })).toBe(false)
    // Y solo la salida nace registrada.
    expect(cancelar({ estado: 'registrada', tipo: 'vacaciones' })).toBe(false)
  })

  it('un estado que no corresponde al tipo no se cancela', () => {
    expect(cancelar({ estado: 'pendiente_rrhh', tipo: 'diligencia_personal' })).toBe(false)
  })

  it('flujo 1 y tipos no guiados no se cancelan por esta vía', () => {
    expect(cancelar({ flujo: 1 })).toBe(false)
    expect(cancelar({ flujo: 1, estado: 'aprobada', actor: ADMIN })).toBe(false)
    expect(cancelar({ tipo: 'permiso_sin_sueldo' })).toBe(false)
  })
})

describe('sueldoEditable', () => {
  const TIPOS_PRUEBA = [...TIPOS_GUIADOS, 'permiso_con_sueldo', 'permiso_sin_sueldo']

  it('el colaborador nunca puede fijar sueldo', () => {
    for (const role of ['colaborador', 'auditor', 'analista_rrhh'] as const) {
      for (const tipo of TIPOS_PRUEBA) {
        for (const estado of ESTADOS) {
          for (const fase of ['proponer', 'confirmar'] as const) {
            expect(sueldoEditable({ tipo, estado, role, fase })).toBe(false)
          }
        }
      }
    }
  })

  it('la tabla completa: proponer es de jefatura en pendiente; confirmar, de admin_rrhh en la etapa rrhh de home office o en la diligencia aprobada', () => {
    const verdaderos: string[] = []
    for (const role of ROLES) {
      for (const tipo of TIPOS_PRUEBA) {
        for (const estado of ESTADOS) {
          for (const fase of ['proponer', 'confirmar'] as const) {
            if (sueldoEditable({ tipo, estado, role, fase })) verdaderos.push(`${fase}:${role}:${tipo}:${estado}`)
          }
        }
      }
    }
    expect(verdaderos.sort()).toEqual([
      'confirmar:admin_rrhh:diligencia_personal:aprobada',
      'confirmar:admin_rrhh:home_office:pendiente_rrhh',
      'proponer:jefatura:diligencia_personal:pendiente',
      'proponer:jefatura:home_office:pendiente',
    ])
  })
})

describe('puedeConfirmarSueldo', () => {
  type ArgsConfirmar = Parameters<typeof puedeConfirmarSueldo>[0]
  const confirmar = (over: Partial<ArgsConfirmar>) => puedeConfirmarSueldo({
    tipo: 'diligencia_personal', estado: 'aprobada', actor: ADMIN, solicitanteEmail: COLAB,
    jefeAproboEmail: 'jefa@mpl.hn', ...over,
  })

  it('admin_rrhh con canApprove confirma el sueldo de una diligencia aprobada', () => {
    expect(confirmar({})).toEqual({ ok: true })
  })

  it('solo una diligencia aprobada', () => {
    const error = { ok: false, error: 'Solo se confirma el sueldo de una diligencia aprobada.' }
    expect(confirmar({ estado: 'pendiente' })).toEqual(error)
    expect(confirmar({ tipo: 'home_office' })).toEqual(error)
  })

  it('ni sin canApprove ni con otro rol', () => {
    const error = { ok: false, error: 'El sueldo lo confirma la administración de RRHH.' }
    expect(confirmar({ actor: { ...ADMIN, canApprove: false } })).toEqual(error)
    expect(confirmar({ actor: JEFA })).toEqual(error)
    expect(confirmar({ actor: { ...ANALISTA, canApprove: true } })).toEqual(error)
  })

  it('ni la propia ni la que aprobó como jefe, con el correo normalizado', () => {
    expect(confirmar({ solicitanteEmail: ' ADMIN@mpl.hn' }))
      .toEqual({ ok: false, error: 'No puedes confirmar el sueldo de tu propia solicitud.' })
    expect(confirmar({ jefeAproboEmail: 'Admin@MPL.hn ' })).toEqual({
      ok: false, error: 'Aprobaste esta diligencia como jefe: el sueldo lo confirma otra persona de RRHH.',
    })
    expect(confirmar({ jefeAproboEmail: null })).toEqual({ ok: true })
  })
})
