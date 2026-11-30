import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { esUrlLocal as esUrlLocalScript, PUERTO_APP } from './comun.mjs'
import { configDePruebas, planDeMigraciones } from './db.mjs'
import { SIEMPRE_VACIAS, entornoDePruebas, leerEnvPropio, motivoParaNoArrancar, nombresDeEnv } from './dev.mjs'
import { esUrlLocal as esUrlLocalLib, accesoPruebasActivo, USUARIOS_PRUEBA } from '@/lib/auth/acceso-pruebas'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'
import { TABLAS_CON_EMPRESA } from '@/lib/empresas/tablas'

const RAIZ = path.resolve(__dirname, '..', '..')

describe('esUrlLocal de los scripts = el de lib/auth/acceso-pruebas', () => {
  it.each([
    'http://localhost:55321', 'http://127.0.0.1:55321', 'http://[::1]:55321', 'https://localhost',
    'https://mssdtyludtbjdijexunr.supabase.co', 'http://localhost.evil.com', 'http://127.0.0.1.evil.com',
    'http://localhost@evil.com', 'http://u:p@127.0.0.1', 'file://localhost/x', 'ws://localhost', '', 'basura',
  ])('%s', url => {
    expect(esUrlLocalScript(url)).toBe(esUrlLocalLib(url))
  })
})

describe('planDeMigraciones', () => {
  it('ninguna versión repetida, el orden lexicográfico se conserva y los verificar-* quedan fuera', () => {
    // Ver lib/copias-de-conflicto.ts: una copia de OneDrive entraría al plan como una
    // migración más y se aplicaría dos veces contra la base de pruebas.
    const archivos = readdirSync(path.join(RAIZ, 'supabase', 'migrations')).filter(a => !esCopiaDeConflicto(a))
    const plan = planDeMigraciones(archivos)
    const versiones = plan.map(p => p.destino.split('_')[0])
    expect(new Set(versiones).size).toBe(versiones.length)
    expect(plan.map(p => p.origen)).toEqual([...plan.map(p => p.origen)].sort())
    expect(plan.some(p => /verificar|contar/.test(p.origen))).toBe(false)
    expect(plan[0]).toEqual({ origen: '20240101000000_init.sql', destino: '0001_20240101000000_init.sql' })
  })

  it('el repo de verdad tiene versiones repetidas (la razón de existir de este plan)', () => {
    // El filtro es imprescindible JUSTO acá, aunque parezca que no cambia nada: esta prueba
    // afirma que el repo tiene versiones repetidas, y una copia `0001_init-NEFI-PC.sql`
    // repite la versión de su original. Sin filtrar, la prueba podría pasar por la copia y
    // no por las cuatro versiones que de verdad están duplicadas, que es lo que justifica
    // que `planDeMigraciones` exista.
    const versiones = readdirSync(path.join(RAIZ, 'supabase', 'migrations'))
      .filter(a => !esCopiaDeConflicto(a))
      .map(a => /^(\d+)_/.exec(a)?.[1])
      .filter(Boolean)
    expect(new Set(versiones).size).toBeLessThan(versiones.length)
  })
})

describe('configDePruebas', () => {
  const original = readFileSync(path.join(RAIZ, 'supabase', 'config.toml'), 'utf8')
  const config = configDePruebas(original)

  it('otro project_id, puertos 553xx y sin seed automático', () => {
    expect(config).toMatch(/^project_id = "portal-pruebas-local"$/m)
    expect(config).not.toMatch(/\b543\d\d\b/)
    expect(config).toMatch(/^port = 55321$/m)
    expect(config).toMatch(/\[db\.seed\]\nenabled = false/)
    expect(config).toContain(`site_url = "http://localhost:${PUERTO_APP}"`)
  })

  it('no toca supabase/config.toml del repo', () => {
    expect(readFileSync(path.join(RAIZ, 'supabase', 'config.toml'), 'utf8')).toBe(original)
  })
})

