import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { rutaAMigaja } from '@/lib/navegacion'

/** Las pantallas de Trámites como propiedades del fuente. Sin comentarios; partido por /\r?\n/. */
const sinComentarios = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const leer = (ruta: string) => sinComentarios(readFileSync(ruta, 'utf8'))
const posicion = (s: string) => {
  const lineas = s.split(/\r?\n/)
  return (t: string) => lineas.findIndex(l => l.includes(t))
}

describe('Mis trámites', () => {
  const s = leer('app/portales/rrhh/mis-tramites/page.tsx')

  it('guard, rol y persona de la sesión ANTES de leer nada', () => {
    const idx = posicion(s)
    const guard = idx('await requireRrhhPerms()')
    const rol = idx('if (!puedePedirTramites(perms.role)) redirect(destinoDePortada(perms.role, alcance.tipo))')
    expect(guard).toBeGreaterThan(-1)
    expect(rol).toBeGreaterThan(guard)
    expect(idx('await miColaboradorId(email)')).toBeGreaterThan(rol)
    expect(idx('fechaEnHonduras()')).toBeGreaterThan(rol)
    expect(idx('await getMisTramitesParaPantalla(ambito, employeeId)')).toBeGreaterThan(idx('await miColaboradorId(email)'))
    expect(s).not.toMatch(/searchParams|params/)
  })

  it('la página nunca tiene una FilaTramite: lee con getMisTramitesParaPantalla, que ya pasa por aVisible', () => {
    // Ni la lectura cruda ni el tipo de la fila completa (con `datos`) aparecen en la página.
    expect(s).not.toMatch(/getMisTramites\(|getHilosYAdjuntos\(|FilaTramite|aVisible/)
    expect(s).toMatch(/const \{ tramites, comentarios, adjuntos \} = await getMisTramitesParaPantalla\(ambito, employeeId\)/)
    expect(s).toMatch(/tramites=\{tramites\}/)
    expect(s).toMatch(/permisos=\{permisos\}/)
    expect(s).not.toMatch(/\.datos\b|sueldo|plantilla_id|employee_id/)
    // Y la función de pantalla devuelve SOLO lo que sale de aVisible.
    const server = leer('lib/rrhh/tramites/tramites-server.ts')
    const ini = server.indexOf('export async function getMisTramitesParaPantalla')
    const cuerpo = server.slice(ini, server.indexOf('\nexport ', ini + 1))
    expect(ini).toBeGreaterThan(-1)
    expect(cuerpo).toMatch(/return \{ tramites: filas\.map\(aVisible\), comentarios, adjuntos \}/)
  })

  it('mobile first: el contenedor usa p-4 sm:p-6', () => {
    expect(s).toContain('p-4 sm:p-6')
  })

  it('la migaja la nombra', () => {
    expect(rutaAMigaja('/portales/rrhh/mis-tramites').at(-1)?.label).toBe('Mis trámites')
    expect(rutaAMigaja('/portales/rrhh/tramites').at(-1)?.label).toBe('Trámites')
  })
})

describe('las piezas de Mis trámites', () => {
  it('ninguna pinta fechas con fechaCorta: los días salen de fechaLarga', () => {
    for (const ruta of [
      'components/rrhh/tramites/mis-tramites-view.tsx',
      'components/rrhh/tramites/nuevo-tramite-form.tsx',
      'components/rrhh/tramites/chip-estado.tsx',
    ]) {
      expect(leer(ruta), ruta).not.toMatch(/fechaCorta/)
    }
    expect(leer('components/rrhh/tramites/mis-tramites-view.tsx')).toMatch(/fechaLarga\(/)
  })
})
