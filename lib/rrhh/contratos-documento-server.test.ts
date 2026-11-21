import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { alcanceEquipo, alcanceTodos } from './alcance'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'

/**
 * El contrato impreso no sale por URL desde otra empresa.
 *
 * ── La fuga ──
 *
 * Hasta el 2026-11-21, `getContratoDocumento` comprobaba permiso de compensación y alcance, y nada
 * más. Pero `alcanzaA` con alcance `'todos'` —el de `admin_rrhh`, `analista_rrhh` y `auditor`—
 * devuelve true para CUALQUIER id: recorta de qué PERSONAS, no de qué EMPRESAS. Así que alguien de
 * AISA con permiso de compensación, escribiendo a mano el UUID de un contrato de MPL en
 * `/portales/rrhh/contratos/<uuid>/imprimir`, veía el documento entero con el sueldo.
 *
 * No era una lista que se pudiera recorrer —había que conocer el UUID— pero los UUID de contratos
 * circulan en enlaces internos y en la ficha del colaborador. Era la única fuga de compensación
 * alcanzable del módulo.
 *
 * ── Un doble que SÍ filtra ──
 *
 * El doble compartido del repo ignora los filtros a propósito, para probar el doble cerrojo en
 * memoria. Acá no hay doble cerrojo: el corte de empresa vive en la CONSULTA. Con un doble que no
 * filtra, este test pasaría aunque el arreglo no existiera. Es el mismo molde que
 * `lib/rrhh/saldo-server.test.ts`, por la misma razón.
 */

type Fila = Record<string, unknown>
const e = vi.hoisted(() => ({ tablas: {} as Record<string, Fila[]> }))

vi.mock('@/lib/supabase/server', () => {
  class Consulta {
    private filtros: ((f: Fila) => boolean)[] = []
    constructor(private readonly tabla: string) {}
    select() { return this }
    eq(c: string, v: unknown) { this.filtros.push(f => f[c] === v); return this }
    in(c: string, v: unknown[]) { this.filtros.push(f => v.includes(f[c])); return this }
    order() { return this }
    limit() { return this }
    private filas() {
      return (e.tablas[this.tabla] ?? []).filter(f => this.filtros.every(p => p(f)))
    }
    maybeSingle() { return Promise.resolve({ data: this.filas()[0] ?? null, error: null }) }
    then(ok?: (r: unknown) => unknown, ko?: (x: unknown) => unknown) {
      return Promise.resolve({ data: this.filas(), error: null }).then(ok, ko)
    }
  }
  return { getSupabase: () => ({ from: (t: string) => new Consulta(t) }) }
})

const { getContratoDocumento } = await import('./contratos-documento-server')

const A = 'empresa-a'
const B = 'empresa-b'
const ANA = 'ana-de-a'
const BETO = 'beto-de-b'
const CONTRATO_DE_A = 'contrato-de-ana'
const CONTRATO_DE_B = 'contrato-de-beto'

beforeEach(() => {
  e.tablas = {
    employees: [
      { id: ANA, empresa_id: A },
      { id: BETO, empresa_id: B },
    ],
    // Desde el PR 2A las dos tablas llevan `empresa_id`, así que el doble también: el corte de
    // empresa ya no se hace leyendo al dueño después, se hace EN LA CONSULTA.
    rrhh_contratos: [
      { id: CONTRATO_DE_A, employee_id: ANA, empresa_id: A },
      { id: CONTRATO_DE_B, employee_id: BETO, empresa_id: B },
    ],
    rrhh_contratos_documento: [
      { contrato_id: CONTRATO_DE_A, cuerpo: 'Sueldo de Ana', estado: 'firmado', empresa_id: A },
      { contrato_id: CONTRATO_DE_B, cuerpo: 'Sueldo de Beto', estado: 'firmado', empresa_id: B },
    ],
  }
})

