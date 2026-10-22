// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('@/lib/rrhh/permisos-guiado/guiadas-actions', () => ({
  crearSolicitudGuiada: vi.fn(),
  opcionesGuiadas: vi.fn(),
}))

import { NuevaSolicitudFlujo } from '@/components/rrhh/permisos/nueva-solicitud-flujo'
import { TarjetasTipo } from '@/components/rrhh/permisos/tarjetas-tipo'
import type { OpcionesGuiadas } from '@/lib/rrhh/permisos-guiado/guiadas-actions'

const TODOS = ['vacaciones', 'home_office', 'diligencia_personal', 'salida_trabajo'] as const

const opciones = (tipos: OpcionesGuiadas['tiposDisponibles'] = [...TODOS]): OpcionesGuiadas => ({
  ok: true, saldo: 12, tiposDisponibles: tipos, maxHorasDiligencia: 4,
  hoy: '2026-10-22', manana: '2026-10-23', tieneJefe: true,
})

describe('TarjetasTipo', () => {
  it('cuatro tarjetas con nombre accesible y ayuda', () => {
    render(<TarjetasTipo tipos={[...TODOS]} onElegir={() => {}} />)
    const botones = screen.getAllByRole('button')
    expect(botones).toHaveLength(4)
    const ayudas: Record<string, string> = {
      Vacaciones: 'Días libres',
      'Home Office': 'Trabajar desde casa',
      'Diligencia personal': 'Salir unas horas hoy o mañana',
      'Salgo por trabajo': 'Visita a un cliente o un caso · solo aviso',
    }
    for (const [nombre, ayuda] of Object.entries(ayudas)) {
      const b = screen.getByRole('button', { name: nombre })
      expect(b).toHaveAccessibleDescription(ayuda)
      expect(b.className).toContain('min-h-11')
      expect(b.className).toContain('md:min-h-0')
    }
  })

  it('los íconos son de línea, sin fondo y ocultos al lector', () => {
    render(<TarjetasTipo tipos={[...TODOS]} onElegir={() => {}} />)
    for (const b of screen.getAllByRole('button')) {
      const svg = b.querySelector('svg')!
      expect(svg.getAttribute('stroke-width')).toBe('1.5')
      expect(svg.getAttribute('aria-hidden')).toBe('true')
      expect(svg.parentElement).toBe(b)
      expect(svg.getAttribute('class') ?? '').not.toMatch(/\bbg-|rounded/)
    }
  })

  it('solo muestra los tipos que recibe, en su orden', () => {
    render(<TarjetasTipo tipos={['home_office', 'vacaciones']} onElegir={() => {}} />)
    const nombres = screen.getAllByRole('button').map(b => b.textContent)
    expect(nombres).toHaveLength(2)
    expect(nombres[0]).toContain('Home Office')
    expect(nombres[1]).toContain('Vacaciones')
  })

  it('elegir una tarjeta avisa con su tipo, también con el teclado', async () => {
    const onElegir = vi.fn()
    const user = userEvent.setup()
    render(<TarjetasTipo tipos={[...TODOS]} onElegir={onElegir} />)
    await user.click(screen.getByRole('button', { name: 'Diligencia personal' }))
    expect(onElegir).toHaveBeenLastCalledWith('diligencia_personal')
    screen.getByRole('button', { name: 'Salgo por trabajo' }).focus()
    await user.keyboard('{Enter}')
    expect(onElegir).toHaveBeenLastCalledWith('salida_trabajo')
  })

  it('el foco es visible', () => {
    render(<TarjetasTipo tipos={['vacaciones']} onElegir={() => {}} />)
    expect(screen.getByRole('button').className).toContain('focus-visible:ring-2')
  })
})

