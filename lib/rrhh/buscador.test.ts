import { describe, it, expect } from 'vitest'
import { menuDeAlcance } from './menu'
import { normalizarConsulta, coincide, pantallasQueCoinciden, topar, mezclarPorFecha, pareceNumeroDeTramite } from './buscador'

describe('buscador (regla pura)', () => {
  it('menos de 2 caracteres no busca', () => {
    expect(normalizarConsulta(' a ')).toBeNull()
    expect(normalizarConsulta('ab')).toBe('ab')
  })
  it('recorta a 60', () => expect(normalizarConsulta('x'.repeat(80))!.length).toBe(60))
  it('sin acentos ni mayúsculas: "jose" encuentra a "José Núñez"', () => {
    expect(coincide('José Núñez', 'jose nu')).toBe(true)
  })
  it('los comodines son texto literal (Review Focus 1)', () => {
    expect(coincide('Ana Pérez', '%')).toBe(false)
    expect(coincide('Ana Pérez', '_a')).toBe(false)
    expect(coincide('100% remoto', '0%')).toBe(true)
    expect(coincide('Ana (MPL)', '(mpl')).toBe(true)
    expect(coincide('Ana, Pérez', 'a,')).toBe(true)
  })
  it('pantallas: solo las del menú de quien busca', () => {
    const r = pantallasQueCoinciden(menuDeAlcance('propio'), 'catal')
    expect(r).toEqual([])
    expect(pantallasQueCoinciden(menuDeAlcance('todos'), 'catal')[0]).toMatchObject({ href: '/portales/rrhh/catalogos', grupo: 'pantallas' })
  })
  it('la pantalla de vacaciones se encuentra por "permisos" y por "vacaciones"', () => {
    for (const q of ['permisos', 'vacaciones']) {
      const r = pantallasQueCoinciden(menuDeAlcance('propio'), q)
      expect(r.map(x => x.href)).toContain('/portales/rrhh/mis-vacaciones')
    }
  })

  it('la pantalla Casos no sale en el buscador aunque se busque "casos" o "confidencial"', () => {
    for (const q of ['casos', 'confidencial']) expect(pantallasQueCoinciden(menuDeAlcance('todos'), q).map(r => r.clave)).not.toContain('casos')
  })
  it('topa en 8', () => expect(topar(Array.from({ length: 12 }, (_, i) => i))).toHaveLength(8))
})

describe('mezclarPorFecha', () => {
  type Item = { clave: string; fecha: string }
  const item = (clave: string, fecha: string): Item => ({ clave, fecha })
  const fecha = (t: Item) => t.fecha
  const clave = (t: Item) => t.clave

  it('ordena la unión por fecha descendente', () => {
    const r = mezclarPorFecha([[item('s1', '2026-01-01'), item('s2', '2026-03-01')], [item('t1', '2026-02-01')]], fecha, clave)
    expect(r.map(clave)).toEqual(['s2', 't1', 's1'])
  })
  it('el empate se resuelve por clave, siempre igual', () => {
    const r = mezclarPorFecha([[item('b', '2026-01-01'), item('a', '2026-01-01')]], fecha, clave)
    expect(r.map(clave)).toEqual(['a', 'b'])
  })
  it('12 solicitudes viejas y 1 trámite nuevo: el trámite sale primero', () => {
    const viejas = Array.from({ length: 12 }, (_, i) => item(`s${String(i).padStart(2, '0')}`, '2025-01-01'))
    const r = mezclarPorFecha([viejas, [item('t1', '2026-10-01')]], fecha, clave)
    expect(r).toHaveLength(8)
    expect(r[0]!.clave).toBe('t1')
  })
  it('ninguna clase presente se queda en cero: reserva 2 lugares por clase', () => {
    const nuevas = Array.from({ length: 12 }, (_, i) => item(`s${String(i).padStart(2, '0')}`, '2026-10-01'))
    const r = mezclarPorFecha([nuevas, [item('i1', '2024-01-01')], [item('t1', '2025-01-01'), item('t2', '2025-01-02'), item('t3', '2025-01-03')]], fecha, clave)
    expect(r).toHaveLength(8)
    expect(r.map(clave)).toEqual(['s00', 's01', 's02', 's03', 's04', 't3', 't2', 'i1'])
  })
  it('sin nada no devuelve nada', () => expect(mezclarPorFecha([[], []], fecha, clave)).toEqual([]))
})

describe('pareceNumeroDeTramite', () => {
  it('reconoce AAAA-NNNN y más dígitos', () => {
    expect(pareceNumeroDeTramite('2026-0007')).toBe(true)
    expect(pareceNumeroDeTramite('2026-12345')).toBe(true)
  })
  it('no confunde otra cosa con un número', () => {
    expect(pareceNumeroDeTramite('2026-07')).toBe(false)
    expect(pareceNumeroDeTramite('x2026-0007')).toBe(false)
    expect(pareceNumeroDeTramite('ana')).toBe(false)
  })
})
