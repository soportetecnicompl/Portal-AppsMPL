import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { almacen, doble } from './tramites/doble-supabase'

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./tramites/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('./guard', async () => {
  const { buildPerms } = await import('./permissions')
  const { alcanceTodos } = await import('./alcance')
  const { ambitoUna } = await import('@/lib/empresas/ambito')
  return {
    requireRrhhPerms: async () => ({
      email: 'rrhh@mpl.hn',
      perms: buildPerms('admin_rrhh'),
      alcance: alcanceTodos(),
      ambito: ambitoUna('emp-mpl'),
    }),
    miColaboradorId: async () => null,
  }
})

const { registrarDocumento } = await import('./documentos-actions')
const { rutaDocumento } = await import('./documentos')

/**
 * Propiedades estructurales del archivo de acciones de documentos que el compilador no ve.
 *
 * El flujo de subida firmada tiene una consecuencia incómoda: el navegador habla DIRECTO con el
 * bucket, así que al registrar, el servidor recibe un path y unos metadatos que el cliente pudo
 * manipular. Las dos defensas que lo cubren son fáciles de escribir y fáciles de olvidar — se
 * olvidan el día que alguien agrega una acción nueva copiando otra a medias.
 *
 * ── Lo que NO está acá ──
 * El comportamiento con ámbito vive en `lib/rrhh/documentos-ambito.test.ts`, que ejercita las
 * acciones de verdad contra un doble. Acá se quedan las propiedades que no tienen forma de
 * comportamiento observable: en qué ORDEN decide cada acción, y con qué.
 *
 * ── Una advertencia que este archivo se ganó ──
 * Un test estructural que busca una cadena y hace `continue` —o `indexOf` sin comprobar el −1—
 * pasa a VERDE el día que la cadena desaparece, afirmando nada. Le pasó a dos de los de abajo con
 * el PR 2A: `.insert(` y `.delete()` se fueron al migrar al cliente con ámbito, y los dos tests
 * siguieron en verde. Por eso ahora cada efecto que se busca tiene que ENCONTRARSE.
 */