describe('getContratoDocumento', () => {
  it('con el ámbito de una empresa, el contrato de OTRA no sale', async () => {
    // El caso de la fuga: alcance 'todos' pasa `alcanzaA` con el id de Beto, y el permiso de
    // compensación está. Lo único que lo corta es el ámbito.
    const doc = await getContratoDocumento(ambitoUna(A), alcanceTodos(), true, CONTRATO_DE_B)
    expect(doc).toBeNull()
  })

  it('el contrato de la propia empresa sí sale', async () => {
    // Sin esto, el test de arriba pasaría con una función que devuelve null siempre.
    const doc = await getContratoDocumento(ambitoUna(A), alcanceTodos(), true, CONTRATO_DE_A)
    expect(doc).not.toBeNull()
    expect((doc as { cuerpo: string }).cuerpo).toBe('Sueldo de Ana')
  })

  it('en consolidado sale el de las dos, porque el consolidado ES una lista de empresas propias', async () => {
    const deA = await getContratoDocumento(ambitoVarias([A, B]), alcanceTodos(), true, CONTRATO_DE_A)
    const deB = await getContratoDocumento(ambitoVarias([A, B]), alcanceTodos(), true, CONTRATO_DE_B)
    expect(deA).not.toBeNull()
    expect(deB).not.toBeNull()
  })

  it('el ámbito se aplica ADEMÁS del alcance, no en vez de él', async () => {
    // La otra mitad de la propiedad. El test de arriba prueba que el ámbito corta donde el alcance
    // no llega; este prueba que no se lo comió: el documento es de MI empresa —el filtro de la
    // consulta lo deja pasar— y Ana está FUERA de mi equipo. Si al bajar el corte de empresa a la
    // consulta alguien hubiera quitado el `alcanzaA`, esto saldría.
    const doc = await getContratoDocumento(
      ambitoUna(A), alcanceEquipo([BETO]), true, CONTRATO_DE_A,
    )
    expect(doc).toBeNull()
  })

  it('con el alcance puesto sobre la persona correcta, sí sale', async () => {
    // El control del de arriba: sin esto, pasaría con un `alcanzaA` que devolviera false siempre.
    const doc = await getContratoDocumento(ambitoUna(A), alcanceEquipo([ANA]), true, CONTRATO_DE_A)
    expect(doc).not.toBeNull()
  })

  it('sin permiso de compensación no sale ninguno, y no se paga ninguna lectura', async () => {
    // El corte de compensación va PRIMERO a propósito: un rol sin ese permiso no tiene por qué
    // pagar una consulta. Si alguien mueve el corte del ámbito antes, este test sigue en verde
    // pero el de abajo no.
    expect(await getContratoDocumento(ambitoUna(A), alcanceTodos(), false, CONTRATO_DE_A)).toBeNull()
  })

  it('el corte de compensación sigue siendo el primero, y el de empresa está en la consulta', () => {
    // La propiedad no cambió con el PR 2A; cambió dónde vive el corte de empresa. Antes era una
    // lectura del dueño con `empresaDelColaborador` DESPUÉS de traer el documento —la fila con el
    // salario salía de la base y se descartaba acá—. Ahora `rrhh_contratos_documento` tiene
    // columna propia y el corte lo hace `db.tabla`, así que el cuerpo ya no sale.
    const codigo = readFileSync('lib/rrhh/contratos-documento-server.ts', 'utf8')
      .split('export async function getContratoDocumento')[1]!
      .split('\n}')[0]!
    const compensacion = codigo.indexOf('if (!puedeVerCompensacion) return null')
    const lectura = codigo.indexOf("db\n    .tabla('rrhh_contratos_documento'")
    expect(compensacion, 'se perdió el corte de compensación').toBeGreaterThan(-1)
    expect(lectura, 'la lectura del documento volvió a saltarse el cliente con ámbito').toBeGreaterThan(-1)
    expect(compensacion, 'el corte barato va antes que la lectura').toBeLessThan(lectura)
    expect(codigo, 'el alcance se quedó ADEMÁS del ámbito, no en vez').toContain('alcanzaA(alcance, dueno)')
  })
})

describe('la página de imprimir pasa el ámbito', () => {
  /** Sin comentarios: lo que un comentario nombre no se ejecuta. Convención del repo. */
  const codigo = (ruta: string) =>
    readFileSync(ruta, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/[^\n]*$/gm, '')

  it('la ruta /contratos/[id]/imprimir llama con ámbito', () => {
    // Este es el test que impide que alguien vuelva a destructurar solo { perms, alcance }: es la
    // página por la que la fuga era alcanzable.
    const fuente = codigo('app/portales/rrhh/contratos/[id]/imprimir/page.tsx')
    expect(fuente).toMatch(/getContratoDocumento\(\s*ambito\s*,/)
    expect(fuente, 'el ámbito tiene que venir del guard, no de otro lado').toContain('await requireRrhhPerms()')
  })

  it('la ficha del colaborador también', () => {
    const fuente = codigo('app/portales/rrhh/colaboradores/[id]/page.tsx')
    expect(fuente).toMatch(/getContratoDocumento\(\s*ambito\s*,/)
  })
})