describe('NuevaSolicitudFlujo', () => {
  it('elegir una tarjeta abre su formulario y deja volver', async () => {
    const user = userEvent.setup()
    render(<NuevaSolicitudFlujo opciones={opciones()} />)
    expect(screen.getAllByRole('button')).toHaveLength(4)
    await user.click(screen.getByRole('button', { name: 'Home Office' }))
    expect(screen.queryByRole('button', { name: 'Vacaciones' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Home Office' })).toBeTruthy()
    expect(screen.getByRole('form', { name: 'Home Office' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Volver' }))
    expect(screen.getAllByRole('button')).toHaveLength(4)
    expect(screen.queryByRole('heading', { name: 'Home Office' })).toBeNull()
  })

  it('cada tarjeta abre el formulario de su tipo', async () => {
    const user = userEvent.setup()
    render(<NuevaSolicitudFlujo opciones={opciones()} />)
    const nombres = ['Vacaciones', 'Home Office', 'Diligencia personal', 'Salgo por trabajo']
    for (const nombre of nombres) {
      await user.click(screen.getByRole('button', { name: nombre }))
      expect(screen.getByRole('form', { name: nombre })).toBeTruthy()
      await user.click(screen.getByRole('button', { name: 'Volver' }))
    }
  })

  it('volver y elegir el mismo tipo conserva lo escrito', async () => {
    const user = userEvent.setup()
    render(<NuevaSolicitudFlujo opciones={opciones()} />)
    await user.click(screen.getByRole('button', { name: 'Diligencia personal' }))
    await user.type(screen.getByRole('textbox', { name: 'Motivo' }), 'Cita en el banco')
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '14:00' } })
    await user.click(screen.getByRole('button', { name: 'Volver' }))
    // Mientras se ve el paso 1, el formulario no está a la vista ni al lector.
    expect(screen.queryByRole('form', { name: 'Diligencia personal' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Motivo' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Diligencia personal' }))
    const form = within(screen.getByRole('form', { name: 'Diligencia personal' }))
    expect(form.getByRole('textbox', { name: 'Motivo' })).toHaveValue('Cita en el banco')
    expect(form.getByLabelText('Desde')).toHaveValue('14:00')
  })

  it('el foco va al título del paso que se abre, y no se mueve al cargar', async () => {
    const user = userEvent.setup()
    render(<NuevaSolicitudFlujo opciones={opciones()} />)
    expect(document.body).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Diligencia personal' }))
    expect(screen.getByRole('heading', { name: 'Diligencia personal' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Volver' }))
    expect(screen.getByRole('heading', { name: '¿Qué necesitas?' })).toHaveFocus()
    // Un formulario que reaparece (montado y oculto) también recibe el foco.
    await user.click(screen.getByRole('button', { name: 'Diligencia personal' }))
    expect(screen.getByRole('heading', { name: 'Diligencia personal' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Volver' }))
    await user.click(screen.getByRole('button', { name: 'Vacaciones' }))
    expect(screen.getByRole('heading', { name: 'Vacaciones' })).toHaveFocus()
  })

  it('pasar por otro tipo tampoco borra lo escrito', async () => {
    const user = userEvent.setup()
    render(<NuevaSolicitudFlujo opciones={opciones()} />)
    await user.click(screen.getByRole('button', { name: 'Salgo por trabajo' }))
    await user.type(screen.getByRole('textbox', { name: '¿A dónde o por qué?' }), 'Cliente en La Ceiba')
    await user.click(screen.getByRole('button', { name: 'Volver' }))
    await user.click(screen.getByRole('button', { name: 'Vacaciones' }))
    await user.click(screen.getByRole('button', { name: 'Volver' }))
    await user.click(screen.getByRole('button', { name: 'Salgo por trabajo' }))
    expect(screen.getByRole('textbox', { name: '¿A dónde o por qué?' })).toHaveValue('Cliente en La Ceiba')
  })

  it('lo escrito en un tipo no aparece en otro', async () => {
    const user = userEvent.setup()
    render(<NuevaSolicitudFlujo opciones={opciones()} />)
    await user.click(screen.getByRole('button', { name: 'Vacaciones' }))
    fireEvent.change(
      within(screen.getByRole('form', { name: 'Vacaciones' })).getByLabelText('¿Desde qué día?'),
      { target: { value: '2026-11-02' } },
    )
    await user.click(screen.getByRole('button', { name: 'Volver' }))
    await user.click(screen.getByRole('button', { name: 'Home Office' }))
    expect(screen.queryByRole('form', { name: 'Vacaciones' })).toBeNull()
    expect(within(screen.getByRole('form', { name: 'Home Office' })).getByLabelText('¿Desde qué día?')).toHaveValue('')
  })

  it('lista solo los tipos disponibles', () => {
    render(<NuevaSolicitudFlujo opciones={opciones(['vacaciones', 'home_office'])} />)
    expect(screen.getAllByRole('button')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Salgo por trabajo' })).toBeNull()
  })

  it('ningún texto de la pantalla incluye el nombre de la persona', async () => {
    const user = userEvent.setup()
    const { container } = render(<NuevaSolicitudFlujo opciones={opciones()} />)
    // Las opciones no traen nombre, y la pantalla tampoco lo pide a otro lado.
    expect(container.textContent).not.toMatch(/Carla|Pérez|@/)
    await user.click(screen.getByRole('button', { name: 'Vacaciones' }))
    expect(container.textContent).not.toMatch(/Carla|Pérez|@/)
    expect(within(container).getByRole('heading')).toBeTruthy()
  })
})
