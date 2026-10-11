// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('@/lib/it-manager/actions', () => ({
  updateEmployee: vi.fn(), deleteEmployee: vi.fn(),
  assignAsset: vi.fn(), assignLicense: vi.fn(), revokeLicense: vi.fn(),
}))
vi.mock('@/lib/it-manager/google-actions', () => ({
  altaGoogle: vi.fn(), correoSugerido: vi.fn(), suspenderGoogle: vi.fn(),
  reactivarGoogle: vi.fn(), resetearGoogle: vi.fn(), codigosGoogle: vi.fn(),
  cerrarSesionesGoogle: vi.fn(),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))
vi.mock('./activity-feed', () => ({ AsyncActivityFeed: () => null }))

import { EmployeesView } from './employees-view'
import { PermissionProvider } from './permission-context'
import { buildPerms } from '@/lib/it-manager/permissions'
import type { Employee, License } from '@/lib/it-manager/types'
import type { ConsumoPorEmpresa } from '@/lib/google/consumo'

/**
 * "(N disponibles)" es una afirmación sobre PUESTOS, no sobre el padrón interno de quién tiene qué.
 * Para una licencia de Google manda lo que Google reporta; el padrón interno (`assigned_count`) sólo
 * se usa cuando no hay dato de Google, y entonces la pantalla lo dice. La misma regla que ya aplica
 * el módulo de Licencias (`usoDeLicencia`), no una segunda versión.
 */

const EMPLEADO: Employee = {
  id: 'e1', first_name: 'Juan', last_name: 'Pérez', email: 'juan.perez@mpl.hn',
  sede: 'TGU', dept: 'TI', status: 'active', start_date: null, end_date: null,
  id_usuario: 'jperez', notes: '',
  empresa_id: 'emp-1', departamento_id: null, puesto_id: null, jefe_id: null,
  tipo_contrato: '', estado_laboral: '', created_at: '', updated_at: '',
}

const licencia = (extra: Partial<License>): License => ({
  id: 'l1', empresa_id: 'emp-1', name: 'Google Workspace', provider: 'Google', plan: 'Enterprise Plus',
  cost_per_unit: 12, billing_cycle: 'monthly', total_units: 10, renewal_date: '',
  payment_method: '', notes: '', google_sku_id: 'SKU-1', created_at: '', updated_at: '',
  assigned_count: 0, ...extra,
})

async function abrirAsignarLicencia(licenses: License[], consumo?: ConsumoPorEmpresa) {
  localStorage.setItem('it-mgr-view-employees', 'lateral')
  const user = userEvent.setup()
  render(
    <PermissionProvider perms={buildPerms('admin')}>
      <EmployeesView
        employees={[EMPLEADO]} assets={[]} licenses={licenses} allAssignments={[]} departamentos={[]}
        consumo={consumo}
      />
    </PermissionProvider>,
  )
  await user.click(screen.getByRole('button', { name: /Juan Pérez/ }))
  await user.click(screen.getByRole('tab', { name: /Lic\./ }))
}

/**
 * Los textos de las opciones del selector «Asignar licencia» (sin el placeholder). Si no hay
 * ninguna licencia asignable, el selector ni se pinta y la lista es vacía.
 */
function opciones(): string[] {
  const selector = screen.queryByRole('option', { name: /Seleccionar licencia/ })?.closest('select')
  if (!selector) return []
  return within(selector).getAllByRole('option').map(o => o.textContent ?? '').filter(t => !t.includes('Seleccionar'))
}

beforeEach(() => { localStorage.clear() })

describe('Usuarios — asignar licencia: puestos según la fuente', () => {
  // El caso que motivó el cambio: el padrón interno dice que sobran 7 y Google dice que no queda ninguno.
  it('Google dice que está llena aunque el padrón diga que sobran: no se ofrece', async () => {
    await abrirAsignarLicencia(
      [licencia({ assigned_count: 3, total_units: 10 })],
      { 'emp-1': { 'SKU-1': 10 } },
    )

    expect(opciones()).toEqual([])
  })

  it('Google dice que sobran: se ofrece con la cifra de Google y lo dice', async () => {
    await abrirAsignarLicencia(
      [licencia({ assigned_count: 0, total_units: 10 })],
      { 'emp-1': { 'SKU-1': 4 } },
    )

    const [o] = opciones()
    expect(o).toContain('6 disponibles')
    expect(o).toMatch(/Google/)
    expect(o).not.toMatch(/sin dato/)
  })

  it('Google dice que sobran aunque el padrón diga que está llena: se ofrece (manda Google)', async () => {
    await abrirAsignarLicencia(
      [licencia({ assigned_count: 10, total_units: 10 })],
      { 'emp-1': { 'SKU-1': 4 } },
    )

    expect(opciones()).toHaveLength(1)
  })

  it('sin dato de Google cae al conteo interno y lo etiqueta; no se esconde', async () => {
    await abrirAsignarLicencia([licencia({ assigned_count: 3, total_units: 10 })], {})

    const [o] = opciones()
    expect(o).toContain('7 disponibles')
    expect(o).toMatch(/portal.*sin dato de Google/)
  })

  // Si la Licensing API no contestó, la página no recibe `consumo` o lo recibe vacío: es lo mismo.
  it('sin la prop consumo (Google no contestó) también se ofrece, con el conteo interno', async () => {
    await abrirAsignarLicencia([licencia({ assigned_count: 3, total_units: 10 })])

    expect(opciones()).toHaveLength(1)
    expect(opciones()[0]).toMatch(/portal.*sin dato de Google/)
  })

  it('el consumo es por empresa: lo de otra empresa con el mismo SKU no esconde ésta', async () => {
    await abrirAsignarLicencia(
      [licencia({ empresa_id: 'emp-1', assigned_count: 3 })],
      { 'emp-2': { 'SKU-1': 10 } },
    )

    expect(opciones()[0]).toContain('7 disponibles')
  })

  it('una licencia que no es de Google (sin SKU) se comporta como siempre, sin etiqueta', async () => {
    await abrirAsignarLicencia(
      [licencia({ name: 'Adobe', plan: 'CC', google_sku_id: null, assigned_count: 3, total_units: 10 })],
      { 'emp-1': { 'SKU-1': 10 } },
    )

    const [o] = opciones()
    expect(o).toContain('7 disponibles')
    expect(o).not.toMatch(/Google|portal/)
  })

  it('sin SKU y llena en el padrón: sigue escondida (es la única fuente)', async () => {
    await abrirAsignarLicencia([licencia({ google_sku_id: null, assigned_count: 10, total_units: 10 })], {})

    expect(opciones()).toEqual([])
  })

  it('singular: una sola disponible', async () => {
    await abrirAsignarLicencia([licencia({ google_sku_id: null, assigned_count: 9, total_units: 10 })])

    expect(opciones()[0]).toContain('1 disponible)')
  })
})
