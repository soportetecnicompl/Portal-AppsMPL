import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * Estructural: cada módulo con puerta propia tiene que consultar si está deshabilitado. Si alguien
 * agrega una puerta nueva o quita la consulta, el interruptor de Administración → Módulos deja de
 * cerrarlo y nada más lo avisaría.
 */
const leer = (ruta: string) => readFileSync(ruta, 'utf8').replace(/\r\n/g, '\n')

describe('el interruptor de módulos cierra cada puerta', () => {
  it.each([
    ['lib/rrhh/guard.ts', /exigirModuloHabilitado\(PORTAL_ID\)/],
    ['lib/it-manager/guard.ts', /exigirModuloHabilitado\(PORTAL_ID\)/],
    ['lib/reclamos/guard.ts', /exigirModuloHabilitado\(PORTAL_ID\)/],
    ['app/portales/seguros/reclamos/layout.tsx', /getModulosDeshabilitados\(\)\)\.has\(PORTAL_ID\)/],
    ['app/portales/seguros/polizas/layout.tsx', /getModulosDeshabilitados\(\)\)\.has\(PORTAL_ID\)/],
    ['app/portales/seguros/ordenes-trabajo/layout.tsx', /getModulosDeshabilitados\(\)\)\.has\(PORTAL_ID\)/],
  ])('%s consulta el estado del módulo', (ruta, patron) => {
    expect(leer(ruta)).toMatch(patron)
  })

  it('los layouts de RRHH e IT Manager convierten el error en un redirect', () => {
    expect(leer('app/portales/rrhh/layout.tsx')).toMatch(/instanceof ErrorModuloDeshabilitado\) redirect\(/)
    expect(leer('app/portales/it-manager/layout.tsx')).toMatch(/instanceof ErrorModuloDeshabilitado\) redirect\(/)
  })

  it('la consulta va ANTES de resolver permisos en cada guard', () => {
    for (const ruta of ['lib/rrhh/guard.ts', 'lib/it-manager/guard.ts', 'lib/reclamos/guard.ts']) {
      const t = leer(ruta)
      expect(t.indexOf('exigirModuloHabilitado(PORTAL_ID)')).toBeLessThan(t.indexOf('getPortalUserByEmail(email)'))
    }
  })

  it('la pantalla de Seguros se cierra cuando Seguros está apagado', () => {
    expect(leer('app/portales/seguros/page.tsx')).toMatch(/deshabilitados\.has\(GRUPO_SEGUROS\.id\)\) redirect\(/)
  })

  it('Seguros tampoco pinta las tarjetas de sus módulos apagados', () => {
    expect(leer('app/portales/seguros/page.tsx')).toMatch(/\.filter\(p => !ocultarTarjeta\(p, deshabilitados\)\)/)
  })

  it('la pantalla principal no pinta los módulos apagados', () => {
    expect(leer('app/portales/page.tsx')).toMatch(/ocultarTarjeta\(p, deshabilitados\)/)
  })

  it('la acción exige super admin antes de escribir', () => {
    const t = leer('lib/portal-admin/modulos-actions.ts')
    expect(t.indexOf('requireSuperAdmin()')).toBeLessThan(t.indexOf(".from('portal_modulos')"))
  })
})