describe('las defensas de las acciones de documentos', () => {
  const fuente = readFileSync('lib/rrhh/documentos-actions.ts', 'utf8')

  function bloque(nombre: string): string {
    const i = fuente.indexOf(`export async function ${nombre}`)
    expect(i, `no existe la acción ${nombre}`).toBeGreaterThan(-1)
    const j = fuente.indexOf('\nexport async function ', i + 1)
    return fuente.slice(i, j === -1 ? undefined : j)
  }

  /** Sin comentarios: lo que un comentario nombre no lo ejecuta nadie. Convención del repo. */
  const codigo = (texto: string) =>
    texto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/[^\n]*$/gm, '')

  it('registrarDocumento comprueba la forma del path Y la pertenencia', () => {
    const b = bloque('registrarDocumento')
    expect(b, 'falta formaValidaDePath').toContain('formaValidaDePath(')
    expect(b, 'falta perteneceAlColaborador').toContain('perteneceAlColaborador(')
  })

  it('registrarDocumento verifica el objeto real del bucket', () => {
    expect(bloque('registrarDocumento'), 'falta verificarObjetoSubido')
      .toContain('verificarObjetoSubido(')
  })

  /**
   * El orden importa: no tiene sentido preguntarle al bucket por un path que ya sabemos inválido,
   * y peor, `verificarObjetoSubido` recibe el path del cliente — validarlo después sería
   * validarlo tarde.
   */
  it('valida el path ANTES de tocar el bucket', () => {
    const b = bloque('registrarDocumento')
    expect(b.indexOf('perteneceAlColaborador(')).toBeLessThan(b.indexOf('verificarObjetoSubido('))
  })

  it('el path lo construye el servidor, no lo recibe del cliente', () => {
    const b = bloque('crearUrlSubida')
    expect(b, 'el path debe salir de rutaDocumento con un uuid del servidor').toContain('rutaDocumento(')
    expect(b).toContain('randomUUID()')
  })

  /**
   * `exigir` es los TRES cortes —permiso, alcance y ámbito— y el que resuelve la empresa de la
   * persona. Un efecto antes de él es un efecto sin ninguno de los tres.
   *
   * El efecto de cada acción se nombra una por una y tiene que estar: la versión anterior de este
   * test recorría una lista con `continue`, y cuando `.insert(` y `.delete(` desaparecieron al
   * migrar, siguió en verde comprobando solo `.storage`.
   */
  it('toda acción llama al guard antes de escribir o de tocar el bucket', () => {
    const EFECTOS: Record<string, string[]> = {
      crearUrlSubida: ['.storage'],
      registrarDocumento: ['verificarObjetoSubido(', '.insertarEnEmpresa('],
      eliminarDocumento: ['.tabla(', '.borrarConCodigo(', '.storage'],
      obtenerUrlDescarga: ['.tabla(', 'urlDeDescarga('],
    }
    for (const [nombre, efectos] of Object.entries(EFECTOS)) {
      const b = bloque(nombre)
      // `obtenerUrlDescarga` no edita nada, así que no pasa por `exigir`: su corte es el guard
      // directo más el ámbito en la consulta.
      const posGuard = nombre === 'obtenerUrlDescarga'
        ? b.indexOf('await requireRrhhPerms(')
        : b.indexOf('await exigir(')
      expect(posGuard, `${nombre} no llama al guard`).toBeGreaterThan(-1)
      for (const efecto of efectos) {
        const pos = b.indexOf(efecto)
        expect(pos, `${nombre}: desapareció el efecto ${efecto} — ¿se migró sin actualizar este test?`)
          .toBeGreaterThan(-1)
        expect(posGuard, `${nombre}: ${efecto} aparece antes del guard`).toBeLessThan(pos)
      }
    }
  })

  /**
   * El tercer corte, el que `alcanzaA` NO hace. Sin él, un `admin_rrhh` de AISA con alcance
   * 'todos' firma una URL de subida a la carpeta de alguien de MPL y le cuelga un documento: eso
   * no lo cierra ninguna consulta, porque `crearUrlSubida` no consulta ninguna tabla.
   */
  it('exigir resuelve la empresa de la persona, y no solo su alcance', () => {
    const e = fuente.slice(fuente.indexOf('async function exigir'), fuente.indexOf('export async function'))
    expect(e, 'exigir dejó de resolver la persona con ámbito').toContain('empresaDelColaborador(')
    expect(e, 'la lectura tiene que ir por el cliente con ámbito').toContain('clienteConAmbito(ambito)')
    const alcance = e.indexOf('alcanzaA(')
    const empresa = e.indexOf('empresaDelColaborador(')
    expect(alcance, 'se perdió el corte de alcance').toBeGreaterThan(-1)
    expect(alcance, 'el corte barato va antes que la lectura').toBeLessThan(empresa)
  })

  /** La franja del consolidado dice «solo lectura». Las tres que escriben lo cumplen; la que lee, no. */
  it('las acciones que escriben rechazan el consolidado, y la descarga no', () => {
    for (const nombre of ['crearUrlSubida', 'registrarDocumento', 'eliminarDocumento']) {
      expect(codigo(bloque(nombre)), `${nombre} escribe en consolidado`)
        .toContain('motivoSinEmpresaActiva(')
    }
    expect(codigo(bloque('obtenerUrlDescarga')), 'bajar un documento es leer, y en consolidado se lee')
      .not.toContain('motivoSinEmpresaActiva(')
  })

  /**
   * El borrado relee el path de la BASE. Si lo recibiera del cliente, el borrado podría apuntar a
   * cualquier objeto del bucket — incluido el de otro colaborador.
   */
  it('eliminarDocumento relee el path de la base, con ámbito, y no lo recibe por parámetro', () => {
    const b = bloque('eliminarDocumento')
    expect(b, 'la relectura volvió a saltarse el cliente con ámbito')
      .toContain(".tabla('rrhh_documentos', 'storage_path,employee_id,tramite_id')")
    const firma = b.slice(0, b.indexOf('{'))
    expect(firma, 'la firma no debe aceptar un storagePath').not.toContain('storagePath')
  })

  it('eliminarDocumento borra la fila antes del objeto', () => {
    const b = bloque('eliminarDocumento')
    const fila = b.indexOf('.borrarConCodigo(')
    const objeto = b.indexOf('.remove(')
    // Las dos posiciones se comprueban: con `indexOf` a secas, un −1 es menor que cualquier cosa y
    // el test pasaría sobre un archivo que ya no borra la fila.
    expect(fila, 'se perdió el borrado de la fila').toBeGreaterThan(-1)
    expect(objeto, 'se perdió el borrado del objeto').toBeGreaterThan(-1)
    expect(fila).toBeLessThan(objeto)
  })

  /**
   * El 23503 es la constancia de una amonestación: la base se niega a borrarla con `on delete
   * restrict`, y sin traducción la persona ve el nombre de un constraint. `db.borrar` colapsa el
   * SQLSTATE a un mensaje; `borrarConCodigo` existe para no perderlo.
   */
  it('eliminarDocumento conserva el SQLSTATE para traducir el 23503', () => {
    const b = bloque('eliminarDocumento')
    expect(b, 'con db.borrar el código se pierde y el mensaje de la amonestación muere')
      .toContain('.borrarConCodigo(')
    expect(b).toContain("codigo === '23503'")
  })
})

