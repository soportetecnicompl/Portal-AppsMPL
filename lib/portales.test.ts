import { describe, it, expect } from 'vitest'
import {
  portales,
  GRUPO_SEGUROS,
  portalesRaiz,
  portalesDeSeguros,
  buscarPortalPorId,
  puedeVerSeguros,
} from './portales'

describe('catálogo de portales', () => {
  it('ya no incluye los módulos retirados crm ni reportes', () => {
    const ids = portales.map(p => p.id)
    expect(ids).not.toContain('crm')
    expect(ids).not.toContain('reportes')
  })

  it('sigue incluyendo los tres módulos de seguros, que el admin necesita para asignar accesos', () => {
    const ids = portales.map(p => p.id)
    expect(ids).toContain('reclamos')
    expect(ids).toContain('polizas')
    expect(ids).toContain('ordenes-trabajo')
  })

  it('no incluye la tarjeta de grupo Seguros: no es un módulo asignable', () => {
    expect(portales.map(p => p.id)).not.toContain('seguros')
  })
})

describe('rrhh — el modulo de Recursos Humanos', () => {
  it('apunta a su ruta real, no a "#"', () => {
    expect(portales.find(p => p.id === 'rrhh')?.url).toBe('/portales/rrhh')
  })

  /**
   * No es cosmetico: users-view.tsx particiona los portales por `url !== '#'`, y en el bloque
   * activo renderiza un <select> con los roles del portal. Si rrhh sale de "Proximamente" sin
   * que su seed de roles haya corrido, esa pantalla se queda sin roles que mostrar.
   */
  it('vive dentro del catalogo de modulos con permiso propio', () => {
    expect(portales.map(p => p.id)).toContain('rrhh')
  })

  it('no pertenece al grupo Seguros', () => {
    expect(portales.find(p => p.id === 'rrhh')?.grupo).toBeUndefined()
  })
})

describe('portalesRaiz', () => {
  it('devuelve los módulos de la pantalla principal, sin los hijos de Seguros', () => {
    expect(portalesRaiz().map(p => p.id)).toEqual(['rrhh', 'nomina', 'inventario', 'it-manager'])
  })
})

describe('portalesDeSeguros', () => {
  it('devuelve exactamente los tres módulos del grupo, en orden', () => {
    expect(portalesDeSeguros().map(p => p.id)).toEqual(['reclamos', 'polizas', 'ordenes-trabajo'])
  })
})

describe('buscarPortalPorId', () => {
  it('resuelve la tarjeta de grupo, que no está en el catálogo', () => {
    expect(buscarPortalPorId('seguros')?.nombre).toBe('Seguros')
  })

  it('resuelve un módulo del catálogo', () => {
    expect(buscarPortalPorId('reclamos')?.nombre).toBe('Reclamos')
  })

  it('devuelve undefined para un id desconocido', () => {
    expect(buscarPortalPorId('no-existe')).toBeUndefined()
  })
})

describe('puedeVerSeguros', () => {
  it('el super admin entra siempre, incluso sin accesos asignados', () => {
    expect(puedeVerSeguros(new Set(), true)).toBe(true)
  })

  it('entra quien tenga acceso a un solo módulo del grupo', () => {
    expect(puedeVerSeguros(new Set(['polizas']), false)).toBe(true)
  })

  it('no entra quien solo tenga acceso a módulos de fuera del grupo', () => {
    expect(puedeVerSeguros(new Set(['it-manager']), false)).toBe(false)
  })

  it('no entra quien no tenga ningún acceso', () => {
    expect(puedeVerSeguros(new Set(), false)).toBe(false)
  })
})

describe('direcciones de los módulos de seguros', () => {
  it('todas viven bajo /portales/seguros/', () => {
    for (const portal of portalesDeSeguros()) {
      expect(portal.url.startsWith('/portales/seguros/')).toBe(true)
    }
  })

  it('la tarjeta de grupo apunta al índice de Seguros', () => {
    expect(GRUPO_SEGUROS.url).toBe('/portales/seguros')
  })
})
