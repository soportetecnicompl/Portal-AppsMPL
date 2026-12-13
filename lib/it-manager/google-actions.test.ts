import { describe, it, expect, vi, beforeEach } from 'vitest'

const { requireAccionGoogle, tenantDeEmpresa, crearUsuario, obtenerUsuario, actualizarUsuario,
        generarCodigos, cerrarSesionesGoogleApi, logActivity, empleado, filtroEq, filtroIn,
        asignarLicencia, quitarLicencia, asignacionesDeTenant, leerAsignacionesOFallar, invalidarCacheDeLicencias,
        enviarCorreo, columnasSelect } = vi.hoisted(() => ({
  requireAccionGoogle: vi.fn(), tenantDeEmpresa: vi.fn(), crearUsuario: vi.fn(),
  obtenerUsuario: vi.fn(), actualizarUsuario: vi.fn(), generarCodigos: vi.fn(),
  cerrarSesionesGoogleApi: vi.fn(), logActivity: vi.fn(), empleado: vi.fn(),
  filtroEq: vi.fn(), filtroIn: vi.fn(),
  asignarLicencia: vi.fn(), quitarLicencia: vi.fn(), asignacionesDeTenant: vi.fn(), leerAsignacionesOFallar: vi.fn(),
  invalidarCacheDeLicencias: vi.fn(), enviarCorreo: vi.fn(), columnasSelect: vi.fn(),
}))
vi.mock('@/lib/correo', () => ({ enviarCorreo }))

vi.mock('./google-guard', () => ({ requireAccionGoogle }))
vi.mock('@/lib/google/licencias-escritura', () => ({ asignarLicencia, quitarLicencia }))
vi.mock('@/lib/google/licencias', () => ({ asignacionesDeTenant, leerAsignacionesOFallar, invalidarCacheDeLicencias }))
vi.mock('@/lib/google/tenants', () => ({ tenantDeEmpresa, tenantsDeEmpresas: vi.fn() }))
vi.mock('@/lib/google/directorio', () => ({
  crearUsuario,
  obtenerUsuario,
  actualizarUsuario,
  generarCodigos,
  cerrarSesiones: cerrarSesionesGoogleApi,
  ErrorGoogle: class extends Error {},
}))
// `logActivity` se mockea desde `./activity`: salió de `actions.ts` para dejar de ser una Server
// Action pública. `Resultado`/`ResultadoCon` siguen viniendo de `./actions`, pero son type-only y
// TypeScript los borra en compilación, así que no hay nada que mockear.
vi.mock('./activity', () => ({ logActivity }))
vi.mock('@/lib/supabase/server', () => ({
  getSupabase: () => ({
    from: () => ({
      // `.eq` y `.in` se encadenan a sí mismos porque `aplicarAmbito` agrega su propio filtro
      // (`.eq('empresa_id', ...)` o `.in('empresa_id', ...)`) ANTES del `.eq('id', employeeId)`
      // de la consulta. `maybeSingle` es el mock `empleado`, que decide qué devuelve la fila.
      //
      // `filtroEq`/`filtroIn` GRABAN con qué columna y valor se llamó, en vez de ignorarlo: sin
      // eso, esta cadena pasaría igual aunque el filtro de empresa desapareciera de
      // `empleadoYTenant`, porque `maybeSingle` resuelve a `empleado` sin importar qué filtro se
      // aplicó. Son la única red que prueba que la consulta SE FILTRÓ, no solo que el resultado
      // "sin fila" se maneja bien.
      //
      // Desde que las dos consultas pasan por `clienteConAmbito`, el filtro lo aplica el
      // envoltorio en vez de esta función — pero sobre ESTE mismo doble, así que `filtroEq` y
      // `filtroIn` siguen viendo exactamente la misma llamada y las dos aserciones de aislamiento
      // no cambiaron.
      select: (columnas?: string) => {
        columnasSelect(columnas)
        const cadena = {
          eq: (col: string, val: unknown) => { filtroEq(col, val); return cadena },
          in: (col: string, vals: unknown) => { filtroIn(col, vals); return cadena },
          maybeSingle: empleado,
        }
        return cadena
      },
      // El camino de ESCRITURA (`db.escribir`, que usa `altaGoogle` para rellenar el correo de la
      // ficha) encadena distinto que el de lectura: `update(...).eq('id', …)`, después el filtro de
      // empresa que agrega el envoltorio, y al final un `.select('id')` — ese `select` no es
      // decorativo, es lo único que distingue "actualicé la fila" de "el filtro no encontró nada".
      // Por eso devuelve una fila: sin ella, `errorDeEscrituraAcotada` daría "está fuera de tu
      // ámbito". Graba en los mismos `filtroEq`/`filtroIn` que la lectura, así que el update
      // acotado también queda cubierto por las aserciones de aislamiento.
      update: () => {
        const cadena = {
          eq: (col: string, val: unknown) => { filtroEq(col, val); return cadena },
          in: (col: string, vals: unknown) => { filtroIn(col, vals); return cadena },
          select: () => Promise.resolve({ data: [{ id: 'emp-1' }], error: null }),
        }
        return cadena
      },
    }),
  }),
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('./realtime', () => ({ notifyITManagerChange: vi.fn() }))

import { altaGoogle } from './google-actions'

const TENANT = {
  id: 't1', empresa_id: 'e1', dominio: 'mpl.hn',
  admin_subject: 'servicios@mpl.hn', ou_por_defecto: '/', activo: true,
}

const AMBITO = { tipo: 'una' as const, empresaId: 'e1' }

/**
 * Los dos argumentos que `logActivity` ganó al mergear multiempresa (Incremento 2): el cliente con
 * ámbito y la empresa del renglón, ANTES del actor.
 *
 * La empresa se asierta EXACTA —`'e1'`, la del empleado del fixture— y no con `expect.anything()`:
 * un renglón de `activity_log` pertenece a la empresa de la FILA AFECTADA, no al ámbito activo de
 * quien opera. Si alguna acción de Google pasara el ámbito del operador, en consolidado quedaría
 * atribuido mal (o rompería), y esta aserción es lo que lo atrapa.
 */
const DB_Y_EMPRESA = [
  expect.objectContaining({ insertarEnEmpresa: expect.any(Function) }),
  'e1',
] as const

beforeEach(() => {
  vi.clearAllMocks()
  requireAccionGoogle.mockResolvedValue({ email: 'jefe@mpl.hn', perms: { role: 'admin' }, ambito: AMBITO })
  tenantDeEmpresa.mockResolvedValue(TENANT)
  empleado.mockResolvedValue({
    data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: '', empresa_id: 'e1' },
  })
  crearUsuario.mockResolvedValue({ primaryEmail: 'ana.paz@mpl.hn' })
  enviarCorreo.mockResolvedValue({ success: true })
  delete process.env.ACCESOS_INCLUIR_ENLACE_PORTAL
})

describe('altaGoogle', () => {
  it('crea la cuenta y devuelve la contraseña una sola vez', async () => {
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@mpl.hn' })

    expect(res.error).toBeUndefined()
    expect(res.data?.correo).toBe('ana.paz@mpl.hn')
    expect(res.data?.contrasena).toHaveLength(16)
  })

  it('la contraseña NO viaja al registro de actividad', async () => {
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@mpl.hn' })

    const textoRegistrado = JSON.stringify(logActivity.mock.calls)
    expect(textoRegistrado).not.toContain(res.data!.contrasena)
    expect(logActivity).toHaveBeenCalledWith(
      ...DB_Y_EMPRESA, 'jefe@mpl.hn', 'google_user_create',
      expect.stringContaining('ana.paz@mpl.hn'), { employeeId: 'emp-1' },
    )
  })

  it('con una contraseña escrita, la manda a Google y no genera otra', async () => {
    const res = await altaGoogle({
      employeeId: 'emp-1', correo: 'ana.paz@mpl.hn', contrasena: 'Elegida-123#', cambiarAlIngresar: false,
    })

    expect(res.data?.contrasena).toBe('Elegida-123#')
    expect(res.data?.generada).toBe(false)
    expect(crearUsuario).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      contrasena: 'Elegida-123#',
      cambiarAlIngresar: false,
    }))
    const texto = JSON.stringify(logActivity.mock.calls)
    expect(texto).not.toContain('Elegida-123#')
    expect(texto).toContain('escrita a mano')
  })

  // El default lo pone el SERVIDOR: omitir los dos datos tiene que dar el camino seguro.
  it('sin opciones genera la contraseña y fuerza el cambio', async () => {
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@mpl.hn' })

    expect(res.data?.generada).toBe(true)
    expect(crearUsuario).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      contrasena: res.data!.contrasena,
      cambiarAlIngresar: true,
    }))
  })

  it('rechaza una contraseña de puros espacios antes de salir a Google', async () => {
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@mpl.hn', contrasena: '  ' })

    expect(res.error).toContain('contraseña')
    expect(crearUsuario).not.toHaveBeenCalled()
  })

  // Review Focus 1: es el estado inicial de todas las empresas.
  it('sin tenant configurado, explica en vez de romper', async () => {
    tenantDeEmpresa.mockResolvedValue(null)
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@mpl.hn' })
    expect(res.error).toContain('no tiene Google Workspace')
    expect(crearUsuario).not.toHaveBeenCalled()
  })

  it('sin permiso, no llega a Google', async () => {
    requireAccionGoogle.mockRejectedValue(new Error('No tienes permiso para esta acción sobre Google Workspace'))
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@mpl.hn' })
    expect(res.error).toContain('No tienes permiso')
    expect(crearUsuario).not.toHaveBeenCalled()
  })

  it('un correo fuera del dominio del tenant se rechaza antes de salir a la red', async () => {
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@gmail.com' })
    expect(res.error).toContain('mpl.hn')
    expect(crearUsuario).not.toHaveBeenCalled()
  })

  it('el error de Google llega traducido al resultado', async () => {
    crearUsuario.mockRejectedValue(new Error('Ya existe una cuenta con ese correo en mpl.hn'))
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@mpl.hn' })
    expect(res.error).toBe('Ya existe una cuenta con ese correo en mpl.hn')
  })

  // El hueco de aislamiento: un empleado de otra empresa tiene que verse igual que uno que no
  // existe, porque una consulta con `aplicarAmbito` ya scopeada devuelve `data: null` para las
  // dos situaciones.
  it('un empleado de otra empresa no se encuentra, y no se crea nada en Google', async () => {
    empleado.mockResolvedValue({ data: null })

    const res = await altaGoogle({ employeeId: 'emp-de-otra-empresa', correo: 'ana.paz@mpl.hn' })

    expect(res.error).toBe('Ese empleado no existe')
    expect(crearUsuario).not.toHaveBeenCalled()
  })

  /**
   * §7.1, la otra mitad. `employees.email` es `text unique not null`, así que el empleado casi
   * siempre YA tiene correo: si la cuenta se crea con otro (un homónimo obliga a `ana.paz2`), el
   * portal pierde el vínculo con la cuenta que acaba de crear. No se corrige sola — se informa.
   */
  describe('cuando el correo creado difiere del de la ficha', () => {
    beforeEach(() => {
      empleado.mockResolvedValue({
        data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: 'ana.paz@mpl.hn', empresa_id: 'e1' },
      })
    })

    it('devuelve el correo de la ficha para que la pantalla muestre la diferencia', async () => {
      const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz2@mpl.hn' })

      expect(res.error).toBeUndefined()
      expect(res.data?.correo).toBe('ana.paz2@mpl.hn')
      expect(res.data?.correoFicha).toBe('ana.paz@mpl.hn')
    })

    it('la diferencia también queda escrita en la bitácora', async () => {
      await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz2@mpl.hn' })

      expect(logActivity).toHaveBeenCalledWith(
        ...DB_Y_EMPRESA, 'jefe@mpl.hn', 'google_user_create',
        expect.stringContaining('ana.paz@mpl.hn'), { employeeId: 'emp-1' },
      )
      // La descripcion se corrio del indice 2 al 4: `db` y `empresaId` van adelante.
      expect(logActivity.mock.calls[0][4]).toContain('ana.paz2@mpl.hn')
    })

    it('si coinciden, no hay nada que avisar', async () => {
      const res = await altaGoogle({ employeeId: 'emp-1', correo: 'Ana.Paz@mpl.hn' })

      expect(res.data?.correo).toBe('ana.paz@mpl.hn')
      expect(res.data?.correoFicha).toBeUndefined()
    })
  })
})

