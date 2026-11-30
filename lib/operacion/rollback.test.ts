import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/**
 * El procedimiento de vuelta atrás nombra todos los reversos que existen, y vive donde se encuentra.
 *
 * Un archivo `reverso-*.sql` que el procedimiento no nombra es un archivo que no existe el día que
 * hace falta: nadie va a ponerse a leer `supabase/migrations/` a las once de la noche con el portal
 * caído. Y al revés: un procedimiento que nombra un reverso borrado manda a pegar un archivo que
 * no está.
 *
 * También se vigila que `ROLLBACK.md` siga en la RAÍZ. Antes esto vivía en la línea 1710 de
 * `PENDIENTES.md`, que tiene 1835 líneas, y por eso no lo encontraba nadie.
 */

const RAIZ = process.cwd()
const DIR = join(RAIZ, 'supabase', 'migrations')
const doc = readFileSync(join(RAIZ, 'ROLLBACK.md'), 'utf8')

// El filtro de copias de OneDrive: una `reverso-...-NEFI-PC.sql` no es un reverso del proyecto,
// y este guardián exigiría que ROLLBACK.md la nombrara. Ver lib/copias-de-conflicto.ts.
const reversos = readdirSync(DIR)
  .filter(f => /^reverso-.+\.sql$/.test(f) && !esCopiaDeConflicto(f))
  .sort()

describe('el procedimiento de vuelta atrás', () => {
  it('hay reversos de verdad', () => {
    // Sin esto, lo de abajo pasaría por vacío el día que alguien renombre los archivos.
    expect(reversos.length).toBeGreaterThan(0)
  })

  it('ROLLBACK.md nombra todos los reversos que existen', () => {
    const sinNombrar = reversos.filter(r => !doc.includes(r))
    expect(
      sinNombrar,
      `estos reversos existen y ROLLBACK.md no los nombra:\n${sinNombrar.join('\n')}\n\n` +
        `Un reverso que el procedimiento no nombra no existe cuando hace falta.`,
    ).toEqual([])
  })

  it('ROLLBACK.md no manda a pegar un reverso que ya no está', () => {
    const nombrados = [...new Set(doc.match(/reverso-[a-z0-9_]+\.sql/g) ?? [])]
    const fantasmas = nombrados.filter(n => !reversos.includes(n))
    expect(fantasmas, `ROLLBACK.md nombra reversos que no existen:\n${fantasmas.join('\n')}`).toEqual([])
  })

  it('nombra las trampas y el segundo filo de la de IT Manager', () => {
    // La de IT Manager existe desde 2026-09-11 y estuvo sin escribir hasta el 2026-11-21: el
    // procedimiento describía solo la mitad del peligro.
    expect(doc).toContain('20261101000001')
    expect(doc).toContain('20260911000001')
    // La del expediente se armó el 2026-11-30, al correr el quitar-default tras el deploy del PR 2A.
    expect(doc).toContain('20261121000002')
    // Y el segundo filo de la de IT Manager, que un reverso de defaults no arregla.
    expect(doc).toContain('licenses.company')
  })

  it('la TABLA tiene una fila por trampa armada, y las nombra', () => {
    // Buscar el número en cualquier parte del documento no sirve para esto: `20261121000002`
    // aparece también en su sección de detalle, que existe desde antes de que la trampa se
    // armara, así que un `toContain` suelto seguiría en verde con la fila borrada de la tabla.
    // Una trampa que no está en la tabla no se ve a las once de la noche: es el modo de fallo que
    // este archivo documenta y que ya costó diez semanas una vez.
    const abre = doc.indexOf('## Las tres trampas')
    const cierra = doc.indexOf('## Qué hacer')
    expect(abre, 'no se encontró el encabezado de la tabla de trampas').toBeGreaterThan(-1)
    expect(cierra, 'no se encontró la sección «Qué hacer», que cierra la tabla').toBeGreaterThan(abre)

    const filas = doc.slice(abre, cierra).split('\n').filter(l => l.startsWith('| **'))
    expect(
      filas.map(l => l.split('|')[1].trim()),
      'la tabla de trampas no tiene exactamente las tres armadas. Si se armó una cuarta, va acá y ' +
        'el número de este caso sube; si una dejó de existir, baja. Lo que no se hace es dejarla fuera.',
    ).toEqual(['**Expediente de RRHH**', '**Ausencias de RRHH**', '**IT Manager**'])
  })

  it('los reversos quedan fuera de lo que la CLI aplica como migración', () => {
    // `scripts/pruebas/db.mjs` aplica `/^\d+_.+\.sql$/`. Un reverso que empezara con un número se
    // aplicaría solo en cada reconstrucción de la base de pruebas, deshaciendo la migración que
    // revierte, y nadie entendería por qué.
    const colados = reversos.filter(r => /^\d+_/.test(r))
    expect(colados, 'un reverso no puede empezar con un número').toEqual([])
  })

  it('dice cómo se comprobó, y no solo qué hacer', () => {
    // Un procedimiento de rollback que nadie ejercitó es una hipótesis.
    expect(doc).toMatch(/Cómo sé que esto funciona/i)
  })
})
