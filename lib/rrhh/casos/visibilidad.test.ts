import { describe, expect, it } from 'vitest'
import type { AristaMando } from '../types'
import { ESTADOS_CASO, type EstadoCaso } from './tipos'
import {
  designables,
  designadosValidos,
  enConflicto,
  hayHueco,
  jefaturasDe,
  puede,
  puedeSerAnonimo,
  receptoresValidos,
  relacionCon,
  type Capacidad,
  type CandidatoDesignable,
  type DesignadoVigente,
  type HechosCaso,
  type Persona,
  type QuienMira,
  type Relacion,
} from './visibilidad'

// Organigrama de prueba (empresa E1): jefa → jefe → ana; beto suelto; receptoras rita y rosa.
const ANA = '11111111-1111-4111-8111-111111111111'
const JEFE = '22222222-2222-4222-8222-222222222222'
const JEFA = '33333333-3333-4333-8333-333333333333'
const BETO = '44444444-4444-4444-8444-444444444444'
const RITA_ID = '55555555-5555-4555-8555-555555555555'
const ROSA_ID = '66666666-6666-4666-8666-666666666666'
const CASO_ID = '77777777-7777-4777-8777-777777777777'

const aristas: readonly AristaMando[] = [
  { id: ANA, jefe_id: JEFE },
  { id: JEFE, jefe_id: JEFA },
  { id: JEFA, jefe_id: null },
  { id: BETO, jefe_id: null },
  { id: RITA_ID, jefe_id: null },
  { id: ROSA_ID, jefe_id: null },
]

const persona = (employeeId: string, email: string, empresaId = 'E1'): Persona => ({ employeeId, email, empresaId })
const P_ANA = persona(ANA, 'ana@mpl.hn')
const P_JEFE = persona(JEFE, 'jefe@mpl.hn')
const P_JEFA = persona(JEFA, 'jefa@mpl.hn')
const P_BETO = persona(BETO, 'beto@mpl.hn')
const RITA = persona(RITA_ID, 'rita@mpl.hn')
const ROSA = persona(ROSA_ID, 'rosa@mpl.hn')

/** Un designado vigente (sin quitado_dia); `activo` = ficha activa y usuario del portal activo. */
const d = (p: Persona, activo = true): DesignadoVigente => ({ employeeId: p.employeeId, email: p.email, activo })

function caso(c: Partial<HechosCaso> = {}): HechosCaso {
  return {
    id: CASO_ID,
    empresaId: 'E1',
    estado: 'nuevo',
    reportadoPor: null,
    involucrados: [],
    designados: [],
    excusados: [],
    ...c,
  }
}

function quien(p: Persona, c: Partial<QuienMira> = {}): QuienMira {
  return { email: p.email, employeeId: p.employeeId, adminRrhhExplicito: false, empresas: ['E1'], ...c }
}

const rita = quien(RITA)
const jefa = quien(P_JEFA)
const beto = quien(P_BETO)
const adminExplicito = quien(P_BETO, { adminRrhhExplicito: true })
const sinFicha = (c: Partial<QuienMira> = {}): QuienMira => ({
  email: 'externa@mpl.hn',
  employeeId: null,
  adminRrhhExplicito: false,
  empresas: ['E1'],
  ...c,
})

const ATENCION: readonly Relacion[] = ['designado', 'receptor', 'gestor', 'respaldo']
const RELACIONES: readonly Relacion[] = ['reportante', 'designado', 'receptor', 'gestor', 'respaldo', 'ninguna']
const CAPACIDADES: readonly Capacidad[] = [
  'ver_fila',
  'abrir_recepcion',
  'leer_completo',
  'designar',
  'escribir',
  'cambiar_estado',
  'ver_como_reportante',
]

