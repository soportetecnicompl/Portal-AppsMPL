import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { almacen, doble } from './tramites/doble-supabase'

/**
 * Las altas del expediente, con ámbito de empresa (PR 2A).
 *
 * ── Qué prueba este archivo y qué NO ──
 *
 * `documentos-server.test.ts` prueba el lado de la LECTURA con un doble que SÍ filtra: el documento
 * de otra empresa no sale y no se firma.
 *
 * Acá va el lado de la ESCRITURA, con el doble compartido —el que ignora los filtros y los ANOTA—,
 * porque lo que se afirma es sobre la CONSULTA y el PAYLOAD, no sobre su resultado. Un doble que
 * filtra no podría distinguir «filtró bien» de «no había nada que devolver».
 *
 * Las cuatro propiedades:
 *
 *  1. En consolidado no se escribe. Y tampoco se FIRMA una URL de subida: sin ese segundo corte la
 *     persona sube el archivo y recién falla al registrarlo, dejando un objeto huérfano en el
 *     bucket por intento. Es el mismo razonamiento —y el mismo comentario— que `crearUrlSubidaBoleta`.
 *  2. El documento nace con la empresa DE LA PERSONA, no con la activa de la franja. No es un
 *     matiz: el chequeo 4 del verificador de la migración exige que `rrhh_documentos.empresa_id`
 *     sea el de su `employee_id`, y nada en la base lo sostiene (no hay clave foránea compuesta).
 *  3. Un `employeeId` de otra empresa no pasa, ni para firmar ni para escribir. Es el corte que
 *     `alcanzaA` NO hace y que ninguna consulta de `rrhh_documentos` podía hacer por él:
 *     `crearUrlSubida` no consulta ninguna tabla, solo habla con el bucket.
 *  4. El `empresa_id` lo pone el envoltorio y pisa cualquiera que venga en la fila.
 */

const MPL = 'emp-mpl'
const AISA = 'emp-aisa'
const ANA = '11111111-1111-4111-8111-111111111111'   // de MPL
const BETO = '22222222-2222-4222-8222-222222222222'  // de AISA

const m = vi.hoisted(() => ({ consolidado: false }))

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./tramites/doble-supabase')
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
      // 'todos' a propósito: es el alcance que NO protege de otra empresa, el de la fuga H2.
      alcance: alcanceTodos(),
      ambito: m.consolidado ? ambitoVarias([MPL, AISA]) : ambitoUna(MPL),
    }),
    miColaboradorId: async () => null,
  }
})

const { crearUrlSubida, registrarDocumento } = await import('./documentos-actions')
const { rutaDocumento } = await import('./documentos')

const CONSOLIDADO =
  'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar'
const FUERA = 'Ese colaborador está fuera de tu alcance'

const PATH = rutaDocumento(ANA, 'carnet.pdf', '33333333-3333-4333-8333-333333333333')

function datos(extra: Record<string, unknown> = {}) {
  return {
    storagePath: PATH,
    nombreOriginal: 'carnet.pdf',
    tipoMime: 'application/pdf',
    bytes: 1000,
    tipo: 'identidad',
    ...extra,
  }
}

beforeEach(() => {
  m.consolidado = false
  doble.reiniciar()
  almacen.reiniciar()
  // `exigir` resuelve la empresa de la persona leyendo `employees` CON ámbito. Ana es de MPL.
  doble.lecturas.set('employees', { data: [{ empresa_id: MPL }], error: null })
  // `verificarObjetoSubido` mira el objeto real del bucket: tiene que coincidir con lo declarado.
  almacen.listado = [{ name: PATH.slice(PATH.lastIndexOf('/') + 1), metadata: { size: 1000, mimetype: 'application/pdf' } }]
})

describe('en consolidado no se escribe', () => {
  it('registrarDocumento no inserta, y no le pregunta nada al bucket', async () => {
    m.consolidado = true
    expect(await registrarDocumento(ANA, datos())).toEqual({ ok: false, error: CONSOLIDADO })
    expect(doble.escriturasHechas()).toEqual([])
    expect(almacen.listados, 'se verificó un objeto para una escritura que no iba a ocurrir').toEqual([])
  })

  it('crearUrlSubida tampoco firma: si no, queda un objeto huérfano en el bucket', async () => {
    m.consolidado = true
    expect(await crearUrlSubida(ANA, 'carnet.pdf', 'application/pdf', 1000))
      .toEqual({ ok: false, error: CONSOLIDADO })
    expect(almacen.urlsDeSubida).toEqual([])
  })

  it('con una empresa activa, las dos SÍ llegan', async () => {
    // Sin esto, los dos de arriba pasarían con acciones que devuelven el mismo error siempre.
    expect((await crearUrlSubida(ANA, 'carnet.pdf', 'application/pdf', 1000)).ok).toBe(true)
    expect(almacen.urlsDeSubida).toHaveLength(1)
    expect((await registrarDocumento(ANA, datos())).ok).toBe(true)
    expect(doble.de('rrhh_documentos', 'insert')).toHaveLength(1)
  })
})

