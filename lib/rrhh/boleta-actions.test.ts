import { describe, it, expect, vi, beforeEach } from 'vitest'
import { doble } from './pulse/doble-supabase'
import { ANA, EMP } from './tramites/fixtures'
import { rutaDocumento } from './documentos'

/**
 * `adjuntarBoleta`: ligar la boleta a la incapacidad es una escritura ACOTADA por empresa, y una
 * incapacidad que el ámbito no alcanza no se liga ni se reporta como ligada.
 *
 * El doble de Supabase ignora los filtros y anota cada consulta; el fallo silencioso (un update
 * acotado que no toca filas contesta `error: null`) se simula devolviendo `data: []`.
 */

const m = vi.hoisted(() => ({
  consolidado: false,
  getIncapacidad: vi.fn(),
}))

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('./guard', async () => {
  const { buildPerms } = await import('./permissions')
  const { alcanceTodos } = await import('./alcance')
  const { ambitoUna: una, ambitoVarias: varias } = await import('@/lib/empresas/ambito')
  return {
    requireRrhhPerms: async () => ({
      email: 'rrhh@mpl.hn', perms: buildPerms('admin_rrhh'), alcance: alcanceTodos(),
      ambito: m.consolidado ? varias(['emp-mpl', 'emp-aisa']) : una('emp-mpl'),
    }),
    miColaboradorId: async () => null,
  }
})
vi.mock('./incapacidades-server', () => ({
  getIncapacidad: (...a: unknown[]) => m.getIncapacidad(...a),
}))
vi.mock('./documentos-server', () => ({
  BUCKET: 'rrhh-documentos',
  verificarObjetoSubido: async () => ({ ok: true }),
}))

const { adjuntarBoleta, crearUrlSubidaBoleta } = await import('./boleta-actions')

const INC = '77777777-7777-4777-8777-777777777777'
const DOC = '99999999-9999-4999-8999-999999999999'

function datos() {
  return {
    storagePath: rutaDocumento(ANA, 'boleta.pdf', '11111111-1111-4111-8111-111111111111'),
    nombreOriginal: 'boleta.pdf',
    tipoMime: 'application/pdf',
    bytes: 1000,
    fechaEmision: null,
  }
}

beforeEach(() => {
  m.consolidado = false
  m.getIncapacidad.mockReset().mockResolvedValue(
    { employee_id: '11111111-1111-4111-8111-111111111111', estado: 'registrada', boleta_documento_id: null },
  )
  doble.reiniciar()
  doble.escrituras.set('rrhh_documentos', { data: [{ id: DOC }], error: null })
  doble.escrituras.set('rrhh_incapacidades', { data: [{ id: INC }], error: null })
})

/**
 * La incapacidad se relee CON el ámbito: es lo que cierra la escritura cruzada. El alcance recorta de
 * qué PERSONAS, no de qué empresas, y `documentos` (aún sin `empresa_id`) se inserta con el
 * `employee_id` que sale de la fila: si esa fila fuera de otra empresa, el documento acabaría en el
 * expediente de alguien ajeno al ámbito. Una incapacidad que el ámbito no alcanza llega como `null`
 * y las dos acciones se detienen ANTES de firmar una URL o de insertar nada.
 */
describe('la incapacidad se lee con el ámbito', () => {
  it('las dos acciones releen la incapacidad pasando el ámbito de la sesión', async () => {
    await crearUrlSubidaBoleta(INC, 'boleta.pdf', 'application/pdf', 1000).catch(() => undefined)
    await adjuntarBoleta(INC, datos())
    expect(m.getIncapacidad).toHaveBeenCalledTimes(2)
    for (const [ambito, id] of m.getIncapacidad.mock.calls) {
      expect(ambito).toEqual(expect.objectContaining({ tipo: 'una', empresaId: EMP }))
      expect(id).toBe(INC)
    }
  })

  it('una incapacidad de otra empresa (la lectura devuelve null) no firma la URL', async () => {
    m.getIncapacidad.mockResolvedValue(null)
    const r = await crearUrlSubidaBoleta(INC, 'boleta.pdf', 'application/pdf', 1000)
    expect(r).toEqual({ ok: false, error: 'Esa incapacidad no existe' })
    expect(doble.peticiones).toEqual([])
  })

  it('una incapacidad de otra empresa no inserta el documento ni liga nada', async () => {
    m.getIncapacidad.mockResolvedValue(null)
    const r = await adjuntarBoleta(INC, datos())
    expect(r).toEqual({ ok: false, error: 'Esa incapacidad no existe' })
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('crearUrlSubidaBoleta', () => {
  it('en consolidado no firma la URL: el archivo no llega a subirse', async () => {
    m.consolidado = true
    const r = await crearUrlSubidaBoleta(INC, 'boleta.pdf', 'application/pdf', 1000)
    expect(r).toEqual({
      ok: false,
      error: 'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar',
    })
    // Si hubiera llegado a firmar, el doble (sin Storage) habría lanzado un TypeError.
    expect(doble.peticiones).toEqual([])
  })
})

describe('adjuntarBoleta', () => {
  it('liga la boleta con el update acotado por id y por la empresa del ámbito', async () => {
    expect(await adjuntarBoleta(INC, datos())).toEqual({ ok: true, id: DOC })
    const [u] = doble.de('rrhh_incapacidades', 'update')
    expect(u!.payload).toEqual({ boleta_documento_id: DOC })
    expect(u!.filtros).toEqual(expect.arrayContaining([`eq:id=${INC}`, `eq:empresa_id=${EMP}`]))
  })

  it('en consolidado no escribe NADA, ni el documento: explica por qué', async () => {
    m.consolidado = true
    expect(await adjuntarBoleta(INC, datos())).toEqual({
      ok: false,
      error: 'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar',
    })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('una incapacidad fuera del ámbito no reporta éxito', async () => {
    doble.escrituras.set('rrhh_incapacidades', { data: [], error: null })
    const r = await adjuntarBoleta(INC, datos())
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toContain('Esa incapacidad no existe o está fuera de tu ámbito')
  })

  it('el error de la base se informa y la boleta queda en el expediente', async () => {
    doble.escrituras.set('rrhh_incapacidades', { data: null, error: { message: 'boom' } })
    const r = await adjuntarBoleta(INC, datos())
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toContain('boom')
    expect(doble.de('rrhh_documentos', 'insert')).toHaveLength(1)
  })
})