describe('jefaturasDe', () => {
  it('jefaturasDe sube toda la cadena y termina con un ciclo', () => {
    expect(jefaturasDe(aristas, ANA).sort()).toEqual([JEFE, JEFA].sort())
    expect(jefaturasDe([{ id: 'a', jefe_id: 'b' }, { id: 'b', jefe_id: 'a' }], 'a')).toEqual(['b'])
  })

  it('no incluye a la persona misma ni a sus subordinados', () => {
    expect(jefaturasDe(aristas, JEFE)).toEqual([JEFA])
    expect(jefaturasDe(aristas, JEFA)).toEqual([])
  })

  it('un auto-ciclo, alguien que no está en el organigrama y un ciclo largo terminan', () => {
    expect(jefaturasDe([{ id: 'a', jefe_id: 'a' }], 'a')).toEqual([])
    expect(jefaturasDe(aristas, 'no-esta')).toEqual([])
    const largo: AristaMando[] = [
      { id: 'a', jefe_id: 'b' },
      { id: 'b', jefe_id: 'c' },
      { id: 'c', jefe_id: 'd' },
      { id: 'd', jefe_id: 'b' },
    ]
    expect(jefaturasDe(largo, 'a').sort()).toEqual(['b', 'c', 'd'])
  })
})

describe('enConflicto', () => {
  it('el involucrado, la cadena de mando hacia arriba, el reportante con nombre y el excusado están en conflicto', () => {
    const h = caso({ involucrados: [ANA], reportadoPor: BETO, excusados: ['rita@mpl.hn'] })
    expect(enConflicto(P_ANA, h, aristas)).toBe(true)
    expect(enConflicto(P_JEFE, h, aristas)).toBe(true)
    expect(enConflicto(P_JEFA, h, aristas)).toBe(true)
    expect(enConflicto(P_BETO, h, aristas)).toBe(true)
    expect(enConflicto(RITA, h, aristas)).toBe(true)
    expect(enConflicto(ROSA, h, aristas)).toBe(false)
  })

  it('el subordinado de un involucrado no está en conflicto (la regla sube, no baja)', () => {
    expect(enConflicto(P_ANA, caso({ involucrados: [JEFE] }), aristas)).toBe(false)
  })

  it('el correo excusado se compara sin mayúsculas ni espacios', () => {
    expect(enConflicto(RITA, caso({ excusados: [' RITA@MPL.HN '] }), aristas)).toBe(true)
    expect(enConflicto({ employeeId: RITA_ID, email: 'Rita@Mpl.hn' }, caso({ excusados: ['rita@mpl.hn'] }), aristas)).toBe(
      true,
    )
  })

  it('sin ficha no queda en conflicto por ser "quien reportó" un caso anónimo', () => {
    expect(enConflicto({ employeeId: null, email: 'externa@mpl.hn' }, caso(), aristas)).toBe(false)
    expect(
      enConflicto({ employeeId: null, email: 'externa@mpl.hn' }, caso({ excusados: ['externa@mpl.hn'] }), aristas),
    ).toBe(true)
  })
})

