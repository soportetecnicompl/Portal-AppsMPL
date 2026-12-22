import { describe, it, expect, vi, beforeEach } from 'vitest'

let valor: string | undefined
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (n: string) => (n === 'mpl_sidebar' && valor !== undefined ? { value: valor } : undefined) }),
}))

const { sidebarColapsado } = await import('./sidebar-cookie')

describe('sidebarColapsado', () => {
  beforeEach(() => { valor = undefined })

  it('sin cookie manda el valor por defecto del portal', async () => {
    expect(await sidebarColapsado()).toBe(false)
    expect(await sidebarColapsado(false)).toBe(false)
    expect(await sidebarColapsado(true)).toBe(true)
  })

  it("'1' es contraído y '0' expandido, sin importar el valor por defecto: la persona ya eligió", async () => {
    valor = '1'
    expect(await sidebarColapsado(false)).toBe(true)
    valor = '0'
    expect(await sidebarColapsado(true)).toBe(false)
  })

  it('cualquier otro valor cuenta como expandido, también contra un valor por defecto contraído', async () => {
    valor = 'basura'
    expect(await sidebarColapsado(true)).toBe(false)
  })
})
