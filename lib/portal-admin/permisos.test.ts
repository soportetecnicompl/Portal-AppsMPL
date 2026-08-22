import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { COLUMNAS_PERMISO } from './types'

/**
 * La regresión que estos tests existen para evitar: la migración de Fase 0 agregó
 * `can_approve` a portal_roles y nadie la declaró en el tipo ni la expuso en la pantalla de
 * roles, así que quedó fijable solo por SQL crudo. Con `can_payroll` y
 * `can_see_compensation` el costo de repetir ese olvido es el acceso a los salarios.
 *
 * `COLUMNAS_PERMISO` es la fuente de verdad. El chequeo de que cubre todas las claves `can_*`
 * de `PortalRoleDB` vive en types.ts y lo hace el compilador; aquí se verifica lo que el
 * compilador NO ve: que cada columna llegue a la UI y a las firmas de las server actions.
 */
describe('COLUMNAS_PERMISO', () => {
  it('enumera las 7 columnas de permiso de portal_roles', () => {
    expect([...COLUMNAS_PERMISO].sort()).toEqual([
      'can_approve',
      'can_create',
      'can_delete',
      'can_edit',
      'can_payroll',
      'can_see_compensation',
      'can_ticket',
    ])
  })

  it('cada columna aparece en la pantalla de administración de roles', () => {
    const vista = readFileSync('components/portal-admin/roles-view.tsx', 'utf8')
    for (const columna of COLUMNAS_PERMISO) {
      expect(vista, `${columna} no aparece en roles-view.tsx`).toContain(columna)
    }
  })

  it('cada columna viaja en las firmas de las server actions de roles', () => {
    const acciones = readFileSync('lib/portal-admin/actions.ts', 'utf8')
    for (const columna of COLUMNAS_PERMISO) {
      expect(acciones, `${columna} no aparece en actions.ts`).toContain(columna)
    }
  })
})
