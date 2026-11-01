import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/**
 * El motor es puro, y esto lo mantiene así.
 *
 * Es fácil que dentro de seis meses alguien necesite "un dato más" y lo consulte desde acá. El día
 * que eso pase, el motor deja de poder probarse contra la ley sin base de datos, y los casos de
 * `casos-ley.test.ts` dejan de valer. Este test lo impide antes de que se vuelva costumbre.
 *
 * Comprueba COMPORTAMIENTO textual, igual que los guardianes de `lib/empresas/tablas.test.ts`: mira
 * lo que el archivo importa, no lo que hace.
 */

const DIR = 'lib/rrhh/planilla/motor'

const archivosDelMotor = () =>
  readdirSync(DIR).filter(
    f => f.endsWith('.ts') && !f.endsWith('.test.ts') && !esCopiaDeConflicto(f),
  )

describe('el motor no hace IO', () => {
  it('ningun archivo del motor importa supabase', () => {
    for (const f of archivosDelMotor()) {
      const fuente = readFileSync(`${DIR}/${f}`, 'utf8')
      expect(fuente.includes('supabase'), `${DIR}/${f} importa supabase`).toBe(false)
    }
  })

  it('ningun archivo del motor lee la fecha de hoy', () => {
    for (const f of archivosDelMotor()) {
      const fuente = readFileSync(`${DIR}/${f}`, 'utf8')
      expect(fuente.includes('new Date()'), `${DIR}/${f} lee la fecha de hoy`).toBe(false)
      expect(fuente.includes('Date.now()'), `${DIR}/${f} lee la fecha de hoy`).toBe(false)
    }
  })

  it('hay al menos un archivo que revisar, para que el test no pase por vacio', () => {
    expect(archivosDelMotor().length).toBeGreaterThan(0)
  })
})
