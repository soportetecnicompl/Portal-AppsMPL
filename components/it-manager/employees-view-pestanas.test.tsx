// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// `employees-view.tsx` importa las Server Actions del portal. En un test no hay servidor, así que
// se mockean: lo que se prueba acá es qué pestañas pinta la ficha según el rol, no las mutaciones.
vi.mock('@/lib/it-manager/actions', () => ({
  updateEmployee: vi.fn(), deleteEmployee: vi.fn(),
  assignAsset: vi.fn(), assignLicense: vi.fn(), revokeLicense: vi.fn(),
}))
vi.mock('@/lib/firma/hoja-equipos-actions', () => ({ pedirHojaEquipos: vi.fn() }))
vi.mock('@/lib/it-manager/google-actions', () => ({
  altaGoogle: vi.fn(), correoSugerido: vi.fn(), suspenderGoogle: vi.fn(),
  reactivarGoogle: vi.fn(), resetearGoogle: vi.fn(), codigosGoogle: vi.fn(),
  cerrarSesionesGoogle: vi.fn(),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))

import { EmployeeDetailPanel } from './employees-view'
import { PermissionProvider } from './permission-context'
import { buildPerms, type ITManagerRole } from '@/lib/it-manager/permissions'
import type { Employee } from '@/lib/it-manager/types'

const EMPLEADO: Employee = {
  id: 'e1', first_name: 'Juan', last_name: 'Pérez', email: 'juan.perez@mpl.hn',
  sede: 'TGU', dept: 'TI', status: 'active', start_date: null, end_date: null,
  id_usuario: 'jperez', notes: '',
  empresa_id: 'emp1', departamento_id: null, puesto_id: null, jefe_id: null,
  tipo_contrato: '', estado_laboral: 'activo', created_at: '', updated_at: '',
}

/** La ficha con estado real de pestaña, que es lo que hace `EmployeesView` en producción. */
function Ficha() {
  const [viewTab, setViewTab] = useState<'perfil' | 'equipos' | 'licencias' | 'historial' | 'google'>('perfil')
  return (
    <EmployeeDetailPanel
      selected={EMPLEADO} viewTab={viewTab} setViewTab={setViewTab}
      empAssets={[]} empLicenses={[]} availableAssets={[]} assignableLicenses={[]}
      quickAsset="" setQuickAsset={() => {}} quickLicense="" setQuickLicense={() => {}}
      onUnassignAsset={() => {}} onAssignAsset={() => {}}
      onRevokeLicense={() => {}} onAssignLicense={() => {}}
      isPending={false}
    />
  )
}

function pintar(role: ITManagerRole) {
  return render(
    <PermissionProvider perms={buildPerms(role)}>
      <Ficha />
    </PermissionProvider>,
  )
}

const nombres = () => screen.getAllByRole('tab').map(t => t.textContent?.trim() ?? '')

/**
 * §6 del diseño: «El `viewer` no ve nada de Google, ni siquiera de lectura: saber que una cuenta
 * existe, cuándo entró por última vez y si tiene 2FA es información de seguridad, no de
 * inventario.» La pestaña no se deshabilita: no existe para ese rol.
 */
describe('pestaña de Google en la ficha del empleado', () => {
  it('el viewer no recibe la pestaña Google', () => {
    pintar('viewer')
    expect(nombres().some(n => n.includes('Google'))).toBe(false)
    expect(screen.queryByRole('tab', { name: /Google/ })).toBeNull()
  })

  it.each<ITManagerRole>(['admin', 'tecnico'])('el %s sí la recibe', role => {
    pintar(role)
    expect(screen.getByRole('tab', { name: /Google/ })).toBeTruthy()
  })

  /**
   * La lista que se le pasa a `usePestanas` tiene que ser LA MISMA que se mapea y que se
   * renderiza. Si el `map` quitara la pestaña pero el recorrido de teclado siguiera contándola,
   * la flecha izquierda desde la primera seleccionaría 'google' y no habría nada que pintar: una
   * pestaña que no selecciona nada. Por eso se prueba el envolvente, no solo el conteo.
   */
  it('el recorrido por teclado del viewer envuelve a Historial, no a Google', async () => {
    const usuario = userEvent.setup()
    pintar('viewer')

    screen.getByRole('tab', { name: /Perfil/ }).focus()
    await usuario.keyboard('{ArrowLeft}')

    expect(screen.getByRole('tab', { name: /Historial/ })).toHaveAttribute('aria-selected', 'true')
    expect(nombres()).toHaveLength(4)
  })

  it('el recorrido por teclado del admin sí envuelve a Google', async () => {
    const usuario = userEvent.setup()
    pintar('admin')

    screen.getByRole('tab', { name: /Perfil/ }).focus()
    await usuario.keyboard('{ArrowLeft}')

    expect(screen.getByRole('tab', { name: /Google/ })).toHaveAttribute('aria-selected', 'true')
    expect(nombres()).toHaveLength(5)
  })
})
