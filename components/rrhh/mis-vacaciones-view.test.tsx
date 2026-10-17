// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MisVacacionesView } from '@/components/rrhh/mis-vacaciones-view'
import type { SaldoDeColaborador } from '@/lib/rrhh/saldo-server'

// El hilo arrastra server actions y next-auth: no es lo que se prueba acá.
vi.mock('@/components/rrhh/conversacion-solicitud', () => ({ ConversacionSolicitud: () => null }))

const saldo = {
  origen: 'calculados',
  saldo: {
    disponible: 17, tomado: 3, vencido: 10, excedido: 0, movimientos: [],
    detalle: [
      { numero: 7, desde: '2023-01-10', hasta: '2024-01-09', derecho: 10, tomado: 0, disponible: 0, vencido_total: true },
      { numero: 8, desde: '2024-01-10', hasta: '2025-01-09', derecho: 20, tomado: 3, disponible: 17, vencido_total: false },
    ],
  },
} as unknown as SaldoDeColaborador

function pintar() {
  return render(
    <MisVacacionesView
      miEmail="yo@mpl.hn" comentarios={{}} saldo={saldo} vencimiento={null}
      solicitudes={[]} directas={[]} startDate="2016-01-10"
    />,
  )
}

describe('MisVacacionesView: períodos', () => {
  it('en el celular cada período es una tarjeta con los mismos datos', () => {
    const { container } = pintar()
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
    pintar()
    const seccion = screen.getByRole('table').closest('section')!
    expect(seccion.className).toContain('hidden')
    expect(seccion.className).toContain('md:block')
  })
})