describe('designados, receptores y hueco', () => {
  it('un involucrado o su jefatura nunca es receptor ni designado de ese caso', () => {
    const h = caso({ involucrados: [ANA], designados: [d(P_JEFA)] })
    expect(relacionCon(jefa, h, [P_JEFA, RITA], aristas)).toBe('ninguna')
    expect(designadosValidos(h, aristas)).toEqual([])
    expect(receptoresValidos(h, [P_JEFA, RITA], aristas)).toEqual([RITA])
  })

  it('designadosValidos quita al involucrado, a su cadena y al reportante, y conserva al resto', () => {
    const h = caso({
      involucrados: [ANA],
      reportadoPor: ROSA_ID,
      designados: [d(P_ANA), d(P_JEFE), d(P_JEFA), d(ROSA), d(P_BETO), d(RITA)],
    })
    expect(designadosValidos(h, aristas)).toEqual([d(P_BETO), d(RITA)])
  })

  it('designadosValidos quita al designado inactivo y al excusado que sigue en designados', () => {
    const h = caso({ designados: [d(P_BETO, false), d(RITA), d(ROSA)], excusados: ['ROSA@mpl.hn'] })
    expect(designadosValidos(h, aristas)).toEqual([d(RITA)])
  })

  it('receptoresValidos quita al excusado y al reportante', () => {
    const h = caso({ excusados: ['rita@mpl.hn'], reportadoPor: ROSA_ID })
    expect(receptoresValidos(h, [RITA, ROSA, P_JEFA], aristas)).toEqual([P_JEFA])
  })

  it('receptoresValidos quita a la receptora de otra empresa', () => {
    const ritaE2 = persona(RITA_ID, 'rita@mpl.hn', 'E2')
    expect(receptoresValidos(caso(), [ritaE2, ROSA], aristas)).toEqual([ROSA])
  })

  it('hay hueco sin receptores, con todos en conflicto o con los designados en conflicto', () => {
    expect(hayHueco(caso(), [], aristas)).toBe(true)
    expect(hayHueco(caso({ involucrados: [RITA.employeeId] }), [RITA], aristas)).toBe(true)
    expect(hayHueco(caso({ designados: [d(P_JEFE)], involucrados: [ANA] }), [], aristas)).toBe(true)
    expect(hayHueco(caso({ designados: [d(P_BETO)] }), [], aristas)).toBe(false)
  })

  it('no hay hueco si queda al menos un receptor válido', () => {
    expect(hayHueco(caso({ involucrados: [RITA_ID] }), [RITA, ROSA], aristas)).toBe(false)
    expect(hayHueco(caso(), [RITA], aristas)).toBe(false)
  })

  it('la receptora de otra empresa no tapa el hueco', () => {
    expect(hayHueco(caso(), [persona(RITA_ID, 'rita@mpl.hn', 'E2')], aristas)).toBe(true)
  })
})

describe('designado que ya no está', () => {
  it('designado con ficha inactiva → hay hueco, el admin explícito es respaldo y el designado obtiene ninguna', () => {
    const h = caso({ designados: [d(P_JEFE, false)] })
    expect(hayHueco(h, [], aristas)).toBe(true)
    expect(relacionCon(adminExplicito, h, [], aristas)).toBe('respaldo')
    expect(relacionCon(quien(P_JEFE), h, [], aristas)).toBe('ninguna')
  })

  it('con un designado inactivo, el receptor vuelve a verlo por designar', () => {
    expect(relacionCon(rita, caso({ designados: [d(P_BETO, false)] }), [RITA], aristas)).toBe('receptor')
  })

  it('designado excusado que sigue en designados → no cuenta', () => {
    const h = caso({ designados: [d(P_BETO)], excusados: ['beto@mpl.hn'] })
    expect(designadosValidos(h, aristas)).toEqual([])
    expect(hayHueco(h, [], aristas)).toBe(true)
    expect(relacionCon(beto, h, [], aristas)).toBe('ninguna')
    expect(relacionCon(rita, h, [RITA], aristas)).toBe('receptor')
    expect(relacionCon(quien(ROSA, { adminRrhhExplicito: true }), h, [], aristas)).toBe('respaldo')
  })

  it('el designado tiene que coincidir por ficha y por correo', () => {
    const h = caso({ designados: [d(P_BETO)] })
    expect(relacionCon(quien(persona(BETO, 'impostor@mpl.hn')), h, [], aristas)).toBe('ninguna')
    expect(relacionCon(quien(persona(ROSA_ID, 'beto@mpl.hn')), h, [], aristas)).toBe('ninguna')
    expect(relacionCon(quien(persona(BETO, 'BETO@mpl.hn')), h, [], aristas)).toBe('designado')
  })
})

