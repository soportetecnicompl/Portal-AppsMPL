// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const { updateLicense, createLicense } = vi.hoisted(() => ({
  updateLicense: vi.fn(async () => ({ success: true })),
  createLicense: vi.fn(async () => ({ success: true })),
}))

// `licenses-view.tsx` importa las Server Actions del portal: en un test no hay servidor.
vi.mock('@/lib/it-manager/actions', () => ({
  createLicense, updateLicense, deleteLicense: vi.fn(), assignLicense: vi.fn(), revokeLicense: vi.fn(),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))
// El feed de actividad hace su propia carga; no es lo que se prueba acá.
vi.mock('./activity-feed', () => ({ AsyncActivityFeed: () => null }))

import { LicensesView } from './licenses-view'
import { PermissionProvider } from './permission-context'
import { buildPerms } from '@/lib/it-manager/permissions'
import type { License } from '@/lib/it-manager/types'
import type { Empresa } from '@/lib/empresas/types'

const licencia = (extra: Partial<License>): License => ({
  id: 'l1', empresa_id: 'emp-1', name: 'Google Workspace', provider: 'Google', plan: 'Business',
  cost_per_unit: 12, billing_cycle: 'monthly', total_units: 10, renewal_date: '',
  payment_method: '', notes: '', google_sku_id: null, created_at: '', updated_at: '',
  assigned_count: 0, ...extra,
})

const EMPRESAS = [
  { id: 'emp-1', nombre: 'MPL' },
  { id: 'emp-2', nombre: 'AISA' },
] as unknown as Empresa[]

const SKUS = [{ skuId: '1010020020', skuName: 'Enterprise Plus' }]

function pintar(
  licenses: License[],
  extra: { consumo?: Record<string, Record<string, number>>; skusConocidos?: { skuId: string; skuName: string }[] } = {},
) {
  return render(
    <PermissionProvider perms={buildPerms('admin')}>
      <LicensesView
        licenses={licenses}
        employees={[]}
        empresas={EMPRESAS}
        consolidado={false}
        {...extra}
      />
    </PermissionProvider>,
  )
}

beforeEach(() => {
  localStorage.clear()
  updateLicense.mockClear()
  createLicense.mockClear()
})

describe('consumo de Google en la lista de licencias', () => {
  it('muestra cuántas están asignadas en Google cuando hay SKU y conteo', () => {
    pintar(
      [licencia({ google_sku_id: '1010020020', total_units: 10 })],
      { consumo: { 'emp-1': { '1010020020': 7 } } },
    )
    expect(screen.getByText('7 de 10 asignadas en Google')).toBeInTheDocument()
  })

  // Una licencia de Adobe no tiene SKU: no tenemos el dato, y un "0 de 10" se leería como
  // "nadie la usa".
  it('una licencia sin SKU no muestra nada de consumo', () => {
    pintar(
      [licencia({ name: 'Adobe', google_sku_id: null })],
      { consumo: { 'emp-1': { '1010020020': 7 } } },
    )
    expect(screen.queryByText(/en Google/)).toBeNull()
    expect(screen.queryByText(/^0 de/)).toBeNull()
  })

  // Un SKU que nadie tiene todavía no aparece en el conteo de Google: tampoco es un cero.
  it('un SKU que nadie tiene todavía no muestra un cero', () => {
    pintar(
      [licencia({ google_sku_id: '1010020999' })],
      { consumo: { 'emp-1': { '1010020020': 7 } } },
    )
    expect(screen.queryByText(/en Google/)).toBeNull()
    expect(screen.queryByText(/0 de/)).toBeNull()
  })

  it('si Google no contestó (sin consumo), la lista sigue en pie y sin conteos', () => {
    pintar([licencia({ google_sku_id: '1010020020' })])
    expect(screen.getByText('Google Workspace')).toBeInTheDocument()
    expect(screen.queryByText(/en Google/)).toBeNull()
  })

  // Review Focus 5: el mismo SKU en dos empresas cuenta sobre el tenant de CADA una.
  it('dos empresas con el mismo SKU muestran cada una su propio conteo', () => {
    pintar(
      [
        licencia({ id: 'l1', empresa_id: 'emp-1', name: 'Workspace MPL', google_sku_id: '1010020020', total_units: 10 }),
        licencia({ id: 'l2', empresa_id: 'emp-2', name: 'Workspace AISA', google_sku_id: '1010020020', total_units: 4 }),
      ],
      { consumo: { 'emp-1': { '1010020020': 7 }, 'emp-2': { '1010020020': 2 } } },
    )
    expect(screen.getByText('7 de 10 asignadas en Google')).toBeInTheDocument()
    expect(screen.getByText('2 de 4 asignadas en Google')).toBeInTheDocument()
  })
})

// La vista tiene tres modos y el usuario usa los tres: el consumo tiene que salir en cada uno, y la
// regla de "sin dato no se muestra nada" tiene que cumplirse en cada uno.
describe('consumo de Google en la cuadrícula', () => {
  beforeEach(() => localStorage.setItem('it-mgr-view-licenses', 'grid'))

  it('muestra el conteo, por empresa', () => {
    pintar(
      [
        licencia({ id: 'l1', empresa_id: 'emp-1', name: 'Workspace MPL', google_sku_id: '1010020020', total_units: 10 }),
        licencia({ id: 'l2', empresa_id: 'emp-2', name: 'Workspace AISA', google_sku_id: '1010020020', total_units: 4 }),
      ],
      { consumo: { 'emp-1': { '1010020020': 7 }, 'emp-2': { '1010020020': 2 } } },
    )
    expect(screen.getByText('7 de 10 asignadas en Google')).toBeInTheDocument()
    expect(screen.getByText('2 de 4 asignadas en Google')).toBeInTheDocument()
  })

  it('sin SKU, o con un SKU que nadie tiene, no muestra nada ni un cero', () => {
    pintar(
      [
        licencia({ id: 'l1', name: 'Adobe', google_sku_id: null }),
        licencia({ id: 'l2', name: 'Workspace nuevo', google_sku_id: '1010020999' }),
      ],
      { consumo: { 'emp-1': { '1010020020': 7 } } },
    )
    expect(screen.getByText('Adobe')).toBeInTheDocument()
    expect(screen.queryByText(/en Google/)).toBeNull()
    expect(screen.queryByText(/0 de/)).toBeNull()
  })

  it('un SKU llamado como una propiedad del prototipo no pinta basura', () => {
    pintar(
      [licencia({ google_sku_id: 'constructor' })],
      { consumo: { 'emp-1': { '1010020020': 7 } } },
    )
    expect(screen.queryByText(/en Google/)).toBeNull()
  })
})

describe('consumo de Google en el panel lateral', () => {
  beforeEach(() => localStorage.setItem('it-mgr-view-licenses', 'lateral'))

  it('muestra el conteo al seleccionar la licencia', async () => {
    const usuario = userEvent.setup()
    pintar(
      [licencia({ google_sku_id: '1010020020', total_units: 10 })],
      { consumo: { 'emp-1': { '1010020020': 7 } } },
    )
    expect(screen.queryByText(/en Google/)).toBeNull()

    await usuario.click(screen.getByRole('button', { name: /Google Workspace/ }))

    expect(screen.getByText('7 de 10 asignadas en Google')).toBeInTheDocument()
  })

  it('una licencia sin SKU seleccionada no muestra nada ni un cero', async () => {
    const usuario = userEvent.setup()
    pintar(
      [licencia({ name: 'Adobe', google_sku_id: null })],
      { consumo: { 'emp-1': { '1010020020': 7 } } },
    )

    await usuario.click(screen.getByRole('button', { name: /Adobe/ }))

    expect(screen.getByText(/asignados/)).toBeInTheDocument() // el panel sí se abrió
    expect(screen.queryByText(/en Google/)).toBeNull()
    expect(screen.queryByText(/0 de/)).toBeNull()
  })
})

describe('selector de SKU de Google al editar una licencia', () => {
  async function abrirEdicion(l: License) {
    const usuario = userEvent.setup()
    pintar([l], { skusConocidos: SKUS })
    await usuario.click(screen.getByRole('button', { name: `Editar ${l.name}` }))
    return usuario
  }

  it('una licencia sin SKU arranca en "No es una licencia de Google", sin campo de texto', async () => {
    await abrirEdicion(licencia({ google_sku_id: null }))

    expect(screen.getByLabelText('SKU de Google')).toHaveValue('')
    expect(screen.queryByLabelText('Escribir el SKU')).toBeNull()
  })

  it('ofrece los SKU que Google conoce, con su nombre', async () => {
    await abrirEdicion(licencia({ google_sku_id: null }))

    const selector = screen.getByLabelText('SKU de Google')
    expect(within(selector).getByRole('option', { name: 'Enterprise Plus' })).toHaveValue('1010020020')
  })

  it('una licencia con un SKU conocido lo trae seleccionado', async () => {
    await abrirEdicion(licencia({ google_sku_id: '1010020020' }))

    expect(screen.getByLabelText('SKU de Google')).toHaveValue('1010020020')
    expect(screen.queryByLabelText('Escribir el SKU')).toBeNull()
  })

  // El caso que obliga a tener el campo de texto: el SKU de un plan que nadie tiene todavía no
  // está en la lista que se deriva de las asignaciones.
  it('una licencia con un SKU que Google no lista abre en "Otro" con el SKU escrito', async () => {
    await abrirEdicion(licencia({ google_sku_id: '1010020999' }))

    expect(screen.getByLabelText('SKU de Google')).toHaveValue('otro')
    expect(screen.getByLabelText('Escribir el SKU')).toHaveValue('1010020999')
  })

  it('elegir "Otro" muestra el campo para escribirlo y se guarda lo escrito', async () => {
    const usuario = await abrirEdicion(licencia({ google_sku_id: null }))

    await usuario.selectOptions(screen.getByLabelText('SKU de Google'), 'otro')
    await usuario.type(screen.getByLabelText('Escribir el SKU'), '1010020999')
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }))

    expect(updateLicense).toHaveBeenCalledTimes(1)
    expect(updateLicense.mock.calls[0]).toEqual(['l1', expect.objectContaining({ google_sku_id: '1010020999' })])
  })

  it('elegir un SKU de la lista lo guarda', async () => {
    const usuario = await abrirEdicion(licencia({ google_sku_id: null }))

    await usuario.selectOptions(screen.getByLabelText('SKU de Google'), '1010020020')
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }))

    expect(updateLicense.mock.calls[0]).toEqual(['l1', expect.objectContaining({ google_sku_id: '1010020020' })])
  })

  it('volver a "No es una licencia de Google" manda el SKU vacío (el esquema lo guarda como null)', async () => {
    const usuario = await abrirEdicion(licencia({ google_sku_id: '1010020020' }))

    await usuario.selectOptions(screen.getByLabelText('SKU de Google'), '')
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }))

    expect(updateLicense.mock.calls[0]).toEqual(['l1', expect.objectContaining({ google_sku_id: '' })])
  })
})
