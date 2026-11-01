import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { z } from 'zod'

// El guard real arrastra next-auth; acá solo hace falta la clase del error.
const m = vi.hoisted(() => ({
  ErrorRrhh: class ErrorRrhh extends Error {
    constructor(public readonly motivo: string, mensaje: string) { super(mensaje) }
  },
}))
vi.mock('@/lib/rrhh/guard', () => ({ ErrorRrhh: m.ErrorRrhh }))

const g = await import('./guard-tramites')
const SIN_PERMISO = 'Tu rol no usa Mis trámites'
const motivo = (x: string) => new m.ErrorRrhh(x, 'detalle interno')

describe('falloDelGuard', () => {
  it('traduce cada motivo del guard', () => {
    expect(g.falloDelGuard(motivo('no_autenticado'), SIN_PERMISO)).toEqual({ ok: false, error: 'Tu sesión expiró: vuelve a iniciar sesión' })
    expect(g.falloDelGuard(motivo('sin_acceso'), SIN_PERMISO)).toEqual({ ok: false, error: SIN_PERMISO })
    expect(g.falloDelGuard(motivo('sin_vinculo'), SIN_PERMISO))
      .toEqual({ ok: false, error: 'Tu usuario no está vinculado a un colaborador del padrón' })
    for (const x of ['padron_excedido', 'sin_empresas']) {
      expect(g.falloDelGuard(motivo(x), SIN_PERMISO)).toEqual({ ok: false, error: 'No se pudo comprobar tu acceso, inténtalo de nuevo' })
    }
  })

  it('nunca muestra el mensaje interno del guard', () => {
    for (const x of ['no_autenticado', 'sin_acceso', 'sin_vinculo', 'padron_excedido', 'sin_empresas']) {
      expect(JSON.stringify(g.falloDelGuard(motivo(x), SIN_PERMISO))).not.toContain('detalle interno')
    }
  })

  it('un error que no es del guard se relanza: no se disfraza de permiso', () => {
    const e = new Error('fetch failed')
    expect(() => g.falloDelGuard(e, SIN_PERMISO)).toThrow(e)
    expect(() => g.falloDelGuard('texto', SIN_PERMISO)).toThrow()
  })

  it('cada MotivoRrhh tiene su case (el `never` lo exige al compilar; esto, al leer)', () => {
    const guard = readFileSync('lib/rrhh/guard.ts', 'utf8')
    const tipo = /export type MotivoRrhh\s*=([^\n]+)/.exec(guard)![1]!
    const motivos = [...tipo.matchAll(/'([a-z_]+)'/g)].map(x => x[1]!)
    expect(motivos.length).toBeGreaterThan(0)
    const fuente = readFileSync('lib/rrhh/tramites/guard-tramites.ts', 'utf8')
    for (const x of motivos) expect(fuente).toContain(`case '${x}':`)
    expect(fuente).toContain('const _exhaustivo: never = e.motivo')
  })
})

describe('esUuid', () => {
  it('acepta un uuid y rechaza lo demás', () => {
    expect(g.esUuid('33333333-3333-4333-8333-333333333333')).toBe(true)
    expect(g.esUuid('33333333-3333-4333-8333-33333333333')).toBe(false)
    expect(g.esUuid("33333333-3333-4333-8333-333333333333' or 1=1")).toBe(false)
    expect(g.esUuid(' 33333333-3333-4333-8333-333333333333')).toBe(false)
    expect(g.esUuid(null)).toBe(false)
    expect(g.esUuid(42)).toBe(false)
  })
})

describe('primerError', () => {
  it('el mensaje escrito en el esquema pasa; el de zod por defecto (en inglés), no', () => {
    const escrito = z.object({ a: z.string().min(1, 'Escribe el asunto') }).safeParse({ a: '' })
    expect(g.primerError(escrito.error!)).toBe('Escribe el asunto')
    const porDefecto = z.object({ a: z.string() }).safeParse({ a: 1 })
    expect(g.primerError(porDefecto.error!)).toBe('Los datos no son válidos')
    expect(g.primerError({ issues: [] })).toBe('Los datos no son válidos')
  })
})

describe('el archivo', () => {
  it('es server-only y NO es un archivo use server (todo export sería un endpoint)', () => {
    const fuente = readFileSync('lib/rrhh/tramites/guard-tramites.ts', 'utf8')
    expect(fuente.startsWith("import 'server-only'")).toBe(true)
    expect(fuente).not.toMatch(/^\s*['"]use server['"]/m)
  })
})
