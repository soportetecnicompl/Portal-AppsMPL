import { describe, it, expect } from 'vitest'
import { rangoCorto, solicitudesRecientes } from './solicitudes-recientes'
import type { EstadoSolicitud } from './estados-solicitud'

const s = (id: string, estado: EstadoSolicitud, created_at: string) => ({ id, estado, created_at })

describe('rangoCorto', () => {
  it('un solo día', () => expect(rangoCorto('2026-12-15', '2026-12-15')).toBe('15 dic'))
  it('dentro del mismo mes', () => expect(rangoCorto('2026-12-15', '2026-12-19')).toBe('15–19 dic'))
  it('cruzando de mes', () => expect(rangoCorto('2026-12-30', '2027-01-02')).toBe('30 dic – 2 ene'))
  it('un texto que no es fecha se muestra tal cual en vez de romper', () => {
    expect(rangoCorto('?', '?')).toBe('? – ?')
  })
})

describe('solicitudesRecientes', () => {
  it('las más recientes primero', () => {
    const r = solicitudesRecientes([s('a', 'aprobada', '2026-12-01'), s('b', 'pendiente', '2026-12-09')])
    expect(r.map(x => x.id)).toEqual(['b', 'a'])
  })
  it('deja fuera las canceladas y los borradores', () => {
    const r = solicitudesRecientes([s('a', 'cancelada', '2026-12-09'), s('b', 'borrador', '2026-12-08'), s('c', 'rechazada', '2026-12-01')])
    expect(r.map(x => x.id)).toEqual(['c'])
  })
  it('corta en el máximo', () => {
    const muchas = Array.from({ length: 9 }, (_, i) => s(String(i), 'aprobada', `2026-12-0${i + 1}`))
    expect(solicitudesRecientes(muchas)).toHaveLength(5)
    expect(solicitudesRecientes(muchas, 2)).toHaveLength(2)
  })
  it('no modifica la lista que recibe', () => {
    const entrada = [s('a', 'aprobada', '2026-12-01'), s('b', 'aprobada', '2026-12-09')]
    solicitudesRecientes(entrada)
    expect(entrada.map(x => x.id)).toEqual(['a', 'b'])
  })
})