/**
 * Task 13: los accesos viajan al correo PERSONAL del empleado. `correo_personal` se lee solo en el
 * servidor, con una consulta propia, y no vuelve al cliente.
 */
describe('altaGoogle: accesos al correo personal', () => {
  const CON_PERSONAL = {
    data: {
      id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: '', empresa_id: 'e1',
      correo_personal: 'ana.privada@gmail.com',
    },
  }
  const entrada = { employeeId: 'emp-1', correo: 'ana.paz@mpl.hn' }

  let consoleError: ReturnType<typeof vi.spyOn>
  let consoleLog: ReturnType<typeof vi.spyOn>
  /** Todo lo que pudo escribirse o salir a un registro: ninguno puede contener el secreto. */
  function nadaContiene(secreto: string) {
    expect(secreto).toBeTruthy()
    expect(JSON.stringify(logActivity.mock.calls)).not.toContain(secreto)
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(secreto)
    expect(JSON.stringify(consoleLog.mock.calls)).not.toContain(secreto)
  }
  beforeEach(() => {
    empleado.mockResolvedValue(CON_PERSONAL)
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    consoleLog = vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  it('con el correo enviado: devuelve enviadoA enmascarado y NO la contraseña', async () => {
    const res = await altaGoogle(entrada)

    expect(res.error).toBeUndefined()
    expect(res.data?.enviadoA).toBe('a***@gmail.com')
    expect(res.data?.contrasena).toBeUndefined()
    expect(res.data?.avisoCorreo).toBeUndefined()
    expect(res.data?.generada).toBe(true)
    // El correo completo del empleado nunca vuelve al cliente.
    expect(JSON.stringify(res)).not.toContain('ana.privada@gmail.com')
    const pass = crearUsuario.mock.calls[0][1].contrasena
    nadaContiene(pass)
    // Y el payload completo que viaja al cliente tampoco la lleva.
    expect(JSON.stringify(res)).not.toContain(pass)
  })

  it('la contraseña enviada es la MISMA que se creó en Google, y va al correo personal', async () => {
    await altaGoogle(entrada)

    const enviado = enviarCorreo.mock.calls[0][0]
    const enGoogle = crearUsuario.mock.calls[0][1].contrasena
    expect(enviado.to).toBe('ana.privada@gmail.com')
    expect(enviado.text).toContain(enGoogle)
    expect(enviado.text).toContain('ana.paz@mpl.hn')
    expect(enviado.subject).not.toContain(enGoogle)
    // Sin interruptor: ningún enlace.
    expect(enviado.text).not.toMatch(/https?:\/\//)
  })

  it('el envío ocurre DESPUÉS de crear la cuenta', async () => {
    await altaGoogle(entrada)
    expect(crearUsuario.mock.invocationCallOrder[0]).toBeLessThan(enviarCorreo.mock.invocationCallOrder[0])
  })

  it('si el envío falla: la cuenta queda creada, vuelve la contraseña y el motivo', async () => {
    enviarCorreo.mockResolvedValue({ error: 'Falta configurar RESEND_API_KEY en el entorno', motivo: 'configuracion' })

    const res = await altaGoogle(entrada)

    expect(crearUsuario).toHaveBeenCalledTimes(1)
    expect(res.error).toBeUndefined()
    expect(res.data?.contrasena).toBe(crearUsuario.mock.calls[0][1].contrasena)
    expect(res.data?.enviadoA).toBeUndefined()
    expect(res.data?.avisoCorreo).toContain('no está configurado')
    expect(res.data?.avisoCorreo).not.toContain('RESEND_API_KEY')
    nadaContiene(res.data!.contrasena!)
  })

  it('el aviso nunca repite el texto del proveedor, ni la contraseña, ni el correo personal', async () => {
    enviarCorreo.mockResolvedValue({
      error: 'Resend rechazó el envío: ana.privada@gmail.com no es válido', motivo: 'solicitud-invalida',
    })

    const res = await altaGoogle(entrada)

    const aviso = res.data!.avisoCorreo!
    expect(aviso).toBeTruthy()
    expect(aviso).not.toContain('ana.privada')
    expect(aviso).not.toContain('gmail.com')
    expect(aviso).not.toContain('Resend')
    expect(aviso).not.toContain(res.data!.contrasena!)
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain('ana.privada')
  })

  it('si enviarCorreo lanza una excepción, igual devuelve la contraseña', async () => {
    enviarCorreo.mockRejectedValue(new Error('boom'))

    const res = await altaGoogle(entrada)

    expect(res.error).toBeUndefined()
    expect(res.data?.contrasena).toBeTruthy()
    expect(res.data?.avisoCorreo).toBeTruthy()
    nadaContiene(res.data!.contrasena!)
  })

  it('sin correo personal: devuelve la contraseña y un aviso que lo dice, sin enviar', async () => {
    empleado.mockResolvedValue({ data: { ...CON_PERSONAL.data, correo_personal: null } })

    const res = await altaGoogle(entrada)

    expect(enviarCorreo).not.toHaveBeenCalled()
    expect(res.data?.contrasena).toHaveLength(16)
    expect(res.data?.avisoCorreo).toContain('correo personal')
    nadaContiene(res.data!.contrasena!)
  })

  it('un correo personal con formato inválido cuenta como "no hay correo personal válido"', async () => {
    empleado.mockResolvedValue({ data: { ...CON_PERSONAL.data, correo_personal: 'no-es-correo' } })

    const res = await altaGoogle(entrada)

    expect(enviarCorreo).not.toHaveBeenCalled()
    expect(res.data?.contrasena).toBeTruthy()
    expect(res.data?.avisoCorreo).toContain('correo personal')
  })

  it('un correo personal igual a la cuenta nueva no se usa (sería mandarse el acceso a sí mismo)', async () => {
    empleado.mockResolvedValue({ data: { ...CON_PERSONAL.data, correo_personal: 'Ana.Paz@mpl.hn' } })

    const res = await altaGoogle(entrada)

    expect(enviarCorreo).not.toHaveBeenCalled()
    expect(res.data?.contrasena).toBeTruthy()
    expect(res.data?.avisoCorreo).toContain('correo personal')
  })

  it('si la lectura del correo personal falla, no tumba el alta: contraseña en pantalla', async () => {
    empleado
      .mockResolvedValueOnce(CON_PERSONAL)
      .mockRejectedValueOnce(new Error('db caída'))

    const res = await altaGoogle(entrada)

    expect(res.error).toBeUndefined()
    expect(res.data?.contrasena).toBeTruthy()
    expect(res.data?.avisoCorreo).toContain('correo personal')
  })

  it('la bitácora registra el hecho del envío pero nunca la contraseña ni el correo personal', async () => {
    const res = await altaGoogle({ ...entrada, contrasena: 'Elegida-123#', cambiarAlIngresar: false })

    expect(res.data?.contrasena).toBeUndefined()
    const texto = JSON.stringify(logActivity.mock.calls)
    expect(texto).not.toContain('ana.privada@gmail.com')
    expect(texto).toContain('correo personal')
    nadaContiene('Elegida-123#')
  })

  it('con contraseña escrita y envío fallido: nada se registra y vuelve en pantalla', async () => {
    enviarCorreo.mockResolvedValue({ error: 'x' })
    const res = await altaGoogle({ ...entrada, contrasena: 'Elegida-123#' })

    expect(res.data?.contrasena).toBe('Elegida-123#')
    nadaContiene('Elegida-123#')
  })

  it('correo_personal se lee con una consulta aparte, acotada al empleado; la de la ficha no lo pide', async () => {
    await altaGoogle(entrada)

    const columnas = columnasSelect.mock.calls.map(c => String(c[0]))
    expect(columnas[0]).not.toContain('correo_personal')
    expect(columnas).toContain('correo_personal')
    expect(filtroEq).toHaveBeenCalledWith('id', 'emp-1')
  })

  it('con el interruptor encendido el correo lleva el enlace', async () => {
    process.env.ACCESOS_INCLUIR_ENLACE_PORTAL = 'true'
    process.env.FIRMA_URL_BASE = 'https://portal.mpl.hn'
    try {
      await altaGoogle(entrada)
      expect(enviarCorreo.mock.calls[0][0].text).toContain('https://portal.mpl.hn')
    } finally {
      delete process.env.FIRMA_URL_BASE
    }
  })
})

import { suspenderGoogle, reactivarGoogle, cerrarSesionesGoogle } from './google-actions'

const CUENTA = {
  primaryEmail: 'ana.paz@mpl.hn',
  name: { givenName: 'Ana', familyName: 'Paz' },
  suspended: false, isAdmin: false, isDelegatedAdmin: false, isEnrolledIn2Sv: true,
  lastLoginTime: '2026-09-01T12:00:00.000Z', orgUnitPath: '/', creationTime: '2025-01-01T00:00:00.000Z',
}

describe('suspenderGoogle', () => {
  beforeEach(() => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: 'ana.paz@mpl.hn', empresa_id: 'e1' },
    })
    obtenerUsuario.mockResolvedValue(CUENTA)
    actualizarUsuario.mockResolvedValue({ ...CUENTA, suspended: true })
  })

  it('suspende y registra', async () => {
    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció' })

    expect(res.success).toBe(true)
    expect(actualizarUsuario).toHaveBeenCalledWith(expect.anything(), 'ana.paz@mpl.hn', { suspended: true })
    expect(logActivity).toHaveBeenCalledWith(
      ...DB_Y_EMPRESA, 'jefe@mpl.hn', 'google_user_suspend',
      expect.stringContaining('ana.paz@mpl.hn'), { employeeId: 'emp-1' },
    )
  })

  it('con cerrarSesiones, también cierra las sesiones abiertas', async () => {
    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', cerrarSesiones: true })
    expect(res.success).toBe(true)
    expect(cerrarSesionesGoogleApi).toHaveBeenCalledWith(expect.anything(), 'ana.paz@mpl.hn')
  })

  // Si el signOut falla, la suspensión YA ocurrió: hay que decirlo, no fingir que falló todo.
  it('si falla el cierre de sesiones, avisa que la suspensión sí quedó', async () => {
    cerrarSesionesGoogleApi.mockRejectedValue(new Error('Google respondió 500: Boom'))
    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', cerrarSesiones: true })
    expect(res.error).toContain('quedó suspendida')
    expect(res.error).toContain('Boom')
  })

  // Constraint global: el candado de super admins (§11 del diseño).
  it('se niega a suspender a un super admin de Google', async () => {
    obtenerUsuario.mockResolvedValue({ ...CUENTA, isAdmin: true })
    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció' })
    expect(res.error).toContain('administrador')
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })

  it('tampoco a un admin delegado', async () => {
    obtenerUsuario.mockResolvedValue({ ...CUENTA, isDelegatedAdmin: true })
    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció' })
    expect(res.error).toContain('administrador')
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })

  // Review Focus 4: employees.email vacío.
  it('con el empleado sin correo, no arma una ruta vacía', async () => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: '', empresa_id: 'e1' },
    })
    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció' })
    expect(res.error).toContain('no tiene correo')
    expect(obtenerUsuario).not.toHaveBeenCalled()
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })

  it('si la cuenta no existe en Google, lo dice', async () => {
    obtenerUsuario.mockResolvedValue(null)
    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció' })
    expect(res.error).toContain('no existe')
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })

  it('el técnico no puede suspender', async () => {
    requireAccionGoogle.mockRejectedValue(new Error('No tienes permiso para esta acción sobre Google Workspace'))
    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció' })
    expect(res.error).toContain('No tienes permiso')
  })

  // El hueco de aislamiento cruzado: un admin de IT Manager con ámbito en la empresa A no puede
  // suspender la cuenta de un empleado de la empresa B pasando su employeeId a mano. La consulta
  // scopeada por `aplicarAmbito` devuelve `data: null` para ese caso, igual que "no existe".
  it('un empleado de otra empresa no se encuentra, y no se toca a Google', async () => {
    empleado.mockResolvedValue({ data: null })

    const res = await suspenderGoogle({ employeeId: 'emp-de-otra-empresa', nota: 'Renunció' })

    expect(res.error).toBe('Ese empleado no existe')
    expect(obtenerUsuario).not.toHaveBeenCalled()
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })

  // Sin estas dos, borrar `aplicarAmbito` de `empleadoYTenant` no rompe ningún test: los mocks
  // de arriba ignoraban con qué se filtró. Son la única red que protege el aislamiento hacia
  // adelante.
  it('la consulta del empleado lleva el filtro de empresa del ámbito', async () => {
    await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció' })
    expect(filtroEq).toHaveBeenCalledWith('empresa_id', 'e1')
  })

  it('en consolidado filtra por TODAS las empresas del ámbito, nunca sin filtro', async () => {
    requireAccionGoogle.mockResolvedValue({
      email: 'jefe@mpl.hn', perms: { role: 'admin' },
      ambito: { tipo: 'varias', empresaIds: ['e1', 'e2'] },
    })

    await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció' })

    expect(filtroIn).toHaveBeenCalledWith('empresa_id', ['e1', 'e2'])
  })

  it('la nota entra en la descripción del registro', async () => {
    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció el 30/09' })

    expect(res.success).toBe(true)
    expect(logActivity).toHaveBeenCalledWith(
      expect.anything(), 'e1', 'jefe@mpl.hn', 'google_user_suspend',
      expect.stringContaining('Renunció el 30/09'), { employeeId: 'emp-1' },
    )
  })

  describe('largo máximo de la nota', () => {
    it('una nota de exactamente 500 caracteres pasa', async () => {
      const nota = 'a'.repeat(500)
      const res = await suspenderGoogle({ employeeId: 'emp-1', nota })

      expect(res.success).toBe(true)
      expect(actualizarUsuario).toHaveBeenCalled()
    })

    it('una de 501 se rechaza sin salir a Google ni escribir en la bitácora', async () => {
      const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'a'.repeat(501) })

      expect(res.error).toMatch(/demasiado largo/i)
      expect(res.error).toContain('500')
      expect(actualizarUsuario).not.toHaveBeenCalled()
      expect(obtenerUsuario).not.toHaveBeenCalled()
      expect(logActivity).not.toHaveBeenCalled()
    })

    // El tope se mide sobre lo que se guarda: los espacios de los bordes no cuentan.
    it('los espacios de los bordes no cuentan para el tope', async () => {
      const res = await suspenderGoogle({ employeeId: 'emp-1', nota: `  ${'a'.repeat(500)}  ` })

      expect(res.success).toBe(true)
    })

    it('una nota enorme no llega a la bitácora', async () => {
      const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'x'.repeat(100_000) })

      expect(res.error).toBeTruthy()
      expect(logActivity).not.toHaveBeenCalled()
    })
  })

  it('sin nota no suspende', async () => {
    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: '   ' })

    expect(res.error).toContain('motivo')
    expect(obtenerUsuario).not.toHaveBeenCalled()
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })
})

