// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { OpcionesGuiadas } from '@/lib/rrhh/permisos-guiado/guiadas-actions'

const m = vi.hoisted(() => ({ crear: vi.fn() }))
vi.mock('@/lib/rrhh/permisos-guiado/guiadas-actions', () => ({
  crearSolicitudGuiada: m.crear,
  opcionesGuiadas: vi.fn(),
}))

import { VacacionesForm } from '@/components/rrhh/permisos/forms/vacaciones-form'
import { HomeOfficeForm } from '@/components/rrhh/permisos/forms/home-office-form'
import { DiligenciaForm } from '@/components/rrhh/permisos/forms/diligencia-form'
import { SalidaForm } from '@/components/rrhh/permisos/forms/salida-form'

const opciones = (cambios: Partial<OpcionesGuiadas> = {}): OpcionesGuiadas => ({
  ok: true, saldo: 12, tiposDisponibles: ['vacaciones', 'home_office', 'diligencia_personal', 'salida_trabajo'],
  maxHorasDiligencia: 4, hoy: '2026-10-22', manana: '2026-10-23', tieneJefe: true, ...cambios,
})

const FORMS = [
  ['vacaciones', VacacionesForm],
  ['home office', HomeOfficeForm],
  ['diligencia', DiligenciaForm],
  ['salida', SalidaForm],
] as const

const cambiar = (etiqueta: string | RegExp, valor: string) =>
  fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } })

beforeEach(() => {
  m.crear.mockReset()
})

describe('vacaciones', () => {
  it('vacaciones muestra los días y el saldo restante', () => {
    render(<VacacionesForm opciones={opciones()} onVolver={() => {}} />)
    expect(screen.getByText('Tienes 12 días disponibles.')).toBeTruthy()
    // Lunes a viernes: cinco días hábiles.
    cambiar('¿Desde qué día?', '2026-11-02')
    cambiar('¿Hasta qué día?', '2026-11-06')
    expect(screen.getByText('Son 5 días hábiles aprox. (sin contar feriados).')).toBeTruthy()
    expect(screen.getByText('Te quedarían 7 días.')).toBeTruthy()
    // Viernes a lunes: el fin de semana no cuenta.
    cambiar('¿Desde qué día?', '2026-11-06')
    cambiar('¿Hasta qué día?', '2026-11-09')
    expect(screen.getByText('Son 2 días hábiles aprox. (sin contar feriados).')).toBeTruthy()
    expect(screen.getByText('Te quedarían 10 días.')).toBeTruthy()
  })

  it('avisa cuando el saldo no alcanza, sin bloquear (decide el servidor)', () => {
    render(<VacacionesForm opciones={opciones({ saldo: 1 })} onVolver={() => {}} />)
    cambiar('¿Desde qué día?', '2026-11-02')
    cambiar('¿Hasta qué día?', '2026-11-03')
    expect(screen.getByText('Tu saldo no alcanza para estos días.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Enviar solicitud' })).toBeEnabled()
  })

  it('un día de un solo día cuenta en singular', () => {
    render(<VacacionesForm opciones={opciones({ saldo: 1 })} onVolver={() => {}} />)
    expect(screen.getByText('Tienes 1 día disponible.')).toBeTruthy()
    cambiar('¿Desde qué día?', '2026-11-02')
    cambiar('¿Hasta qué día?', '2026-11-02')
    expect(screen.getByText('Es 1 día hábil aprox. (sin contar feriados).')).toBeTruthy()
    expect(screen.getByText('Te quedarían 0 días.')).toBeTruthy()
  })

  it('cambiar el inicio después del fin lleva el fin al inicio', () => {
    render(<VacacionesForm opciones={opciones()} onVolver={() => {}} />)
    cambiar('¿Hasta qué día?', '2026-11-03')
    cambiar('¿Desde qué día?', '2026-11-05')
    expect(screen.getByLabelText('¿Hasta qué día?')).toHaveValue('2026-11-05')
  })

  it('manda solo tipo, fechas y la nota si se escribió', async () => {
    m.crear.mockResolvedValue({ ok: true, id: 'x', estado: 'pendiente' })
    const user = userEvent.setup()
    render(<VacacionesForm opciones={opciones()} onVolver={() => {}} />)
    cambiar('¿Desde qué día?', '2026-11-02')
    cambiar('¿Hasta qué día?', '2026-11-06')
    await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }))
    expect(m.crear).toHaveBeenCalledWith({ tipo: 'vacaciones', desde: '2026-11-02', hasta: '2026-11-06' })
    expect(Object.keys(m.crear.mock.calls[0][0])).toEqual(['tipo', 'desde', 'hasta'])
  })

  it('con nota, la nota va', async () => {
    m.crear.mockResolvedValue({ ok: true, id: 'x', estado: 'pendiente' })
    const user = userEvent.setup()
    render(<VacacionesForm opciones={opciones()} onVolver={() => {}} />)
    cambiar('¿Desde qué día?', '2026-11-02')
    cambiar('¿Hasta qué día?', '2026-11-02')
    await user.type(screen.getByLabelText('Nota para tu jefe (opcional)'), 'Viaje familiar')
    await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }))
    expect(m.crear).toHaveBeenCalledWith({
      tipo: 'vacaciones', desde: '2026-11-02', hasta: '2026-11-02', nota: 'Viaje familiar',
    })
  })
})

