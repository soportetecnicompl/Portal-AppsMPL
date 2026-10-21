// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/lib/rrhh/politicas-actions', () => ({ guardarPolitica: vi.fn() }))

import { PoliticasView } from './politicas-view'
import type { Politica } from '@/lib/rrhh/politicas'

const FRASE = 'cualquiera puede pedir vacaciones para hoy'

const politica = (clave: string, etiqueta: string, descripcion = ''): Politica => ({
  clave, valor: null, unidad: 'dias_habiles', etiqueta, descripcion, actualizado_por_email: '', updated_at: '',
})

const TODAS = [
  politica('vacaciones.anticipacion_minima', 'Anticipación mínima para pedir vacaciones'),
  politica('permiso_especial.duelo.dias', 'Permiso especial por duelo',
    'Vacío: el permiso no se ofrece en Mis trámites.'),
  politica('permiso_especial.matrimonio.dias', 'Permiso especial por matrimonio'),
  politica('permiso_especial.nacimiento.dias', 'Permiso especial por nacimiento de un hijo'),
]

describe('PoliticasView: el pie de cada política es solo suyo', () => {
  it('la frase de vacaciones aparece una sola vez, en la anticipación', () => {
    render(<PoliticasView politicas={TODAS} puedeEditar />)
    const frases = screen.getAllByText(new RegExp(FRASE))
    expect(frases).toHaveLength(1)
    const fila = frases[0].closest('li')!
    expect(fila.textContent).toContain('Anticipación mínima para pedir vacaciones')
  })

  it('las de permiso especial no dicen nada de vacaciones', () => {
    render(<PoliticasView politicas={TODAS.slice(1)} puedeEditar />)
    expect(screen.queryByText(new RegExp(FRASE))).toBeNull()
    expect(screen.queryByText(/vacaciones/i)).toBeNull()
  })
})