describe('entorno de pruebas:dev', () => {
  const propio = leerEnvPropio(
    '# comentario\nNEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:55321\nSUPABASE_SERVICE_ROLE_KEY=local\nACCESO_PRUEBAS=1\n',
  )

  it('nombresDeEnv saca solo nombres, con o sin export, ignorando comentarios', () => {
    const nombres = nombresDeEnv('# X=1\nRESEND_API_KEY="re_secreto"\r\nexport OTRA = 2\n  \nsin_igual\n')
    expect([...nombres].sort()).toEqual(['OTRA', 'RESEND_API_KEY'])
  })

  it('vacía lo de los .env ajenos y lo de efecto externo, y pone lo propio encima', () => {
    const env = entornoDePruebas(
      { PATH: '/bin', RESEND_API_KEY: 'del-shell', VERCEL: '1', VERCEL_ENV: 'production', NODE_ENV: 'production' },
      new Set(['SECRETO_DE_PRODUCCION', 'SUPABASE_URL']),
      propio,
    )
    expect(env.PATH).toBe('/bin')
    expect(env.SECRETO_DE_PRODUCCION).toBe('')
    for (const n of SIEMPRE_VACIAS) expect(env[n], n).toBe('')
    expect(env.SUPABASE_URL).toBe('http://127.0.0.1:55321')
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe('http://127.0.0.1:55321')
    expect('VERCEL' in env).toBe(false)
    expect('VERCEL_ENV' in env).toBe(false)
    expect('NODE_ENV' in env).toBe(false)
  })

  it('con ese entorno el guard se enciende (next dev pone NODE_ENV=development)', () => {
    const env = entornoDePruebas({}, new Set(), propio)
    expect(accesoPruebasActivo({ ...env, NODE_ENV: 'development' })).toBe(true)
  })
})

describe('package.json', () => {
  it('los scripts de pruebas existen y no llaman a nada remoto', () => {
    const { scripts } = JSON.parse(readFileSync(path.join(RAIZ, 'package.json'), 'utf8'))
    expect(scripts['pruebas:db']).toBe('node scripts/pruebas/db.mjs')
    expect(scripts['pruebas:dev']).toBe('node scripts/pruebas/dev.mjs')
    for (const v of Object.values<string>(scripts)) expect(v).not.toMatch(/--linked|supabase link|db push/)
  })
})

describe('.gitignore', () => {
  it('ignora .env.pruebas.local y la carpeta generada', () => {
    const gi = readFileSync(path.join(RAIZ, '.gitignore'), 'utf8')
    expect(gi).toMatch(/^\.env\*$/m)
    expect(gi).toMatch(/^\/\.pruebas\/$/m)
  })
})

describe('cable trampa de supabase/seed-pruebas.sql', () => {
  const seed = readFileSync(path.join(RAIZ, 'supabase', 'seed-pruebas.sql'), 'utf8')
  const cable = seed.slice(0, seed.indexOf('-- 1. Las tres empresas'))

  it('va antes de cualquier escritura', () => {
    expect(cable).not.toMatch(/\b(insert|update|delete)\s/i)
  })

  it('en employees, un correo NULL cuenta como real', () => {
    expect(cable).toMatch(/from employees where email is null or email not like '%@prueba\.local'/)
  })

  it('en portal_users también, con la única excepción de la fila que crean las migraciones', () => {
    expect(cable).toMatch(/from portal_users\s+where email is null\s+or \(email not like '%@prueba\.local' and lower\(btrim\(email\)\) <> 'soportetecnico@mpl\.hn'\)/)
  })
})

