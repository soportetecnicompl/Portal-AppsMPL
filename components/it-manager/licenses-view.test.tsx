// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const { updateLicense, createLicense, descargarCsv } = vi.hoisted(() => ({
  descargarCsv: vi.fn(),
  updateLicense: vi.fn(async () => ({ success: true })),
  createLicense: vi.fn(async () => ({ success: true })),
}))

// `licenses-view.tsx` importa las Server Actions del portal: en un test no hay servidor.
vi.mock('@/lib/it-manager/actions', () => ({
  createLicense, updateLicense, deleteLicense: vi.fn(), assignLicense: vi.fn(), revokeLicense: vi.fn(),
}))
// Se intercepta SOLO la descarga: `generarCsv` corre de verdad y lo que se lee es el archivo real.
vi.mock('@/lib/csv', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/csv')>()),
  descargarCsv,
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
  descargarCsv.mockClear()
})

describe('consumo de Google en la lista de licencias', () => {
  it('muestra cuántas están asignadas en Google cuando hay SKU y conteo', () => {
    pintar(
      [licencia({ google_sku_id: '1010020020', total_units: 10 })],
      { consumo: { 'emp-1': { '1010020020': 7 } } },
    )
    // UNA cifra (la de la barra) y su fuente, sin repetir el número.
    expect(screen.getByText('7/10')).toBeInTheDocument()
    expect(screen.getByText('Asignadas en Google')).toBeInTheDocument()
    expect(screen.queryByText(/7 de 10/)).toBeNull()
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
    expect(screen.getByText('7/10')).toBeInTheDocument()
    expect(screen.getByText('2/4')).toBeInTheDocument()
    expect(screen.getAllByText('Asignadas en Google')).toHaveLength(2)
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
    expect(screen.getByText('Uso: 7/10')).toBeInTheDocument()
    expect(screen.getByText('Uso: 2/4')).toBeInTheDocument()
    expect(screen.getAllByText('Asignadas en Google')).toHaveLength(2)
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

    expect(screen.getByText('Uso: 7/10 · Asignadas en Google')).toBeInTheDocument()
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

// La decisión: para una licencia CON `google_sku_id`, el conteo de Google REEMPLAZA al del registro
// interno y se etiqueta como tal. Antes se sumaba una tercera cifra: "0/10" (portal), "10 de 10
// asignadas en Google" y "Ahorro: $1,440/año" en el mismo renglón, invitando a dar de baja puestos
// que estaban todos ocupados.
describe('una sola cifra de uso por licencia: Google manda si hay SKU y dato', () => {
  const CONSUMO_10 = { 'emp-1': { '1010020020': 10 } }

  // El renglón que antes mentía: 0 en el registro interno, 10 de 10 en Google.
  it('lista: la barra usa el número de Google y no hay ahorro, aunque el registro interno diga 0', () => {
    pintar(
      [licencia({ google_sku_id: '1010020020', total_units: 10, assigned_count: 0 })],
      { consumo: CONSUMO_10 },
    )
    expect(screen.getByText('10/10')).toBeInTheDocument()
    expect(screen.getByText('Asignadas en Google')).toBeInTheDocument()
    expect(screen.queryByText('0/10')).toBeNull()
    expect(screen.queryByText(/10 de 10/)).toBeNull()
    expect(screen.queryByText(/Ahorro/)).toBeNull()
  })

  it('lista: el ahorro se calcula sobre lo que sobra en Google, no sobre el registro interno', () => {
    // 4 en Google, 0 en el portal: sobran 6 × (12 × 12 meses = $144) = $864. Con el interno
    // serían 10 × 144 = $1,440.
    pintar(
      [licencia({ google_sku_id: '1010020020', total_units: 10, assigned_count: 0 })],
      { consumo: { 'emp-1': { '1010020020': 4 } } },
    )
    expect(screen.getByText('4/10')).toBeInTheDocument()
    expect(screen.getByText(/Ahorro: \$864\/año/)).toBeInTheDocument()
    expect(screen.queryByText(/Ahorro: \$1,440/)).toBeNull()
  })

  // Con SKU pero sin dato de Google, un ahorro sobre el registro interno es justo el número que
  // nadie debe mirar: no se muestra, ni en el renglón ni en el banner del total.
  it('lista: con SKU pero sin dato de Google no hay ahorro (ni banner), aunque el interno diga 0', () => {
    pintar([licencia({ google_sku_id: '1010020020', total_units: 10, assigned_count: 0 })])
    expect(screen.queryByText(/Ahorro/)).toBeNull()
    expect(screen.queryByText(/Ahorro potencial/)).toBeNull()
  })

  it('lista: con SKU que nadie tiene en Google tampoco hay ahorro', () => {
    pintar(
      [licencia({ google_sku_id: '1010020999', total_units: 10, assigned_count: 0 })],
      { consumo: CONSUMO_10 },
    )
    expect(screen.queryByText(/Ahorro/)).toBeNull()
  })

  // Adobe y compañía: sin `google_sku_id` no hay otra fuente, y nada cambia.
  it('lista: una licencia sin SKU sigue con su registro interno y su ahorro', () => {
    pintar(
      [licencia({ name: 'Adobe', google_sku_id: null, total_units: 10, assigned_count: 3 })],
      { consumo: CONSUMO_10 },
    )
    expect(screen.getByText('3/10')).toBeInTheDocument()
    // 7 sin usar × $144.
    expect(screen.getAllByText(/Ahorro: \$1,008\/año/).length).toBeGreaterThan(0)
  })

  it('el banner del total solo suma lo calculable: la de Google sin dato no aporta', () => {
    pintar(
      [
        licencia({ id: 'l1', name: 'Adobe', google_sku_id: null, total_units: 10, assigned_count: 3 }),
        licencia({ id: 'l2', name: 'Workspace', google_sku_id: '1010020020', total_units: 10, assigned_count: 0 }),
      ],
    )
    // Solo Adobe: 7 × 144 = $1,008. Si Workspace contara con su 0 interno, el total sería $2,448.
    expect(screen.getByText('Ahorro potencial al renovar')).toBeInTheDocument()
    expect(screen.queryByText(/2,448/)).toBeNull()
    expect(screen.getAllByText('$1,008').length).toBeGreaterThan(0)
  })

  it('cuadrícula: misma regla (10 en Google, 0 interno)', () => {
    localStorage.setItem('it-mgr-view-licenses', 'grid')
    pintar(
      [licencia({ google_sku_id: '1010020020', total_units: 10, assigned_count: 0 })],
      { consumo: CONSUMO_10 },
    )
    expect(screen.getByText('Uso: 10/10')).toBeInTheDocument()
    expect(screen.queryByText('Uso: 0/10')).toBeNull()
    expect(screen.queryByText(/Ahorro/)).toBeNull()
  })

  it('cuadrícula: con SKU pero sin dato de Google no hay ahorro', () => {
    localStorage.setItem('it-mgr-view-licenses', 'grid')
    pintar([licencia({ google_sku_id: '1010020020', total_units: 10, assigned_count: 0 })])
    expect(screen.queryByText(/Ahorro/)).toBeNull()
  })

  it('panel lateral: la fila y el encabezado usan el número de Google y no hay ahorro', async () => {
    localStorage.setItem('it-mgr-view-licenses', 'lateral')
    const usuario = userEvent.setup()
    pintar(
      [licencia({ google_sku_id: '1010020020', total_units: 10, assigned_count: 0 })],
      { consumo: CONSUMO_10 },
    )
    expect(screen.getByText(/^10\/10 · /)).toBeInTheDocument()
    expect(screen.queryByText(/^0\/10 · /)).toBeNull()

    await usuario.click(screen.getByRole('button', { name: /Google Workspace/ }))

    expect(screen.getByText('Uso: 10/10 · Asignadas en Google')).toBeInTheDocument()
    expect(screen.queryByText(/Ahorro: /)).toBeNull()
  })
})

// Un número por licencia, con su fuente visible: la cifra sin fuente tiene el mismo problema de fondo
// que dos cifras sin decir cuál manda.
describe('la fuente de la cifra siempre se dice cuando hay SKU de Google', () => {
  it('lista: con SKU y sin dato de Google, la barra se etiqueta como registro del portal', () => {
    pintar([licencia({ google_sku_id: '1010020020', total_units: 10, assigned_count: 3 })])
    expect(screen.getByText('3/10')).toBeInTheDocument()
    expect(screen.getByText('Registro del portal (sin dato de Google)')).toBeInTheDocument()
  })

  it('cuadrícula: ídem', () => {
    localStorage.setItem('it-mgr-view-licenses', 'grid')
    pintar([licencia({ google_sku_id: '1010020020', total_units: 10, assigned_count: 3 })])
    expect(screen.getByText('Uso: 3/10')).toBeInTheDocument()
    expect(screen.getByText('Registro del portal (sin dato de Google)')).toBeInTheDocument()
  })

  it('panel lateral: el encabezado de la licencia seleccionada lo dice', async () => {
    localStorage.setItem('it-mgr-view-licenses', 'lateral')
    const usuario = userEvent.setup()
    pintar([licencia({ google_sku_id: '1010020020', total_units: 10, assigned_count: 3 })])
    await usuario.click(screen.getByRole('button', { name: /Google Workspace/ }))
    expect(screen.getByText('Uso: 3/10 · Registro del portal (sin dato de Google)')).toBeInTheDocument()
  })

  // Adobe no tiene otra fuente con la que confundirse: no se etiqueta, nada cambia.
  it('una licencia sin SKU no lleva etiqueta de fuente', () => {
    pintar([licencia({ name: 'Adobe', google_sku_id: null, assigned_count: 3 })])
    expect(screen.queryByText(/Registro del portal/)).toBeNull()
    expect(screen.queryByText(/Asignadas en Google/)).toBeNull()
  })

  // Con dato de Google la cifra aparece UNA vez en el renglón de la lista, no dos.
  it('lista: con dato de Google el número no se repite en el renglón', () => {
    pintar(
      [licencia({ google_sku_id: '1010020020', total_units: 10, assigned_count: 0 })],
      { consumo: { 'emp-1': { '1010020020': 7 } } },
    )
    const fila = screen.getByText('Google Workspace').closest('tr') as HTMLElement
    expect(within(fila).getAllByText(/\b7\b/)).toHaveLength(1)
  })
})

// El CSV es lo que alguien se lleva a una reunión de presupuesto: no puede decir 0 donde la
// pantalla dice 10.
describe('CSV de licencias: la misma regla que la pantalla', () => {
  async function exportar() {
    const usuario = userEvent.setup()
    await usuario.click(screen.getByRole('button', { name: /exportar csv/i }))
    const contenido = descargarCsv.mock.calls.at(-1)![1] as string
    const [encabezado, ...filas] = contenido.split('\r\n')
    const columnas = encabezado.split(',')
    return filas.map(f => {
      const celdas = f.split(',')
      return {
        asignadas: celdas[columnas.indexOf('Asignadas')],
        fuente: celdas[columnas.indexOf('Fuente de asignadas')],
      }
    })
  }

  it('con SKU y dato de Google exporta el número de Google, y lo dice', async () => {
    pintar(
      [licencia({ google_sku_id: '1010020020', total_units: 10, assigned_count: 0 })],
      { consumo: { 'emp-1': { '1010020020': 10 } } },
    )
    expect(await exportar()).toEqual([{ asignadas: '10', fuente: 'Google' }])
  })

  it('con SKU y sin dato de Google exporta el del portal, marcado como tal', async () => {
    pintar([licencia({ google_sku_id: '1010020020', total_units: 10, assigned_count: 3 })])
    expect(await exportar()).toEqual([{ asignadas: '3', fuente: 'Portal (sin dato de Google)' }])
  })

  it('una licencia sin SKU exporta su registro del portal, como siempre', async () => {
    pintar(
      [licencia({ name: 'Adobe', google_sku_id: null, total_units: 10, assigned_count: 3 })],
      { consumo: { 'emp-1': { '1010020020': 10 } } },
    )
    expect(await exportar()).toEqual([{ asignadas: '3', fuente: 'Portal' }])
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
