import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// `/firmar/<token>` es PÚBLICA: la puerta de autenticación de proxy.ts no puede tocarla.
const fuente = readFileSync(join(process.cwd(), 'proxy.ts'), 'utf8')

describe('proxy.ts y la ruta pública /firmar', () => {
  it('el matcher alcanza a /firmar/... (solo para poner la CSP) y no la excluye por error', () => {
    const m = /matcher:\s*\["([^"]+)"\]/.exec(fuente)
    expect(m).not.toBeNull()
    const re = new RegExp('^' + m![1] + '$')
    expect(re.test('/firmar/abc123')).toBe(true)
  })

  it('la única redirección por falta de sesión es la de /portales', () => {
    const bloques = [...fuente.matchAll(/!isAuthenticated\s*&&\s*([^)]*\))/g)].map(x => x[1])
    expect(bloques).toHaveLength(1)
    expect(bloques[0]).toContain('/portales')
    expect(fuente).not.toMatch(/startsWith\(["']\/firmar/)
  })
})
