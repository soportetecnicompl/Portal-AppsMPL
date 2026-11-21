import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/**
 * El registro de migraciones corridas no se queda a medias.
 *
 * `docs/operacion/migraciones-corridas.md` responde «¿esta migración está aplicada en la nube?».
 * Vale solo si se cumplen dos cosas, y las dos se pierden sin que nadie lo note:
 *
 *  1. Que tenga una fila por migración. Una migración nueva sin fila es una cuyo estado nadie va a
 *     poder responder — y nadie se entera hasta que hace falta decidir un despliegue.
 *  2. Que un `corrió` venga con su acta llena. Un «corrió» sin fecha, sin quién y sin qué se
 *     observó es una casilla marcada de memoria, que es exactamente lo que este registro viene a
 *     reemplazar. Las dos plantillas de verificación de los Incrementos 1 y 2 llevan desde
 *     septiembre con Fecha, Quién probó y Commit en blanco: el formulario existía y nadie lo llenó.
 *
 * El criterio de qué es una migración es el mismo que usa `scripts/pruebas/db.mjs` para decidir
 * qué aplica la CLI: `/^\d+_.+\.sql$/`. Así los `verificar-*`, `contar-*` y `reverso-*` quedan
 * fuera solos, sin una segunda lista que mantener en paralelo.
 */

const REGISTRO = join(process.cwd(), 'docs', 'operacion', 'migraciones-corridas.md')
const DIR = join(process.cwd(), 'supabase', 'migrations')

const ESTADOS = ['corrió', 'falta', 'sin confirmar']

function migraciones(): string[] {
  return readdirSync(DIR)
    .filter(f => /^\d+_.+\.sql$/.test(f) && !esCopiaDeConflicto(f))
    .sort()
}

interface Fila {
  migracion: string
  estado: string
  fecha: string
  quien: string
  commit: string
  observado: string
}

function filas(): Fila[] {
  return readFileSync(REGISTRO, 'utf8')
    .split('\n')
    .filter(l => /^\|\s*`/.test(l))
    .map(l => {
      const c = l.split('|').map(x => x.trim())
      return {
        migracion: c[1]!.replace(/`/g, ''),
        estado: c[2]!,
        fecha: c[3]!,
        quien: c[4]!,
        commit: c[5]!,
        observado: c[6] ?? '',
      }
    })
}

const vacio = (v: string) => v === '' || /^_+$/.test(v)

describe('el registro de migraciones corridas', () => {
  it('encuentra filas y migraciones de verdad', () => {
    // Sin esto, todo lo de abajo pasaría por vacío si cambiara el formato de la tabla.
    expect(filas().length).toBeGreaterThan(50)
    expect(migraciones().length).toBeGreaterThan(50)
  })

  it('tiene una fila por migración, y ninguna de más', () => {
    const enRegistro = filas().map(f => f.migracion).sort()
    const enDisco = migraciones()

    const faltan = enDisco.filter(m => !enRegistro.includes(m))
    expect(
      faltan,
      `estas migraciones no tienen fila en el registro:\n${faltan.join('\n')}\n\n` +
        `Agregá una fila con estado «sin confirmar» y el acta en blanco. El estado se resuelve ` +
        `corriendo supabase/migrations/verificar-estado-base.sql, que contesta las 62 de una vez.`,
    ).toEqual([])

    const sobran = enRegistro.filter(m => !enDisco.includes(m))
    expect(sobran, `el registro nombra migraciones que ya no existen:\n${sobran.join('\n')}`).toEqual([])
  })

  it('ninguna fila repite una migración', () => {
    const vistas = filas().map(f => f.migracion)
    expect(vistas.length).toBe(new Set(vistas).size)
  })

  it('todo estado es uno de los tres', () => {
    const raros = filas().filter(f => !ESTADOS.includes(f.estado))
    expect(
      raros.map(f => `${f.migracion}: «${f.estado}»`),
      `estados válidos: ${ESTADOS.join(', ')}`,
    ).toEqual([])
  })

  it('ningún «corrió» tiene el acta a medias', () => {
    const malas = filas()
      .filter(f => f.estado === 'corrió')
      .filter(f => vacio(f.fecha) || vacio(f.quien) || vacio(f.commit) || vacio(f.observado))
    expect(
      malas.map(f => f.migracion),
      `un «corrió» sin acta llena es una casilla marcada de memoria, que es lo que este registro ` +
        `viene a reemplazar. Los cuatro campos son obligatorios, y «qué se observó» no es un visto ` +
        `bueno: es lo que la persona vio, con números si los hubo.`,
    ).toEqual([])
  })

  it('el registro manda correr el verificador, y no llenarlo de memoria', () => {
    const texto = readFileSync(REGISTRO, 'utf8')
    expect(texto).toContain('verificar-estado-base.sql')
    expect(texto).toContain('gramatica-del-acta.md')
  })
})
