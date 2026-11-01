import { describe, it, expect, vi } from 'vitest'
import {
  DOMINIO_PRUEBAS,
  USUARIOS_PRUEBA,
  accesoPruebasActivo,
  autorizarUsuarioDePrueba,
  entornoDelProceso,
  esCorreoDePrueba,
  esUrlLocal,
  rechazarPorProveedor,
  type EntornoAccesoPruebas,
} from './acceso-pruebas'
import { decidirIngreso, dominiosPermitidos } from './acceso'

/** El único entorno en que el acceso de pruebas se enciende. Cada test le quita una pieza. */
const ACTIVO: EntornoAccesoPruebas = {
  ACCESO_PRUEBAS: '1',
  NODE_ENV: 'development',
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:55321',
}

describe('esUrlLocal', () => {
  it.each([
    'http://localhost:54321',
    'http://127.0.0.1:55321',
    'http://[::1]:55321',
    'https://localhost',
    'http://LOCALHOST:55321/rest/v1',
  ])('acepta %s', url => {
    expect(esUrlLocal(url)).toBe(true)
  })

  it.each([
    // Producción y cualquier otro host remoto.
    'https://mssdtyludtbjdijexunr.supabase.co',
    'https://ejemplo.supabase.co',
    // Subdominios que EMPIEZAN como un host local: comparar con startsWith los dejaría pasar.
    'http://localhost.evil.com',
    'http://127.0.0.1.evil.com',
    'http://localhost.evil.com:55321',
    // userinfo: el host real es evil.com, "localhost" es el usuario.
    'http://localhost@evil.com',
    'http://localhost:55321@evil.com',
    // userinfo hacia un host local también se rechaza: no hay motivo legítimo para usarlo.
    'http://usuario:clave@127.0.0.1:55321',
    // Esquemas que no son HTTP.
    'file://localhost/etc/passwd',
    'ftp://localhost',
    'javascript:alert(1)',
    'ws://localhost:55321',
    // Otras direcciones de la red o del equipo que NO son loopback exacto.
    'http://0.0.0.0:55321',
    'http://192.168.1.10:55321',
    'http://host.docker.internal:55321',
    'http://localhost.:55321',
    // Basura y vacíos.
    'localhost:55321',
    '127.0.0.1',
    '',
    '   ',
    'no es una url',
  ])('rechaza %s', url => {
    expect(esUrlLocal(url)).toBe(false)
  })

  it('rechaza lo que no es texto', () => {
    expect(esUrlLocal(undefined)).toBe(false)
    expect(esUrlLocal(null as unknown as string)).toBe(false)
  })
})

describe('accesoPruebasActivo: tabla de verdad', () => {
  it('con TODAS las condiciones se enciende', () => {
    expect(accesoPruebasActivo(ACTIVO)).toBe(true)
  })

  it('también con NODE_ENV test (vitest) o sin NODE_ENV', () => {
    expect(accesoPruebasActivo({ ...ACTIVO, NODE_ENV: 'test' })).toBe(true)
    expect(accesoPruebasActivo({ ...ACTIVO, NODE_ENV: undefined })).toBe(true)
  })

  it('sin variables, apagado', () => {
    expect(accesoPruebasActivo({})).toBe(false)
  })

  it.each([undefined, '', '0', 'true', 'si', ' 1', '1 ', 'yes', '01'])(
    'ACCESO_PRUEBAS=%j no enciende: sólo el literal "1"',
    valor => {
      expect(accesoPruebasActivo({ ...ACTIVO, ACCESO_PRUEBAS: valor })).toBe(false)
    },
  )

  it('NODE_ENV=production apaga aunque todo lo demás esté', () => {
    expect(accesoPruebasActivo({ ...ACTIVO, NODE_ENV: 'production' })).toBe(false)
  })

  it.each([
    ['VERCEL', '1'],
    ['VERCEL', ''],
    ['VERCEL_ENV', 'production'],
    ['VERCEL_ENV', 'preview'],
    ['VERCEL_ENV', 'development'],
    ['VERCEL_ENV', ''],
  ])('%s=%j apaga: con que esté DEFINIDA alcanza', (clave, valor) => {
    expect(accesoPruebasActivo({ ...ACTIVO, [clave]: valor })).toBe(false)
  })

  it('sin URL de Supabase, apagado', () => {
    expect(accesoPruebasActivo({ ...ACTIVO, NEXT_PUBLIC_SUPABASE_URL: undefined })).toBe(false)
  })

  it.each([
    'https://mssdtyludtbjdijexunr.supabase.co',
    'https://proyecto-ficticio.supabase.co',
    'http://localhost.evil.com:55321',
    'http://localhost@evil.com',
  ])('URL de Supabase remota (%s) apaga', url => {
    expect(accesoPruebasActivo({ ...ACTIVO, NEXT_PUBLIC_SUPABASE_URL: url })).toBe(false)
  })

  it('si SUPABASE_URL está definida, también tiene que ser local', () => {
    expect(accesoPruebasActivo({ ...ACTIVO, SUPABASE_URL: 'http://localhost:55321' })).toBe(true)
    expect(accesoPruebasActivo({ ...ACTIVO, SUPABASE_URL: 'https://x.supabase.co' })).toBe(false)
    expect(accesoPruebasActivo({ ...ACTIVO, SUPABASE_URL: '' })).toBe(false)
  })

  /**
   * La tabla completa de las cuatro condiciones: 2^4 combinaciones y sólo una enciende. Si algún
   * día alguien cambia un && por un ||, esto lo agarra aunque los casos de arriba sigan verdes.
   */
  it('de las 16 combinaciones de las cuatro condiciones, sólo una enciende', () => {
    const resultados: boolean[] = []
    for (const bandera of [true, false]) {
      for (const noProduccion of [true, false]) {
        for (const sinVercel of [true, false]) {
          for (const urlLocal of [true, false]) {
            const env: EntornoAccesoPruebas = {
              ACCESO_PRUEBAS: bandera ? '1' : undefined,
              NODE_ENV: noProduccion ? 'development' : 'production',
              VERCEL: sinVercel ? undefined : '1',
              NEXT_PUBLIC_SUPABASE_URL: urlLocal ? 'http://127.0.0.1:55321' : 'https://x.supabase.co',
            }
            const esperado = bandera && noProduccion && sinVercel && urlLocal
            expect(accesoPruebasActivo(env), JSON.stringify(env)).toBe(esperado)
            resultados.push(accesoPruebasActivo(env))
          }
        }
      }
    }
    expect(resultados.filter(Boolean)).toHaveLength(1)
  })
})

