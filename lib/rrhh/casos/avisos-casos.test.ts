import { describe, expect, it } from 'vitest'
import {
  ASUNTO_NOVEDAD_CASO, TITULO_NOVEDAD_CASO, aQuienAvisar, correoDeNovedadCaso, type AdminExplicito,
} from './avisos-casos'
import type { DesignadoVigente, HechosCaso, Persona } from './visibilidad'

/**
 * Los avisos de casos (Ruling 4): un texto fijo, sin la palabra "caso" en el correo, y a quién le toca
 * el aviso de la corrida diaria (designados que cuentan; si no hay, receptores válidos; si tampoco, el
 * respaldo de la empresa).
 */

const E1 = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1'
const E2 = 'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2'
const CASO = '7a7a7a7a-7a7a-4a7a-8a7a-7a7a7a7a7a7a'
const INVOLUCRADA = '22222222-2222-4222-8222-222222222222'
const JEFA = '33333333-3333-4333-8333-333333333333'
const RITA = '55555555-5555-4555-8555-555555555555'
const DANI = '8d8d8d8d-8d8d-4d8d-8d8d-8d8d8d8d8d8d'
const ADMIN = 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0'

const aristas = [{ id: INVOLUCRADA, jefe_id: JEFA }, { id: JEFA, jefe_id: null }]

const hechos = (o: Partial<HechosCaso> = {}): HechosCaso => ({
  id: CASO, empresaId: E1, estado: 'nuevo', reportadoPor: null, involucrados: [INVOLUCRADA], designados: [], excusados: [], ...o,
})
const designado = (employeeId: string, email: string, activo = true): DesignadoVigente => ({ employeeId, email, activo })
const receptor = (employeeId: string, email: string, empresaId = E1): Persona => ({ employeeId, email, empresaId })
const admin = (email: string, o: Partial<AdminExplicito> = {}): AdminExplicito => ({ email, employeeId: ADMIN, empresas: [E1], ...o })

describe('correoDeNovedadCaso', () => {
  it('el correo no dice "caso" en ningún lado ni lleva nombres ni tipo', () => {
    const c = correoDeNovedadCaso('https://portal.mpl.hn')
    expect(c.asunto).toBe('Tienes una novedad en el portal de RRHH')
    expect(JSON.stringify(c)).not.toMatch(/caso/i)
    expect(c.texto).toContain('https://portal.mpl.hn/portales/rrhh')
    expect(c.html).toContain('href="https://portal.mpl.hn/portales/rrhh"')
  })

  it('el enlace va al portal de RRHH, nunca a la pantalla de casos, también con barra final', () => {
    const c = correoDeNovedadCaso('https://portal.mpl.hn/')
    expect(c.texto).toContain('https://portal.mpl.hn/portales/rrhh')
    expect(c.texto).not.toContain('//portales')
    expect(c.texto).not.toContain('/portales/rrhh/')
  })

  it('sin URL del portal sale sin enlace en vez de con uno roto', () => {
    const c = correoDeNovedadCaso(null)
    expect(c.asunto).toBe(ASUNTO_NOVEDAD_CASO)
    expect(c.texto).not.toContain('http')
    expect(c.html).not.toContain('href')
    expect(JSON.stringify(c)).not.toMatch(/caso/i)
  })

  it('el enlace va escapado en el html', () => {
    expect(correoDeNovedadCaso('https://portal.mpl.hn/?a=1&b="2"').html).toContain('&amp;b=&quot;2&quot;')
  })

  it('los textos fijos son los del plan', () => {
    expect(TITULO_NOVEDAD_CASO).toBe('Tienes una novedad en un caso')
    expect(ASUNTO_NOVEDAD_CASO).toBe('Tienes una novedad en el portal de RRHH')
  })
})

describe('aQuienAvisar (corrida diaria)', () => {
  it('con designados que cuentan, solo a ellos (no a los receptores)', () => {
    const h = hechos({ estado: 'en_atencion', designados: [designado(DANI, 'Dani@MPL.hn')] })
    expect(aQuienAvisar(h, [receptor(RITA, 'rita@mpl.hn')], aristas, [admin('admin@mpl.hn')])).toEqual(['dani@mpl.hn'])
  })

  it('un designado inactivo o en conflicto no cuenta: van los receptores', () => {
    const h = hechos({
      estado: 'en_atencion',
      designados: [designado(DANI, 'dani@mpl.hn', false), designado(JEFA, 'jefa@mpl.hn')],
    })
    expect(aQuienAvisar(h, [receptor(RITA, 'rita@mpl.hn')], aristas, [])).toEqual(['rita@mpl.hn'])
  })

  it('por designar: los receptores válidos de la empresa del caso, sin el que está en conflicto ni el de otra empresa', () => {
    const h = hechos()
    const receptores = [
      receptor(RITA, 'rita@mpl.hn'), receptor(JEFA, 'jefa@mpl.hn'), receptor(DANI, 'dani@aisa.hn', E2),
    ]
    expect(aQuienAvisar(h, receptores, aristas, [admin('admin@mpl.hn')])).toEqual(['rita@mpl.hn'])
  })

  it('sin designados ni receptores válidos: el respaldo de la empresa', () => {
    expect(aQuienAvisar(hechos(), [receptor(JEFA, 'jefa@mpl.hn')], aristas, [admin('admin@mpl.hn')])).toEqual(['admin@mpl.hn'])
  })

  it('el respaldo exige ficha, la empresa del caso y no estar en conflicto', () => {
    const admins = [
      admin('sinficha@mpl.hn', { employeeId: null }),
      admin('otra@mpl.hn', { employeeId: RITA, empresas: [E2] }),
      admin('jefa@mpl.hn', { employeeId: JEFA }),
      admin('excusada@mpl.hn', { employeeId: DANI }),
      admin('todas@mpl.hn', { employeeId: '99999999-9999-4999-8999-999999999999', empresas: 'todas' }),
    ]
    const h = hechos({ excusados: ['Excusada@mpl.hn'] })
    expect(aQuienAvisar(h, [], aristas, admins)).toEqual(['todas@mpl.hn'])
  })

  it('un caso archivado sin designados no avisa a nadie (receptores y respaldo no lo ven)', () => {
    const h = hechos({ estado: 'archivado' })
    expect(aQuienAvisar(h, [receptor(RITA, 'rita@mpl.hn')], aristas, [admin('admin@mpl.hn')])).toEqual([])
  })

  it('un caso archivado con designado: al designado', () => {
    const h = hechos({ estado: 'archivado', designados: [designado(DANI, 'dani@mpl.hn')] })
    expect(aQuienAvisar(h, [], aristas, [])).toEqual(['dani@mpl.hn'])
  })

  it('correos normalizados, sin repetidos ni vacíos, y ordenados', () => {
    const h = hechos()
    const receptores = [
      receptor(RITA, ' Zoe@mpl.hn '), receptor(DANI, 'ana@mpl.hn'), receptor(ADMIN, 'ANA@mpl.hn'), receptor(JEFA + 'x', ''),
    ]
    expect(aQuienAvisar(h, receptores, aristas, [])).toEqual(['ana@mpl.hn', 'zoe@mpl.hn'])
  })
})