describe('el seed escribe `empresa_id` en toda tabla de tenant', () => {
  /**
   * Esto ya pasó dos veces. En `dd41439` el seed no escribía `empresa_id` en
   * `rrhh_periodos_vacaciones` ni en `rrhh_solicitudes`, y `pruebas:db` murió en el seed el día que
   * `20261101000001` quitó el default de ausencias. En `rrhh_contratos` se repitió, y esa vez pasó
   * desapercibida nueve días porque el quitar-default del expediente **aborta por su freno** al
   * reconstruir la base de pruebas: el default sobrevive sólo ahí, así que el insert funciona en
   * local y las ocho filas caen todas en la empresa principal — incluidas las de las personas de
   * AISA y ACC, que el propio seed crea «para ver el ámbito por empresa».
   *
   * O sea que el daño no espera al día en que el seed muera: el fixture con el que alguien
   * comprueba a mano que el expediente corta por empresa trae dos contratos mal atribuidos de
   * fábrica, que es exactamente la corrupción que el chequeo 4 de
   * `verificar-20261121-rrhh-expediente.sql` existe para detectar. Quien pruebe el ámbito ahí ve a
   * la persona de AISA sin contrato y un contrato de AISA colgando de MPL, y va a buscar el bug en
   * el código.
   *
   * La lista no se escribe a mano acá: sale de `TABLAS_CON_EMPRESA`, así que una tabla que entre al
   * ámbito mañana queda vigilada en el seed desde ese mismo commit.
   */
  const seed = readFileSync(path.join(RAIZ, 'supabase', 'seed-pruebas.sql'), 'utf8')
  const deTenant = new Set<string>(TABLAS_CON_EMPRESA as readonly string[])

  const inserts = [...seed.matchAll(/insert\s+into\s+([a-z0-9_]+)\s*\(([^)]*)\)/gi)]
    .map(m => ({ tabla: m[1], columnas: m[2].split(',').map(c => c.trim()) }))
    .filter(i => deTenant.has(i.tabla))

  it('hay inserts de tenant que vigilar', () => {
    // Sin esto, lo de abajo pasaría por vacío el día que el regex deje de encajar.
    expect(inserts.length).toBeGreaterThan(5)
  })

  it('ninguno se apoya en el DEFAULT temporal', () => {
    const sinEmpresa = inserts.filter(i => !i.columnas.includes('empresa_id')).map(i => i.tabla)
    expect(
      sinEmpresa,
      `estos inserts del seed no escriben \`empresa_id\`:\n${sinEmpresa.join('\n')}\n\n` +
        `Mientras el DEFAULT temporal exista, la fila cae en la empresa principal sin avisar; en ` +
        `cuanto se quite, \`pruebas:db\` muere en el seed con un 23502 y se lleva la base entera ` +
        `(psql corre con ON_ERROR_STOP=1 y el seed va dentro de un \`begin\`).`,
    ).toEqual([])
  })
})