describe('entornoDelProceso', () => {
  it('lee exactamente las variables que mira el guard', () => {
    vi.stubEnv('ACCESO_PRUEBAS', '1')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://localhost:55321')
    const env = entornoDelProceso()
    expect(env.ACCESO_PRUEBAS).toBe('1')
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe('http://localhost:55321')
    expect(Object.keys(env).sort()).toEqual(
      ['ACCESO_PRUEBAS', 'NEXT_PUBLIC_SUPABASE_URL', 'NODE_ENV', 'SUPABASE_URL', 'VERCEL', 'VERCEL_ENV'].sort(),
    )
    vi.unstubAllEnvs()
  })
})

describe('USUARIOS_PRUEBA y esCorreoDePrueba', () => {
  it('todos los usuarios de prueba son del dominio de pruebas', () => {
    expect(DOMINIO_PRUEBAS).toBe('prueba.local')
    for (const u of USUARIOS_PRUEBA) expect(u.email.endsWith('@prueba.local'), u.email).toBe(true)
  })

  it('cada usuario tiene su UUID fijo, distinto y con la forma del seed', () => {
    const ids = USUARIOS_PRUEBA.map(u => u.id)
    expect(new Set(ids).size).toBe(ids.length)
    ids.forEach((id, i) => expect(id).toBe(`90000000-0000-4000-8000-00000000000${i + 1}`))
  })

  it('la lista es la cerrada que se acordó', () => {
    expect(USUARIOS_PRUEBA.map(u => u.email)).toEqual([
      'admin@prueba.local',
      'analista@prueba.local',
      'jefatura@prueba.local',
      'colab1@prueba.local',
      'colab2@prueba.local',
      'auditor@prueba.local',
      'superadmin@prueba.local',
      'receptor@prueba.local',
    ])
  })

  it('acepta los de la lista, normalizando espacios y mayúsculas', () => {
    expect(esCorreoDePrueba('admin@prueba.local')).toBe(true)
    expect(esCorreoDePrueba('  ADMIN@Prueba.Local ')).toBe(true)
  })

  it.each([
    'otro@prueba.local', // del dominio, pero fuera de la lista cerrada
    'admin@mpl.hn',
    'soportetecnico@mpl.hn',
    'admin@prueba.local.evil.com',
    'admin@evil.com@prueba.local',
    'admin@prueba.localhost',
    '',
    null,
    undefined,
  ])('rechaza %j', correo => {
    expect(esCorreoDePrueba(correo as string)).toBe(false)
  })
})

describe('con el guard apagado, @prueba.local no entra por la regla de siempre', () => {
  it('decidirIngreso de producción lo rechaza: no es dominio propio y no está invitado', () => {
    const dominios = dominiosPermitidos(undefined)
    expect(dominios).not.toContain(DOMINIO_PRUEBAS)
    for (const u of USUARIOS_PRUEBA) {
      expect(decidirIngreso(u.email, dominios, null)).toEqual({
        ok: false,
        motivo: 'dominio_ajeno_sin_invitacion',
      })
    }
  })
})