/**
 * Suspender NO libera la licencia: un suspendido se cobra igual que un activo (§5.3). Con
 * `liberarLicencia` la acción hace DOS cosas —suspende y quita la asignación— y deja DOS renglones
 * en la bitácora, porque son dos hechos y uno puede fallar sin el otro.
 */
describe('suspenderGoogle con liberarLicencia', () => {
  const LICENCIA = { skuId: '1010020020', skuName: 'Enterprise Plus' }

  beforeEach(() => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: 'ana.paz@mpl.hn', empresa_id: 'e1' },
    })
    obtenerUsuario.mockResolvedValue(CUENTA)
    actualizarUsuario.mockResolvedValue({ ...CUENTA, suspended: true })
    cerrarSesionesGoogleApi.mockResolvedValue(undefined)
    quitarLicencia.mockResolvedValue(true)
    leerAsignacionesOFallar.mockResolvedValue(new Map([['ana.paz@mpl.hn', LICENCIA]]))
  })

  it('con liberarLicencia quita la que Google reporta', async () => {
    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', liberarLicencia: true })

    expect(res.success).toBe(true)
    expect(quitarLicencia).toHaveBeenCalledWith(TENANT, '1010020020', 'ana.paz@mpl.hn')
    expect(logActivity).toHaveBeenCalledWith(
      ...DB_Y_EMPRESA, 'jefe@mpl.hn', 'google_license_revoke',
      expect.stringContaining('1010020020'), { employeeId: 'emp-1' },
    )
  })

  // Entre la lectura y el DELETE otro operador pudo quitarla: el 404 perdonado (false) no es un
  // fallo de la suspensión, pero tampoco puede dejar un `google_license_revoke` inventado.
  it('si la licencia ya no estaba al quitarla (404 perdonado), suspende con éxito y NO registra la liberación', async () => {
    quitarLicencia.mockResolvedValue(false)

    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', liberarLicencia: true })

    expect(res.success).toBe(true)
    expect(quitarLicencia).toHaveBeenCalledTimes(1)
    expect(logActivity.mock.calls.map(c => c[3])).toEqual(['google_user_suspend'])
  })

  // Lo que la casilla NO marcada promete: que no se toque la licencia.
  // La caché de licencias es de 5 minutos: sin invalidarla, la ficha refrescada sigue mostrando la
  // licencia que se acaba de liberar.
  it('después de quitar la licencia invalida la caché de ese tenant', async () => {
    await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', liberarLicencia: true })

    expect(invalidarCacheDeLicencias).toHaveBeenCalledWith(TENANT)
    expect(invalidarCacheDeLicencias.mock.invocationCallOrder[0])
      .toBeGreaterThan(quitarLicencia.mock.invocationCallOrder[0])
  })

  it('también la invalida si el quite falló: puede haber salido igual', async () => {
    quitarLicencia.mockRejectedValue(new Error('tiempo agotado'))

    await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', liberarLicencia: true })

    expect(invalidarCacheDeLicencias).toHaveBeenCalledWith(TENANT)
  })

  it('sin liberarLicencia no toca la caché de licencias', async () => {
    await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció' })

    expect(invalidarCacheDeLicencias).not.toHaveBeenCalled()
  })

  it('sin liberarLicencia no consulta ni quita ninguna licencia', async () => {
    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció' })

    expect(res.success).toBe(true)
    expect(leerAsignacionesOFallar).not.toHaveBeenCalled()
    expect(quitarLicencia).not.toHaveBeenCalled()
    expect(logActivity.mock.calls.map(c => c[3])).toEqual(['google_user_suspend'])
  })

  it('con liberarLicencia en false tampoco la toca', async () => {
    await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', liberarLicencia: false })

    expect(quitarLicencia).not.toHaveBeenCalled()
  })

  it('deja dos renglones separados en la bitácora: la suspensión y el quite', async () => {
    await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', liberarLicencia: true })

    expect(logActivity.mock.calls.map(c => c[3])).toEqual(['google_user_suspend', 'google_license_revoke'])
  })

  // Review Focus 4: no tener licencia no es un error.
  it('si no tiene licencia, la casilla no hace nada y no falla', async () => {
    leerAsignacionesOFallar.mockResolvedValue(new Map())

    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', liberarLicencia: true })

    expect(res.success).toBe(true)
    expect(quitarLicencia).not.toHaveBeenCalled()
    expect(logActivity.mock.calls.map(c => c[3])).toEqual(['google_user_suspend'])
  })

  // `SkuAsignado.skuId` es `string | null`: sin id no hay nada concreto que quitar.
  //
  // Ojo con la distinción: SIN asignación en el mapa la persona no tiene licencia y `success` es
  // correcto (el resultado deseado ya está). CON asignación pero sin id sí tiene licencia, no se
  // puede quitar porque no se sabe cuál es, y decir `success` mentiría: se sigue facturando.
  it('una licencia que Google reporta sin id no se puede quitar: no es success, avisa y la suspensión sí quedó', async () => {
    leerAsignacionesOFallar.mockResolvedValue(new Map([['ana.paz@mpl.hn', { skuId: null, skuName: 'Enterprise Plus' }]]))

    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', liberarLicencia: true })

    expect(res.success).toBeUndefined()
    expect(res.error).toBe(
      'La cuenta quedó suspendida, pero no se pudo liberar su licencia porque Google no informó su ' +
      'identificador: quitala desde admin.google.com.',
    )
    expect(quitarLicencia).not.toHaveBeenCalled()
    expect(logActivity.mock.calls.map(c => c[3])).toEqual(['google_user_suspend'])
  })

  // El mapa trae TODOS los usuarios del dominio: quitar la de otro sería el peor error posible.
  it('solo quita la licencia de la persona que se suspende', async () => {
    leerAsignacionesOFallar.mockResolvedValue(new Map([
      ['otra.persona@mpl.hn', { skuId: 'SKU-AJENO', skuName: 'Otra' }],
      ['ana.paz@mpl.hn', LICENCIA],
    ]))

    await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', liberarLicencia: true })

    expect(quitarLicencia).toHaveBeenCalledTimes(1)
    expect(quitarLicencia).toHaveBeenCalledWith(TENANT, '1010020020', 'ana.paz@mpl.hn')
  })

  it('el correo de la ficha con mayúsculas igual encuentra su licencia', async () => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: 'Ana.Paz@MPL.hn', empresa_id: 'e1' },
    })

    await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', liberarLicencia: true })

    expect(quitarLicencia).toHaveBeenCalledWith(TENANT, '1010020020', 'ana.paz@mpl.hn')
  })

  // Falla parcial: la suspensión YA ocurrió y el mensaje tiene que decirlo.
  it('si el quite falla, avisa que la suspensión sí quedó', async () => {
    quitarLicencia.mockRejectedValue(new Error('Google respondió 500: Boom'))

    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', liberarLicencia: true })

    expect(res.success).toBeUndefined()
    expect(res.error).toBe(
      'La cuenta quedó suspendida, pero no se pudo liberar su licencia: Google respondió 500: Boom',
    )
    // Y es verdad: la suspensión se hizo y quedó escrita; el quite no dejó renglón.
    expect(actualizarUsuario).toHaveBeenCalledWith(TENANT, 'ana.paz@mpl.hn', { suspended: true })
    expect(logActivity.mock.calls.map(c => c[3])).toEqual(['google_user_suspend'])
  })

  // El camino de ESCRITURA no puede usar la lectura "que nunca lanza" (`asignacionesDeTenant`): si
  // la Licensing API falla esa devuelve un mapa vacío, y "no pude leer" se vería igual que "no
  // tiene licencia" — la acción diría `success` sin haber quitado nada y la licencia seguiría
  // facturándose. Por eso acá el doble de `asignacionesDeTenant` MIENTE (mapa vacío) y la lectura
  // estricta falla: si la acción usara la equivocada, este test lo atrapa.
  it('si falla la lectura de las licencias, no dice success: avisa que la suspensión sí quedó', async () => {
    asignacionesDeTenant.mockResolvedValue(new Map())
    leerAsignacionesOFallar.mockRejectedValue(new Error('Google respondió 500: sin red'))

    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', liberarLicencia: true })

    expect(res.success).toBeUndefined()
    expect(res.error).toBe(
      'La cuenta quedó suspendida, pero no se pudo liberar su licencia: Google respondió 500: sin red',
    )
    expect(quitarLicencia).not.toHaveBeenCalled()
    expect(logActivity.mock.calls.map(c => c[3])).toEqual(['google_user_suspend'])
  })

  it('lee las licencias con la lectura estricta, nunca con la que se traga los errores', async () => {
    await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', liberarLicencia: true })

    expect(leerAsignacionesOFallar).toHaveBeenCalledWith(TENANT)
    expect(asignacionesDeTenant).not.toHaveBeenCalled()
  })

  // Si fallan las sesiones, la licencia igual se intenta: es lo que cuesta plata, y el mensaje
  // no puede dar por hecho que se liberó (ni que no).
  it('si fallan las sesiones, igual libera la licencia', async () => {
    cerrarSesionesGoogleApi.mockRejectedValue(new Error('Google respondió 500: Sesiones'))

    const res = await suspenderGoogle({
      employeeId: 'emp-1', nota: 'Renunció', cerrarSesiones: true, liberarLicencia: true,
    })

    expect(quitarLicencia).toHaveBeenCalledWith(TENANT, '1010020020', 'ana.paz@mpl.hn')
    // Igualdad exacta: es lo que el operador lee para decidir si reintenta, y `toContain` no
    // protege la redacción de un refactor.
    expect(res.error).toBe(
      'La cuenta quedó suspendida, pero no se pudieron cerrar sus sesiones abiertas: Google respondió 500: Sesiones',
    )
    expect(logActivity.mock.calls.map(c => c[3])).toEqual(['google_user_suspend', 'google_license_revoke'])
  })

  it('si fallan las dos cosas, el mensaje dice las dos', async () => {
    cerrarSesionesGoogleApi.mockRejectedValue(new Error('Sesiones rotas'))
    quitarLicencia.mockRejectedValue(new Error('Licencia rota'))

    const res = await suspenderGoogle({
      employeeId: 'emp-1', nota: 'Renunció', cerrarSesiones: true, liberarLicencia: true,
    })

    expect(res.error).toBe(
      'La cuenta quedó suspendida, pero no se pudieron cerrar sus sesiones abiertas: Sesiones rotas. ' +
      'Además, no se pudo liberar su licencia: Licencia rota',
    )
  })

  // `suspender` y `quitar_licencia` hoy son del mismo rol, pero son permisos distintos: quien
  // pase `liberarLicencia` ejerce el segundo, y el servidor no puede suponer que coinciden.
  it('liberar exige también el permiso de quitar licencias, antes de tocar nada', async () => {
    requireAccionGoogle.mockImplementation(async (accion: string) => {
      if (accion === 'quitar_licencia') throw new Error('No tienes permiso para esta acción sobre Google Workspace')
      return { email: 'jefe@mpl.hn', perms: { role: 'admin' }, ambito: AMBITO }
    })

    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', liberarLicencia: true })

    expect(res.error).toContain('permiso')
    expect(actualizarUsuario).not.toHaveBeenCalled()
    expect(quitarLicencia).not.toHaveBeenCalled()
  })

  it('un empleado de otra empresa no se suspende ni se le libera nada', async () => {
    empleado.mockResolvedValue({ data: null })

    const res = await suspenderGoogle({ employeeId: 'emp-de-otra-empresa', nota: 'Renunció', liberarLicencia: true })

    expect(res.error).toBe('Ese empleado no existe')
    expect(actualizarUsuario).not.toHaveBeenCalled()
    expect(leerAsignacionesOFallar).not.toHaveBeenCalled()
    expect(quitarLicencia).not.toHaveBeenCalled()
  })
})