describe('home office', () => {
  it('manda tipo, fechas y el motivo si se escribió', async () => {
    m.crear.mockResolvedValue({ ok: true, id: 'x', estado: 'pendiente' })
    const user = userEvent.setup()
    render(<HomeOfficeForm opciones={opciones()} onVolver={() => {}} />)
    cambiar('¿Desde qué día?', '2026-10-26')
    cambiar('¿Hasta qué día?', '2026-10-27')
    await user.type(screen.getByLabelText('Motivo (opcional)'), 'Cita médica cerca')
    await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }))
    expect(m.crear).toHaveBeenCalledWith({
      tipo: 'home_office', desde: '2026-10-26', hasta: '2026-10-27', motivo: 'Cita médica cerca',
    })
  })

  it('sin motivo, manda solo tipo y fechas', async () => {
    m.crear.mockResolvedValue({ ok: true, id: 'x', estado: 'pendiente' })
    const user = userEvent.setup()
    render(<HomeOfficeForm opciones={opciones()} onVolver={() => {}} />)
    cambiar('¿Desde qué día?', '2026-10-26')
    cambiar('¿Hasta qué día?', '2026-10-26')
    await user.type(screen.getByLabelText('Motivo (opcional)'), '   ')
    await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }))
    expect(Object.keys(m.crear.mock.calls[0][0])).toEqual(['tipo', 'desde', 'hasta'])
  })
})

describe('diligencia', () => {
  it('diligencia no deja enviar con más horas que el máximo y lo dice', async () => {
    const user = userEvent.setup()
    render(<DiligenciaForm opciones={opciones({ maxHorasDiligencia: 3 })} onVolver={() => {}} />)
    await user.type(screen.getByLabelText('Motivo'), 'Trámite en el banco')
    cambiar('Desde', '08:00')
    cambiar('Hasta', '11:30')
    expect(screen.getByText('Puede durar como máximo 3 horas.')).toBeTruthy()
    const enviar = screen.getByRole('button', { name: 'Enviar solicitud' })
    expect(enviar).toBeDisabled()
    fireEvent.submit(enviar.closest('form')!)
    expect(m.crear).not.toHaveBeenCalled()
    cambiar('Hasta', '11:00')
    expect(enviar).toBeEnabled()
  })

  it('manda el día como hoy o mañana, las horas y el motivo', async () => {
    m.crear.mockResolvedValue({ ok: true, id: 'x', estado: 'pendiente' })
    const user = userEvent.setup()
    render(<DiligenciaForm opciones={opciones()} onVolver={() => {}} />)
    await user.click(screen.getByRole('button', { name: /^Mañana/ }))
    cambiar('Desde', '14:00')
    cambiar('Hasta', '16:00')
    await user.type(screen.getByLabelText('Motivo'), 'Cita en el banco')
    await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }))
    expect(m.crear).toHaveBeenCalledWith({
      tipo: 'diligencia_personal', dia: 'manana', horaDesde: '14:00', horaHasta: '16:00', motivo: 'Cita en el banco',
    })
  })
})

