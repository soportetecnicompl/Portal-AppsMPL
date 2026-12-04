// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const {
  resetearGoogle, suspenderGoogle, reactivarGoogle, codigosGoogle, altaGoogle, correoSugerido,
  cerrarSesionesGoogle, asignarLicenciaGoogle, quitarLicenciaGoogle,
} = vi.hoisted(() => ({
  resetearGoogle: vi.fn(), suspenderGoogle: vi.fn(), reactivarGoogle: vi.fn(),
  codigosGoogle: vi.fn(), altaGoogle: vi.fn(), correoSugerido: vi.fn(),
  cerrarSesionesGoogle: vi.fn(), asignarLicenciaGoogle: vi.fn(), quitarLicenciaGoogle: vi.fn(),
}))

vi.mock('@/lib/it-manager/google-actions', () => ({
  resetearGoogle, suspenderGoogle, reactivarGoogle, codigosGoogle, altaGoogle, correoSugerido,
  cerrarSesionesGoogle, asignarLicenciaGoogle, quitarLicenciaGoogle,
}))

const rol = { actual: 'admin' as 'admin' | 'tecnico' | 'viewer' }
// Acciones que se le niegan al rol aunque la tabla real se las dé: simula que `permisos.ts` cambie.
const negadas = vi.hoisted(() => new Set<string>())
vi.mock('@/lib/google/permisos', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/google/permisos')>()
  return { ...real, puedeGoogle: (r: never, a: never) => !negadas.has(a) && real.puedeGoogle(r, a) }
})
vi.mock('../permission-context', () => ({ usePerms: () => ({ role: rol.actual }) }))

import { AccionesCuentaGoogle } from './acciones-cuenta'

const ACTIVA = {
  conectado: true, existe: true, dominio: 'mpl.hn', correo: 'ana.paz@mpl.hn',
  suspendido: false, esAdmin: false, tiene2FA: true,
  ultimoAcceso: '2026-09-01T12:00:00.000Z', ou: '/', licencia: 'Enterprise Plus',
}

beforeEach(() => {
  vi.clearAllMocks()
  rol.actual = 'admin'
  negadas.clear()
})

describe('AccionesCuentaGoogle', () => {
  it('el admin ve suspender, resetear y códigos', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    expect(screen.getByRole('button', { name: /suspender/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /restablecer contraseña/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /códigos/i })).toBeTruthy()
  })

  it('el técnico NO ve suspender, pero sí resetear', () => {
    rol.actual = 'tecnico'
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /suspender/i })).toBeNull()
    expect(screen.getByRole('button', { name: /restablecer contraseña/i })).toBeTruthy()
  })

  it('el viewer no ve ninguna acción', () => {
    rol.actual = 'viewer'
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('una cuenta que es admin en Google no ofrece acciones', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ ...ACTIVA, esAdmin: true }} alRefrescar={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /suspender/i })).toBeNull()
    expect(screen.getByText(/administrador en Google/i)).toBeTruthy()
  })

  it('una cuenta suspendida ofrece reactivar, no suspender', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ ...ACTIVA, suspendido: true }} alRefrescar={vi.fn()} />)
    expect(screen.getByRole('button', { name: /reactivar/i })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^suspender/i })).toBeNull()
  })

  it('el reseteo muestra la contraseña una sola vez y avisa que no se vuelve a ver', async () => {
    resetearGoogle.mockResolvedValue({ data: { correo: 'ana.paz@mpl.hn', contrasena: 'Ab3-Xy7_Qw9#Zr2%' } })
    const user = userEvent.setup()

    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))
    await user.click(screen.getByRole('button', { name: /^restablecer$/i }))

    expect(await screen.findByText('Ab3-Xy7_Qw9#Zr2%')).toBeTruthy()
    expect(screen.getByText(/no se vuelve a mostrar/i)).toBeTruthy()
  })

  it('el error de la acción se muestra tal cual vino del servidor', async () => {
    resetearGoogle.mockResolvedValue({ error: 'Esa cuenta es administrador en Google.' })
    const user = userEvent.setup()

    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))
    await user.click(screen.getByRole('button', { name: /^restablecer$/i }))

    expect(await screen.findByText(/es administrador en Google/i)).toBeTruthy()
  })

  it('los códigos avisan que invalidan los anteriores ANTES de generarlos', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    expect(screen.getByText(/invalida los códigos anteriores/i)).toBeTruthy()
  })

  it('sin 2FA, el botón de códigos está deshabilitado y explica por qué', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ ...ACTIVA, tiene2FA: false }} alRefrescar={vi.fn()} />)
    const boton = screen.getByRole('button', { name: /códigos/i }) as HTMLButtonElement
    expect(boton.disabled).toBe(true)
    expect(screen.getByText(/verificación en dos pasos/i)).toBeTruthy()
  })

  it('una cuenta inexistente ofrece el alta, y solo al admin', () => {
    const sinCuenta = { conectado: true, existe: false, dominio: 'mpl.hn' }
    const { unmount } = render(<AccionesCuentaGoogle employeeId="emp-1" estado={sinCuenta} alRefrescar={vi.fn()} />)
    expect(screen.getByRole('button', { name: /crear cuenta/i })).toBeTruthy()
    unmount()

    rol.actual = 'tecnico'
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={sinCuenta} alRefrescar={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /crear cuenta/i })).toBeNull()
  })

  it('tras una acción exitosa refresca el estado', async () => {
    suspenderGoogle.mockResolvedValue({ success: true })
    const alRefrescar = vi.fn()
    const user = userEvent.setup()

    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={alRefrescar} />)
    await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))
    await user.type(screen.getByLabelText(/motivo/i), 'Renunció el 30/09')
    await user.click(screen.getByRole('button', { name: /^confirmar suspensión$/i }))

    await waitFor(() => expect(alRefrescar).toHaveBeenCalled())
  })

  it('si falla el correo sugerido, no intenta el alta', async () => {
    correoSugerido.mockResolvedValue({ error: 'Esa empresa no tiene Google Workspace conectado.' })
    const user = userEvent.setup()

    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ conectado: true, existe: false, dominio: 'mpl.hn' }} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /crear cuenta/i }))

    expect(await screen.findByText(/no tiene Google Workspace/i)).toBeTruthy()
    expect(altaGoogle).not.toHaveBeenCalled()
  })
})

