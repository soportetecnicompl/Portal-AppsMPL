// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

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
  tipo_contrato: '', estado_laboral: 'activo', created_at: '', updated_at: '',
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
 * Las opciones del selector «Asignar licencia» (sin el placeholder). Las licencias sin cupo SE VEN,
 * deshabilitadas y explicadas: que desaparezcan deja sin entender por qué no está a quien sabe que existe.
 */
function opciones(): { texto: string; deshabilitada: boolean }[] {
  const selector = screen.queryByRole('option', { name: /Seleccionar licencia/ })?.closest('select')
  if (!selector) return []
  return within(selector).getAllByRole('option')
    .filter(o => !(o.textContent ?? '').includes('Seleccionar'))
    .map(o => ({ texto: o.textContent ?? '', deshabilitada: (o as HTMLOptionElement).disabled }))
}

beforeEach(() => { localStorage.clear() })

describe('Usuarios — asignar licencia: puestos según la fuente', () => {
  // El caso que motivó el cambio: el padrón interno dice que sobran 7 y Google dice que no queda ninguno.
  it('Google dice que está llena aunque el padrón diga que sobran: se ve, deshabilitada y explicada', async () => {
    await abrirAsignarLicencia(
      [licencia({ assigned_count: 3, total_units: 10 })],
      { 'emp-1': { 'SKU-1': 10 } },
    )

    const [o] = opciones()
    expect(o.deshabilitada).toBe(true)
    expect(o.texto).toMatch(/sin cupo según Google/i)
    expect(o.texto).not.toMatch(/disponible/)
  })

  it('Google dice que sobran y el padrón también: se ofrece con la cifra de Google y lo dice', async () => {
    await abrirAsignarLicencia(
      [licencia({ assigned_count: 0, total_units: 10 })],
      { 'emp-1': { 'SKU-1': 4 } },
    )

    const [o] = opciones()
    expect(o.deshabilitada).toBe(false)
    expect(o.texto).toContain('6 disponibles')
    expect(o.texto).toMatch(/Google/)
    expect(o.texto).not.toMatch(/sin dato/)
  })

  // El servidor cuenta el cupo contra el padrón: ofrecerla sería prometer algo que rechaza
  // («no tiene cupo disponible (10 de 10 asignadas)»).
  it('Google dice que sobran pero el padrón dice que está llena: deshabilitada, lo limita el portal', async () => {
    await abrirAsignarLicencia(
      [licencia({ assigned_count: 10, total_units: 10 })],
      { 'emp-1': { 'SKU-1': 4 } },
    )

    const [o] = opciones()
    expect(o.deshabilitada).toBe(true)
    expect(o.texto).toMatch(/sin cupo según el registro del portal/i)
  })

  it('si limita el portal, la cifra es la del portal aunque Google tenga más', async () => {
    await abrirAsignarLicencia(
      [licencia({ assigned_count: 8, total_units: 10 })],
      { 'emp-1': { 'SKU-1': 4 } },
    )

    const [o] = opciones()
    expect(o.deshabilitada).toBe(false)
    expect(o.texto).toContain('2 disponibles')
    expect(o.texto).toMatch(/registro del portal/)
  })

  it('sin dato de Google cae al conteo interno y lo etiqueta; se ofrece', async () => {
    await abrirAsignarLicencia([licencia({ assigned_count: 3, total_units: 10 })], {})

    const [o] = opciones()
    expect(o.deshabilitada).toBe(false)
    expect(o.texto).toContain('7 disponibles')
    expect(o.texto).toMatch(/portal.*sin dato de Google/)
  })

  // Si la Licensing API no contestó, la página no recibe `consumo` o lo recibe vacío: es lo mismo.
  it('sin la prop consumo (Google no contestó) también se ofrece, con el conteo interno', async () => {
    await abrirAsignarLicencia([licencia({ assigned_count: 3, total_units: 10 })])

    expect(opciones()).toHaveLength(1)
    expect(opciones()[0].deshabilitada).toBe(false)
    expect(opciones()[0].texto).toMatch(/portal.*sin dato de Google/)
  })

  it('el consumo es por empresa: lo de otra empresa con el mismo SKU no la apaga', async () => {
    await abrirAsignarLicencia(
      [licencia({ empresa_id: 'emp-1', assigned_count: 3 })],
      { 'emp-2': { 'SKU-1': 10 } },
    )

    expect(opciones()[0].deshabilitada).toBe(false)
    expect(opciones()[0].texto).toContain('7 disponibles')
  })

  it('una licencia que no es de Google (sin SKU) se comporta como siempre, sin etiqueta', async () => {
    await abrirAsignarLicencia(
      [licencia({ name: 'Adobe', plan: 'CC', google_sku_id: null, assigned_count: 3, total_units: 10 })],
      { 'emp-1': { 'SKU-1': 10 } },
    )

    const [o] = opciones()
    expect(o.deshabilitada).toBe(false)
    expect(o.texto).toContain('7 disponibles')
    expect(o.texto).not.toMatch(/Google|portal/)
  })

  it('sin SKU y llena en el padrón: se ve deshabilitada, sin etiqueta de fuente (es la única)', async () => {
    await abrirAsignarLicencia([licencia({ google_sku_id: null, assigned_count: 10, total_units: 10 })], {})

    const [o] = opciones()
    expect(o.deshabilitada).toBe(true)
    expect(o.texto).toMatch(/sin cupo/i)
    expect(o.texto).not.toMatch(/según/)
  })

  it('una licencia sin cupo no impide elegir otra que sí tiene', async () => {
    await abrirAsignarLicencia(
      [
        licencia({ id: 'l1', name: 'Llena', google_sku_id: null, assigned_count: 10, total_units: 10 }),
        licencia({ id: 'l2', name: 'Con lugar', google_sku_id: null, assigned_count: 1, total_units: 10 }),
      ],
    )

    expect(opciones().find(o => o.texto.startsWith('Llena'))).toMatchObject({ deshabilitada: true })
    expect(opciones().find(o => o.texto.startsWith('Con lugar'))).toMatchObject({ deshabilitada: false })
  })

  it('singular: una sola disponible', async () => {
    await abrirAsignarLicencia([licencia({ google_sku_id: null, assigned_count: 9, total_units: 10 })])

    expect(opciones()[0].texto).toContain('1 disponible)')
  })
})
