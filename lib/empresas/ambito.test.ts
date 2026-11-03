import { describe, it, expect } from 'vitest'
import {
  ambitoUna,
  ambitoVarias,
  aplicarAmbito,
  alcanzaAEmpresa,
  describirAmbito,
  elegirAmbito,
  empresaParaEscribir,
  motivoSinEmpresaActiva,
  esConsolidado,
  VALOR_CONSOLIDADO,
  type FiltrablePorEmpresa,
} from './ambito'

/** Doble de prueba del builder de PostgREST: registra los filtros que se le pidieron. */
class ConsultaFalsa implements FiltrablePorEmpresa<ConsultaFalsa> {
  llamadas: string[] = []
  eq(columna: string, valor: string) {
    this.llamadas.push(`eq(${columna},${valor})`)
    return this
  }
  in(columna: string, valores: string[]) {
    this.llamadas.push(`in(${columna},[${valores.join('|')}])`)
    return this
  }
}

const MPL = { id: 'e-mpl', nombre: 'MPL Asesores' }
const AISA = { id: 'e-aisa', nombre: 'AISA Asistencias' }
const ACC = { id: 'e-acc', nombre: 'ACC' }

describe('constructoras', () => {
  it('una empresa exige un id', () => {
    expect(() => ambitoUna('')).toThrow(/sin empresa/i)
    expect(() => ambitoUna('   ')).toThrow(/sin empresa/i)
  })

  it('el consolidado no puede venir vacio: un usuario sin empresas no entra', () => {
    expect(() => ambitoVarias([])).toThrow(/vacío/)
    expect(() => ambitoVarias(['', '  '])).toThrow(/vacío/)
  })

  it('descarta repetidos y espacios', () => {
    const a = ambitoVarias(['e-1', ' e-2 ', 'e-1'])
    expect(a.tipo === 'varias' && a.empresaIds).toEqual(['e-1', 'e-2'])
  })

  it('el consolidado de UNA sola empresa colapsa a ambito de una', () => {
    // Importa: quien tiene el consolidado habilitado pero acceso a una sola empresa no esta
    // "en consolidado" — ve una empresa y por lo tanto SI puede crear.
    const a = ambitoVarias(['e-1'])
    expect(a.tipo).toBe('una')
    expect(esConsolidado(a)).toBe(false)
    expect(empresaParaEscribir(a)).toBe('e-1')
  })
})

describe('escritura', () => {
  it('en una empresa, escribir devuelve esa empresa', () => {
    expect(empresaParaEscribir(ambitoUna('e-1'))).toBe('e-1')
  })

  it('en consolidado, escribir LANZA', () => {
    // El diseño dice que en consolidado no se crea nada. Los botones desactivados son cortesia;
    // esto es la barrera.
    expect(() => empresaParaEscribir(ambitoVarias(['e-1', 'e-2']))).toThrow(/consolidado/i)
  })
})

describe('motivoSinEmpresaActiva', () => {
  it('con una empresa no hay motivo: se puede escribir', () => {
    expect(motivoSinEmpresaActiva(ambitoUna('e-1'))).toBeNull()
  })

  it('en consolidado devuelve el mismo mensaje que empresaParaEscribir, sin lanzar', () => {
    const a = ambitoVarias(['e-1', 'e-2'])
    let mensaje = ''
    try { empresaParaEscribir(a) } catch (e) { mensaje = (e as Error).message }
    expect(mensaje).toMatch(/consolidado/i)
    expect(motivoSinEmpresaActiva(a)).toBe(mensaje)
  })
})

describe('aplicarAmbito', () => {
  it('una empresa filtra con eq', () => {
    const q = aplicarAmbito(new ConsultaFalsa(), ambitoUna('e-1'))
    expect(q.llamadas).toEqual(['eq(empresa_id,e-1)'])
  })

  it('el consolidado filtra con in y NUNCA deja pasar sin filtro', () => {
    const q = aplicarAmbito(new ConsultaFalsa(), ambitoVarias(['e-1', 'e-2']))
    expect(q.llamadas).toEqual(['in(empresa_id,[e-1|e-2])'])
  })

  it('respeta la columna cuando la tabla la nombra distinto', () => {
    const q = aplicarAmbito(new ConsultaFalsa(), ambitoUna('e-1'), 'emp_id')
    expect(q.llamadas).toEqual(['eq(emp_id,e-1)'])
  })
})

