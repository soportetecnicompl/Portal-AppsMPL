import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * Propiedades estructurales del archivo de acciones de documentos que el compilador no ve.
 *
 * El flujo de subida firmada tiene una consecuencia incómoda: el navegador habla DIRECTO con el
 * bucket, así que al registrar, el servidor recibe un path y unos metadatos que el cliente pudo
 * manipular. Las dos defensas que lo cubren son fáciles de escribir y fáciles de olvidar — se
 * olvidan el día que alguien agrega una acción nueva copiando otra a medias.
 */
describe('las defensas de las acciones de documentos', () => {
  const fuente = readFileSync('lib/rrhh/documentos-actions.ts', 'utf8')

  function bloque(nombre: string): string {
    const i = fuente.indexOf(`export async function ${nombre}`)
    expect(i, `no existe la acción ${nombre}`).toBeGreaterThan(-1)
    const j = fuente.indexOf('\nexport async function ', i + 1)
    return fuente.slice(i, j === -1 ? undefined : j)
  }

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

  it('toda acción llama al guard antes de escribir o de tocar el bucket', () => {
    for (const nombre of ['crearUrlSubida', 'registrarDocumento', 'eliminarDocumento']) {
      const b = bloque(nombre)
      const posGuard = b.indexOf('await exigir(')
      expect(posGuard, `${nombre} no llama a exigir()`).toBeGreaterThan(-1)
      for (const efecto of ['.insert(', '.delete(', '.storage']) {
        const pos = b.indexOf(efecto)
        if (pos === -1) continue
        expect(posGuard, `${nombre}: ${efecto} aparece antes del guard`).toBeLessThan(pos)
      }
    }
  })

  /**
   * El borrado relee el path de la BASE. Si lo recibiera del cliente, el borrado podría apuntar a
   * cualquier objeto del bucket — incluido el de otro colaborador.
   */
  it('eliminarDocumento relee el path de la base y no lo recibe por parámetro', () => {
    const b = bloque('eliminarDocumento')
    expect(b).toContain("select('storage_path,employee_id,tramite_id')")
    const firma = b.slice(0, b.indexOf('{'))
    expect(firma, 'la firma no debe aceptar un storagePath').not.toContain('storagePath')
  })

  it('eliminarDocumento borra la fila antes del objeto', () => {
    const b = bloque('eliminarDocumento')
    expect(b.indexOf('.delete()')).toBeLessThan(b.indexOf('.remove('))
  })
})