const SIN_CUENTA = { conectado: true, existe: false, dominio: 'mpl.hn' }

/**
 * §7.1 del diseño: el correo se PROPONE, no se impone. Antes la sugerencia iba directo a
 * `altaGoogle` sin pasar por nadie, así que con un homónimo (`juan.perez` ya tomado) el alta
 * devolvía "Ya existe una cuenta con ese correo" y no había forma de crear `juan.perez2` desde
 * el portal.
 */
describe('alta de Google: el correo sugerido es editable', () => {
  beforeEach(() => {
    correoSugerido.mockResolvedValue({ data: { correo: 'juan.perez@mpl.hn', dominio: 'mpl.hn', ou: '/' } })
    altaGoogle.mockResolvedValue({ data: { correo: 'juan.perez@mpl.hn', contrasena: 'Temp-1234-abcd' } })
  })

  it('el botón abre el formulario con la sugerencia, sin crear nada todavía', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={SIN_CUENTA} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Crear cuenta de Google' }))

    expect(await screen.findByDisplayValue('juan.perez@mpl.hn')).toBeTruthy()
    expect(altaGoogle).not.toHaveBeenCalled()
  })

  it('el correo editado es el que llega a altaGoogle', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={SIN_CUENTA} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Crear cuenta de Google' }))
    const campo = await screen.findByDisplayValue('juan.perez@mpl.hn')
    await user.clear(campo)
    await user.type(campo, 'juan.perez2@mpl.hn')
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))

    expect(altaGoogle).toHaveBeenCalledWith({
      employeeId: 'emp-1', correo: 'juan.perez2@mpl.hn', ou: '/',
    })
  })

  it('Cancelar cierra el formulario sin crear la cuenta', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={SIN_CUENTA} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Crear cuenta de Google' }))
    await screen.findByDisplayValue('juan.perez@mpl.hn')
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))

    expect(screen.queryByDisplayValue('juan.perez@mpl.hn')).toBeNull()
    expect(altaGoogle).not.toHaveBeenCalled()
  })
})

/**
 * La otra mitad de §7.1: si la cuenta se crea con un correo distinto al de la ficha, el portal
 * pierde el vínculo con la cuenta que acaba de crear —la ficha sigue diciendo "no tiene cuenta" y
 * la cuenta aparece en "Cuentas sin empleado"— sin nada que lo explique.
 */