describe('reactivarGoogle', () => {
  beforeEach(() => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: 'ana.paz@mpl.hn', empresa_id: 'e1' },
    })
    obtenerUsuario.mockResolvedValue({ ...CUENTA, suspended: true })
    actualizarUsuario.mockResolvedValue(CUENTA)
  })

  it('reactiva y registra con su propio tipo', async () => {
    const res = await reactivarGoogle({ employeeId: 'emp-1' })

    expect(res.success).toBe(true)
    expect(actualizarUsuario).toHaveBeenCalledWith(expect.anything(), 'ana.paz@mpl.hn', { suspended: false })
    expect(logActivity).toHaveBeenCalledWith(
      ...DB_Y_EMPRESA, 'jefe@mpl.hn', 'google_user_restore',
      expect.any(String), { employeeId: 'emp-1' },
    )
  })
})

describe('cerrarSesionesGoogle', () => {
  beforeEach(() => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: 'ana.paz@mpl.hn', empresa_id: 'e1' },
    })
    obtenerUsuario.mockResolvedValue(CUENTA)
    cerrarSesionesGoogleApi.mockResolvedValue(undefined)
  })

  it('cierra las sesiones y lo registra', async () => {
    const res = await cerrarSesionesGoogle({ employeeId: 'emp-1' })

    expect(res.success).toBe(true)
    expect(cerrarSesionesGoogleApi).toHaveBeenCalledWith(expect.anything(), 'ana.paz@mpl.hn')
    expect(logActivity).toHaveBeenCalledWith(
      ...DB_Y_EMPRESA, 'jefe@mpl.hn', 'google_signout',
      expect.stringContaining('ana.paz@mpl.hn'), { employeeId: 'emp-1' },
    )
  })

  // El candado vale también acá: cerrar las sesiones de un super admin es empujarlo fuera de su
  // propia consola, que es medio camino a quedarse con el tenant.
  it('no cierra las sesiones de un admin de Google', async () => {
    obtenerUsuario.mockResolvedValue({ ...CUENTA, isAdmin: true })

    const res = await cerrarSesionesGoogle({ employeeId: 'emp-1' })

    expect(res.error).toContain('administrador')
    expect(cerrarSesionesGoogleApi).not.toHaveBeenCalled()
  })
})

