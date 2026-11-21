import { describe, it, expect, vi, beforeEach } from 'vitest'
import { doble } from './pulse/doble-supabase'

/**
 * El contrato como documento, con ámbito de empresa (PR 2A).
 *
 * ── Qué prueba este archivo y qué NO ──
 *
 * `contratos-documento-server.test.ts` prueba la fuga H2 por el lado de la LECTURA, con un doble
 * que sí filtra: un documento de otra empresa no sale aunque se pase el uuid exacto.
 *
 * Acá se prueba el otro lado, el de la ESCRITURA, con el doble compartido —el que ignora los
 * filtros y los ANOTA—. Son dos instrumentos distintos a propósito:
 *
 *  · Para «la fila no sale», el doble tiene que filtrar, o el test pasaría con el arreglo
 *    desactivado.
 *  · Para «la consulta llevaba este filtro», el doble tiene que anotar, porque lo que se afirma es
 *    sobre la consulta, no sobre su resultado. Un doble que filtra no podría distinguir «filtró
 *    bien» de «no había nada que devolver».
 *
 * Las tres propiedades:
 *
 *  1. En consolidado no se escribe. Y no es un efecto colateral de `empresaParaEscribir`: a
 *     `generarContratoDocumento` le bastaría la empresa de la persona del contrato —que en
 *     consolidado está perfectamente definida— así que el insert habría funcionado en silencio
 *     desde una franja que dice «solo lectura». El corte es deliberado.
 *  2. La plantilla que se resuelve es la de la empresa DE LA PERSONA del contrato, y el filtro va
 *     EN LA CONSULTA. Es el fallo que no hace ruido: en consolidado, `.limit(1)` sobre todo el
 *     grupo elegía la plantilla más reciente de CUALQUIER empresa, y el contrato de AISA salía
 *     impreso con la razón social y el RTN de MPL Asesores. Nadie lo nota hasta que se firma.
 *  3. El documento nace con la empresa de su contrato, no con la activa de quien lo genera: es lo
 *     que mira el chequeo 5 del verificador de la migración.
 */

const MPL = 'emp-mpl'
const AISA = 'emp-aisa'
const ANA = '11111111-1111-4111-8111-111111111111'
const CONTRATO = '22222222-2222-4222-8222-222222222222'
const PLANTILLA = '33333333-3333-4333-8333-333333333333'

const m = vi.hoisted(() => ({ consolidado: false }))

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('./guard', async () => {
  const { buildPerms } = await import('./permissions')
  const { alcanceTodos } = await import('./alcance')
  const { ambitoUna, ambitoVarias } = await import('@/lib/empresas/ambito')
  return {
    requireRrhhPerms: async () => ({
      email: 'rrhh@mpl.hn',
      perms: buildPerms('admin_rrhh'),
      alcance: alcanceTodos(),
      ambito: m.consolidado ? ambitoVarias([MPL, AISA]) : ambitoUna(AISA),
    }),
    miColaboradorId: async () => ANA,
  }
})

const { generarContratoDocumento, firmarContrato, guardarPlantillaContrato } =
  await import('./contratos-documento-actions')
const { getVistaPreviaContrato } = await import('./contratos-documento-server')
const { ambitoVarias } = await import('@/lib/empresas/ambito')
const { alcanceTodos } = await import('./alcance')

const CONSOLIDADO =
  'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar'

beforeEach(() => {
  m.consolidado = false
  doble.reiniciar()
  // Ana es de AISA. Es el dato del que cuelga todo lo demás: la plantilla, la razón social y la
  // empresa del documento salen de acá, no del ámbito de quien genera.
  doble.lecturas.set('employees', {
    data: [{
      id: ANA, first_name: 'Ana', last_name: 'Fonseca', sede: 'Tegucigalpa',
      empresa_id: AISA, puesto_id: null, departamento_id: null,
    }],
    error: null,
  })
  doble.lecturas.set('rrhh_contratos', {
    data: [{
      id: CONTRATO, employee_id: ANA, tipo: 'indefinido', jornada: 'completa',
      salario_base: 30000, moneda: 'HNL', fecha_inicio: '2026-01-01', fecha_fin: null,
    }],
    error: null,
  })
  doble.lecturas.set('rrhh_expediente', {
    data: [{ identidad: '0801-1990-00001', direccion: 'Col. Palmira' }], error: null,
  })
  doble.lecturas.set('rrhh_empresas', {
    data: [{ nombre: 'AISA', razon_social: 'Aseguradora Inversiones S.A.', rtn: '08019999000019' }],
    error: null,
  })
  doble.lecturas.set('rrhh_plantillas_contrato', {
    data: [{
      id: PLANTILLA, nombre: 'Contrato indefinido', cuerpo: 'Entre {{razon_social}} y {{colaborador}}.',
      activo: true, updated_at: '2026-11-01T00:00:00Z', actualizado_por_email: 'rrhh@mpl.hn',
    }],
    error: null,
  })
  // El documento todavía no existe: `generarContratoDocumento` tiene que INSERTAR.
  doble.lecturas.set('rrhh_contratos_documento', { data: [], error: null })
})