describe('alta de Google: la diferencia con la ficha se muestra', () => {
  beforeEach(() => {
    correoSugerido.mockResolvedValue({ data: { correo: 'juan.perez@mpl.hn', dominio: 'mpl.hn', ou: '/' } })
  })

  it('avisa cuando el correo creado no coincide con el del empleado', async () => {
    altaGoogle.mockResolvedValue({
      data: { correo: 'juan.perez2@mpl.hn', contrasena: 'Temp-1234-abcd', correoFicha: 'juan.perez@mpl.hn' },
    })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={SIN_CUENTA} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Crear cuenta de Google' }))
    await screen.findByDisplayValue('juan.perez@mpl.hn')
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))

    const aviso = await screen.findByText(/no va a encontrar esta cuenta/i)
    expect(aviso.textContent).toContain('juan.perez2@mpl.hn')
    expect(aviso.textContent).toContain('juan.perez@mpl.hn')
  })

  it('sin diferencia no aparece ningún aviso', async () => {
    altaGoogle.mockResolvedValue({ data: { correo: 'juan.perez@mpl.hn', contrasena: 'Temp-1234-abcd' } })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={SIN_CUENTA} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Crear cuenta de Google' }))
    await screen.findByDisplayValue('juan.perez@mpl.hn')
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))

    await screen.findByText('Contraseña temporal')
    expect(screen.queryByText(/no va a encontrar esta cuenta/i)).toBeNull()
  })
})

/** Task 13: los accesos viajan al correo personal; en pantalla solo aparece la contraseña si no salieron. */
describe('alta de Google: los accesos al correo personal', () => {
  beforeEach(() => {
    correoSugerido.mockResolvedValue({ data: { correo: 'juan.perez@mpl.hn', dominio: 'mpl.hn', ou: '/' } })
  })

  async function crearCuenta() {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={SIN_CUENTA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Crear cuenta de Google' }))
    await screen.findByDisplayValue('juan.perez@mpl.hn')
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))
  }

  it('si salió el correo, dice a dónde y NO muestra ninguna contraseña', async () => {
    altaGoogle.mockResolvedValue({
      data: { correo: 'juan.perez@mpl.hn', generada: true, enviadoA: 'j***@gmail.com' },
    })
    await crearCuenta()

    const aviso = await screen.findByText(/Los accesos se enviaron a j\*\*\*@gmail\.com/)
    expect(aviso).toBeTruthy()
    expect(screen.queryByText('Contraseña temporal')).toBeNull()
    expect(screen.queryByText(/Guardalo ahora/)).toBeNull()
  })

  it('si no salió, muestra la contraseña y el motivo', async () => {
    altaGoogle.mockResolvedValue({
      data: {
        correo: 'juan.perez@mpl.hn', generada: true, contrasena: 'Temp-1234-abcd',
        avisoCorreo: 'El empleado no tiene un correo personal válido cargado en su ficha, así que los accesos no se enviaron.',
      },
    })
    await crearCuenta()

    expect(await screen.findByText('Temp-1234-abcd')).toBeTruthy()
    expect((await screen.findByText(/correo personal válido/)).textContent).toContain('no se enviaron')
  })
})

describe('formulario de contraseña', () => {
  beforeEach(() => {
    resetearGoogle.mockResolvedValue({
      data: { correo: 'ana.paz@mpl.hn', contrasena: 'Ab3-Xy7_Qw9#Zr2%', generada: true },
    })
  })

  it('abre el formulario en vez de resetear de una', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))

    expect(screen.getByRole('button', { name: /^restablecer$/i })).toBeTruthy()
    expect(resetearGoogle).not.toHaveBeenCalled()
  })

  it('arranca en generar automáticamente y sin campo de texto', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))

    expect((screen.getByRole('radio', { name: /generar autom/i }) as HTMLInputElement).checked).toBe(true)
    expect(screen.queryByLabelText(/contraseña nueva/i)).toBeNull()
    expect((screen.getByRole('checkbox', { name: /cambie al iniciar/i }) as HTMLInputElement).checked).toBe(true)
  })

  it('al elegir escribir una aparece el campo y lo escrito llega a la acción', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))
    await user.click(screen.getByRole('radio', { name: /escribir una/i }))

    await user.type(screen.getByLabelText(/contraseña nueva/i), 'Elegida-123#')
    await user.click(screen.getByRole('button', { name: /^restablecer$/i }))

    expect(resetearGoogle).toHaveBeenCalledWith({
      employeeId: 'emp-1', contrasena: 'Elegida-123#', cambiarAlIngresar: true,
    })
  })

  it('destildar el cambio obligatorio manda false', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))
    await user.click(screen.getByRole('checkbox', { name: /cambie al iniciar/i }))
    await user.click(screen.getByRole('button', { name: /^restablecer$/i }))

    expect(resetearGoogle).toHaveBeenCalledWith(
      expect.objectContaining({ cambiarAlIngresar: false }),
    )
  })

  // §4.4: mostrarle con "guardalo, no se vuelve a ver" algo que acaba de tipear entrena a
  // ignorar ese aviso.
  it('si la escribió el operador, NO muestra la tarjeta de secreto', async () => {
    resetearGoogle.mockResolvedValue({
      data: { correo: 'ana.paz@mpl.hn', contrasena: 'Elegida-123#', generada: false },
    })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))
    await user.click(screen.getByRole('radio', { name: /escribir una/i }))
    await user.type(screen.getByLabelText(/contraseña nueva/i), 'Elegida-123#')
    await user.click(screen.getByRole('button', { name: /^restablecer$/i }))

    await screen.findByText(/contraseña restablecida/i)
    expect(screen.queryByText(/no se vuelve a mostrar/i)).toBeNull()
  })

  it('si la generó el portal, sí la muestra una vez', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))
    await user.click(screen.getByRole('button', { name: /^restablecer$/i }))

    expect(await screen.findByText('Ab3-Xy7_Qw9#Zr2%')).toBeTruthy()
    expect(screen.getByText(/no se vuelve a mostrar/i)).toBeTruthy()
  })

  it('en modo generar, la clave contrasena no viaja', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))
    await user.click(screen.getByRole('button', { name: /^restablecer$/i }))

    expect(resetearGoogle).toHaveBeenCalledWith({ employeeId: 'emp-1', cambiarAlIngresar: true })
    expect('contrasena' in resetearGoogle.mock.calls[0][0]).toBe(false)
  })

  it('Cancelar cierra el formulario sin llamar a la acción', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))

    expect(screen.queryByRole('radio', { name: /generar autom/i })).toBeNull()
    expect(resetearGoogle).not.toHaveBeenCalled()
  })
})

