// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MisVacacionesView } from '@/components/rrhh/mis-vacaciones-view'
import type { SaldoDeColaborador } from '@/lib/rrhh/saldo-server'
import type { SolicitudConPersona } from '@/lib/rrhh/solicitudes'
import { fechaDeDia } from '@/lib/rrhh/permisos-guiado/presentacion'

// El hilo arrastra server actions y next-auth: no es lo que se prueba acá.
vi.mock('@/components/rrhh/conversacion-solicitud', () => ({ ConversacionSolicitud: () => null }))
vi.mock('@/lib/rrhh/creditos-actions', () => ({ aprobarCredito: vi.fn(), rechazarCredito: vi.fn(), anularCredito: vi.fn() }))
const acc = vi.hoisted(() => ({ cancelarGuiada: vi.fn(), resolverSolicitud: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: acc.refresh }) }))
vi.mock('@/lib/rrhh/permisos-guiado/etapas-actions', () => ({ cancelarGuiada: acc.cancelarGuiada }))
vi.mock('@/lib/rrhh/solicitudes-actions', () => ({ resolverSolicitud: acc.resolverSolicitud }))

const saldo = {
  origen: 'calculados',
  saldo: {
    disponible: 17, tomado: 3, vencido: 10, excedido: 0, movimientos: [], creditos: { otorgado: 0, tomado: 0, disponible: 0 },
    detalle: [
      { numero: 7, desde: '2023-01-10', hasta: '2024-01-09', derecho: 10, tomado: 0, disponible: 0, vencido_total: true },
      { numero: 8, desde: '2024-01-10', hasta: '2025-01-09', derecho: 20, tomado: 3, disponible: 17, vencido_total: false },
    ],
  },
} as unknown as SaldoDeColaborador

function pintar(vista?: 'solicitudes' | 'saldo') {
  return render(
    <MisVacacionesView
      miEmail="yo@mpl.hn" comentarios={{}} saldo={saldo} vencimiento={null}
      solicitudes={[]} directas={[]} startDate="2016-01-10" vista={vista}
    />,
  )
}

describe('MisVacacionesView: períodos', () => {
  it('en el celular cada período es una tarjeta con los mismos datos', () => {
    const { container } = pintar('saldo')
    const lista = container.querySelector('ul.md\\:hidden') as HTMLElement
    expect(lista).not.toBeNull()
    const tarjetas = within(lista).getAllByRole('listitem')
    expect(tarjetas).toHaveLength(2)
    expect(tarjetas[0]!.textContent).toContain('7')
    expect(tarjetas[0]!.textContent).toContain('Vencido')
    expect(tarjetas[0]!.textContent).toContain('2023-01-10 a 2024-01-09')
    expect(tarjetas[1]!.textContent).toContain('8')
    expect(tarjetas[1]!.textContent).not.toContain('Vencido')
    expect(within(tarjetas[1]!).getByText('20')).toBeTruthy()
    expect(within(tarjetas[1]!).getByText('17')).toBeTruthy()
  })

  it('la tabla queda para el computador', () => {
    pintar('saldo')
    const seccion = screen.getByRole('table').closest('section')!
    expect(seccion.className).toContain('hidden')
    expect(seccion.className).toContain('md:block')
  })
})

const S1 = '5b1f6c3e-8d2a-4e7b-9c41-2a6d8e0f1b37'
const S2 = '6c2a7d4f-9e3b-4f8c-8d52-3b7e9f1a2c48'
const S3 = '7d3b8e5a-0f4c-4a9d-9e63-4c8f0a2b3d59'
const S4 = '8e4c9f6b-1a5d-4b0e-8f74-5d9a1b3c4e60'

const sol = (id: string, extra: Partial<SolicitudConPersona> = {}) => ({
  id, employee_id: '0c9a7d52-3b1e-4f68-a2d4-7e5c1b9f8a60', tipo: 'vacaciones', estado: 'pendiente',
  desde: '2026-11-02', hasta: '2026-11-04', dias_habiles: 3, motivo: '', solicitante_email: 'yo@mpl.hn',
  aprobador_email: '', resolucion: '', resuelto_el: null, modificado_por_email: '', modificado_en: null,
  motivo_modificacion: '', excepcion_anticipacion: '', created_at: '2026-10-20T12:00:00Z', flujo: 2,
  colaborador: 'Yo', sede: 'SPS', ...extra,
} as SolicitudConPersona)

function pintarCon(solicitudes: SolicitudConPersona[], cancelables: Record<string, 1 | 2> = {}) {
  return render(
    <MisVacacionesView
      miEmail="yo@mpl.hn" comentarios={{}} saldo={saldo} vencimiento={null}
      solicitudes={solicitudes} directas={[]} startDate="2016-01-10" cancelables={cancelables}
    />,
  )
}

