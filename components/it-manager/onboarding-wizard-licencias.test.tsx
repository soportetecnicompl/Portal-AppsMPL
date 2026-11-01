// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const { confirmOnboarding } = vi.hoisted(() => ({ confirmOnboarding: vi.fn(async () => ({ success: true })) }))
vi.mock('@/lib/it-manager/actions', () => ({ confirmOnboarding }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))

import { OnboardingWizard } from './onboarding-wizard'
import type { Employee, License } from '@/lib/it-manager/types'
import type { Empresa } from '@/lib/empresas/types'
import type { ConsumoPorEmpresa } from '@/lib/google/consumo'

/**
 * En el paso 3 la cifra no es sólo texto: decide si una licencia se puede ELEGIR (`isFull` apaga el
 * clic). Si Google dice que un plan está lleno y el padrón interno dice que sobran 7, el asistente
 * no puede dejar elegirlo para que Google lo rechace después. Y al revés: si Google no contestó, la
 * cifra cae al conteo interno, etiquetada, y NUNCA bloquea por no haber podido leer Google.
 */

const EMPLEADO: Employee = {
  id: 'e1', first_name: 'Juan', last_name: 'Pérez', email: 'juan.perez@mpl.hn',
  sede: 'TGU', dept: 'TI', status: 'active', start_date: null, end_date: null,
  id_usuario: 'jperez', notes: '',
  empresa_id: 'emp-1', departamento_id: null, puesto_id: null, jefe_id: null,
  tipo_contrato: '', estado_laboral: 'activo', created_at: '', updated_at: '',
}

const EMPRESAS = [{ id: 'emp-1', nombre: 'MPL' }] as unknown as Empresa[]

const licencia = (extra: Partial<License>): License => ({
  id: 'l1', empresa_id: 'emp-1', name: 'Google Workspace', provider: 'Google', plan: 'Enterprise Plus',
  cost_per_unit: 12, billing_cycle: 'monthly', total_units: 10, renewal_date: '',
  payment_method: '', notes: '', google_sku_id: 'SKU-1', created_at: '', updated_at: '',
  assigned_count: 0, ...extra,
})

async function irAlPasoDeLicencias(licenses: License[], consumo?: ConsumoPorEmpresa) {
  const user = userEvent.setup()
  render(
    <OnboardingWizard
      employees={[EMPLEADO]} availableAssets={[]} licenses={licenses} empresas={EMPRESAS}
      procesos={[]} consumo={consumo}
    />,
  )
  await user.selectOptions(screen.getByRole('combobox'), 'e1')
  await user.click(screen.getByRole('button', { name: /Siguiente/ }))
  await user.click(screen.getByRole('button', { name: /Siguiente/ }))
  return user
}

const SIN_CUPO = /Sin cupo/

describe('asistente de alta — paso de licencias: puestos según la fuente', () => {
  it('Google dice que está llena aunque el padrón diga que sobran 7: «Sin cupo» y no se puede elegir', async () => {
    const user = await irAlPasoDeLicencias(
      [licencia({ assigned_count: 3, total_units: 10 })],
      { 'emp-1': { 'SKU-1': 10 } },
    )

    expect(screen.getByText(/Sin cupo según Google/)).toBeTruthy()
    await user.click(screen.getByText(/Google Workspace/))
    expect(screen.queryByText(/1 seleccionada/)).toBeNull()
  })

  it('Google dice que sobran y el padrón también: se puede elegir, con la cifra de Google', async () => {
    const user = await irAlPasoDeLicencias(
      [licencia({ assigned_count: 0, total_units: 10 })],
      { 'emp-1': { 'SKU-1': 4 } },
    )

    expect(screen.queryByText(SIN_CUPO)).toBeNull()
    expect(screen.getByText(/6\/10 disponibles/)).toBeTruthy()
    expect(screen.getByText(/según Google/)).toBeTruthy()
    await user.click(screen.getByText(/Google Workspace/))
    expect(screen.getByText(/1 seleccionada/)).toBeTruthy()
  })

  // El servidor (`confirmOnboarding`, trigger `license_assignments_cupo`) cuenta el cupo contra el
  // padrón: ofrecerla sería prometer algo que se rechaza al confirmar.
  it('Google dice que sobran pero el padrón dice que está llena: sin cupo según el portal, no se elige', async () => {
    const user = await irAlPasoDeLicencias(
      [licencia({ assigned_count: 10, total_units: 10 })],
      { 'emp-1': { 'SKU-1': 4 } },
    )

    expect(screen.getByText(/Sin cupo según el registro del portal/)).toBeTruthy()
    await user.click(screen.getByText(/Google Workspace/))
    expect(screen.queryByText(/1 seleccionada/)).toBeNull()
  })

  it('si limita el portal (2 libres) y Google tiene más (6), la cifra es la del portal y lo dice', async () => {
    await irAlPasoDeLicencias(
      [licencia({ assigned_count: 8, total_units: 10 })],
      { 'emp-1': { 'SKU-1': 4 } },
    )

    expect(screen.queryByText(SIN_CUPO)).toBeNull()
    expect(screen.getByText(/2\/10 disponibles según el registro del portal/)).toBeTruthy()
  })

  // El caso "Google no contestó": consumo vacío, la licencia tiene SKU.
  it('sin dato de Google cae al conteo interno, lo etiqueta y deja elegir', async () => {
    const user = await irAlPasoDeLicencias([licencia({ assigned_count: 3, total_units: 10 })], {})

    expect(screen.queryByText(SIN_CUPO)).toBeNull()
    expect(screen.getByText(/7\/10 disponibles/)).toBeTruthy()
    expect(screen.getByText(/portal.*sin dato de Google/)).toBeTruthy()
    await user.click(screen.getByText(/Google Workspace/))
    expect(screen.getByText(/1 seleccionada/)).toBeTruthy()
  })

  it('sin la prop consumo el asistente se comporta igual (Google no contestó, o el rol no lo ve)', async () => {
    await irAlPasoDeLicencias([licencia({ assigned_count: 3, total_units: 10 })])

    expect(screen.getByText(/7\/10 disponibles/)).toBeTruthy()
    expect(screen.getByText(/portal.*sin dato de Google/)).toBeTruthy()
  })

  it('el consumo es por empresa: el de otra empresa con el mismo SKU no bloquea ésta', async () => {
    await irAlPasoDeLicencias(
      [licencia({ assigned_count: 3 })],
      { 'emp-2': { 'SKU-1': 10 } },
    )

    expect(screen.queryByText(SIN_CUPO)).toBeNull()
    expect(screen.getByText(/7\/10 disponibles/)).toBeTruthy()
  })

  it('una licencia que no es de Google no lleva etiqueta de fuente', async () => {
    await irAlPasoDeLicencias(
      [licencia({ name: 'Adobe', plan: 'CC', google_sku_id: null, assigned_count: 3 })],
      { 'emp-1': { 'SKU-1': 10 } },
    )

    expect(screen.getByText(/7\/10 disponibles/)).toBeTruthy()
    expect(screen.queryByText(/Google\)|según Google|sin dato de Google/)).toBeNull()
  })

  it('sin SKU y llena en el padrón: sigue sin cupo (es la única fuente)', async () => {
    await irAlPasoDeLicencias([licencia({ google_sku_id: null, assigned_count: 10, total_units: 10 })], {})

    expect(screen.getByText(SIN_CUPO)).toBeTruthy()
  })
})
