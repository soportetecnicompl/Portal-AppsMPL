import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import Google from 'next-auth/providers/google'
import { construirProveedores } from './proveedores'
import type { EntornoAccesoPruebas } from './acceso-pruebas'

const ACTIVO: EntornoAccesoPruebas = {
  ACCESO_PRUEBAS: '1',
  NODE_ENV: 'development',
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:55321',
}

const RAIZ = path.resolve(__dirname, '..', '..')
const leer = (rel: string) => readFileSync(path.join(RAIZ, rel), 'utf8')

/** El id de un provider ya construido o de la función de fábrica (Google se pasa sin llamar). */
function idDe(p: unknown): string {
  const objeto = typeof p === 'function' ? (p as () => { id: string })() : (p as { id: string })
  return objeto.id
}

describe('construirProveedores', () => {
  it('sin las variables, el arreglo es EXACTAMENTE [Google]', () => {
    const proveedores = construirProveedores({})
    expect(proveedores).toEqual([Google])
    expect(proveedores[0]).toBe(Google)
  })

  it.each<[string, EntornoAccesoPruebas]>([
    ['sin ACCESO_PRUEBAS', { ...ACTIVO, ACCESO_PRUEBAS: undefined }],
    ['en producción', { ...ACTIVO, NODE_ENV: 'production' }],
    ['en Vercel', { ...ACTIVO, VERCEL: '1' }],
    ['con VERCEL_ENV', { ...ACTIVO, VERCEL_ENV: 'preview' }],
    ['con Supabase remota', { ...ACTIVO, NEXT_PUBLIC_SUPABASE_URL: 'https://ficticio.supabase.co' }],
    ['con host que imita localhost', { ...ACTIVO, NEXT_PUBLIC_SUPABASE_URL: 'http://localhost.evil.com' }],
  ])('%s: sólo Google', (_caso, env) => {
    expect(construirProveedores(env)).toEqual([Google])
  })

  it('con el guard encendido agrega el de credenciales, después de Google', () => {
    const proveedores = construirProveedores(ACTIVO)
    expect(proveedores).toHaveLength(2)
    expect(proveedores[0]).toBe(Google)
    expect(idDe(proveedores[1])).toBe('credentials')
  })
})

describe('estructura de auth.ts', () => {
  const fuente = leer('auth.ts')

  it('los proveedores salen de construirProveedores con el entorno del proceso', () => {
    expect(fuente).toMatch(/providers:\s*construirProveedores\(entornoDelProceso\(\)\)/)
  })

  it('no construye proveedores por su cuenta: ni Credentials ni otro arreglo', () => {
    expect(fuente).not.toMatch(/next-auth\/providers\/credentials/)
    expect(fuente).not.toMatch(/Credentials\s*\(/)
    expect(fuente).not.toMatch(/providers:\s*\[/)
  })

  it('el signIn pasa primero por rechazarPorProveedor con el proveedor de la cuenta', () => {
    expect(fuente).toMatch(/rechazarPorProveedor\(\s*account\?\.provider/)
  })
})

describe('estructura de lib/auth/proveedores.ts', () => {
  const fuente = leer('lib/auth/proveedores.ts')

  it('el único Credentials( está DESPUÉS de la salida temprana del guard', () => {
    const guard = fuente.indexOf('if (!accesoPruebasActivo(env)) return [Google]')
    const usos = [...fuente.matchAll(/Credentials\s*\(/g)].map(m => m.index ?? -1)
    expect(guard).toBeGreaterThan(-1)
    expect(usos).toHaveLength(1)
    expect(usos[0]).toBeGreaterThan(guard)
  })
})

describe('estructura de next.config.*', () => {
  const archivos = ['next.config.ts', 'next.config.js', 'next.config.mjs', 'next.config.cjs'].filter(a => {
    try {
      leer(a)
      return true
    } catch {
      return false
    }
  })

  it('existe exactamente uno', () => {
    expect(archivos).toEqual(['next.config.ts'])
  })

  /**
   * `experimental.allowDevelopmentBuild` deja que `next build` corra con NODE_ENV=development. Con eso
   * la condición "NODE_ENV no es production" del guard dejaría de valer en un build, y el acceso de
   * pruebas podría quedar encendido en un despliegue. No se usa; si alguien lo agrega, esto falla.
   */
  it('ninguno menciona allowDevelopmentBuild', () => {
    for (const a of archivos) expect(leer(a), a).not.toMatch(/allowDevelopmentBuild/)
  })

  /** Sin esto `next dev` escribe AGENTS.md y CLAUDE.md en la raíz cada vez (Next 16.3). */
  it('apaga agentRules', () => {
    expect(leer('next.config.ts')).toMatch(/agentRules:\s*false/)
  })
})
