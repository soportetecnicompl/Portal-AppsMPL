import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/**
 * Tests estructurales del marco común: leen el fuente (tolerantes a CRLF). Fijan que la barra
 * superior es UNA sola y que las pantallas de RRHH no vuelven a pintar su propia migaja.
 */
const leer = (ruta: string) => readFileSync(ruta, 'utf8')
const sinComentarios = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('marco común de la plataforma', () => {
  it('los layouts de RRHH e IT Manager montan la barra superior sobre su menú lateral', () => {
    for (const ruta of ['app/portales/rrhh/layout.tsx', 'app/portales/it-manager/layout.tsx']) {
      const s = sinComentarios(leer(ruta))
      expect(s, ruta).toContain("from '@/components/header'")
      expect(s, ruta).toMatch(/<Header[ \/>]/)
      expect(s, ruta).toMatch(/flex flex-col h-(dvh|screen) overflow-hidden/)
    }
  })

  it('la barra superior lleva el lanzador al catálogo, la migaja y la salida', () => {
    const s = sinComentarios(leer('components/header.tsx'))
    expect(s).toContain('aria-label="Todas las aplicaciones"')
    expect(s).toContain('<Migaja />')
    expect(s).toContain('signOut')
  })

  it('las páginas de RRHH no repiten la migaja: la pone la barra superior', () => {
    const paginas = (dir: string): string[] => readdirSync(dir).flatMap(n => {
      if (esCopiaDeConflicto(n)) return []
      const r = join(dir, n)
      if (statSync(r).isDirectory()) return paginas(r)
      return /\.tsx$/.test(r) ? [r] : []
    })
    const conMigaja = paginas('app/portales/rrhh').filter(f => /<Migaja\b/.test(leer(f)))
    expect(conMigaja).toEqual([])
  })

  it('las listas de IT Manager usan la misma barra de búsqueda y filtros que RRHH', () => {
    for (const v of ['tickets', 'assets', 'employees', 'licenses', 'renewals']) {
      const ruta = `components/it-manager/${v}-view.tsx`
      const f = sinComentarios(leer(ruta))
      expect(f, ruta).toContain("from '@/components/ui/panel-control'")
      expect(f, ruta).toContain('${BARRA_PANEL}')
      expect(f, ruta).toContain('${CAMPO_PANEL}')
    }
  })

  it('Administración y Soporte usan el mismo marco: barra superior común, y Admin el menú compartido', () => {
    const admin = sinComentarios(leer('app/portales/admin/layout.tsx'))
    expect(admin).toMatch(/<Header[ \/>]/)
    expect(admin).toContain('AdminSidebar')
    expect(admin).not.toMatch(/<header\b/)
    expect(sinComentarios(leer('components/admin/sidebar.tsx'))).toContain('PortalSidebar')
    expect(sinComentarios(leer('app/portales/soporte/layout.tsx'))).toMatch(/<Header[ \/>]/)
  })

  it('la empresa activa va en la barra superior, no en una franja aparte', () => {
    for (const ruta of ['app/portales/rrhh/layout.tsx', 'app/portales/it-manager/layout.tsx']) {
      const s = sinComentarios(leer(ruta))
      expect(s, ruta).toMatch(/<Header selectorEmpresa=\{<SelectorEmpresa /)
      expect(s, ruta).not.toMatch(/<FranjaEmpresa[^>]*empresas=/)
    }
    expect(sinComentarios(leer('components/header.tsx'))).toContain('{selectorEmpresa}')
  })

  it('el dashboard de IT ofrece Nuevo ticket solo con permiso y fuera del consolidado, y Tickets lo abre', () => {
    const dash = sinComentarios(leer('app/portales/it-manager/page.tsx'))
    expect(dash).toContain('Nuevo ticket')
    expect(dash).toMatch(/perms\.canTicket && !esConsolidado\(ambito\)/)
    expect(dash).toContain('/portales/it-manager/tickets?nuevo=1')
    const vista = sinComentarios(leer('components/it-manager/tickets-view.tsx'))
    expect(vista).toMatch(/useState\(abrirCrear && canTicket && !consolidado\)/)
  })

  it('IT Manager arranca con el menú contraído y los demás portales no', () => {
    expect(sinComentarios(leer('app/portales/it-manager/layout.tsx'))).toContain('sidebarColapsado(true)')
    for (const ruta of ['app/portales/rrhh/layout.tsx', 'app/portales/admin/layout.tsx']) {
      expect(sinComentarios(leer(ruta)), ruta).toMatch(/sidebarColapsado\(\)/)
    }
  })
})
