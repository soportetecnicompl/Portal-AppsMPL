// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const { completarTareaIt, asignarEquipoIt, asignarLicenciasIt, refresh } = vi.hoisted(() => ({
  completarTareaIt: vi.fn(async (..._a: unknown[]) => ({ ok: true }) as { ok: true } | { ok: false; error: string }),
  asignarEquipoIt: vi.fn(async (..._a: unknown[]) => ({ ok: true }) as { ok: true } | { ok: false; error: string }),
  asignarLicenciasIt: vi.fn(async (..._a: unknown[]) => ({ ok: true }) as { ok: true } | { ok: false; error: string }),
  refresh: vi.fn(),
}))
vi.mock('@/lib/it-manager/onboarding-tarjeta-actions', () => ({ completarTareaIt, asignarEquipoIt, asignarLicenciasIt }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }))

import { OnboardingTarjetas } from './onboarding-tarjetas'
import type { ProcesoParaIt, TareaItTarjeta } from '@/lib/rrhh/procesos-server'
import type { Asset, License } from '@/lib/it-manager/types'
import type { Empresa } from '@/lib/empresas/types'
import type { ConsumoPorEmpresa } from '@/lib/google/consumo'

const tarea = (extra: Partial<TareaItTarjeta>): TareaItTarjeta => ({
  id: 't', clave: 'x', titulo: 'T', clase: 'derivada', estado: 'pendiente', comprobacion: '',
  ticket_numero: null, valor: '', ...extra,
})

const TAREAS: TareaItTarjeta[] = [
  tarea({ id: 't-co', clave: 'correo_creado', titulo: 'Crear correo institucional', clase: 'ticket', comprobacion: 'Ticket abierto', ticket_numero: 41 }),
  tarea({ id: 't-ac', clave: 'accesos_sistemas', titulo: 'Accesos a sistemas', clase: 'ticket', estado: 'completada', comprobacion: 'Ticket resuelto', ticket_numero: 42, valor: 'Salesforce y carpetas' }),
  tarea({ id: 't-eq', clave: 'equipo_asignado', titulo: 'Equipo asignado', comprobacion: 'Sin equipo asignado' }),
  tarea({ id: 't-li', clave: 'licencias_asignadas', titulo: 'Licencias asignadas', comprobacion: 'Sin licencias' }),
]

const proceso = (extra: Partial<ProcesoParaIt> = {}): ProcesoParaIt => ({
  id: 'p1', employee_id: 'e1', tipo: 'onboarding', colaborador: 'Ana Pérez', sede: 'SPS',
  fecha_objetivo: '2026-12-22', diasRestantes: 1, pendientesIt: 3, totalIt: 4, sinMaterializar: 0,
  tareasIt: TAREAS, ...extra,
})

const activo = (id: string, extra: Partial<Asset> = {}) => ({
  id, brand: 'Dell', model: `Latitude ${id}`, serie: `SN-${id}`, type: 'laptop', status: 'available',
  parent_id: null, purchase_price: 0, ...extra,
}) as unknown as Asset

const licencia = (extra: Partial<License>): License => ({
  id: 'l1', empresa_id: 'emp-1', name: 'Google Workspace', provider: 'Google', plan: 'Enterprise Plus',
  cost_per_unit: 12, billing_cycle: 'monthly', total_units: 10, renewal_date: '',
  payment_method: '', notes: '', google_sku_id: 'SKU-1', created_at: '', updated_at: '',
  assigned_count: 0, ...extra,
})

const EMPRESAS = [{ id: 'emp-1', nombre: 'MPL' }] as unknown as Empresa[]

function dibujar(opts: {
  procesos?: ProcesoParaIt[]; assets?: Asset[]; licenses?: License[]; consumo?: ConsumoPorEmpresa
} = {}) {
  render(
    <OnboardingTarjetas
      procesos={opts.procesos ?? [proceso()]} hoy="2026-12-21"
      availableAssets={opts.assets ?? [activo('a1'), activo('a2')]}
      licenses={opts.licenses ?? [licencia({})]} empresas={EMPRESAS} consumo={opts.consumo}
    />,
  )
  return userEvent.setup()
}

beforeEach(() => {
  vi.clearAllMocks()
  completarTareaIt.mockResolvedValue({ ok: true })
  asignarEquipoIt.mockResolvedValue({ ok: true })
  asignarLicenciasIt.mockResolvedValue({ ok: true })
})