describe('formulario de suspensión', () => {
  it('no suspende de un clic: abre el formulario', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))

    expect(suspenderGoogle).not.toHaveBeenCalled()
    expect(screen.getByLabelText(/motivo/i)).toBeTruthy()
  })

  it('el botón de confirmar está deshabilitado sin motivo', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))

    expect((screen.getByRole('button', { name: /^confirmar suspensión$/i }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('con motivo, suspende y lo manda', async () => {
    suspenderGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))
    await user.type(screen.getByLabelText(/motivo/i), 'Renunció el 30/09')
    await user.click(screen.getByRole('button', { name: /^confirmar suspensión$/i }))

    expect(suspenderGoogle).toHaveBeenCalledWith(
      expect.objectContaining({ employeeId: 'emp-1', nota: 'Renunció el 30/09' }),
    )
  })

  // §5.3: el aviso de que la licencia se sigue cobrando acompaña a la casilla: es lo que explica
  // por qué existe y qué pasa si se la desmarca.
  it('el formulario dice que suspender no libera la licencia', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))

    // La condición tiene que estar en el texto: al lado de una casilla MARCADA por defecto, decir
    // sin más que "se sigue cobrando" se lee contradictorio.
    expect(screen.getByText(
      'Si la desmarcás, la licencia se sigue cobrando igual que la de una cuenta activa.',
    )).toBeTruthy()
  })

  // La casilla vuelve junto con su parámetro (Task 12). Antes de esto se había sacado porque estaba
  // marcada y no mandaba nada: decía "liberada" cuando no pasaba nada. Estos tres tests son lo que
  // impide que vuelva a mentir: lo que MUESTRA es lo que MANDA.
  it('ofrece la casilla de liberar la licencia, marcada por defecto', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))

    const casilla = screen.getByRole('checkbox', { name: /liberar la licencia/i }) as HTMLInputElement
    expect(casilla.checked).toBe(true)
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
  })

  // El formulario no puede prometer lo que el servidor va a rechazar: `suspenderGoogle` exige
  // `quitar_licencia` apenas llega `liberarLicencia: true`, y lo hace antes de suspender nada.
  describe('sin el permiso quitar_licencia', () => {
    it('no ofrece la casilla ni su explicación', async () => {
      negadas.add('quitar_licencia')
      const user = userEvent.setup()
      render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
      await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))

      expect(screen.queryByRole('checkbox')).toBeNull()
      expect(screen.queryByText(/liberar la licencia/i)).toBeNull()
      expect(screen.queryByText(/se sigue cobrando/i)).toBeNull()
    })

    it('suspende igual y manda liberarLicencia: false', async () => {
      negadas.add('quitar_licencia')
      suspenderGoogle.mockResolvedValue({ success: true })
      const user = userEvent.setup()
      render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
      await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))
      await user.type(screen.getByLabelText(/motivo/i), 'Renunció el 30/09')
      await user.click(screen.getByRole('button', { name: /^confirmar suspensión$/i }))

      expect(suspenderGoogle).toHaveBeenCalledWith({
        employeeId: 'emp-1', nota: 'Renunció el 30/09', cerrarSesiones: true, liberarLicencia: false,
      })
    })
  })

  it('marcada, manda liberarLicencia: true junto con la suspensión', async () => {
    suspenderGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))
    await user.type(screen.getByLabelText(/motivo/i), 'Renunció el 30/09')
    await user.click(screen.getByRole('button', { name: /^confirmar suspensión$/i }))

    expect(suspenderGoogle).toHaveBeenCalledWith({
      employeeId: 'emp-1', nota: 'Renunció el 30/09', cerrarSesiones: true, liberarLicencia: true,
    })
  })

  it('desmarcada, manda liberarLicencia: false (la casilla no es decorativa)', async () => {
    suspenderGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))
    await user.type(screen.getByLabelText(/motivo/i), 'Renunció el 30/09')
    await user.click(screen.getByRole('checkbox', { name: /liberar la licencia/i }))
    expect((screen.getByRole('checkbox', { name: /liberar la licencia/i }) as HTMLInputElement).checked).toBe(false)
    await user.click(screen.getByRole('button', { name: /^confirmar suspensión$/i }))

    expect(suspenderGoogle).toHaveBeenCalledWith({
      employeeId: 'emp-1', nota: 'Renunció el 30/09', cerrarSesiones: true, liberarLicencia: false,
    })
  })

  // Cada apertura del formulario arranca de cero: si la casilla heredara el "desmarcada" de la
  // vez anterior, el operador vería un valor que no puso.
  it('al reabrir el formulario, la casilla vuelve a venir marcada', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))
    await user.click(screen.getByRole('checkbox', { name: /liberar la licencia/i }))
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))

    expect((screen.getByRole('checkbox', { name: /liberar la licencia/i }) as HTMLInputElement).checked).toBe(true)
  })

  // La falla parcial llega a la pantalla tal cual: dice que la cuenta quedó suspendida.
  it('si el servidor avisa que la suspensión quedó pero el quite falló, el aviso se muestra', async () => {
    suspenderGoogle.mockResolvedValue({
      error: 'La cuenta quedó suspendida, pero no se pudo liberar su licencia: Boom',
    })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))
    await user.type(screen.getByLabelText(/motivo/i), 'Renunció el 30/09')
    await user.click(screen.getByRole('button', { name: /^confirmar suspensión$/i }))

    expect(await screen.findByText(/quedó suspendida, pero no se pudo liberar su licencia/i)).toBeTruthy()
  })

  it('al reactivar avisa que la licencia no vuelve sola', async () => {
    reactivarGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ ...ACTIVA, suspendido: true }} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /reactivar cuenta/i }))

    expect(await screen.findByText(/la licencia no vuelve sola/i)).toBeTruthy()
  })

  // El límite es una guarda, no una función que haya que explicar: no hay contador ni texto.
  it('el campo del motivo limita su largo a 500 caracteres', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))

    expect((screen.getByLabelText(/motivo/i) as HTMLTextAreaElement).maxLength).toBe(500)
  })

  it('Cancelar cierra el formulario sin suspender', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))

    expect(screen.queryByLabelText(/motivo/i)).toBeNull()
    expect(suspenderGoogle).not.toHaveBeenCalled()
  })
})