describe('relacionCon: nadie sin relación ve nada', () => {
  it.each([
    ['admin_rrhh sin designación', quien(P_BETO, { adminRrhhExplicito: true })],
    ['analista', quien(P_BETO)],
    ['auditor', quien(P_BETO)],
    ['jefatura', quien(P_JEFE)],
    ['super admin', quien(P_BETO)],
  ] as const)('%s sin relación: ninguna', (_rol, q) => {
    for (const estado of ESTADOS_CASO) {
      expect(relacionCon(q, caso({ estado }), [RITA], aristas)).toBe('ninguna')
    }
  })

  it('el super admin (sin admin_rrhh explícito) no es respaldo ni en un hueco', () => {
    expect(relacionCon(quien(P_BETO), caso(), [], aristas)).toBe('ninguna')
  })

  it('un admin_rrhh explícito sin hueco no es respaldo', () => {
    expect(relacionCon(adminExplicito, caso(), [RITA], aristas)).toBe('ninguna')
    expect(relacionCon(adminExplicito, caso({ designados: [d(ROSA)] }), [], aristas)).toBe('ninguna')
  })

  it('un designado quitado (ya no está en los vigentes) deja de ver el caso', () => {
    expect(relacionCon(beto, caso({ designados: [] }), [RITA], aristas)).toBe('ninguna')
  })
})

describe('relacionCon: receptor, gestor y designado', () => {
  it('el receptor ve el caso por designar y, ya designado, solo la fila de gestión', () => {
    expect(relacionCon(rita, caso(), [RITA], aristas)).toBe('receptor')
    expect(relacionCon(rita, caso({ designados: [d(P_BETO)] }), [RITA], aristas)).toBe('gestor')
    expect(puede('gestor', 'abrir_recepcion')).toBe(false)
    expect(puede('gestor', 'leer_completo')).toBe(false)
  })

  it('receptor válido con designados válidos: gestor en un caso resuelto, ninguna en uno archivado', () => {
    expect(relacionCon(rita, caso({ estado: 'resuelto', designados: [d(P_BETO)] }), [RITA], aristas)).toBe('gestor')
    expect(relacionCon(rita, caso({ estado: 'archivado', designados: [d(P_BETO)] }), [RITA], aristas)).toBe('ninguna')
  })

  it('si el único designado queda en conflicto, el caso vuelve a "por designar" para el receptor', () => {
    expect(relacionCon(rita, caso({ designados: [d(P_JEFE)], involucrados: [ANA] }), [RITA], aristas)).toBe('receptor')
  })

  it('un designado quitado: el receptor vuelve a verlo por designar', () => {
    expect(relacionCon(rita, caso({ designados: [] }), [RITA], aristas)).toBe('receptor')
  })

  it('el receptor tiene que coincidir por ficha y por correo', () => {
    const otraFicha = quien(persona(BETO, 'rita@mpl.hn'))
    const otroCorreo = quien(persona(RITA_ID, 'impostora@mpl.hn'))
    expect(relacionCon(otraFicha, caso(), [RITA], aristas)).toBe('ninguna')
    expect(relacionCon(otroCorreo, caso(), [RITA], aristas)).toBe('ninguna')
    expect(relacionCon(quien(persona(RITA_ID, 'RITA@mpl.hn')), caso(), [RITA], aristas)).toBe('receptor')
  })

  it('receptora de otra empresa no es receptora, aunque tenga acceso a la empresa del caso', () => {
    const ritaE2 = persona(RITA_ID, 'rita@mpl.hn', 'E2')
    expect(relacionCon(quien(ritaE2, { empresas: ['E1', 'E2'] }), caso(), [ritaE2], aristas)).toBe('ninguna')
  })

  it('el designado ve el caso completo, aunque además sea receptor', () => {
    expect(relacionCon(beto, caso({ designados: [d(P_BETO)] }), [RITA], aristas)).toBe('designado')
    expect(relacionCon(rita, caso({ designados: [d(RITA)] }), [RITA], aristas)).toBe('designado')
  })

  it('el designado cuyo jefe es involucrado sigue siendo designado (la regla no baja)', () => {
    expect(relacionCon(quien(P_ANA), caso({ designados: [d(P_ANA)], involucrados: [JEFE] }), [RITA], aristas)).toBe(
      'designado',
    )
  })

  it('el designado que es jefatura de un involucrado no es designado', () => {
    expect(relacionCon(quien(P_JEFE), caso({ designados: [d(P_JEFE)], involucrados: [ANA] }), [RITA], aristas)).toBe(
      'ninguna',
    )
  })

  it('el receptor que además es involucrado no ve el caso', () => {
    expect(relacionCon(rita, caso({ involucrados: [RITA_ID] }), [RITA, ROSA], aristas)).toBe('ninguna')
    expect(relacionCon(quien(ROSA), caso({ involucrados: [RITA_ID] }), [RITA, ROSA], aristas)).toBe('receptor')
  })

  it('quien se excusó no vuelve a ver el caso', () => {
    expect(relacionCon(rita, caso({ excusados: [RITA.email] }), [RITA], aristas)).toBe('ninguna')
    expect(relacionCon(beto, caso({ excusados: ['beto@mpl.hn'], designados: [d(P_BETO)] }), [RITA], aristas)).toBe('ninguna')
  })

  it('un caso archivado solo lo siguen viendo sus designados', () => {
    expect(relacionCon(rita, caso({ estado: 'archivado' }), [RITA], aristas)).toBe('ninguna')
    expect(relacionCon(beto, caso({ estado: 'archivado', designados: [d(P_BETO)] }), [RITA], aristas)).toBe('designado')
    expect(relacionCon(adminExplicito, caso({ estado: 'archivado' }), [], aristas)).toBe('ninguna')
  })

  it('un caso de otra empresa: ninguna, aunque sea designado o receptor', () => {
    const h = caso({ empresaId: 'E2', designados: [d(P_BETO)] })
    expect(relacionCon(beto, h, [RITA], aristas)).toBe('ninguna')
    expect(relacionCon(rita, caso({ empresaId: 'E2' }), [RITA], aristas)).toBe('ninguna')
  })
})