describe('el documento nace en la empresa de la PERSONA', () => {
  it('el insert lleva el empresa_id que salió de leer employees con ámbito', async () => {
    expect((await registrarDocumento(ANA, datos())).ok).toBe(true)
    const [alta] = doble.de('rrhh_documentos', 'insert')
    expect(alta!.payload).toEqual(expect.objectContaining({
      employee_id: ANA, empresa_id: MPL, tipo: 'identidad', storage_path: PATH,
    }))
  })

  it('la lectura de employees que la resuelve va ACOTADA por empresa', async () => {
    await registrarDocumento(ANA, datos())
    const [lectura] = doble.de('employees', 'select')
    expect(lectura, 'exigir dejó de resolver la persona').toBeDefined()
    expect(lectura!.filtros, 'la persona se resolvió sin ámbito: no corta nada')
      .toContain(`eq:empresa_id=${MPL}`)
  })

  /**
   * El cuarto test que el plan pedía —«el documento nuevo lleva el empresa_id del ámbito aunque el
   * llamador mande otro»— NO se puede escribir contra esta acción, y conviene decirlo en vez de
   * fingirlo. `registrarDocumento` no hace spread de `datos`: enumera campo por campo un objeto que
   * no tiene `empresa_id`, así que un llamador no puede mandarlo. Se escribió, pasó, y después la
   * mutación que lo debía matar —invertir el spread de `insertarEn` en `lib/empresas/cliente.ts`—
   * lo dejó en VERDE. Era un test que no probaba nada.
   *
   * La propiedad sí existe y sí está probada, donde se decide: `lib/empresas/cliente.test.ts`,
   * «IGNORA un empresa_id que venga en la fila» y «la empresa indicada gana sobre un empresa_id que
   * venga en la fila». Ahí la misma mutación mata cinco tests. Probarla una vez en el envoltorio
   * vale para los treinta llamadores; probarla acá habría sido probar el tipo de un parámetro.
   */
  it('el empresa_id no es un campo que la acción acepte del llamador', () => {
    // Lo que sí se puede afirmar desde acá: que la acción no empezó a hacer spread de `datos`, que
    // es lo que volvería alcanzable el caso de arriba.
    const fuente = readFileSync('lib/rrhh/documentos-actions.ts', 'utf8')
    const bloque = fuente.slice(fuente.indexOf('export async function registrarDocumento'))
    expect(bloque.slice(0, bloque.indexOf('\n}')), 'registrarDocumento pasó a hacer spread de datos')
      .not.toMatch(/\.\.\.datos\b/)
  })
})

describe('una persona de otra empresa no pasa, ni para firmar ni para escribir', () => {
  beforeEach(() => {
    // La lectura acotada de `employees` no encuentra a Beto: es de AISA y la franja está en MPL.
    doble.lecturas.set('employees', { data: [], error: null })
  })

  it('crearUrlSubida no firma una URL a la carpeta de alguien de otra empresa', async () => {
    // Es la mitad de la fuga que NINGUNA consulta de rrhh_documentos podía cerrar: esta acción no
    // consulta ninguna tabla. Con alcance 'todos', `alcanzaA` acepta el id de Beto.
    expect(await crearUrlSubida(BETO, 'carnet.pdf', 'application/pdf', 1000))
      .toEqual({ ok: false, error: FUERA })
    expect(almacen.urlsDeSubida, 'se firmó una subida a la carpeta de otra empresa').toEqual([])
  })

  it('registrarDocumento no escribe el documento en la empresa de la franja', async () => {
    const r = await registrarDocumento(BETO, datos({
      storagePath: rutaDocumento(BETO, 'carnet.pdf', '44444444-4444-4444-8444-444444444444'),
    }))
    expect(r).toEqual({ ok: false, error: FUERA })
    // Lo que se evita no es solo una fila de más: sería una fila con employee_id de AISA y
    // empresa_id de MPL. AISA no la vería y MPL no podría borrarla.
    expect(doble.escriturasHechas()).toEqual([])
  })
})
