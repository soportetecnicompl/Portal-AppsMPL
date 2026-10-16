import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

/** Tests estructurales de la navegación móvil de RRHH: leen el fuente (tolerantes a CRLF). */
const leer = (ruta: string) => readFileSync(ruta, 'utf8')
const sinComentarios = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

function archivosTsx(dir: string): string[] {
  return readdirSync(dir).flatMap(nombre => {
    const ruta = join(dir, nombre)
    if (statSync(ruta).isDirectory()) return archivosTsx(ruta)
    return ruta.endsWith('.tsx') ? [ruta] : []
  })
}

describe('shell móvil de RRHH', () => {
  it('el menú lateral de RRHH se oculta bajo md y PortalSidebar no se toca', () => {
    const s = sinComentarios(leer('components/rrhh/sidebar.tsx'))
    expect(s).toMatch(/className="hidden md:flex"/)
    expect(s).toContain('<BarraInferiorRrhh')
    const base = leer('components/portal-sidebar.tsx')
    expect(base).not.toContain('md:hidden')
    expect(base).not.toContain('BarraInferior')
  })

  it('hay una sola llamada a menuDeAlcance en components/', () => {
    const con = archivosTsx('components')
      .filter(f => !/\.test\.tsx$/.test(f))
      .map(f => ({ f: f.replace(/\\/g, '/'), n: sinComentarios(leer(f)).split('menuDeAlcance(').length - 1 }))
      .filter(x => x.n > 0)
    expect(con).toEqual([{ f: 'components/rrhh/sidebar.tsx', n: 1 }])
  })

  it('el layout raíz declara theme-color', () => {
    expect(leer('app/layout.tsx')).toMatch(/themeColor:\s*['"]#2b2e70['"]/)
  })

  it('el contenido de RRHH deja lugar a la barra inferior', () => {
    const s = leer('app/portales/rrhh/layout.tsx')
    expect(s).toMatch(/<main[^>]*pb-\[/)
    expect(s).toMatch(/md:pb-0/)
  })
})