describe('seed y lista cerrada coinciden', () => {
  it('cada usuario de USUARIOS_PRUEBA está en el seed con su mismo UUID fijo', () => {
    const seed = readFileSync(path.join(RAIZ, 'supabase', 'seed-pruebas.sql'), 'utf8')
    const enSeed = new Map(
      [...seed.matchAll(/\('(90000000-[0-9a-f-]+)',\s*'([a-z0-9.]+@prueba\.local)'/g)].map(m => [m[2], m[1]]),
    )
    expect(enSeed.size).toBe(USUARIOS_PRUEBA.length)
    for (const u of USUARIOS_PRUEBA) expect(enSeed.get(u.email), u.email).toBe(u.id)
  })
})

describe('motivoParaNoArrancar (pruebas:dev)', () => {
  it('sin VERCEL en ningún lado: arranca', () => {
    expect(motivoParaNoArrancar({ PATH: '/bin' }, new Set(['RESEND_API_KEY']))).toBeNull()
  })

  it.each([
    [{ VERCEL: '1' }],
    [{ VERCEL_ENV: 'development' }],
    [{ VERCEL: '' }],
    [{ VERCEL_ENV: '' }],
  ])('VERCEL/VERCEL_ENV definida en el shell (%j): no arranca y lo dice', shell => {
    const motivo = motivoParaNoArrancar(shell, new Set())
    expect(motivo).toMatch(/shell/)
    expect(motivo).toMatch(/VERCEL/)
  })

  it.each(['VERCEL', 'VERCEL_ENV'])('%s en un .env* del directorio: no arranca y lo dice', nombre => {
    const motivo = motivoParaNoArrancar({}, new Set([nombre]))
    expect(motivo).toMatch(/\.env/)
    expect(motivo).toMatch(/vercel env pull/)
  })
})

describe('aviso de red al terminar pruebas:db', () => {
  it('dice qué puertos quedan abiertos, con qué clave, para qué es y cómo apagarlo', async () => {
    const { avisoDeRed } = await import('./db.mjs')
    const aviso: string = avisoDeRed()
    expect(aviso).toMatch(/55321/)
    expect(aviso).toMatch(/55322/)
    expect(aviso).toMatch(/55323/)
    expect(aviso).toMatch(/red local/i)
    expect(aviso).toMatch(/postgres\/postgres/)
    expect(aviso).toMatch(/datos falsos/i)
    expect(aviso).toMatch(/npm run pruebas:db:parar/)
    expect(aviso).toMatch(/npm run pruebas:db:cerrar-red/)
    // GRANDE: un recuadro, no una línea más del log.
    expect(aviso.split('\n').length).toBeGreaterThanOrEqual(8)
  })

  it('db.mjs lo imprime al final de main, después de escribir el .env', () => {
    const fuente = readFileSync(path.join(RAIZ, 'scripts', 'pruebas', 'db.mjs'), 'utf8')
    const main = fuente.slice(fuente.indexOf('function main()'))
    expect(main.indexOf('avisoDeRed()')).toBeGreaterThan(main.indexOf('escribirEnv('))
  })
})

describe('pruebas:db:cerrar-red / abrir-red', () => {
  const { scripts } = JSON.parse(readFileSync(path.join(RAIZ, 'package.json'), 'utf8'))
  const cerrar = readFileSync(path.join(RAIZ, 'scripts', 'pruebas', 'firewall-cerrar.ps1'), 'utf8')
  const abrir = readFileSync(path.join(RAIZ, 'scripts', 'pruebas', 'firewall-abrir.ps1'), 'utf8')

  it('existen y llaman a los .ps1 con PowerShell', () => {
    expect(scripts['pruebas:db:cerrar-red']).toMatch(/powershell .*-File scripts\/pruebas\/firewall-cerrar\.ps1/)
    expect(scripts['pruebas:db:abrir-red']).toMatch(/powershell .*-File scripts\/pruebas\/firewall-abrir\.ps1/)
  })

  it('los dos exigen administrador y lo dicen', () => {
    for (const ps of [cerrar, abrir]) {
      expect(ps).toMatch(/WindowsBuiltInRole\]::Administrator/)
      expect(ps).toMatch(/administrador/i)
    }
  })

  it('cerrar bloquea la ENTRADA TCP a 55320-55329 y nada más', () => {
    expect(cerrar).toMatch(/New-NetFirewallRule/)
    expect(cerrar).toMatch(/-Direction Inbound/)
    expect(cerrar).toMatch(/-Action Block/)
    expect(cerrar).toMatch(/-Protocol TCP/)
    expect(cerrar).toMatch(/-LocalPort 55320-55329/)
    expect(cerrar).not.toMatch(/Set-NetFirewallProfile|Disable-NetFirewall|-Direction Outbound/)
  })

  it('abrir quita solo la regla que puso cerrar (por su nombre)', () => {
    const nombre = /\$NOMBRE\s*=\s*'([^']+)'/.exec(cerrar)?.[1]
    expect(nombre).toBeTruthy()
    expect(abrir).toContain(`$NOMBRE = '${nombre}'`)
    expect(abrir).toMatch(/Remove-NetFirewallRule -DisplayName \$NOMBRE/)
  })
})
