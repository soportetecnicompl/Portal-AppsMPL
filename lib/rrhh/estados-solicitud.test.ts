import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  ESTADO_SOLICITUD_META, TIPO_AUSENCIA_META, TIPOS_AUSENCIA, TIPOS_SOLICITABLES,
  esTerminal, metaTipoAusencia, puedeAccionar, transicionesValidas,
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

  it('de pendiente se aprueba, pasa a RRHH, se rechaza o se cancela', () => {
    expect(transicionesValidas('pendiente').sort())
      .toEqual(['aprobada', 'cancelada', 'pendiente_rrhh', 'rechazada'])
  })

  it('de pendiente_rrhh se aprueba, se rechaza o se cancela', () => {
    expect(transicionesValidas('pendiente_rrhh').sort()).toEqual(['aprobada', 'cancelada', 'rechazada'])
    expect(esTerminal('pendiente_rrhh')).toBe(false)
  })

  it('una registrada solo se cancela', () => {
    expect(transicionesValidas('registrada')).toEqual(['cancelada'])
    expect(esTerminal('registrada')).toBe(false)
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

describe('puedeAccionar — los estados de las etapas no entran por el camino de una etapa', () => {
  /**
   * `puedeAccionar` es el camino de UNA etapa y no conoce el flujo. Sin este corte, una jefatura
   * podría usar la acción vieja para aprobar una pendiente_rrhh saltándose RRHH, o cancelar una
   * salida registrada ajena. El flujo 1 nunca está en esos estados.
   */
  it('una solicitud en pendiente_rrhh o registrada no se acciona por el camino de una etapa', () => {
    const RRHH = { email: 'rrhh@mpl.hn', canApprove: true, canEdit: true }
    for (const estado of ['pendiente_rrhh', 'registrada'] as const) {
      for (const siguiente of ['aprobada', 'rechazada', 'cancelada'] as const) {
        for (const actor of [JEFA, RRHH]) {
          const r = puedeAccionar(solicitud(estado), siguiente, actor)
          expect(r.ok).toBe(false)
          if (!r.ok) expect(r.error).toBe('Esta solicitud se resuelve por etapas.')
        }
      }
    }
    // Ni el propio solicitante cancela por esta vía su salida registrada.
    const r = puedeAccionar(solicitud('registrada'), 'cancelada', COLAB)
    expect(r.ok).toBe(false)
  })

  it('nadie lleva una solicitud a pendiente_rrhh ni a registrada con puedeAccionar', () => {
    expect(puedeAccionar(solicitud('pendiente'), 'pendiente_rrhh', JEFA).ok).toBe(false)
    expect(puedeAccionar(solicitud('pendiente'), 'registrada', JEFA).ok).toBe(false)
  })
})

describe('ESTADO_SOLICITUD_META', () => {
  it('cubre los siete estados con etiqueta', () => {
    for (const e of [
      'borrador', 'pendiente', 'pendiente_rrhh', 'aprobada', 'rechazada', 'cancelada', 'registrada',
    ] as const) {
      expect(ESTADO_SOLICITUD_META[e].label).toBeTruthy()
    }
    expect(ESTADO_SOLICITUD_META.pendiente_rrhh.label).toBe('Pendiente de RRHH')
    expect(ESTADO_SOLICITUD_META.registrada.label).toBe('Registrada')
  })

  /** Los estados del código son EXACTAMENTE los del CHECK vigente de rrhh_solicitudes. */
  it('coincide con el CHECK de estado de rrhh_solicitudes', () => {
    const sql = readFileSync('supabase/migrations/20261023000000_rrhh_permisos_guiado.sql', 'utf8')
    const check = /rrhh_solicitudes_estado_check check \(\s*estado in \(([^)]+)\)/.exec(sql)
    expect(check).not.toBeNull()
    const enSql = [...check![1]!.matchAll(/'([a-z_]+)'/g)].map(m => m[1])
    expect([...enSql].sort()).toEqual(Object.keys(ESTADO_SOLICITUD_META).sort())
  })
})

describe('TIPO_AUSENCIA_META', () => {
  it('suma los dos tipos por horas con su etiqueta', () => {
    expect(TIPOS_AUSENCIA).toHaveLength(8)
    expect(TIPO_AUSENCIA_META.diligencia_personal.label).toBe('Diligencia personal')
    expect(TIPO_AUSENCIA_META.salida_trabajo.label).toBe('Salida por trabajo')
  })

  it('cubre los ocho tipos con etiqueta, punto y chip', () => {
    for (const t of TIPOS_AUSENCIA) {
      const m = TIPO_AUSENCIA_META[t]
      expect(m.label).toBeTruthy()
      expect(m.corto).toBeTruthy()
      expect(m.dot).toBeTruthy()
      expect(m.chip).toBeTruthy()
    }
  })

  /**
   * ESTRUCTURAL: los tipos del código son EXACTAMENTE los del CHECK de la migración.
   *
   * Es el desfase que el compilador no ve. Si mañana alguien agrega 'suspension' al CHECK y no
   * acá, la ausencia se guardaría bien y el calendario la pintaría en gris sin nombre; si lo
   * quita del CHECK, el insert falla en producción y no en los tests.
   */
  it('coincide con el CHECK de rrhh_ausencias', () => {
    // La definición vigente es la de 20261023, que recrea el CHECK con los dos tipos por horas.
    const sql = readFileSync('supabase/migrations/20261023000000_rrhh_permisos_guiado.sql', 'utf8')
    const check = /rrhh_ausencias_tipo_check check \(\s*tipo in \(([^)]+)\)/.exec(sql)
    expect(check).not.toBeNull()
    const enSql = [...check![1]!.matchAll(/'([a-z_]+)'/g)].map(m => m[1])
    expect([...enSql].sort()).toEqual([...TIPOS_AUSENCIA].sort())
  })

  /** Un tipo que la base conoce y el código no se muestra tal cual, no invisible. */
  it('un tipo desconocido no desaparece', () => {
    const m = metaTipoAusencia('suspension')
    expect(m.label).toBe('suspension')
    expect(m.dot).toBeTruthy()
  })

  it('los solicitables son un subconjunto de los tipos de ausencia', () => {
    for (const t of TIPOS_SOLICITABLES) expect(TIPOS_AUSENCIA).toContain(t)
    expect(TIPOS_SOLICITABLES).not.toContain('incapacidad')
  })

  it('los solicitables de siempre no cambian: los tipos guiados viven aparte', () => {
    expect([...TIPOS_SOLICITABLES])
      .toEqual(['vacaciones', 'permiso_con_sueldo', 'permiso_sin_sueldo', 'home_office'])
  })
})

describe('puedeAccionar: la solicitud propia incluye la que se pidió POR uno', () => {
  const pendiente = { estado: 'pendiente' as const, solicitante_email: 'rrhh@mpl.hn', employee_id: 'emp-jefa' }
  const actor = { email: 'jefa@mpl.hn', canApprove: true, canEdit: false, employeeId: 'emp-jefa' }

  it('quien aprueba no resuelve una solicitud capturada por otro a su nombre', () => {
    const r = puedeAccionar(pendiente, 'aprobada', actor)
    expect(r.ok).toBe(false)
  })

  it('otra persona con permiso sí la resuelve', () => {
    expect(puedeAccionar(pendiente, 'aprobada', { ...actor, email: 'otra@mpl.hn', employeeId: 'emp-otra' }).ok).toBe(true)
  })

  it('sin employeeId se comporta como antes: solo cuenta el correo del solicitante', () => {
    expect(puedeAccionar(pendiente, 'aprobada', { ...actor, employeeId: null }).ok).toBe(true)
  })
})