describe('relacionCon: quien reportó', () => {
  it('quien reportó con nombre solo lo ve como reportante, aunque sea receptor', () => {
    expect(relacionCon(rita, caso({ reportadoPor: RITA.employeeId }), [RITA], aristas)).toBe('reportante')
  })

  it('quien reportó con nombre es reportante aunque esté designado o sea admin en un hueco', () => {
    expect(relacionCon(beto, caso({ reportadoPor: BETO, designados: [d(P_BETO)] }), [RITA], aristas)).toBe('reportante')
    expect(relacionCon(adminExplicito, caso({ reportadoPor: BETO }), [], aristas)).toBe('reportante')
  })

  it('quien reportó sigue viendo su caso archivado o fuera de su franja de empresas', () => {
    expect(relacionCon(beto, caso({ reportadoPor: BETO, estado: 'archivado' }), [], aristas)).toBe('reportante')
    expect(relacionCon(quien(P_BETO, { empresas: [] }), caso({ reportadoPor: BETO }), [], aristas)).toBe('reportante')
  })

  it('una persona sin ficha nunca es "quien reportó" un caso anónimo', () => {
    expect(relacionCon(sinFicha(), caso(), [RITA], aristas)).toBe('ninguna')
  })
})

describe('persona sin ficha', () => {
  it('no es designada ni receptora aunque su correo coincida', () => {
    const externa = persona('x', 'externa@mpl.hn')
    expect(relacionCon(sinFicha(), caso(), [externa], aristas)).toBe('ninguna')
    expect(relacionCon(sinFicha(), caso({ designados: [d(externa)] }), [], aristas)).toBe('ninguna')
  })

  it('admin explícito sin ficha no es respaldo', () => {
    expect(relacionCon(sinFicha({ adminRrhhExplicito: true }), caso(), [], aristas)).toBe('ninguna')
  })
})

