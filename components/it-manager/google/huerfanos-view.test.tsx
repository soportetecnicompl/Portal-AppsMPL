// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Cruce } from '@/lib/google/cruce'

const { suspenderGoogle } = vi.hoisted(() => ({ suspenderGoogle: vi.fn() }))
vi.mock('@/lib/it-manager/google-actions', () => ({ suspenderGoogle }))

// `admin` puede quitar licencias; `tecnico` no (ver `lib/google/permisos.ts`).
const rol = vi.hoisted(() => ({ actual: 'admin' as 'admin' | 'tecnico' | 'viewer' }))
vi.mock('../permission-context', () => ({ usePerms: () => ({ role: rol.actual }) }))

import { HuerfanosView } from './huerfanos-view'

const NOTA = 'Suspendida desde el panel de cuentas huérfanas: el empleado ya no está activo en el portal'

const cruce = {
  activasDeSalidos: [{ correo: 'ana.paz@mpl.hn', nombre: 'Ana Paz', empleadoId: 'emp-1' }],
  sinEmpleado: [],
  sinCuenta: [],
} as unknown as Cruce

const cruceDos = {
  ...cruce,
  activasDeSalidos: [
    { correo: 'ana.paz@mpl.hn', nombre: 'Ana Paz', empleadoId: 'emp-1' },
    { correo: 'luis.mejia@mpl.hn', nombre: 'Luis Mejía', empleadoId: 'emp-2' },
  ],
} as unknown as Cruce

const vista = (c: Cruce = cruce) => render(
  <HuerfanosView sinTenants={false} bloques={[{ empresaId: 'e1', empresa: 'MPL', dominio: 'mpl.hn', cruce: c }]} />,
)

beforeEach(() => {
  vi.clearAllMocks()
  rol.actual = 'admin'
})