import { resetearGoogle, codigosGoogle } from './google-actions'

describe('resetearGoogle', () => {
  beforeEach(() => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: 'ana.paz@mpl.hn', empresa_id: 'e1' },
    })
    obtenerUsuario.mockResolvedValue(CUENTA)
    actualizarUsuario.mockResolvedValue(CUENTA)
  })

  it('manda contraseña nueva y cambio obligatorio al ingresar', async () => {
    const res = await resetearGoogle({ employeeId: 'emp-1' })

    expect(res.data?.contrasena).toHaveLength(16)
    expect(actualizarUsuario).toHaveBeenCalledWith(expect.anything(), 'ana.paz@mpl.hn', {
      password: res.data!.contrasena,
      changePasswordAtNextLogin: true,
    })
  })

  // La regla más importante del incremento.
  it('la contraseña no aparece en el registro de actividad', async () => {
    const res = await resetearGoogle({ employeeId: 'emp-1' })
    expect(JSON.stringify(logActivity.mock.calls)).not.toContain(res.data!.contrasena)
  })

  it('con una contraseña escrita, la manda tal cual y no genera otra', async () => {
    const res = await resetearGoogle({ employeeId: 'emp-1', contrasena: 'Elegida-123#' })

    expect(res.data?.contrasena).toBe('Elegida-123#')
    expect(res.data?.generada).toBe(false)
    expect(actualizarUsuario).toHaveBeenCalledWith(expect.anything(), 'ana.paz@mpl.hn', {
      password: 'Elegida-123#',
      changePasswordAtNextLogin: true,
    })
  })

  // Review Focus 2: el servidor pone el mensaje, no un 400 traducido de Google.
  it('rechaza una contraseña de puros espacios antes de salir a Google', async () => {
    const res = await resetearGoogle({ employeeId: 'emp-1', contrasena: '   ' })

    expect(res.error).toContain('contraseña')
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })

  it('sin contraseña genera una de 16 y lo dice', async () => {
    const res = await resetearGoogle({ employeeId: 'emp-1' })

    expect(res.data?.contrasena).toHaveLength(16)
    expect(res.data?.generada).toBe(true)
  })

  it('cambiarAlIngresar false se propaga a Google', async () => {
    await resetearGoogle({ employeeId: 'emp-1', contrasena: 'Elegida-123#', cambiarAlIngresar: false })

    expect(actualizarUsuario).toHaveBeenCalledWith(expect.anything(), 'ana.paz@mpl.hn', {
      password: 'Elegida-123#',
      changePasswordAtNextLogin: false,
    })
  })

  // El default lo pone el SERVIDOR: omitirlo tiene que dar el camino seguro.
  it('omitir cambiarAlIngresar fuerza el cambio igual', async () => {
    await resetearGoogle({ employeeId: 'emp-1' })

    expect(actualizarUsuario).toHaveBeenCalledWith(
      expect.anything(), 'ana.paz@mpl.hn',
      expect.objectContaining({ changePasswordAtNextLogin: true }),
    )
  })

  it('el registro anota el modo, y nunca la contraseña', async () => {
    const res = await resetearGoogle({ employeeId: 'emp-1', contrasena: 'Elegida-123#', cambiarAlIngresar: false })

    const texto = JSON.stringify(logActivity.mock.calls)
    expect(texto).not.toContain('Elegida-123#')
    expect(texto).toContain('escrita a mano')
    expect(texto).toContain('sin cambio obligatorio')
    expect(res.error).toBeUndefined()
  })

  it('el técnico SÍ puede resetear', async () => {
    requireAccionGoogle.mockResolvedValue({ email: 'tecnico@mpl.hn', perms: { role: 'tecnico' }, ambito: AMBITO })
    const res = await resetearGoogle({ employeeId: 'emp-1' })
    expect(res.error).toBeUndefined()
  })

  it('no resetea la contraseña de un admin de Google', async () => {
    obtenerUsuario.mockResolvedValue({ ...CUENTA, isAdmin: true })
    const res = await resetearGoogle({ employeeId: 'emp-1' })
    expect(res.error).toContain('administrador')
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })
})

