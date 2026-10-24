import { describe, expect, it } from 'vitest'
import { accionesGuiadas, viaDeCancelar, type FilaParaAcciones } from './acciones'

const HOY = '2026-10-22'
const JEFA = { email: 'jefa@mpl.hn', role: 'jefatura' as const, canApprove: true }
const ADMIN = { email: 'rrhh@mpl.hn', role: 'admin_rrhh' as const, canApprove: true }
const ANA = { email: 'ana@mpl.hn', role: 'colaborador' as const, canApprove: false }
const EN_CADENA = { jefeVigente: true, enCadenaDeMando: true }

const fila = (extra: Partial<FilaParaAcciones> = {}): FilaParaAcciones => ({
  tipo: 'vacaciones', estado: 'pendiente', flujo: 2, desde: '2026-11-02',
  solicitante_email: 'ana@mpl.hn', jefe_aprobo_email: null, ...extra,
})

describe('accionesGuiadas', () => {
  it('flujo 1 no tiene acciones guiadas', () => {
    expect(accionesGuiadas({ fila: fila({ flujo: 1 }), actor: JEFA, mando: EN_CADENA, hoy: HOY }))
      .toEqual({ acciones: [], sueldoAlAprobar: null })
  })

  it('la jefa en la cadena aprueba o rechaza la etapa del jefe; propone sueldo solo en diligencia y Home Office', () => {
    expect(accionesGuiadas({ fila: fila(), actor: JEFA, mando: EN_CADENA, hoy: HOY }))
      .toEqual({ acciones: ['aprobar_jefe', 'rechazar'], sueldoAlAprobar: null })
    expect(accionesGuiadas({ fila: fila({ tipo: 'diligencia_personal' }), actor: JEFA, mando: EN_CADENA, hoy: HOY }))
      .toEqual({ acciones: ['aprobar_jefe', 'rechazar'], sueldoAlAprobar: 'proponer' })
  })

  it('fuera de la cadena, o sin poder comprobarla, no hay etapa del jefe', () => {
    const fuera = { jefeVigente: true, enCadenaDeMando: false }
    expect(accionesGuiadas({ fila: fila(), actor: JEFA, mando: fuera, hoy: HOY }).acciones).toEqual([])
    expect(accionesGuiadas({ fila: fila(), actor: JEFA, mando: null, hoy: HOY }).acciones).toEqual([])
  })

  it('RRHH resuelve la etapa de RRHH sin cadena y confirma el sueldo del Home Office', () => {
    const ho = fila({ tipo: 'home_office', estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
    expect(accionesGuiadas({ fila: ho, actor: ADMIN, mando: null, hoy: HOY }))
      .toEqual({ acciones: ['aprobar_rrhh', 'rechazar'], sueldoAlAprobar: 'confirmar' })
    const vac = fila({ estado: 'pendiente_rrhh', jefe_aprobo_email: 'jefa@mpl.hn' })
    expect(accionesGuiadas({ fila: vac, actor: ADMIN, mando: null, hoy: HOY }).sueldoAlAprobar).toBeNull()
    // Quien aprobó como jefe no resuelve la etapa de RRHH.
    expect(accionesGuiadas({ fila: { ...vac, jefe_aprobo_email: 'rrhh@mpl.hn' }, actor: ADMIN, mando: null, hoy: HOY })
      .acciones).toEqual([])
  })

  it('RRHH confirma el sueldo de una diligencia aprobada y puede cancelarla, sin rechazar', () => {
    const dil = fila({ tipo: 'diligencia_personal', estado: 'aprobada', jefe_aprobo_email: 'jefa@mpl.hn' })
    expect(accionesGuiadas({ fila: dil, actor: ADMIN, mando: null, hoy: HOY }).acciones)
      .toEqual(['confirmar_sueldo', 'cancelar'])
  })

  it('quien aprobó la diligencia como jefe no recibe confirmar_sueldo (sí puede cancelarla)', () => {
    const dil = fila({ tipo: 'diligencia_personal', estado: 'aprobada', jefe_aprobo_email: 'rrhh@mpl.hn' })
    expect(accionesGuiadas({ fila: dil, actor: ADMIN, mando: null, hoy: HOY }).acciones).toEqual(['cancelar'])
  })

  it('la jefa cancela la diligencia aprobada solo si fue ella quien la aprobó', () => {
    const dil = fila({ tipo: 'diligencia_personal', estado: 'aprobada', jefe_aprobo_email: 'jefa@mpl.hn' })
    expect(accionesGuiadas({ fila: dil, actor: JEFA, mando: null, hoy: HOY }).acciones).toEqual(['cancelar'])
    expect(accionesGuiadas({ fila: { ...dil, jefe_aprobo_email: 'otro@mpl.hn' }, actor: JEFA, mando: null, hoy: HOY })
      .acciones).toEqual([])
  })

  it('el colaborador cancela lo suyo pendiente y nunca recibe controles de sueldo', () => {
    const dil = fila({ tipo: 'diligencia_personal' })
    expect(accionesGuiadas({ fila: dil, actor: ANA, mando: EN_CADENA, hoy: HOY }))
      .toEqual({ acciones: ['cancelar'], sueldoAlAprobar: null })
  })

  it('una salida registrada se cancela hoy o después, no un día pasado', () => {
    const salida = fila({ tipo: 'salida_trabajo', estado: 'registrada' })
    expect(accionesGuiadas({ fila: { ...salida, desde: HOY }, actor: ANA, mando: null, hoy: HOY }).acciones)
      .toEqual(['cancelar'])
    expect(accionesGuiadas({ fila: { ...salida, desde: '2026-10-21' }, actor: ANA, mando: null, hoy: HOY }).acciones)
      .toEqual([])
  })
})

describe('viaDeCancelar', () => {
  const yo = { ...ANA, canEdit: false }
  it('flujo 2 por cancelarGuiada; flujo 1 por la vía de siempre; si no se puede, ninguna', () => {
    expect(viaDeCancelar({ fila: fila(), actor: yo, hoy: HOY })).toBe(2)
    expect(viaDeCancelar({ fila: fila({ flujo: 1 }), actor: yo, hoy: HOY })).toBe(1)
    // Una aprobada de flujo 1 la cancela solo quien aprueba; una guiada aprobada, RRHH.
    expect(viaDeCancelar({ fila: fila({ flujo: 1, estado: 'aprobada' }), actor: yo, hoy: HOY })).toBeNull()
    expect(viaDeCancelar({ fila: fila({ estado: 'aprobada' }), actor: yo, hoy: HOY })).toBeNull()
    // Sin flujo conocido no se ofrece nada (la vía de siempre exige flujo 1).
    expect(viaDeCancelar({ fila: fila({ flujo: undefined }), actor: yo, hoy: HOY })).toBeNull()
  })
})
