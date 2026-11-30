import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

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