describe('Altas de IT — tarjetas', () => {
  it('una tarjeta por persona, con la fecha y el avance de IT', () => {
    dibujar({ procesos: [proceso(), proceso({ id: 'p2', colaborador: 'Luis Mora', diasRestantes: 10, fecha_objetivo: '2026-12-31' })] })

    expect(screen.getAllByRole('region')).toHaveLength(2)
    expect(screen.getByText('Ana Pérez')).toBeTruthy()
    expect(screen.getByText(/Ingresa en 1 día/)).toBeTruthy()
    expect(screen.getAllByText(/Falta: 3 de 4 tareas de IT/).length).toBeGreaterThan(0)
    expect(screen.getByText('Aquí solo ves lo que le toca a IT.')).toBeTruthy()
  })

  it('no hay pasos «1 de 4»', () => {
    dibujar()
    expect(screen.queryByText(/paso \d+ de \d+/i)).toBeNull()
    expect(screen.queryByText(/\b1 de 4\b/)).toBeNull()
  })

  it('el valor guardado solo se ve en la tarea completada; la hecha no tiene botón', () => {
    dibujar()
    expect(screen.getByText(/Ticket #42 resuelto · Salesforce y carpetas/)).toBeTruthy()
    expect(screen.getByText(/Ticket #41 abierto/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Accesos a sistemas/ })).toBeNull()
  })

  it('un valor en una tarea pendiente no se muestra', () => {
    dibujar({ procesos: [proceso({ tareasIt: [tarea({ id: 'x', clave: 'correo_creado', clase: 'ticket', valor: 'secreto@mpl.hn' })] })] })
    expect(screen.queryByText(/secreto@mpl.hn/)).toBeNull()
  })

  it('botones: «Asignar» en equipo y licencias, «Completar» en correo', () => {
    dibujar()
    expect(screen.getByRole('button', { name: 'Asignar Equipo asignado' }).textContent).toBe('Asignar')
    expect(screen.getByRole('button', { name: 'Asignar Licencias asignadas' }).textContent).toBe('Asignar')
    expect(screen.getByRole('button', { name: 'Completar Crear correo institucional' }).textContent).toBe('Completar')
  })

  it('no contiene datos de RRHH: el nombre sí; RTN, banco, IHSS no', () => {
    const { container } = render(
      <OnboardingTarjetas procesos={[proceso()]} hoy="2026-12-21" availableAssets={[]} licenses={[]} empresas={EMPRESAS} />,
    )
    const texto = container.textContent ?? ''
    expect(texto).toContain('Ana Pérez')
    for (const dato of ['RTN', 'Banco', 'IHSS', 'RAP', 'cuenta bancaria', 'identidad']) {
      expect(texto).not.toMatch(new RegExp(dato, 'i'))
    }
  })
})

describe('Altas de IT — Equipo', () => {
  it('abre el inventario disponible y asigna lo elegido', async () => {
    const user = dibujar()
    await user.click(screen.getByRole('button', { name: 'Asignar Equipo asignado' }))

    const boton = screen.getByRole('button', { name: /Asignar 0 equipo/ }) as HTMLButtonElement
    expect(boton.disabled).toBe(true)
    await user.click(screen.getByRole('checkbox', { name: /Latitude a2/ }))
    await user.click(screen.getByRole('button', { name: 'Asignar 1 equipo(s)' }))

    expect(asignarEquipoIt).toHaveBeenCalledWith('p1', ['a2'])
    expect(refresh).toHaveBeenCalled()
  })

  it('marcar un principal marca lo que cuelga de él', async () => {
    const user = dibujar({ assets: [activo('a1'), activo('h1', { parent_id: 'a1', model: 'Dock' })] })
    await user.click(screen.getByRole('button', { name: 'Asignar Equipo asignado' }))
    await user.click(screen.getByRole('checkbox', { name: /Latitude a1/ }))
    await user.click(screen.getByRole('button', { name: 'Asignar 2 equipo(s)' }))
    expect(asignarEquipoIt).toHaveBeenCalledWith('p1', ['a1', 'h1'])
  })

  it('muestra el error del servidor y, si fue parcial, refresca igual', async () => {
    asignarEquipoIt.mockResolvedValue({ ok: false, error: 'No está disponible (ya se asignaron 1 de 2)' })
    const user = dibujar()
    await user.click(screen.getByRole('button', { name: 'Asignar Equipo asignado' }))
    await user.click(screen.getByRole('checkbox', { name: /Latitude a1/ }))
    await user.click(screen.getByRole('checkbox', { name: /Latitude a2/ }))
    await user.click(screen.getByRole('button', { name: 'Asignar 2 equipo(s)' }))

    expect(screen.getByRole('alert').textContent).toContain('ya se asignaron 1 de 2')
    expect(refresh).toHaveBeenCalled()
  })

  it('un error sin avance no refresca', async () => {
    asignarEquipoIt.mockResolvedValue({ ok: false, error: 'Sin permiso' })
    const user = dibujar()
    await user.click(screen.getByRole('button', { name: 'Asignar Equipo asignado' }))
    await user.click(screen.getByRole('checkbox', { name: /Latitude a1/ }))
    await user.click(screen.getByRole('button', { name: 'Asignar 1 equipo(s)' }))
    expect(screen.getByRole('alert').textContent).toContain('Sin permiso')
    expect(refresh).not.toHaveBeenCalled()
  })
})

describe('Altas de IT — Licencias', () => {
  async function abrir(licenses: License[], consumo?: ConsumoPorEmpresa) {
    const user = dibujar({ licenses, consumo })
    await user.click(screen.getByRole('button', { name: 'Asignar Licencias asignadas' }))
    return user
  }

  it('Google dice que está llena aunque el padrón diga que sobran: «Sin cupo» y no se puede elegir', async () => {
    await abrir([licencia({ assigned_count: 3 })], { 'emp-1': { 'SKU-1': 10 } })
    expect(screen.getByText(/Sin cupo según Google/)).toBeTruthy()
    expect((screen.getByRole('checkbox', { name: /Google Workspace/ }) as HTMLInputElement).disabled).toBe(true)
  })

  it('limita el portal: la cifra es la del portal y lo dice', async () => {
    await abrir([licencia({ assigned_count: 8 })], { 'emp-1': { 'SKU-1': 4 } })
    expect(screen.getByText(/2\/10 disponibles según el registro del portal/)).toBeTruthy()
  })

  it('sin dato de Google cae al conteo interno, lo etiqueta y deja elegir y asignar', async () => {
    const user = await abrir([licencia({ assigned_count: 3 })], {})
    expect(screen.getByText(/7\/10 disponibles/)).toBeTruthy()
    expect(screen.getByText(/portal.*sin dato de Google/)).toBeTruthy()
    await user.click(screen.getByRole('checkbox', { name: /Google Workspace/ }))
    await user.click(screen.getByRole('button', { name: 'Asignar 1 licencia(s)' }))
    expect(asignarLicenciasIt).toHaveBeenCalledWith('p1', ['l1'])
    expect(refresh).toHaveBeenCalled()
  })
})

describe('Altas de IT — Correo y Accesos', () => {
  it('Correo pide el valor, no deja enviarlo vacío y llama a completarTareaIt', async () => {
    const user = dibujar()
    await user.click(screen.getByRole('button', { name: 'Completar Crear correo institucional' }))

    const grupo = screen.getByRole('group', { name: 'Crear correo institucional' })
    const campo = within(grupo).getByLabelText('Correo creado') as HTMLInputElement
    const boton = within(grupo).getByRole('button', { name: 'Completar y resolver el ticket' }) as HTMLButtonElement
    expect(boton.disabled).toBe(true)
    expect(campo.className).toContain('text-base')

    await user.type(campo, 'ana.perez@mpl.hn')
    expect(boton.disabled).toBe(false)
    await user.click(boton)

    expect(completarTareaIt).toHaveBeenCalledWith('t-co', 'ana.perez@mpl.hn')
    expect(refresh).toHaveBeenCalled()
  })

  it('Accesos pide los sistemas con acceso', async () => {
    const tareas = [tarea({ id: 't-ac', clave: 'accesos_sistemas', titulo: 'Accesos a sistemas', clase: 'ticket', ticket_numero: 5 })]
    const user = dibujar({ procesos: [proceso({ tareasIt: tareas })] })
    await user.click(screen.getByRole('button', { name: 'Completar Accesos a sistemas' }))
    await user.type(screen.getByLabelText('Sistemas con acceso'), 'Salesforce')
    await user.click(screen.getByRole('button', { name: 'Completar y resolver el ticket' }))
    expect(completarTareaIt).toHaveBeenCalledWith('t-ac', 'Salesforce')
  })

  it('muestra el error del servidor y no refresca', async () => {
    completarTareaIt.mockResolvedValue({ ok: false, error: 'El ticket ya está resuelto' })
    const user = dibujar()
    await user.click(screen.getByRole('button', { name: 'Completar Crear correo institucional' }))
    await user.type(screen.getByLabelText('Correo creado'), 'x@mpl.hn')
    await user.click(screen.getByRole('button', { name: 'Completar y resolver el ticket' }))
    expect(screen.getByRole('alert').textContent).toContain('El ticket ya está resuelto')
    expect(refresh).not.toHaveBeenCalled()
  })
})
