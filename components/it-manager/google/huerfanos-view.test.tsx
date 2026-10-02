// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Cruce } from '@/lib/google/cruce'

const { suspenderGoogle } = vi.hoisted(() => ({ suspenderGoogle: vi.fn() }))
vi.mock('@/lib/it-manager/google-actions', () => ({ suspenderGoogle }))

import { HuerfanosView } from './huerfanos-view'

const cruce = {
  activasDeSalidos: [{ correo: 'ana.paz@mpl.hn', nombre: 'Ana Paz', empleadoId: 'emp-1' }],
  sinEmpleado: [],
  sinCuenta: [],
} as unknown as Cruce

beforeEach(() => vi.clearAllMocks())

// Nota para quien lea: que la nota VIAJE no lo guarda este test sino `tsc`, porque el servidor la
// declara requerida y quitarla de la llamada es un error de compilación, no un test en rojo. Lo que
// este test fija es que el TEXTO sea el acordado; no hay una mutación "sin nota" que buscar acá.
describe('panel de cuentas huérfanas', () => {
  // Ninguna suspensión queda en el historial sin motivo. Acá no hay formulario por fila: el motivo
  // es la premisa del panel (el empleado ya no está activo y su cuenta sigue viva).
  it('suspender manda una nota fija que dice por qué', async () => {
    suspenderGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    render(
      <HuerfanosView
        sinTenants={false}
        bloques={[{ empresaId: 'e1', empresa: 'MPL', dominio: 'mpl.hn', cruce }]}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Suspender' }))

    await waitFor(() => expect(suspenderGoogle).toHaveBeenCalledTimes(1))
    expect(suspenderGoogle).toHaveBeenCalledWith({
      employeeId: 'emp-1',
      nota: 'Suspendida desde el panel de cuentas huérfanas: el empleado ya no está activo en el portal',
      cerrarSesiones: true,
    })
  })
})