/**
 * Una tarea de subida de un proceso cuelga su documento por `proceso_tarea_id`. El id lo manda el
 * cliente, así que el servidor comprueba que la tarea es de un proceso de ESE colaborador y que es
 * de clase `subida`; el `tipo` del documento sale de la tarea, no de lo que diga el cliente.
 */
describe('registrarDocumento con procesoTareaId', () => {
  const ANA = '11111111-1111-4111-8111-111111111111'
  const OTRA = '99999999-9999-4999-8999-999999999999'
  const TAREA = '55555555-5555-4555-8555-555555555555'
  const PATH = rutaDocumento(ANA, 'dni.pdf', '33333333-3333-4333-8333-333333333333')

  const datos = (extra: Record<string, unknown> = {}) => ({
    storagePath: PATH, nombreOriginal: 'dni.pdf', tipoMime: 'application/pdf', bytes: 1000,
    tipo: 'otro', procesoTareaId: TAREA, ...extra,
  })
  const tarea = (clase: string, employeeId: string, tipoDocumento: string | null = 'identidad') =>
    doble.lecturas.set('rrhh_proceso_tareas', {
      data: [{ clase, tipo_documento: tipoDocumento, proceso: { employee_id: employeeId } }], error: null,
    })

  beforeEach(() => {
    doble.reiniciar()
    almacen.reiniciar()
    doble.lecturas.set('employees', { data: [{ empresa_id: 'emp-mpl' }], error: null })
    almacen.listado = [{ name: PATH.slice(PATH.lastIndexOf('/') + 1), metadata: { size: 1000, mimetype: 'application/pdf' } }]
  })

  it('una tarea de un proceso de otro colaborador falla y no inserta', async () => {
    tarea('subida', OTRA)
    const r = await registrarDocumento(ANA, datos())
    expect(r.ok).toBe(false)
    expect(doble.de('rrhh_documentos', 'insert')).toEqual([])
  })

  it('una tarea que no existe falla y no inserta', async () => {
    doble.lecturas.set('rrhh_proceso_tareas', { data: [], error: null })
    expect((await registrarDocumento(ANA, datos())).ok).toBe(false)
    expect(doble.de('rrhh_documentos', 'insert')).toEqual([])
  })

  it('una tarea que no es de subida falla y no inserta', async () => {
    tarea('declarativa', ANA)
    const r = await registrarDocumento(ANA, datos())
    expect(r.ok).toBe(false)
    expect(doble.de('rrhh_documentos', 'insert')).toEqual([])
  })

  it('una tarea válida inserta con proceso_tarea_id y el tipo de la tarea, no el del cliente', async () => {
    tarea('subida', ANA, 'identidad')
    expect((await registrarDocumento(ANA, datos({ tipo: 'otro' }))).ok).toBe(true)
    const [alta] = doble.de('rrhh_documentos', 'insert')
    expect(alta!.payload).toEqual(expect.objectContaining({
      employee_id: ANA, proceso_tarea_id: TAREA, tipo: 'identidad',
    }))
  })

  it('descargo_firmado no se puede subir a mano: lo crea solo la firma electrónica', async () => {
    const r = await registrarDocumento(ANA, datos({ procesoTareaId: undefined, tipo: 'descargo_firmado' }))
    expect(r.ok).toBe(false)
    expect(doble.de('rrhh_documentos', 'insert')).toEqual([])
  })

  it('tampoco por una tarea cuyo tipo_documento sea descargo_firmado', async () => {
    tarea('subida', ANA, 'descargo_firmado')
    expect((await registrarDocumento(ANA, datos())).ok).toBe(false)
    expect(doble.de('rrhh_documentos', 'insert')).toEqual([])
  })

  it('sin procesoTareaId no se lee la tarea y no se guarda proceso_tarea_id', async () => {
    expect((await registrarDocumento(ANA, datos({ procesoTareaId: undefined }))).ok).toBe(true)
    expect(doble.de('rrhh_proceso_tareas', 'select')).toEqual([])
    const [alta] = doble.de('rrhh_documentos', 'insert')
    expect(Object.keys(alta!.payload as object)).not.toContain('proceso_tarea_id')
  })
})

