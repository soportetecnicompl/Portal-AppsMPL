import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/** Tests estructurales de la navegación móvil de RRHH: leen el fuente (tolerantes a CRLF). */
const leer = (ruta: string) => readFileSync(ruta, 'utf8')
const sinComentarios = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

function archivosFuente(dir: string): string[] {
  return readdirSync(dir).flatMap(nombre => {
    // Ver lib/copias-de-conflicto.ts: las copias de OneDrive no son código del proyecto.
    if (esCopiaDeConflicto(nombre)) return []
    const ruta = join(dir, nombre)
    if (statSync(ruta).isDirectory()) return archivosFuente(ruta)
    return /\.tsx?$/.test(ruta) ? [ruta] : []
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

  it('el menú sale de una sola función: organizarMenu (sidebar y franja del grupo), y ninguna llamada a menuDeAlcance en components/', () => {
    const cuenta = (texto: string) => archivosFuente('components')
      .filter(f => !/\.test\.tsx?$/.test(f))
      .map(f => ({ f: f.replace(/\\/g, '/'), n: sinComentarios(leer(f)).split(texto).length - 1 }))
      .filter(x => x.n > 0)
    // `organizarMenu` llama a `menuDeAlcance` desde lib/: los componentes ya no lo llaman directo.
    expect(cuenta('menuDeAlcance(')).toEqual([])
    // El sidebar y la franja del grupo llaman a la MISMA función: no hay dos versiones del menú.
    expect(cuenta('organizarMenu(')).toEqual([
      { f: 'components/rrhh/franja-grupo.tsx', n: 1 },
      { f: 'components/rrhh/sidebar.tsx', n: 1 },
    ])
  })

  it('el layout de RRHH declara theme-color y el raíz no (IT Manager y el login no cambian)', () => {
    expect(leer('app/portales/rrhh/layout.tsx')).toMatch(/export const viewport[^=]*=\s*\{\s*themeColor:\s*['"]#11327b['"]/)
    expect(leer('app/layout.tsx')).not.toMatch(/themeColor/)
  })

  it('el contenedor de RRHH mide la altura dinámica del celular (dvh), no h-screen', () => {
    const s = sinComentarios(leer('app/portales/rrhh/layout.tsx'))
    // Con la barra superior el contenedor es una columna: Header arriba, menú y contenido debajo.
    expect(s).toMatch(/flex flex-col h-dvh overflow-hidden/)
    expect(s).toMatch(/<Header[ \/>]/)
    expect(s).not.toMatch(/(?<![-\w])h-screen/)
  })

  it('el contenido de RRHH deja lugar a la barra inferior', () => {
    const s = leer('app/portales/rrhh/layout.tsx')
    expect(s).toMatch(/<main[^>]*pb-\[/)
    expect(s).toMatch(/md:pb-0/)
  })

  it('el layout envuelve con NotificacionesProvider y no cambia los props del menú', () => {
    const s = sinComentarios(leer('app/portales/rrhh/layout.tsx'))
    expect(s).toContain('<NotificacionesProvider')
    expect(s).toMatch(/<Campana\s*\/>/)
    // Los mismos tres regex que fija lib/rrhh/menu.test.ts sobre los props de <RrhhSidebar>.
    expect(s).toMatch(/puedePulse=\{puedeVerResultadosPulse\(perms\.role\)\}/)
    expect(s).toMatch(/puedeTramites=\{puedeResolverTramites\(perms\.role\)\}/)
    expect(s).toMatch(/puedeMisTramites=\{puedePedirTramites\(perms\.role\)\}/)
  })
})