describe('cerrar sesiones', () => {
  // Un clic accidental echa a la persona de TODOS sus equipos en medio del trabajo: se confirma,
  // con el mismo criterio que suspender.
  it('no cierra de un clic: abre la confirmación', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /^cerrar sesiones/i }))

    expect(cerrarSesionesGoogle).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /^confirmar cierre de sesiones$/i })).toBeTruthy()
  })

  it('el técnico lo ve y, al confirmar, lo ejecuta', async () => {
    rol.actual = 'tecnico'
    cerrarSesionesGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /^cerrar sesiones/i }))
    await user.click(screen.getByRole('button', { name: /^confirmar cierre de sesiones$/i }))

    expect(cerrarSesionesGoogle).toHaveBeenCalledTimes(1)
    expect(cerrarSesionesGoogle).toHaveBeenCalledWith({ employeeId: 'emp-1' })
  })

  // §6: sin este aviso, el operador prueba a los dos minutos, ve la sesión viva y concluye
  // que no funcionó. Va DENTRO de la confirmación: es donde el operador lo lee de verdad.
  it('el aviso del retardo está dentro de la confirmación, no suelto en la ficha', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)

    expect(screen.queryByText(/hasta 10 minutos/i)).toBeNull()

    await user.click(screen.getByRole('button', { name: /^cerrar sesiones/i }))

    expect(screen.getByText(/hasta 10 minutos/i)).toBeTruthy()
    expect(screen.getByText(/una hora/i)).toBeTruthy()
  })

  it('Cancelar cierra la confirmación sin llamar a la acción', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /^cerrar sesiones/i }))
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))

    expect(screen.queryByRole('button', { name: /^confirmar cierre de sesiones$/i })).toBeNull()
    expect(screen.queryByText(/hasta 10 minutos/i)).toBeNull()
    expect(cerrarSesionesGoogle).not.toHaveBeenCalled()
  })

  it('al terminar bien, la confirmación se cierra y refresca el estado', async () => {
    cerrarSesionesGoogle.mockResolvedValue({ success: true })
    const alRefrescar = vi.fn()
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={alRefrescar} />)
    await user.click(screen.getByRole('button', { name: /^cerrar sesiones/i }))
    await user.click(screen.getByRole('button', { name: /^confirmar cierre de sesiones$/i }))

    await waitFor(() => expect(alRefrescar).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: /^confirmar cierre de sesiones$/i })).toBeNull()
  })

  // Al confirmar, la confirmación desaparece: sin un acuse no queda NADA en pantalla, y como Google
  // tarda hasta 10 minutos el operador no tiene ninguna señal de que salió bien. Mismo tratamiento
  // que «Licencia quitada»: un aviso que dice que se ejecutó y repite el plazo.
  it('al terminar bien deja un aviso de que se ejecutó, con el plazo de propagación', async () => {
    cerrarSesionesGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /^cerrar sesiones/i }))
    expect(screen.queryByText(/^Sesiones cerradas\./)).toBeNull()
    await user.click(screen.getByRole('button', { name: /^confirmar cierre de sesiones$/i }))

    const aviso = await screen.findByText(/^Sesiones cerradas\./)
    expect(aviso.textContent).toMatch(/hasta 10 minutos/i)
    expect(aviso.textContent).toMatch(/una hora/i)
    expect(screen.queryByRole('button', { name: /^confirmar cierre de sesiones$/i })).toBeNull()
  })

  it('si falla no hay acuse: sólo el error', async () => {
    cerrarSesionesGoogle.mockResolvedValue({ error: 'Google no respondió' })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /^cerrar sesiones/i }))
    await user.click(screen.getByRole('button', { name: /^confirmar cierre de sesiones$/i }))

    await screen.findByText('Google no respondió')
    expect(screen.queryByText(/^Sesiones cerradas\./)).toBeNull()
  })

  it('si falla, muestra el error y deja la confirmación abierta para reintentar', async () => {
    cerrarSesionesGoogle.mockResolvedValue({ error: 'Google no respondió' })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /^cerrar sesiones/i }))
    await user.click(screen.getByRole('button', { name: /^confirmar cierre de sesiones$/i }))

    expect(await screen.findByText('Google no respondió')).toBeTruthy()
    expect(screen.getByRole('button', { name: /^confirmar cierre de sesiones$/i })).toBeTruthy()
  })

  it('abrir otro formulario cierra la confirmación, y al revés', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /^cerrar sesiones/i }))
    await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))
    expect(screen.queryByRole('button', { name: /^confirmar cierre de sesiones$/i })).toBeNull()
    expect(screen.getByRole('button', { name: /^confirmar suspensión$/i })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /^cerrar sesiones/i }))
    expect(screen.queryByRole('button', { name: /^confirmar suspensión$/i })).toBeNull()
    expect(screen.getByRole('button', { name: /^confirmar cierre de sesiones$/i })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))
    expect(screen.queryByRole('button', { name: /^confirmar cierre de sesiones$/i })).toBeNull()
  })

  it('el viewer no lo ve', () => {
    rol.actual = 'viewer'
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)

    expect(screen.queryByRole('button', { name: /cerrar sesiones/i })).toBeNull()
    expect(screen.queryByText(/hasta 10 minutos/i)).toBeNull()
  })
})