describe('codigosGoogle', () => {
  beforeEach(() => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: 'ana.paz@mpl.hn', empresa_id: 'e1' },
    })
    obtenerUsuario.mockResolvedValue(CUENTA)
    generarCodigos.mockResolvedValue(['11111111', '22222222'])
  })

  it('devuelve los códigos y registra el hecho sin los códigos', async () => {
    const res = await codigosGoogle({ employeeId: 'emp-1' })

    expect(res.data?.codigos).toEqual(['11111111', '22222222'])
    expect(JSON.stringify(logActivity.mock.calls)).not.toContain('11111111')
  })

  // Evita salir a la red para recibir un 412 que ya se podía anticipar.
  it('sin 2FA en la cuenta, avisa antes de llamar a Google', async () => {
    obtenerUsuario.mockResolvedValue({ ...CUENTA, isEnrolledIn2Sv: false })
    const res = await codigosGoogle({ employeeId: 'emp-1' })
    expect(res.error).toContain('verificación en dos pasos')
    expect(generarCodigos).not.toHaveBeenCalled()
  })
})

import { asignarLicenciaGoogle, quitarLicenciaGoogle } from './google-actions'

describe('asignarLicenciaGoogle', () => {
  beforeEach(() => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: 'ana.paz@mpl.hn', empresa_id: 'e1' },
    })
    obtenerUsuario.mockResolvedValue(CUENTA)
    asignarLicencia.mockResolvedValue(undefined)
  })

  it('asigna y lo registra con el SKU', async () => {
    const res = await asignarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(res.success).toBe(true)
    expect(requireAccionGoogle).toHaveBeenCalledWith('asignar_licencia')
    expect(asignarLicencia).toHaveBeenCalledWith(TENANT, '1010020020', 'ana.paz@mpl.hn')
    expect(logActivity).toHaveBeenCalledWith(
      ...DB_Y_EMPRESA, 'jefe@mpl.hn', 'google_license_assign',
      expect.stringContaining('1010020020'), { employeeId: 'emp-1' },
    )
  })

  it('después de asignar invalida la caché de ese tenant', async () => {
    await asignarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(invalidarCacheDeLicencias).toHaveBeenCalledWith(TENANT)
    expect(invalidarCacheDeLicencias.mock.invocationCallOrder[0])
      .toBeGreaterThan(asignarLicencia.mock.invocationCallOrder[0])
  })

  it('también la invalida si Google rechazó: no se sabe si algo cambió', async () => {
    asignarLicencia.mockRejectedValue(new Error('Google respondió 500: x'))

    await asignarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(invalidarCacheDeLicencias).toHaveBeenCalledWith(TENANT)
  })

  it('sin skuId no sale a Google', async () => {
    const res = await asignarLicenciaGoogle({ employeeId: 'emp-1', skuId: '  ' })

    expect(res.error).toContain('licencia')
    expect(asignarLicencia).not.toHaveBeenCalled()
    // Tampoco lee nada: una validación de formulario no debe costar una lectura contra Google.
    expect(obtenerUsuario).not.toHaveBeenCalled()
  })

  it('el candado de super admins también aplica', async () => {
    obtenerUsuario.mockResolvedValue({ ...CUENTA, isAdmin: true })

    const res = await asignarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(res.error).toContain('administrador')
    expect(asignarLicencia).not.toHaveBeenCalled()
  })

  it('el error de Google llega tal cual al resultado', async () => {
    asignarLicencia.mockRejectedValue(new Error('Google rechazó la asignación: no quedan puestos'))

    const res = await asignarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(res.error).toContain('no quedan puestos')
    expect(logActivity).not.toHaveBeenCalled()
  })

  // Aislamiento entre empresas: no hay RLS, el filtro vive solo en TypeScript, así que este test ES
  // la defensa. Sin él, pasarle a `cuentaExistente` otro ámbito no rompería nada.
  it('la consulta del empleado lleva el filtro de empresa del ámbito', async () => {
    await asignarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })
    expect(filtroEq).toHaveBeenCalledWith('empresa_id', 'e1')
  })

  it('en consolidado filtra por TODAS las empresas del ámbito, nunca sin filtro', async () => {
    requireAccionGoogle.mockResolvedValue({
      email: 'jefe@mpl.hn', perms: { role: 'admin' },
      ambito: { tipo: 'varias', empresaIds: ['e1', 'e2'] },
    })

    await asignarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(filtroIn).toHaveBeenCalledWith('empresa_id', ['e1', 'e2'])
  })

  it('un empleado de otra empresa no se encuentra, y no se toca a Google', async () => {
    empleado.mockResolvedValue({ data: null })

    const res = await asignarLicenciaGoogle({ employeeId: 'emp-de-otra-empresa', skuId: '1010020020' })

    expect(res.error).toBe('Ese empleado no existe')
    expect(obtenerUsuario).not.toHaveBeenCalled()
    expect(asignarLicencia).not.toHaveBeenCalled()
    expect(logActivity).not.toHaveBeenCalled()
  })

  it('sin permiso, corta antes de tocar nada', async () => {
    requireAccionGoogle.mockRejectedValue(new Error('No tienes permiso para esta acción sobre Google Workspace'))

    const res = await asignarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(res.error).toContain('permiso')
    expect(empleado).not.toHaveBeenCalled()
    expect(asignarLicencia).not.toHaveBeenCalled()
  })
})