describe('registrarDocumento con dato requerido (número de afiliación)', () => {
  const ANA = '11111111-1111-4111-8111-111111111111'
  const TAREA = '55555555-5555-4555-8555-555555555555'
  const PATH = rutaDocumento(ANA, 'carnet.pdf', '33333333-3333-4333-8333-333333333333')

  const datos = (extra: Record<string, unknown> = {}) => ({
    storagePath: PATH, nombreOriginal: 'carnet.pdf', tipoMime: 'application/pdf', bytes: 1000,
    tipo: 'otro', procesoTareaId: TAREA, ...extra,
  })
  const tarea = (datoRequerido: string | null) =>
    doble.lecturas.set('rrhh_proceso_tareas', {
      data: [{
        clase: 'subida', tipo_documento: 'carnet_ihss', dato_requerido: datoRequerido,
        proceso: { employee_id: ANA },
      }],
      error: null,
    })

  beforeEach(() => {
    doble.reiniciar()
    almacen.reiniciar()
    doble.lecturas.set('employees', { data: [{ empresa_id: 'emp-mpl' }], error: null })
    almacen.listado = [{ name: PATH.slice(PATH.lastIndexOf('/') + 1), metadata: { size: 1000, mimetype: 'application/pdf' } }]
  })

  it.each([
    ['sin dato', undefined],
    ['con valor vacío', { campo: 'num_ihss', valor: '' }],
    ['con solo espacios', { campo: 'num_ihss', valor: '   ' }],
  ])('tarea que pide num_ihss %s: error y ninguna escritura', async (_n, dato) => {
    tarea('num_ihss')
    const r = await registrarDocumento(ANA, datos({ datoRequerido: dato }))
    expect(r).toEqual({ ok: false, error: 'Escribe el número de afiliación' })
    expect(doble.de('rrhh_documentos', 'insert')).toEqual([])
    expect(doble.de('rrhh_expediente', 'upsert')).toEqual([])
  })

  it('un campo distinto al que pide la tarea se rechaza', async () => {
    tarea('num_ihss')
    const r = await registrarDocumento(ANA, datos({ datoRequerido: { campo: 'num_rap', valor: '123' } }))
    expect(r.ok).toBe(false)
    expect(doble.de('rrhh_documentos', 'insert')).toEqual([])
    expect(doble.de('rrhh_expediente', 'upsert')).toEqual([])
  })

  it('más de 30 caracteres se rechaza', async () => {
    tarea('num_rap')
    const r = await registrarDocumento(ANA, datos({ datoRequerido: { campo: 'num_rap', valor: '1'.repeat(31) } }))
    expect(r.ok).toBe(false)
    expect(doble.de('rrhh_documentos', 'insert')).toEqual([])
    expect(doble.de('rrhh_expediente', 'upsert')).toEqual([])
  })

  it('con valor crea el documento y guarda el número recortado en el expediente', async () => {
    tarea('num_ihss')
    const r = await registrarDocumento(ANA, datos({ datoRequerido: { campo: 'num_ihss', valor: '  0801-123  ' } }))
    expect(r.ok).toBe(true)
    expect(doble.de('rrhh_documentos', 'insert')).toHaveLength(1)
    const [exp] = doble.de('rrhh_expediente', 'upsert')
    expect(exp!.payload).toEqual(expect.objectContaining({
      employee_id: ANA, num_ihss: '0801-123', actualizado_por_email: 'rrhh@mpl.hn',
    }))
  })

  it('guarda num_rap cuando la tarea pide num_rap', async () => {
    tarea('num_rap')
    expect((await registrarDocumento(ANA, datos({ datoRequerido: { campo: 'num_rap', valor: 'R-9' } }))).ok).toBe(true)
    const [exp] = doble.de('rrhh_expediente', 'upsert')
    expect(exp!.payload).toEqual(expect.objectContaining({ employee_id: ANA, num_rap: 'R-9' }))
  })

  it('si el expediente no se puede guardar, falla y no crea el documento', async () => {
    tarea('num_ihss')
    doble.escrituras.set('rrhh_expediente', { data: null, error: { message: 'boom' } })
    const r = await registrarDocumento(ANA, datos({ datoRequerido: { campo: 'num_ihss', valor: '123' } }))
    expect(r.ok).toBe(false)
    expect(doble.de('rrhh_documentos', 'insert')).toEqual([])
  })

  it('una tarea sin dato_requerido no toca el expediente aunque el cliente mande un dato', async () => {
    tarea('')
    expect((await registrarDocumento(ANA, datos({ datoRequerido: { campo: 'num_ihss', valor: '123' } }))).ok).toBe(true)
    expect(doble.de('rrhh_expediente', 'upsert')).toEqual([])
  })
})