describe('salida por trabajo', () => {
  it('salida por trabajo pide a dónde o por qué', async () => {
    m.crear.mockResolvedValue({ ok: true, id: 'x', estado: 'registrada' })
    const user = userEvent.setup()
    render(<SalidaForm opciones={opciones()} onVolver={() => {}} />)
    const destino = screen.getByLabelText('¿A dónde o por qué?')
    expect(destino).toBeRequired()
    cambiar('Desde', '09:00')
    cambiar('Hasta', '10:30')
    await user.type(destino, 'Visita a cliente en San Pedro Sula')
    await user.click(screen.getByRole('button', { name: 'Registrar salida' }))
    expect(m.crear).toHaveBeenCalledWith({
      tipo: 'salida_trabajo', dia: 'hoy', horaDesde: '09:00', horaHasta: '10:30',
      destino: 'Visita a cliente en San Pedro Sula',
    })
  })

  it('una salida no tiene tope de horas', () => {
    render(<SalidaForm opciones={opciones({ maxHorasDiligencia: 2 })} onVolver={() => {}} />)
    cambiar('Desde', '07:00')
    cambiar('Hasta', '17:00')
    expect(screen.queryByText(/como máximo/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Registrar salida' })).toBeEnabled()
  })
})

describe('los cuatro formularios', () => {
  it('cada form dice quién lo aprueba', () => {
    const textos: Record<string, string> = {
      vacaciones: 'Lo aprueba tu jefe y luego RRHH',
      'home office': 'Lo aprueba tu jefe y luego RRHH',
      diligencia: 'Solo lo aprueba tu jefe. RRHH lo ve como registro.',
      salida: 'No necesita aprobación: avisa a tu jefe y queda registrada.',
    }
    for (const [nombre, Form] of FORMS) {
      const { unmount } = render(<Form opciones={opciones()} onVolver={() => {}} />)
      expect(screen.getByText(textos[nombre])).toBeTruthy()
      unmount()
    }
  })

  it('sin jefe vigente dice que lo aprueba RRHH', () => {
    const textos: Record<string, string> = {
      vacaciones: 'Lo aprueba RRHH',
      'home office': 'Lo aprueba RRHH',
      diligencia: 'Lo aprueba RRHH',
      salida: 'No necesita aprobación: queda registrada.',
    }
    for (const [nombre, Form] of FORMS) {
      const { unmount } = render(<Form opciones={opciones({ tieneJefe: false })} onVolver={() => {}} />)
      expect(screen.getByText(textos[nombre])).toBeTruthy()
      expect(screen.queryByText(/tu jefe/)).toBeNull()
      unmount()
    }
  })

  it('el formulario no tiene ningún campo de sueldo ni de nombre', () => {
    for (const [, Form] of FORMS) {
      const { container, unmount } = render(<Form opciones={opciones()} onVolver={() => {}} />)
      const campos = container.querySelectorAll('input, textarea, select')
      expect(campos.length).toBeGreaterThan(0)
      for (const c of campos) {
        const etiqueta = [c.getAttribute('name'), c.id, ...Array.from((c as HTMLInputElement).labels ?? []).map(l => l.textContent)]
          .join(' ')
        expect(etiqueta).not.toMatch(/sueldo|salario|nombre|persona|empleado/i)
      }
      expect(container.textContent).not.toMatch(/sueldo|salario|nombre/i)
      unmount()
    }
  })

  it('Volver avisa al flujo', async () => {
    const user = userEvent.setup()
    for (const [, Form] of FORMS) {
      const onVolver = vi.fn()
      const { unmount } = render(<Form opciones={opciones()} onVolver={onVolver} />)
      await user.click(screen.getByRole('button', { name: 'Volver' }))
      expect(onVolver).toHaveBeenCalledTimes(1)
      unmount()
    }
  })

  it('botones y campos son táctiles en el teléfono', () => {
    for (const [, Form] of FORMS) {
      const { container, unmount } = render(<Form opciones={opciones()} onVolver={() => {}} />)
      for (const el of container.querySelectorAll('button, input')) {
        expect(el.className).toContain('min-h-11')
        expect(el.className).toContain('md:min-h-0')
      }
      unmount()
    }
  })
})

describe('envío', () => {
  it('un error de la acción se anuncia y conserva el texto', async () => {
    m.crear.mockResolvedValue({ ok: false, error: 'Ya tienes una diligencia que se cruza con ese horario.' })
    const user = userEvent.setup()
    render(<DiligenciaForm opciones={opciones()} onVolver={() => {}} />)
    cambiar('Desde', '14:00')
    cambiar('Hasta', '15:00')
    await user.type(screen.getByLabelText('Motivo'), 'Cita en el banco')
    await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya tienes una diligencia que se cruza con ese horario.')
    expect(screen.getByLabelText('Motivo')).toHaveValue('Cita en el banco')
    expect(screen.getByLabelText('Desde')).toHaveValue('14:00')
    expect(screen.getByRole('button', { name: 'Enviar solicitud' })).toBeEnabled()
  })

  it('si la acción lanza, se anuncia un error fijo y se conserva lo escrito', async () => {
    m.crear.mockRejectedValue(new Error('fetch failed: detalle interno'))
    const user = userEvent.setup()
    render(<SalidaForm opciones={opciones()} onVolver={() => {}} />)
    cambiar('Desde', '09:00')
    cambiar('Hasta', '10:00')
    await user.type(screen.getByLabelText('¿A dónde o por qué?'), 'Cliente')
    await user.click(screen.getByRole('button', { name: 'Registrar salida' }))
    const alerta = await screen.findByRole('alert')
    expect(alerta).toHaveTextContent('No se pudo enviar. Revisa tu conexión e inténtalo de nuevo.')
    expect(alerta).not.toHaveTextContent('detalle interno')
    expect(screen.getByLabelText('¿A dónde o por qué?')).toHaveValue('Cliente')
  })

  it('enviar dos veces seguidas llama la acción una sola vez', async () => {
    let resolver: (v: unknown) => void = () => {}
    m.crear.mockImplementation(() => new Promise(r => { resolver = r }))
    render(<SalidaForm opciones={opciones()} onVolver={() => {}} />)
    cambiar('Desde', '09:00')
    cambiar('Hasta', '10:00')
    cambiar('¿A dónde o por qué?', 'Cliente')
    const form = screen.getByRole('button', { name: 'Registrar salida' }).closest('form')!
    // Dos envíos en el mismo tick: el botón todavía no se deshabilitó.
    fireEvent.submit(form)
    fireEvent.submit(form)
    expect(m.crear).toHaveBeenCalledTimes(1)
    resolver({ ok: true, id: 'x', estado: 'registrada' })
    expect(await screen.findByRole('heading', { name: 'Registrada' })).toBeTruthy()
  })

  it('mientras se envía, Volver y los campos quedan deshabilitados; al fallar vuelven', async () => {
    let resolver: (v: unknown) => void = () => {}
    m.crear.mockImplementation(() => new Promise(r => { resolver = r }))
    render(<DiligenciaForm opciones={opciones()} onVolver={() => {}} />)
    cambiar('Desde', '14:00')
    cambiar('Hasta', '15:00')
    cambiar('Motivo', 'Banco')
    fireEvent.submit(screen.getByRole('button', { name: 'Enviar solicitud' }).closest('form')!)
    expect(screen.getByRole('button', { name: 'Volver' })).toBeDisabled()
    expect(screen.getByLabelText('Motivo')).toBeDisabled()
    expect(screen.getByLabelText('Desde')).toBeDisabled()
    expect(screen.getByRole('button', { name: /^Mañana/ })).toBeDisabled()
    resolver({ ok: false, error: 'Inténtalo de nuevo.' })
    await screen.findByRole('alert')
    expect(screen.getByRole('button', { name: 'Volver' })).toBeEnabled()
    expect(screen.getByLabelText('Motivo')).toBeEnabled()
  })

  it('éxito pendiente: "Enviada a tu jefe" y enlace a Vacaciones y Permisos', async () => {
    m.crear.mockResolvedValue({ ok: true, id: 'x', estado: 'pendiente' })
    const user = userEvent.setup()
    render(<VacacionesForm opciones={opciones()} onVolver={() => {}} />)
    cambiar('¿Desde qué día?', '2026-11-02')
    cambiar('¿Hasta qué día?', '2026-11-02')
    await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }))
    const titulo = await screen.findByRole('heading', { name: 'Enviada a tu jefe' })
    expect(titulo).toHaveFocus()
    expect(screen.getByRole('link', { name: 'Ir a Vacaciones y Permisos' }))
      .toHaveAttribute('href', '/portales/rrhh/mis-vacaciones')
    expect(screen.queryByRole('button', { name: 'Enviar solicitud' })).toBeNull()
  })

  it('éxito pendiente sin jefe vigente: "Enviada a RRHH"', async () => {
    m.crear.mockResolvedValue({ ok: true, id: 'x', estado: 'pendiente' })
    const user = userEvent.setup()
    render(<DiligenciaForm opciones={opciones({ tieneJefe: false })} onVolver={() => {}} />)
    cambiar('Desde', '14:00')
    cambiar('Hasta', '15:00')
    await user.type(screen.getByLabelText('Motivo'), 'Banco')
    await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }))
    expect(await screen.findByRole('heading', { name: 'Enviada a RRHH' })).toBeTruthy()
  })

  it('éxito registrada: "Registrada"', async () => {
    m.crear.mockResolvedValue({ ok: true, id: 'x', estado: 'registrada' })
    const user = userEvent.setup()
    render(<SalidaForm opciones={opciones()} onVolver={() => {}} />)
    cambiar('Desde', '09:00')
    cambiar('Hasta', '10:00')
    await user.type(screen.getByLabelText('¿A dónde o por qué?'), 'Cliente')
    await user.click(screen.getByRole('button', { name: 'Registrar salida' }))
    expect(await screen.findByRole('heading', { name: 'Registrada' })).toBeTruthy()
    // El calendario llega en el PR 3: acá no se promete.
    expect(screen.getByText('Quedó registrada.')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/calendario/i)
    expect(screen.getByRole('link', { name: 'Ir a Vacaciones y Permisos' })).toBeTruthy()
  })
})