describe('licencias en la ficha', () => {
  const CON_LICENCIA = { ...ACTIVA, skuId: '1010020020', skusDisponibles: [
    { skuId: '1010020020', skuName: 'Enterprise Plus' },
    { skuId: '1010020027', skuName: 'Business Standard' },
  ] }
  // Sin licencia de verdad: ni id ni nombre. (`ACTIVA` trae `licencia` y no es "sin licencia".)
  const SIN_LICENCIA = { ...CON_LICENCIA, skuId: null, licencia: null }

  it('el admin puede quitar la que tiene', async () => {
    quitarLicenciaGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={CON_LICENCIA} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /quitar licencia/i }))

    expect(quitarLicenciaGoogle).toHaveBeenCalledWith({ employeeId: 'emp-1', skuId: '1010020020' })
  })

  it('sin licencia ofrece asignar, eligiendo cuál', async () => {
    asignarLicenciaGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={SIN_LICENCIA} alRefrescar={vi.fn()} />)

    await user.selectOptions(screen.getByLabelText(/licencia a asignar/i), '1010020027')
    await user.click(screen.getByRole('button', { name: /asignar licencia/i }))

    expect(asignarLicenciaGoogle).toHaveBeenCalledWith({ employeeId: 'emp-1', skuId: '1010020027' })
  })

  it('el técnico no ve ninguno de los dos', () => {
    rol.actual = 'tecnico'
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={CON_LICENCIA} alRefrescar={vi.fn()} />)

    expect(screen.queryByRole('button', { name: /quitar licencia/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /asignar licencia/i })).toBeNull()
  })

  it('el técnico tampoco ve el selector cuando no hay licencia', () => {
    rol.actual = 'tecnico'
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={SIN_LICENCIA} alRefrescar={vi.fn()} />)

    expect(screen.queryByRole('button', { name: /asignar licencia/i })).toBeNull()
    expect(screen.queryByLabelText(/licencia a asignar/i)).toBeNull()
  })

  // Review Focus 1: el portal informa, Google decide. Nunca se bloquea por el total declarado.
  it('ofrece asignar aunque el portal crea que no quedan puestos', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={SIN_LICENCIA} alRefrescar={vi.fn()} />)

    expect((screen.getByRole('button', { name: /asignar licencia/i }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('con licencia no ofrece asignar, y sin ella no ofrece quitar', () => {
    const { unmount } = render(<AccionesCuentaGoogle employeeId="emp-1" estado={CON_LICENCIA} alRefrescar={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /asignar licencia/i })).toBeNull()
    expect(screen.queryByLabelText(/licencia a asignar/i)).toBeNull()
    unmount()

    render(<AccionesCuentaGoogle employeeId="emp-1" estado={SIN_LICENCIA} alRefrescar={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /quitar licencia/i })).toBeNull()
  })

  it('sin SKUs que ofrecer no dibuja un selector vacío', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ ...SIN_LICENCIA, skusDisponibles: [] }} alRefrescar={vi.fn()} />)

    expect(screen.queryByLabelText(/licencia a asignar/i)).toBeNull()
    expect(screen.queryByRole('button', { name: /asignar licencia/i })).toBeNull()
  })

  // Google a veces manda una asignación sin id (`skuId: null`): tiene licencia, pero no sabemos
  // cuál. Ofrecerle "Asignar" a esa persona sería mentir; "Quitar" no se puede sin id.
  it('una licencia sin id conocido no ofrece asignar ni quitar, y lo dice', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ ...CON_LICENCIA, skuId: null, licencia: 'Enterprise Plus' }} alRefrescar={vi.fn()} />)

    expect(screen.queryByRole('button', { name: /asignar licencia/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /quitar licencia/i })).toBeNull()
    expect(screen.getByText(/admin\.google\.com/i)).toBeTruthy()
  })

  // La Licensing API no contestó: no sabemos qué tiene. Cualquiera de los dos botones mentiría.
  it('con licenciaNoLeida no ofrece asignar ni quitar, y lo dice', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ ...SIN_LICENCIA, licenciaNoLeida: true }} alRefrescar={vi.fn()} />)

    expect(screen.queryByRole('button', { name: /asignar licencia/i })).toBeNull()
    expect(screen.queryByLabelText(/licencia a asignar/i)).toBeNull()
    expect(screen.queryByRole('button', { name: /quitar licencia/i })).toBeNull()
    expect(screen.getByText(/no se pudo consultar la licencia/i)).toBeTruthy()
  })

  // Aunque la respuesta trajera un `skuId` (no debería), la marca manda: no se quita a ciegas.
  it('licenciaNoLeida gana sobre un skuId presente: tampoco ofrece quitar', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ ...CON_LICENCIA, licenciaNoLeida: true }} alRefrescar={vi.fn()} />)

    expect(screen.queryByRole('button', { name: /quitar licencia/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /asignar licencia/i })).toBeNull()
  })

  // El aviso habla de asignar Y de quitar: lo ve quien pueda cualquiera de las dos, no sólo quien
  // pueda asignar.
  describe('el aviso de licencia no leída', () => {
    const NO_LEIDA = { ...SIN_LICENCIA, licenciaNoLeida: true }

    it('lo ve quien puede quitar aunque no pueda asignar', () => {
      negadas.add('asignar_licencia')
      render(<AccionesCuentaGoogle employeeId="emp-1" estado={NO_LEIDA} alRefrescar={vi.fn()} />)
      expect(screen.getByText(/no se pudo consultar la licencia/i)).toBeTruthy()
    })

    it('lo ve quien puede asignar aunque no pueda quitar', () => {
      negadas.add('quitar_licencia')
      render(<AccionesCuentaGoogle employeeId="emp-1" estado={NO_LEIDA} alRefrescar={vi.fn()} />)
      expect(screen.getByText(/no se pudo consultar la licencia/i)).toBeTruthy()
    })

    it('no lo ve quien no puede ninguna de las dos', () => {
      negadas.add('asignar_licencia')
      negadas.add('quitar_licencia')
      render(<AccionesCuentaGoogle employeeId="emp-1" estado={NO_LEIDA} alRefrescar={vi.fn()} />)
      expect(screen.queryByText(/no se pudo consultar la licencia/i)).toBeNull()
    })
  })

  // `licencia` vale '' cuando Google manda la asignación sin nombre: tiene licencia igual. Si la
  // comparación pasara a ser "falsy", '' se leería como "sin licencia" y se le ofrecería asignar
  // a quien ya tiene una.
  it('una licencia con nombre vacío y sin id cuenta como licencia: no ofrece asignar', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ ...CON_LICENCIA, skuId: null, licencia: '' }} alRefrescar={vi.fn()} />)

    expect(screen.queryByRole('button', { name: /asignar licencia/i })).toBeNull()
    expect(screen.queryByLabelText(/licencia a asignar/i)).toBeNull()
    expect(screen.queryByRole('button', { name: /quitar licencia/i })).toBeNull()
    expect(screen.getByText(/admin\.google\.com/i)).toBeTruthy()
  })

  // El componente no se remonta al refrescar: la lista puede llegar vacía y llenarse después. El
  // selector muestra la primera opción, y eso es lo que tiene que mandarse (no el '' inicial).
  it('si la lista de SKUs llega después del primer render, manda el que muestra el selector', async () => {
    asignarLicenciaGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    const { rerender } = render(
      <AccionesCuentaGoogle employeeId="emp-1" estado={{ ...SIN_LICENCIA, skusDisponibles: [] }} alRefrescar={vi.fn()} />,
    )

    rerender(<AccionesCuentaGoogle employeeId="emp-1" estado={SIN_LICENCIA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /asignar licencia/i }))

    expect(asignarLicenciaGoogle).toHaveBeenCalledWith({ employeeId: 'emp-1', skuId: '1010020020' })
  })

  it('el aviso de licencia sin id lo ve solo el admin', () => {
    const sinId = { ...CON_LICENCIA, skuId: null, licencia: 'Enterprise Plus' }

    for (const quien of ['tecnico', 'viewer'] as const) {
      rol.actual = quien
      const { unmount } = render(<AccionesCuentaGoogle employeeId="emp-1" estado={sinId} alRefrescar={vi.fn()} />)
      expect(screen.queryByText(/admin\.google\.com/i)).toBeNull()
      unmount()
    }
  })

  it('un error de la acción se muestra y no refresca', async () => {
    asignarLicenciaGoogle.mockResolvedValue({ error: 'No quedan licencias de ese tipo.' })
    const alRefrescar = vi.fn()
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={SIN_LICENCIA} alRefrescar={alRefrescar} />)

    await user.click(screen.getByRole('button', { name: /asignar licencia/i }))

    expect(await screen.findByText(/no quedan licencias/i)).toBeTruthy()
    expect(alRefrescar).not.toHaveBeenCalled()
  })

  // Sin acuse el operador no ve nada: el refresco lee el mismo estado hasta que la caché se
  // actualiza, y la acción parece no haber hecho nada.
  it('al asignar confirma con el nombre de la licencia', async () => {
    asignarLicenciaGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={SIN_LICENCIA} alRefrescar={vi.fn()} />)

    await user.selectOptions(screen.getByLabelText(/licencia a asignar/i), '1010020027')
    await user.click(screen.getByRole('button', { name: /asignar licencia/i }))

    expect(await screen.findByText('Licencia asignada: Business Standard.')).toBeTruthy()
  })

  it('al quitar confirma con la licencia que tenía', async () => {
    quitarLicenciaGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={CON_LICENCIA} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /quitar licencia/i }))

    expect(await screen.findByText('Licencia quitada: Enterprise Plus.')).toBeTruthy()
  })

  it('si la acción falla no confirma nada', async () => {
    quitarLicenciaGoogle.mockResolvedValue({ error: 'Google respondió 500: x' })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={CON_LICENCIA} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /quitar licencia/i }))

    expect(await screen.findByText(/Google respondió 500/)).toBeTruthy()
    expect(screen.queryByText(/Licencia quitada/)).toBeNull()
  })

  it('tras asignar o quitar refresca el estado', async () => {
    quitarLicenciaGoogle.mockResolvedValue({ success: true })
    const alRefrescar = vi.fn()
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={CON_LICENCIA} alRefrescar={alRefrescar} />)

    await user.click(screen.getByRole('button', { name: /quitar licencia/i }))

    await waitFor(() => expect(alRefrescar).toHaveBeenCalled())
  })
})