describe('quitarLicenciaGoogle', () => {
  beforeEach(() => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: 'ana.paz@mpl.hn', empresa_id: 'e1' },
    })
    obtenerUsuario.mockResolvedValue(CUENTA)
    quitarLicencia.mockResolvedValue(true)
  })

  it('quita y lo registra', async () => {
    const res = await quitarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(res.success).toBe(true)
    expect(requireAccionGoogle).toHaveBeenCalledWith('quitar_licencia')
    expect(quitarLicencia).toHaveBeenCalledWith(TENANT, '1010020020', 'ana.paz@mpl.hn')
    expect(logActivity).toHaveBeenCalledWith(
      ...DB_Y_EMPRESA, 'jefe@mpl.hn', 'google_license_revoke',
      expect.stringContaining('1010020020'), { employeeId: 'emp-1' },
    )
  })

  // El invariante de la bitácora: `quitarLicencia` perdona el 404 (devuelve false). Sigue siendo éxito,
  // pero NO puede quedar escrito que se quitó algo que no existía. La Server Action es un endpoint
  // POST: dos pestañas o dos operadores pasan por encima del botón que ya no se ofrece.
  it('si no había nada que quitar (404 perdonado) devuelve success pero NO registra', async () => {
    quitarLicencia.mockResolvedValue(false)

    const res = await quitarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(res.success).toBe(true)
    expect(quitarLicencia).toHaveBeenCalledTimes(1)
    expect(logActivity).not.toHaveBeenCalled()
    // La caché sí se invalida: la ficha tiene que enterarse de que ya no hay licencia.
    expect(invalidarCacheDeLicencias).toHaveBeenCalledWith(TENANT)
  })

  it('después de quitar invalida la caché de ese tenant', async () => {
    await quitarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(invalidarCacheDeLicencias).toHaveBeenCalledWith(TENANT)
    expect(invalidarCacheDeLicencias.mock.invocationCallOrder[0])
      .toBeGreaterThan(quitarLicencia.mock.invocationCallOrder[0])
  })

  it('también la invalida si Google rechazó: no se sabe si algo cambió', async () => {
    quitarLicencia.mockRejectedValue(new Error('Google respondió 500: x'))

    await quitarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(invalidarCacheDeLicencias).toHaveBeenCalledWith(TENANT)
  })

  it('sin skuId no sale a Google', async () => {
    const res = await quitarLicenciaGoogle({ employeeId: 'emp-1', skuId: '' })

    expect(res.error).toContain('licencia')
    expect(quitarLicencia).not.toHaveBeenCalled()
    expect(obtenerUsuario).not.toHaveBeenCalled()
  })

  it('el candado de super admins también aplica', async () => {
    obtenerUsuario.mockResolvedValue({ ...CUENTA, isDelegatedAdmin: true })

    const res = await quitarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(res.error).toContain('administrador')
    expect(quitarLicencia).not.toHaveBeenCalled()
  })

  it('el error de Google llega tal cual y no deja registro', async () => {
    quitarLicencia.mockRejectedValue(new Error('Google respondió 500: Boom'))

    const res = await quitarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(res.error).toContain('Boom')
    expect(logActivity).not.toHaveBeenCalled()
  })

  // Aislamiento entre empresas: no hay RLS, el filtro vive solo en TypeScript, así que este test ES
  // la defensa. Sin él, pasarle a `cuentaExistente` otro ámbito no rompería nada.
  it('la consulta del empleado lleva el filtro de empresa del ámbito', async () => {
    await quitarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })
    expect(filtroEq).toHaveBeenCalledWith('empresa_id', 'e1')
  })

  it('en consolidado filtra por TODAS las empresas del ámbito, nunca sin filtro', async () => {
    requireAccionGoogle.mockResolvedValue({
      email: 'jefe@mpl.hn', perms: { role: 'admin' },
      ambito: { tipo: 'varias', empresaIds: ['e1', 'e2'] },
    })

    await quitarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(filtroIn).toHaveBeenCalledWith('empresa_id', ['e1', 'e2'])
  })

  it('un empleado de otra empresa no se encuentra, y no se toca a Google', async () => {
    empleado.mockResolvedValue({ data: null })

    const res = await quitarLicenciaGoogle({ employeeId: 'emp-de-otra-empresa', skuId: '1010020020' })

    expect(res.error).toBe('Ese empleado no existe')
    expect(obtenerUsuario).not.toHaveBeenCalled()
    expect(quitarLicencia).not.toHaveBeenCalled()
    expect(logActivity).not.toHaveBeenCalled()
  })

  it('sin permiso, corta antes de tocar nada', async () => {
    requireAccionGoogle.mockRejectedValue(new Error('No tienes permiso para esta acción sobre Google Workspace'))

    const res = await quitarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(res.error).toContain('permiso')
    expect(empleado).not.toHaveBeenCalled()
    expect(quitarLicencia).not.toHaveBeenCalled()
  })
})