// Nota para quien lea: que la nota VIAJE no lo guarda este test sino `tsc`, porque el servidor la
// declara requerida y quitarla de la llamada es un error de compilación, no un test en rojo. Lo que
// este test fija es que el TEXTO sea el acordado; no hay una mutación "sin nota" que buscar acá.
describe('panel de cuentas huérfanas', () => {
  // Ninguna suspensión queda en el historial sin motivo. Acá no hay campo de motivo: es la premisa
  // del panel (el empleado ya no está activo y su cuenta sigue viva), y no se le pide al operador.
  it('confirmar manda una nota fija que dice por qué', async () => {
    suspenderGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    vista()

    await user.click(screen.getByRole('button', { name: 'Suspender' }))
    await user.click(screen.getByRole('button', { name: /^confirmar suspensión$/i }))

    await waitFor(() => expect(suspenderGoogle).toHaveBeenCalledTimes(1))
    expect(suspenderGoogle).toHaveBeenCalledWith(expect.objectContaining({
      employeeId: 'emp-1', nota: NOTA, cerrarSesiones: true,
    }))
  })

  it('no suspende de un clic: abre la confirmación, que nombra la cuenta', async () => {
    const user = userEvent.setup()
    vista()

    await user.click(screen.getByRole('button', { name: 'Suspender' }))

    expect(suspenderGoogle).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /^confirmar suspensión$/i })).toBeTruthy()
    expect(screen.getByText('ana.paz@mpl.hn', { selector: 'strong' })).toBeTruthy()
  })

  it('no pide motivo: la nota es fija', async () => {
    const user = userEvent.setup()
    vista()
    await user.click(screen.getByRole('button', { name: 'Suspender' }))

    expect(screen.queryByLabelText(/motivo/i)).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  // Estas cuentas son justo las licencias que se siguen cobrando: por eso la casilla viene marcada.
  it('ofrece la casilla de liberar la licencia, marcada por defecto', async () => {
    const user = userEvent.setup()
    vista()
    await user.click(screen.getByRole('button', { name: 'Suspender' }))

    const casilla = screen.getByRole('checkbox', { name: /liberar la licencia/i }) as HTMLInputElement
    expect(casilla.checked).toBe(true)
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
  })

  it('marcada, manda liberarLicencia: true', async () => {
    suspenderGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    vista()
    await user.click(screen.getByRole('button', { name: 'Suspender' }))
    await user.click(screen.getByRole('button', { name: /^confirmar suspensión$/i }))

    await waitFor(() => expect(suspenderGoogle).toHaveBeenCalledTimes(1))
    expect(suspenderGoogle).toHaveBeenCalledWith({
      employeeId: 'emp-1', nota: NOTA, cerrarSesiones: true, liberarLicencia: true,
    })
  })

  it('desmarcada, manda liberarLicencia: false (la casilla no es decorativa)', async () => {
    suspenderGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    vista()
    await user.click(screen.getByRole('button', { name: 'Suspender' }))
    await user.click(screen.getByRole('checkbox', { name: /liberar la licencia/i }))
    await user.click(screen.getByRole('button', { name: /^confirmar suspensión$/i }))

    await waitFor(() => expect(suspenderGoogle).toHaveBeenCalledTimes(1))
    expect(suspenderGoogle).toHaveBeenCalledWith({
      employeeId: 'emp-1', nota: NOTA, cerrarSesiones: true, liberarLicencia: false,
    })
  })

  // El servidor exige `quitar_licencia` apenas llega `liberarLicencia: true` y rechazaría la
  // suspensión entera: sin el permiso la casilla no se ofrece y viaja false.
  describe('sin el permiso quitar_licencia', () => {
    it('no ofrece la casilla ni su explicación', async () => {
      rol.actual = 'tecnico'
      const user = userEvent.setup()
      vista()
      await user.click(screen.getByRole('button', { name: 'Suspender' }))

      expect(screen.queryByRole('checkbox')).toBeNull()
      expect(screen.queryByText(/liberar la licencia/i)).toBeNull()
      expect(screen.queryByText(/se sigue cobrando/i)).toBeNull()
    })

    it('suspende igual y manda liberarLicencia: false', async () => {
      rol.actual = 'tecnico'
      suspenderGoogle.mockResolvedValue({ success: true })
      const user = userEvent.setup()
      vista()
      await user.click(screen.getByRole('button', { name: 'Suspender' }))
      await user.click(screen.getByRole('button', { name: /^confirmar suspensión$/i }))

      await waitFor(() => expect(suspenderGoogle).toHaveBeenCalledTimes(1))
      expect(suspenderGoogle).toHaveBeenCalledWith({
        employeeId: 'emp-1', nota: NOTA, cerrarSesiones: true, liberarLicencia: false,
      })
    })
  })

  it('Cancelar cierra la confirmación sin suspender', async () => {
    const user = userEvent.setup()
    vista()
    await user.click(screen.getByRole('button', { name: 'Suspender' }))
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))

    expect(screen.queryByRole('button', { name: /^confirmar suspensión$/i })).toBeNull()
    expect(suspenderGoogle).not.toHaveBeenCalled()
  })

  it('al reabrir la confirmación, la casilla vuelve a venir marcada', async () => {
    const user = userEvent.setup()
    vista()
    await user.click(screen.getByRole('button', { name: 'Suspender' }))
    await user.click(screen.getByRole('checkbox', { name: /liberar la licencia/i }))
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    await user.click(screen.getByRole('button', { name: 'Suspender' }))

    expect((screen.getByRole('checkbox', { name: /liberar la licencia/i }) as HTMLInputElement).checked).toBe(true)
  })

  it('confirma una cuenta a la vez: abrir otra fila mueve la confirmación y manda esa', async () => {
    suspenderGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    vista(cruceDos)

    const botones = screen.getAllByRole('button', { name: 'Suspender' })
    await user.click(botones[0])
    await user.click(botones[1])

    expect(screen.getAllByRole('button', { name: /^confirmar suspensión$/i })).toHaveLength(1)
    expect(screen.getByText('luis.mejia@mpl.hn', { selector: 'strong' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /^confirmar suspensión$/i }))

    await waitFor(() => expect(suspenderGoogle).toHaveBeenCalledTimes(1))
    expect(suspenderGoogle).toHaveBeenCalledWith(expect.objectContaining({ employeeId: 'emp-2' }))
  })

  it('un error del servidor se muestra y no cierra la confirmación', async () => {
    suspenderGoogle.mockResolvedValue({ error: 'Google no respondió' })
    const user = userEvent.setup()
    vista()
    await user.click(screen.getByRole('button', { name: 'Suspender' }))
    await user.click(screen.getByRole('button', { name: /^confirmar suspensión$/i }))

    expect(await screen.findByText('Google no respondió')).toBeTruthy()
    expect(screen.getByRole('button', { name: /^confirmar suspensión$/i })).toBeTruthy()
  })
})