describe('alcanzaAEmpresa', () => {
  it('una empresa alcanza solo a la suya', () => {
    const a = ambitoUna('e-1')
    expect(alcanzaAEmpresa(a, 'e-1')).toBe(true)
    expect(alcanzaAEmpresa(a, 'e-2')).toBe(false)
  })

  it('el consolidado alcanza a las suyas y a ninguna mas', () => {
    const a = ambitoVarias(['e-1', 'e-2'])
    expect(alcanzaAEmpresa(a, 'e-2')).toBe(true)
    expect(alcanzaAEmpresa(a, 'e-3')).toBe(false)
  })
})

describe('elegirAmbito', () => {
  it('sin empresas permitidas LANZA: es configuracion incompleta, no "ve todo"', () => {
    expect(() => elegirAmbito({ permitidas: [], cookie: undefined, puedeVerConsolidado: true }))
      .toThrow(/sin empresas/i)
  })

  it('la cookie manda si apunta a una empresa permitida', () => {
    const a = elegirAmbito({ permitidas: [MPL, AISA], cookie: 'e-aisa', puedeVerConsolidado: false })
    expect(a).toMatchObject({ tipo: 'una', empresaId: 'e-aisa' })
  })

  it('una cookie que apunta a una empresa NO permitida se ignora', () => {
    // El caso de seguridad: la cookie la escribe el navegador y puede traer cualquier cosa.
    const a = elegirAmbito({ permitidas: [MPL], cookie: 'e-aisa', puedeVerConsolidado: false })
    expect(a).toMatchObject({ tipo: 'una', empresaId: 'e-mpl' })
  })

  it('una cookie con basura se ignora', () => {
    const a = elegirAmbito({ permitidas: [MPL], cookie: '<script>', puedeVerConsolidado: false })
    expect(a).toMatchObject({ tipo: 'una', empresaId: 'e-mpl' })
  })

  it('la cookie del consolidado solo vale si lo tiene habilitado', () => {
    const con = elegirAmbito({
      permitidas: [MPL, AISA], cookie: VALOR_CONSOLIDADO, puedeVerConsolidado: true,
    })
    expect(con).toMatchObject({ tipo: 'varias', empresaIds: ['e-mpl', 'e-aisa'] })

    const sin = elegirAmbito({
      permitidas: [MPL, AISA], cookie: VALOR_CONSOLIDADO, puedeVerConsolidado: false,
    })
    expect(sin.tipo).toBe('una')
  })

  it('con una sola empresa, esa — aunque tenga el consolidado', () => {
    const a = elegirAmbito({ permitidas: [AISA], cookie: undefined, puedeVerConsolidado: true })
    expect(a).toMatchObject({ tipo: 'una', empresaId: 'e-aisa' })
  })

  it('sin cookie y con consolidado habilitado, arranca en consolidado', () => {
    const a = elegirAmbito({ permitidas: [MPL, AISA], cookie: undefined, puedeVerConsolidado: true })
    expect(a).toMatchObject({ tipo: 'varias' })
  })

  it('sin cookie y sin consolidado, la primera DE SUS empresas por nombre', () => {
    // No "la principal": la principal puede no estar en su conjunto, y caer ahi seria mostrarle
    // datos de una empresa a la que no tiene acceso.
    const a = elegirAmbito({ permitidas: [MPL, AISA, ACC], cookie: undefined, puedeVerConsolidado: false })
    expect(a).toMatchObject({ tipo: 'una', empresaId: 'e-acc' })
  })
})

describe('describirAmbito', () => {
  const nombres = new Map([['e-mpl', 'MPL Asesores'], ['e-aisa', 'AISA Asistencias']])

  it('nombra la empresa', () => {
    expect(describirAmbito(ambitoUna('e-mpl'), nombres)).toBe('MPL Asesores')
  })

  it('dice cuantas empresas en consolidado', () => {
    expect(describirAmbito(ambitoVarias(['e-mpl', 'e-aisa']), nombres))
      .toBe('Todas las empresas (2)')
  })

  it('no se cae si falta un nombre', () => {
    expect(describirAmbito(ambitoUna('e-desconocida'), nombres)).toBe('Empresa desconocida')
  })
})
