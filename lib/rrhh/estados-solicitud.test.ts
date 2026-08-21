import { describe, it, expect } from 'vitest'
import {
  ESTADO_SOLICITUD_META, esTerminal, puedeAccionar, transicionesValidas,
} from './estados-solicitud'

const JEFA = { email: 'jefa@mpl.hn', canApprove: true, canEdit: true }
const ANALISTA = { email: 'analista@mpl.hn', canApprove: false, canEdit: true }
const COLAB = { email: 'colab@mpl.hn', canApprove: false, canEdit: false }

const solicitud = (estado: string, solicitante = COLAB.email) =>
  ({ estado, solicitante_email: solicitante }) as Parameters<typeof puedeAccionar>[0]

describe('transicionesValidas', () => {
  it('de borrador se envía o se cancela', () => {
    expect(transicionesValidas('borrador').sort()).toEqual(['cancelada', 'pendiente'])
  })

  it('de pendiente se aprueba, se rechaza o se cancela', () => {
    expect(transicionesValidas('pendiente').sort()).toEqual(['aprobada', 'cancelada', 'rechazada'])
  })

  it('una aprobada solo se cancela', () => {
    expect(transicionesValidas('aprobada')).toEqual(['cancelada'])
  })

  it('rechazada y cancelada son terminales', () => {
    expect(transicionesValidas('rechazada')).toEqual([])
    expect(transicionesValidas('cancelada')).toEqual([])
    expect(esTerminal('rechazada')).toBe(true)
    expect(esTerminal('aprobada')).toBe(false)
  })
})

describe('puedeAccionar — aprobar y rechazar', () => {
  it('una jefatura aprueba la solicitud de otra persona', () => {
    expect(puedeAccionar(solicitud('pendiente'), 'aprobada', JEFA).ok).toBe(true)
  })

  it('quien no tiene canApprove no aprueba', () => {
    const r = puedeAccionar(solicitud('pendiente'), 'aprobada', ANALISTA)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('permiso')
  })

  /**
   * LA REGLA QUE NINGÚN PERMISO PUEDE SALTARSE.
   *
   * Nadie aprueba su propia solicitud, ni siquiera un administrador con todos los permisos. No es
   * una cuestión de permisos: es control interno. Un permiso se puede otorgar; esto no.
   */
  it('nadie aprueba su propia solicitud, ni con canApprove', () => {
    const propia = solicitud('pendiente', JEFA.email)
    const r = puedeAccionar(propia, 'aprobada', JEFA)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('propia')
  })

  it('tampoco rechaza la propia', () => {
    expect(puedeAccionar(solicitud('pendiente', JEFA.email), 'rechazada', JEFA).ok).toBe(false)
  })

  it('el correo se compara normalizado: mayúsculas no burlan la regla', () => {
    const propia = solicitud('pendiente', 'JEFA@MPL.HN')
    expect(puedeAccionar(propia, 'aprobada', JEFA).ok).toBe(false)
  })

  it('no se aprueba una que ya está aprobada', () => {
    expect(puedeAccionar(solicitud('aprobada'), 'aprobada', JEFA).ok).toBe(false)
  })

  it('no se aprueba una cancelada', () => {
    expect(puedeAccionar(solicitud('cancelada'), 'aprobada', JEFA).ok).toBe(false)
  })
})

describe('puedeAccionar — cancelar', () => {
  it('el solicitante cancela la suya mientras esté pendiente', () => {
    expect(puedeAccionar(solicitud('pendiente'), 'cancelada', COLAB).ok).toBe(true)
  })

  it('una jefatura cancela la de otro', () => {
    expect(puedeAccionar(solicitud('pendiente'), 'cancelada', JEFA).ok).toBe(true)
  })

  it('un tercero sin permisos no cancela la de otro', () => {
    const ajena = solicitud('pendiente', 'otro@mpl.hn')
    expect(puedeAccionar(ajena, 'cancelada', COLAB).ok).toBe(false)
  })

  /**
   * Una aprobada ya materializó ausencias, así que cancelarla exige revertirlas. Por eso solo
   * puede hacerlo quien aprueba: el solicitante no debería poder deshacer por su cuenta algo que
   * la planilla ya podría estar leyendo.
   */
  it('una aprobada solo la cancela quien tiene canApprove', () => {
    expect(puedeAccionar(solicitud('aprobada'), 'cancelada', COLAB).ok).toBe(false)
    expect(puedeAccionar(solicitud('aprobada'), 'cancelada', JEFA).ok).toBe(true)
  })
})

describe('puedeAccionar — enviar', () => {
  it('el solicitante envía su borrador', () => {
    expect(puedeAccionar(solicitud('borrador'), 'pendiente', COLAB).ok).toBe(true)
  })

  it('nadie envía el borrador de otro', () => {
    expect(puedeAccionar(solicitud('borrador', 'otro@mpl.hn'), 'pendiente', COLAB).ok).toBe(false)
  })
})

describe('ESTADO_SOLICITUD_META', () => {
  it('cubre los cinco estados con etiqueta', () => {
    for (const e of ['borrador', 'pendiente', 'aprobada', 'rechazada', 'cancelada'] as const) {
      expect(ESTADO_SOLICITUD_META[e].label).toBeTruthy()
    }
  })
})