describe('rechazarPorProveedor', () => {
  it('Google NUNCA deja entrar a un correo @prueba.local, ni con el guard encendido', () => {
    for (const activo of [true, false]) {
      expect(rechazarPorProveedor('google', 'admin@prueba.local', activo)).toBe(true)
      expect(rechazarPorProveedor('google', 'cualquiera@PRUEBA.LOCAL', activo)).toBe(true)
    }
  })

  it('Google con un correo normal sigue el camino de siempre (no se rechaza acá)', () => {
    expect(rechazarPorProveedor('google', 'ana@mpl.hn', false)).toBe(false)
    expect(rechazarPorProveedor('google', 'ana@mpl.hn', true)).toBe(false)
  })

  it('credenciales con el guard apagado: rechazo, sea quien sea', () => {
    expect(rechazarPorProveedor('credentials', 'admin@prueba.local', false)).toBe(true)
  })

  it('credenciales con el guard encendido: sólo la lista cerrada', () => {
    expect(rechazarPorProveedor('credentials', 'admin@prueba.local', true)).toBe(false)
    expect(rechazarPorProveedor('credentials', 'soportetecnico@mpl.hn', true)).toBe(true)
    expect(rechazarPorProveedor('credentials', 'otro@prueba.local', true)).toBe(true)
  })

  it('un proveedor desconocido o ausente con correo de prueba se rechaza', () => {
    expect(rechazarPorProveedor(undefined, 'admin@prueba.local', true)).toBe(true)
    expect(rechazarPorProveedor('github', 'admin@prueba.local', true)).toBe(true)
  })
})

describe('autorizarUsuarioDePrueba', () => {
  const ID_ADMIN = '90000000-0000-4000-8000-000000000001'
  const fila = { id: ID_ADMIN, email: 'admin@prueba.local', full_name: 'Admin', active: true }

  it('con guard, correo de la lista y fila activa: devuelve el usuario', async () => {
    const buscar = vi.fn().mockResolvedValue(fila)
    await expect(autorizarUsuarioDePrueba(' Admin@prueba.local ', ACTIVO, buscar)).resolves.toEqual({
      id: ID_ADMIN,
      email: 'admin@prueba.local',
      name: 'Admin',
    })
    expect(buscar).toHaveBeenCalledWith('admin@prueba.local')
  })

  it('con el guard apagado: null, y NI SIQUIERA consulta la base', async () => {
    const buscar = vi.fn().mockResolvedValue(fila)
    for (const env of [{}, { ...ACTIVO, NODE_ENV: 'production' }, { ...ACTIVO, VERCEL: '1' }]) {
      await expect(autorizarUsuarioDePrueba('admin@prueba.local', env, buscar)).resolves.toBeNull()
    }
    expect(buscar).not.toHaveBeenCalled()
  })

  it('un correo fuera de la lista: null sin consultar', async () => {
    const buscar = vi.fn().mockResolvedValue({ ...fila, email: 'soportetecnico@mpl.hn' })
    for (const correo of ['soportetecnico@mpl.hn', 'otro@prueba.local', '', undefined, 42]) {
      await expect(autorizarUsuarioDePrueba(correo, ACTIVO, buscar)).resolves.toBeNull()
    }
    expect(buscar).not.toHaveBeenCalled()
  })

  it('si no existe en portal_users o está desactivado: null', async () => {
    await expect(autorizarUsuarioDePrueba('admin@prueba.local', ACTIVO, async () => null)).resolves.toBeNull()
    await expect(
      autorizarUsuarioDePrueba('admin@prueba.local', ACTIVO, async () => ({ ...fila, active: false })),
    ).resolves.toBeNull()
  })

  it('si la fila trae OTRO correo (consulta mal armada): null', async () => {
    await expect(
      autorizarUsuarioDePrueba('admin@prueba.local', ACTIVO, async () => ({ ...fila, email: 'ana@mpl.hn' })),
    ).resolves.toBeNull()
  })

  /**
   * El correo solo no alcanza: la fila tiene que ser la que crea el seed, con su UUID fijo. Una fila
   * `admin@prueba.local` creada a mano (o por una invitación) en otra base no entra.
   */
  it('si la fila no tiene el UUID fijo del seed para ese correo: null', async () => {
    for (const id of ['u-1', '90000000-0000-4000-8000-000000000002', '90000000-0000-4000-8000-00000000000A', '']) {
      await expect(
        autorizarUsuarioDePrueba('admin@prueba.local', ACTIVO, async () => ({ ...fila, id })),
      ).resolves.toBeNull()
    }
  })

  it('el UUID se compara normalizado (mayúsculas y espacios)', async () => {
    await expect(
      autorizarUsuarioDePrueba('admin@prueba.local', ACTIVO, async () => ({ ...fila, id: ` ${ID_ADMIN.toUpperCase()} ` })),
    ).resolves.toEqual({ id: ID_ADMIN, email: 'admin@prueba.local', name: 'Admin' })
  })

  it('si la consulta falla: null, no deja pasar', async () => {
    await expect(
      autorizarUsuarioDePrueba('admin@prueba.local', ACTIVO, async () => {
        throw new Error('red caída')
      }),
    ).resolves.toBeNull()
  })
})