describe('en consolidado no se escribe', () => {
  it('generar no inserta el documento, y no paga ni una lectura', async () => {
    m.consolidado = true
    expect(await generarContratoDocumento(CONTRATO)).toEqual({ ok: false, error: CONSOLIDADO })
    // Ni una petición: el corte va ANTES de leer el contrato. Si bajara después, el cuerpo con el
    // salario ya habría salido de la base para nada.
    expect(doble.peticiones).toEqual([])
  })

  it('firmar no escribe nada', async () => {
    m.consolidado = true
    expect(await firmarContrato(CONTRATO, 'Ana Fonseca')).toEqual({ ok: false, error: CONSOLIDADO })
    expect(doble.peticiones).toEqual([])
  })

  it('guardar la plantilla no escribe nada', async () => {
    m.consolidado = true
    expect(await guardarPlantillaContrato(PLANTILLA, 'otro texto')).toEqual({
      ok: false, error: CONSOLIDADO,
    })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('con una empresa activa, las tres SÍ llegan a la base', async () => {
    // Sin esto, los tres de arriba pasarían con acciones que devuelven el mismo error siempre.
    expect(await generarContratoDocumento(CONTRATO)).toEqual({ ok: true })
    expect(doble.de('rrhh_contratos_documento', 'insert')).toHaveLength(1)

    doble.reiniciar()
    doble.lecturas.set('rrhh_contratos_documento', {
      data: [{ id: 'doc-1', contrato_id: CONTRATO, estado: 'enviado' }], error: null,
    })
    doble.lecturas.set('rrhh_contratos', { data: [{ employee_id: ANA }], error: null })
    doble.lecturas.set('employees', { data: [{ first_name: 'Ana', last_name: 'Fonseca' }], error: null })
    expect(await firmarContrato(CONTRATO, 'Ana Fonseca')).toEqual({ ok: true })
    expect(doble.de('rrhh_contratos_documento', 'update')).toHaveLength(1)

    doble.reiniciar()
    expect(await guardarPlantillaContrato(PLANTILLA, 'otro texto')).toEqual({ ok: true })
    expect(doble.de('rrhh_plantillas_contrato', 'update')).toHaveLength(1)
  })
})

describe('la plantilla es la de la empresa de la persona del contrato', () => {
  it('en consolidado, la vista previa de un contrato de AISA pide la plantilla DE AISA', async () => {
    // El fallo silencioso. El ámbito de la sesión es el consolidado MPL+AISA; la plantilla NO se
    // puede elegir con ese ámbito, porque `.limit(1)` sobre las dos empresas devolvería la más
    // reciente de cualquiera de ellas. Se elige con la empresa de Ana, que sale del contrato.
    const previa = await getVistaPreviaContrato(ambitoVarias([MPL, AISA]), alcanceTodos(), CONTRATO, '2026-11-21')
    expect(previa).not.toBeNull()

    const [lectura] = doble.de('rrhh_plantillas_contrato', 'select')
    expect(lectura, 'la vista previa no leyó ninguna plantilla').toBeDefined()
    expect(lectura!.filtros, 'la plantilla se eligió sin empresa, o con la del ámbito')
      .toContain(`eq:empresa_id=${AISA}`)
    // Y no con un `in` de las dos del consolidado, que es lo que haría pasar el ámbito tal cual.
    expect(lectura!.filtros.join(' ')).not.toContain(MPL)
  })

  it('la plantilla se pide DESPUÉS del contrato, no en paralelo', async () => {
    // Si las dos lecturas volvieran a salir juntas, la plantilla se elegiría sin saber de quién es
    // el contrato — que es exactamente de dónde venía el fallo.
    await getVistaPreviaContrato(ambitoVarias([MPL, AISA]), alcanceTodos(), CONTRATO, '2026-11-21')
    const orden = doble.anotaciones.map(a => a.tabla)
    expect(orden.indexOf('rrhh_contratos')).toBeLessThan(orden.indexOf('rrhh_plantillas_contrato'))
  })
})

describe('el documento nace en la empresa de su contrato', () => {
  it('el insert lleva el empresa_id de la persona del contrato', async () => {
    expect(await generarContratoDocumento(CONTRATO)).toEqual({ ok: true })
    const [alta] = doble.de('rrhh_contratos_documento', 'insert')
    expect(alta!.payload).toEqual(expect.objectContaining({
      contrato_id: CONTRATO, plantilla_id: PLANTILLA, empresa_id: AISA, estado: 'enviado',
    }))
  })

  it('el cuerpo se resolvió con la razón social de ESA empresa', async () => {
    await generarContratoDocumento(CONTRATO)
    const [alta] = doble.de('rrhh_contratos_documento', 'insert')
    expect((alta!.payload as { cuerpo: string }).cuerpo)
      .toBe('Entre Aseguradora Inversiones S.A. y Ana Fonseca.')
  })
})