describe('respaldo', () => {
  it('en un hueco el admin_rrhh explícito es respaldo: ve la fila y designa, no lee', () => {
    expect(relacionCon(adminExplicito, caso(), [], aristas)).toBe('respaldo')
    expect(puede('respaldo', 'designar')).toBe(true)
    expect(puede('respaldo', 'leer_completo')).toBe(false)
    expect(puede('respaldo', 'abrir_recepcion')).toBe(false)
  })

  it('el respaldo involucrado o de otra empresa no es respaldo', () => {
    expect(relacionCon(quien(P_ANA, { adminRrhhExplicito: true }), caso({ involucrados: [ANA] }), [], aristas)).toBe('ninguna')
    expect(relacionCon(quien(P_JEFA, { adminRrhhExplicito: true }), caso({ involucrados: [ANA] }), [], aristas)).toBe('ninguna')
    expect(relacionCon(quien(P_ANA, { adminRrhhExplicito: true, empresas: ['E2'] }), caso(), [], aristas)).toBe('ninguna')
    const adminRosa = quien(ROSA, { adminRrhhExplicito: true })
    expect(relacionCon(adminRosa, caso({ excusados: [ROSA.email] }), [], aristas)).toBe('ninguna')
  })

  it('caso sin designados vigentes con los receptores todos en conflicto: los receptores no, el admin sí', () => {
    const h = caso({ involucrados: [ANA, RITA_ID], excusados: ['rosa@mpl.hn'] })
    const receptores = [RITA, ROSA, P_JEFA]
    expect(receptoresValidos(h, receptores, aristas)).toEqual([])
    expect(hayHueco(h, receptores, aristas)).toBe(true)
    for (const r of receptores) expect(relacionCon(quien(r), h, receptores, aristas)).toBe('ninguna')
    expect(relacionCon(adminExplicito, h, receptores, aristas)).toBe('respaldo')
  })
})

describe('puede', () => {
  const TABLA: Record<Relacion, readonly Capacidad[]> = {
    designado: ['ver_fila', 'leer_completo', 'escribir', 'cambiar_estado'],
    receptor: ['ver_fila', 'abrir_recepcion', 'designar'],
    gestor: ['ver_fila', 'designar'],
    respaldo: ['ver_fila', 'designar'],
    reportante: ['ver_como_reportante'],
    ninguna: [],
  }

  it.each(RELACIONES)('la tabla completa de capacidades de %s', (r) => {
    for (const c of CAPACIDADES) expect(puede(r, c), `${r} · ${c}`).toBe(TABLA[r].includes(c))
  })

  it('una relación o capacidad desconocida no puede nada', () => {
    expect(puede('otra' as Relacion, 'ver_fila')).toBe(false)
    expect(puede('designado', 'borrar' as Capacidad)).toBe(false)
  })
})

describe('designables', () => {
  const cand = (p: Persona, nombre: string): CandidatoDesignable => ({ ...p, nombre })
  const C_ANA = cand(P_ANA, 'Ana')
  const C_JEFE = cand(P_JEFE, 'Jefe')
  const C_JEFA = cand(P_JEFA, 'Jefa')
  const C_BETO = cand(P_BETO, 'Beto')
  const C_RITA = cand(RITA, 'Rita')
  const C_ROSA = cand(ROSA, 'Rosa')
  const todos = [C_ANA, C_JEFE, C_JEFA, C_BETO, C_RITA, C_ROSA]

  it('designables deja fuera involucrados, su jefatura, al reportante y a los excusados', () => {
    const h = caso({ involucrados: [ANA], reportadoPor: BETO, excusados: ['rita@mpl.hn'] })
    expect(designables(h, todos, aristas)).toEqual([C_ROSA])
  })

  it('designables deja fuera a quien es de otra empresa', () => {
    const rosaE2 = cand(persona(ROSA_ID, 'rosa@mpl.hn', 'E2'), 'Rosa')
    expect(designables(caso(), [rosaE2, C_RITA], aristas)).toEqual([C_RITA])
  })

  it('sin conflictos, todos los candidatos son designables y en su orden', () => {
    expect(designables(caso(), todos, aristas)).toEqual(todos)
  })
})

describe('anónimo', () => {
  it('anónimo desde 5 activos', () => {
    expect(puedeSerAnonimo(4)).toBe(false)
    expect(puedeSerAnonimo(5)).toBe(true)
    expect(puedeSerAnonimo(0)).toBe(false)
    expect(puedeSerAnonimo(Number.NaN)).toBe(false)
  })
})