describe('MisVacacionesView: historial de los permisos guiados', () => {
  it('el historial muestra Diligencia, Salida y los estados Pendiente de RRHH y Registrada', () => {
    pintarCon([
      sol(S1, { tipo: 'diligencia_personal', desde: '2026-10-23', hasta: '2026-10-23', hora_desde: '08:00:00', hora_hasta: '10:30:00' }),
      sol(S2, {
        tipo: 'salida_trabajo', estado: 'registrada', desde: '2026-10-22', hasta: '2026-10-22',
        hora_desde: '14:00:00', hora_hasta: '16:00:00', destino: 'Banco del cliente',
      }),
      sol(S3, { estado: 'pendiente_rrhh' }),
    ])
    const items = within(screen.getByRole('list', { name: 'Mis solicitudes' })).getAllByRole('listitem')
    expect(items[0]!.textContent).toContain('Diligencia personal')
    expect(items[0]!.textContent).toContain(`${fechaDeDia('2026-10-23')} · 08:00 a 10:30`)
    expect(items[0]!.textContent).not.toContain('días hábiles')
    expect(items[1]!.textContent).toContain('Salida por trabajo')
    expect(items[1]!.textContent).toContain('Destino: Banco del cliente')
    expect(items[1]!.textContent).toContain('Registrada')
    expect(items[2]!.textContent).toContain('Pendiente de RRHH')
    expect(items[2]!.textContent).toContain('3 días hábiles')
  })

  it('un día se muestra con una sola fecha y en singular', () => {
    pintarCon([sol(S1, { tipo: 'home_office', desde: '2026-10-23', hasta: '2026-10-23', dias_habiles: 1 })])
    const item = within(screen.getByRole('list', { name: 'Mis solicitudes' })).getByRole('listitem')
    expect(item.textContent).toContain(`${fechaDeDia('2026-10-23')} · 1 día hábil`)
    expect(item.textContent).not.toContain(' a ')
    expect(item.textContent).not.toContain('2026-10-23')
  })

  it('el botón Pedir vacaciones o permiso lleva a /mis-vacaciones/nueva', () => {
    pintar()
    const enlace = screen.getByRole('link', { name: 'Pedir vacaciones o permiso' })
    expect(enlace.getAttribute('href')).toBe('/portales/rrhh/mis-vacaciones/nueva')
    expect(enlace.className).toContain('min-h-11')
    expect(enlace.className).toContain('md:min-h-0')
  })

  it('las pestañas separan las solicitudes del saldo, y cada una se puede enlazar', () => {
    pintar()
    expect(screen.getByRole('link', { name: 'Mis solicitudes' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Mi saldo y mi historial' }))
      .toHaveAttribute('href', '/portales/rrhh/mis-vacaciones?vista=saldo')
    expect(screen.queryByText('Días disponibles')).toBeNull()
  })

  it('en la pestaña del saldo no se pintan las solicitudes', () => {
    pintar('saldo')
    expect(screen.getByText('Días disponibles')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Mis solicitudes' })).toBeNull()
  })

  it('cada solicitud lleva su recorrido de cuatro pasos', () => {
    pintarCon([sol(S1)])
    expect(screen.getByLabelText('Recorrido de la solicitud')).toBeInTheDocument()
    expect(screen.getByText('Con tu jefe')).toBeInTheDocument()
  })

  it('el colaborador no ve controles de sueldo, solo la etiqueta', () => {
    pintarCon([
      sol(S1, { tipo: 'diligencia_personal', estado: 'aprobada', sueldo_propuesto: 'sin_sueldo', hora_desde: '08:00:00', hora_hasta: '09:00:00' }),
      sol(S2, { tipo: 'home_office', estado: 'aprobada', sueldo_propuesto: 'sin_sueldo', sueldo_confirmado: 'con_sueldo' }),
    ], { [S1]: 2 })
    expect(screen.getByText('Sin sueldo · propuesto por el jefe')).toBeTruthy()
    expect(screen.getByText('Con sueldo · confirmado por RRHH')).toBeTruthy()
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(screen.queryByRole('button', { name: /sueldo/i })).toBeNull()
  })

  it('Cancelar usa cancelarGuiada en flujo 2 y la acción de siempre en flujo 1, solo donde el servidor lo permite', async () => {
    const user = userEvent.setup()
    acc.cancelarGuiada.mockResolvedValue({ ok: true })
    acc.resolverSolicitud.mockResolvedValue({ ok: false, error: 'Error tal cual del servidor' })
    pintarCon([
      sol(S1),
      sol(S2, { flujo: 1, tipo: 'permiso_con_sueldo' }),
      sol(S4, { estado: 'aprobada' }),
    ], { [S1]: 2, [S2]: 1 })
    const items = within(screen.getByRole('list', { name: 'Mis solicitudes' })).getAllByRole('listitem')
    expect(within(items[2]!).queryByRole('button', { name: /Cancelar/ })).toBeNull()

    await user.click(within(items[0]!).getByRole('button', { name: 'Cancelar esta solicitud' }))
    await user.click(within(items[0]!).getByRole('button', { name: 'Sí, cancelar' }))
    expect(acc.cancelarGuiada).toHaveBeenCalledWith(S1)
    expect(acc.resolverSolicitud).not.toHaveBeenCalled()
    expect(acc.refresh).toHaveBeenCalled()

    await user.click(within(items[1]!).getByRole('button', { name: 'Cancelar esta solicitud' }))
    await user.click(within(items[1]!).getByRole('button', { name: 'Sí, cancelar' }))
    expect(acc.resolverSolicitud).toHaveBeenCalledWith(S2, 'cancelada')
    expect(within(items[1]!).getByRole('alert').textContent).toBe('Error tal cual del servidor')
    expect(acc.cancelarGuiada).toHaveBeenCalledTimes(1)
  }, 15000)
})

describe('MisVacacionesView: el saldo no se pudo calcular', () => {
  it('el error queda en el bloque del saldo y el historial sigue vivo', () => {
    render(
      <MisVacacionesView
        miEmail="yo@mpl.hn" comentarios={{}} saldo={null} vencimiento={null}
        solicitudes={[sol(S1)]} directas={[]} startDate="2016-01-10" cancelables={{}} vista="saldo"
      />,
    )
    expect(screen.getByRole('alert').textContent).toContain('No se pudo calcular tu saldo')
    // Ni un número ni un cero: no hay tarjetas de saldo.
    expect(screen.queryByText('Días disponibles')).toBeNull()
    // Lo demás sigue: pedir y las pestañas.
    expect(screen.getByRole('link', { name: /Pedir vacaciones o permiso/ })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Mis solicitudes' })).toBeTruthy()
  })
})
