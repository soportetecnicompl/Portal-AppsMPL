import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * Respaldo de código fuente de las tres pantallas de resultados del líder (parte 3b): quién llega a
 * cada una y con qué datos. Se leen sin comentarios para que la prosa no cuente.
 */

const leer = (ruta: string) => readFileSync(ruta, 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')

const LIDER = 'app/portales/rrhh/mis-evaluaciones/liderazgo/[cicloId]/page.tsx'
const RRHH_LISTA = 'app/portales/rrhh/evaluaciones/[cicloId]/resultados/page.tsx'
const RRHH_DETALLE = 'app/portales/rrhh/evaluaciones/[cicloId]/resultados/[liderId]/page.tsx'

describe('páginas de resultados del líder', () => {
  it('test de fuente de las tres páginas: la del líder no importa puedeAdministrarEvaluaciones ni acepta un líder por parámetro; las de RRHH llaman a la comprobación de permiso antes de cualquier lectura y no leen email del payload', () => {
    const lider = leer(LIDER)
    expect(lider).not.toMatch(/puedeAdministrarEvaluaciones/)
    expect(lider).not.toMatch(/liderId|searchParams/)
    expect(lider).not.toMatch(/getResultadosDeLiderParaRrhh|getLideresDelCiclo/)
    // Solo el ciclo viene de la URL; la persona, del correo de la sesión.
    expect(lider).toMatch(/params:\s*Promise<\{\s*cicloId:\s*string\s*\}>/)
    expect(lider).toMatch(/const\s*\{\s*email\s*\}\s*=\s*await requireRrhhPerms\(\)/)
    expect(lider).toMatch(/getResultadosDeMiLiderazgo\(\s*email\s*,\s*cicloId\s*\)/)
    expect(lider).toMatch(/notFound\(\)/)

    for (const [ruta, lectura] of [[RRHH_LISTA, 'getLideresDelCiclo('], [RRHH_DETALLE, 'getResultadosDeLiderParaRrhh(']] as const) {
      const src = leer(ruta)
      const permiso = src.indexOf('puedeAdministrarEvaluaciones(perms.role)')
      const redireccion = src.indexOf('redirect(destinoDePortada(')
      expect(permiso).toBeGreaterThan(-1)
      expect(redireccion).toBeGreaterThan(permiso)
      // Ni la lectura ni los parámetros de la URL antes de la comprobación.
      expect(src.indexOf(lectura)).toBeGreaterThan(redireccion)
      expect(src.indexOf('await params')).toBeGreaterThan(redireccion)
      // El ámbito sale del guard de administración; el correo nunca se usa.
      expect(src).toMatch(/const\s*\{[^}]*\bambito\b[^}]*\}\s*=\s*await requireRrhhPerms\(\)/)
      expect(src).not.toMatch(/\bemail\b/)
      expect(src).not.toMatch(/searchParams/)
      expect(src).not.toMatch(/getResultadosDeMiLiderazgo/)
      expect(src).toMatch(/notFound\(\)/)
    }
    expect(leer(RRHH_LISTA)).toMatch(/getLideresDelCiclo\(\s*ambito\s*,\s*cicloId\s*\)/)
    expect(leer(RRHH_DETALLE)).toMatch(/getResultadosDeLiderParaRrhh\(\s*ambito\s*,\s*cicloId\s*,\s*liderId\s*\)/)
  })
})