describe('propiedad', () => {
  // Seis personas; cada una con una subordinada de dos niveles para poder ser "jefatura" de alguien.
  const PERSONAS: readonly Persona[] = [P_ANA, P_JEFE, P_JEFA, P_BETO, RITA, ROSA]
  const nieta = (p: Persona) => `nieta-de-${p.employeeId}`
  const hija = (p: Persona) => `hija-de-${p.employeeId}`
  const aristasP: AristaMando[] = [
    ...aristas,
    ...PERSONAS.flatMap((p) => [
      { id: hija(p), jefe_id: p.employeeId },
      { id: nieta(p), jefe_id: hija(p) },
    ]),
  ]
  type Conflicto = 'involucrado' | 'jefatura' | 'excusado' | 'reportante'
  const CONFLICTOS: readonly Conflicto[] = ['involucrado', 'jefatura', 'excusado', 'reportante']
  const SI_NO = [true, false] as const

  function conConflicto(base: HechosCaso, p: Persona, c: Conflicto): HechosCaso {
    switch (c) {
      case 'involucrado':
        return { ...base, involucrados: [...base.involucrados, p.employeeId] }
      case 'jefatura':
        return { ...base, involucrados: [...base.involucrados, nieta(p)] }
      case 'excusado':
        return { ...base, excusados: [...base.excusados, p.email.toUpperCase()] }
      case 'reportante':
        return { ...base, reportadoPor: p.employeeId }
    }
  }

  it('propiedad: nadie en conflicto obtiene una relación de atención', () => {
    let combinaciones = 0
    let atencionSinConflicto = 0
    for (const p of PERSONAS) {
      const otra = PERSONAS.find((o) => o.employeeId !== p.employeeId) as Persona
      for (const c of CONFLICTOS)
        for (const esDesignada of SI_NO)
          for (const esReceptora of SI_NO)
            for (const esAdmin of SI_NO)
              for (const otraDesignada of SI_NO)
                for (const otraReceptora of SI_NO)
                  for (const estado of ESTADOS_CASO as readonly EstadoCaso[]) {
                    const base = caso({
                      estado,
                      designados: [...(esDesignada ? [d(p)] : []), ...(otraDesignada ? [d(otra)] : [])],
                    })
                    const receptores = [...(esReceptora ? [p] : []), ...(otraReceptora ? [otra] : [])]
                    const q = quien(p, { adminRrhhExplicito: esAdmin })
                    const h = conConflicto(base, p, c)
                    const etiqueta = `${p.email} ${c} d=${esDesignada} r=${esReceptora} a=${esAdmin} od=${otraDesignada} or=${otraReceptora} ${estado}`

                    const r = relacionCon(q, h, receptores, aristasP)
                    expect(ATENCION, etiqueta).not.toContain(r)
                    expect(r, etiqueta).toBe(c === 'reportante' ? 'reportante' : 'ninguna')
                    expect(receptoresValidos(h, receptores, aristasP), etiqueta).not.toContainEqual(p)
                    expect(designables(h, [{ ...p, nombre: 'P' }], aristasP), etiqueta).toEqual([])
                    expect(designadosValidos(h, aristasP), etiqueta).not.toContainEqual(d(p))

                    // Control: sin el conflicto, la misma combinación sí da atención cuando corresponde.
                    const sinConflicto = relacionCon(q, base, receptores, aristasP)
                    if (esDesignada) expect(sinConflicto, etiqueta).toBe('designado')
                    if (ATENCION.includes(sinConflicto)) atencionSinConflicto++
                    combinaciones++
                  }
    }
    expect(combinaciones).toBe(6 * 4 * 2 ** 5 * 4)
    expect(atencionSinConflicto).toBeGreaterThan(combinaciones / 2)
  })

  it('propiedad: un designado inactivo nunca obtiene atención y cuenta como inexistente', () => {
    for (const p of PERSONAS)
      for (const estado of ESTADOS_CASO as readonly EstadoCaso[]) {
        const h = caso({ estado, designados: [d(p, false)] })
        expect(relacionCon(quien(p), h, [], aristas), `${p.email} ${estado}`).toBe('ninguna')
        expect(designadosValidos(h, aristas)).toEqual([])
        expect(hayHueco(h, [], aristas)).toBe(true)
      }
  })
})
