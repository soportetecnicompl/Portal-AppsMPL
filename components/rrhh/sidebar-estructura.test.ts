import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * El cableado del menú de dos espacios. Estructural: ninguna prueba de comportamiento se queja si un
 * refactor deja el layout sin leer la cookie o devuelve a RRHH al sidebar compartido.
 */
const leer = (ruta: string) => readFileSync(ruta, 'utf8').replace(/\r\n/g, '\n')

describe('el menú de RRHH usa dos espacios', () => {
  const sidebar = leer('components/rrhh/sidebar.tsx')
  const layout = leer('app/portales/rrhh/layout.tsx')

  it('el sidebar de RRHH pinta MenuAcordeonRrhh y ya no el PortalSidebar compartido', () => {
    expect(sidebar).toContain('MenuAcordeonRrhh')
    expect(sidebar).not.toMatch(/<PortalSidebar/)
  })

  it('el espacio se guarda en el cliente (el layout no se vuelve a renderizar al navegar)', () => {
    expect(sidebar).toMatch(/useState<Espacio>\(espacioInicial\)/)
    expect(sidebar).toContain('espacioActivo(')
  })

  it('el layout lee la cookie del espacio en el servidor y la pasa al menú', () => {
    expect(layout).toContain('leerEspacio()')
    expect(layout).toMatch(/espacioInicial=\{espacio\}/)
  })

  it('el menú compartido sigue siendo de IT Manager y Admin', () => {
    expect(leer('components/it-manager/sidebar.tsx')).toContain('PortalSidebar')
    expect(leer('components/admin/sidebar.tsx')).toContain('PortalSidebar')
  })
})
