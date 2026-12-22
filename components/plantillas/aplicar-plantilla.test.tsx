// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act, fireEvent, cleanup, within } from '@testing-library/react'

const m = vi.hoisted(() => ({ aplicarPlantilla: vi.fn() }))
vi.mock('@/lib/plantillas/aplicar-actions', () => ({ aplicarPlantilla: m.aplicarPlantilla }))

import { AplicarPlantilla } from './aplicar-plantilla'
import type { PersonaAplicable, OrigenAplicar } from '@/lib/plantillas/aplicar-server'

const ORIGEN: OrigenAplicar = { tipo: 'texto', codigo: 'libre_carta' }
const PERSONAS: PersonaAplicable[] = [
  { id: 'p1', nombre: 'Ana Pérez', tieneCorreoPersonal: true },
  { id: 'p2', nombre: 'Beto Díaz', tieneCorreoPersonal: true },
  { id: 'p3', nombre: 'Carla Sin', tieneCorreoPersonal: false },
]
const onCerrar = vi.fn()

const pintar = (personas = PERSONAS) =>
  render(<AplicarPlantilla origen={ORIGEN} nombre="Carta" personas={personas} onCerrar={onCerrar} />)
const pedir = () => screen.getByRole('button', { name: /pedir firma/i }) as HTMLButtonElement
const casilla = (n: RegExp) => screen.getByRole('checkbox', { name: n }) as HTMLInputElement

beforeEach(() => { m.aplicarPlantilla.mockReset(); onCerrar.mockReset() })
afterEach(cleanup)

describe('lista', () => {
  it('lista las personas y marca a quien no tiene correo personal', () => {
    pintar()
    expect(casilla(/Ana Pérez/).disabled).toBe(false)
    expect(casilla(/Carla Sin/).disabled).toBe(true)
    expect(screen.getByText(/sin correo personal/i)).toBeTruthy()
  })

  it('el buscador filtra por nombre', () => {
    pintar()
    fireEvent.change(screen.getByLabelText(/buscar/i), { target: { value: 'beto' } })
    expect(screen.queryByRole('checkbox', { name: /Ana/ })).toBeNull()
    expect(screen.getByRole('checkbox', { name: /Beto/ })).toBeTruthy()
  })
})

describe('pedir firma', () => {
  it('sin selección está inactivo', () => {
    pintar()
    expect(pedir().disabled).toBe(true)
  })

  it('con más de 50 seleccionadas está inactivo', () => {
    const muchas = Array.from({ length: 51 }, (_, i) => ({ id: `x${i}`, nombre: `Persona ${i}`, tieneCorreoPersonal: true }))
    pintar(muchas)
    fireEvent.click(screen.getByRole('button', { name: /seleccionar todas/i }))
    expect(pedir().disabled).toBe(true)
    expect(screen.getByText(/máximo de 50/i)).toBeTruthy()
  })

  it('llama a la acción con el origen y los ids y muestra un texto distinto por estado', async () => {
    const estados = ['solicitado', 'ya_existia', 'sin_correo', 'no_enviado', 'fuera_de_alcance', 'error'] as const
    const personas = estados.map((e, i) => ({ id: `e${i}`, nombre: `Persona ${e}`, tieneCorreoPersonal: true }))
    m.aplicarPlantilla.mockResolvedValue({
      ok: true,
      resultados: estados.map((estado, i) => ({ employeeId: `e${i}`, nombre: `Persona ${estado}`, estado })),
    })
    pintar(personas)
    fireEvent.click(screen.getByRole('button', { name: /seleccionar todas/i }))
    await act(async () => { fireEvent.click(pedir()) })
    expect(m.aplicarPlantilla).toHaveBeenCalledWith(ORIGEN, ['e0', 'e1', 'e2', 'e3', 'e4', 'e5'])
    const items = within(screen.getByRole('status')).getAllByRole('listitem')
    const textos = items.map(li => li.textContent!.replace(/Persona \w+/, '').trim())
    expect(items).toHaveLength(6)
    expect(new Set(textos).size).toBe(6)
  })

  it('un {ok:false} se muestra en un alert', async () => {
    m.aplicarPlantilla.mockResolvedValue({ ok: false, error: 'Sin permiso' })
    pintar()
    fireEvent.click(casilla(/Ana/))
    await act(async () => { fireEvent.click(pedir()) })
    expect(screen.getByRole('alert').textContent).toContain('Sin permiso')
  })

  it('una excepción se captura y se muestra el mensaje', async () => {
    m.aplicarPlantilla.mockRejectedValue(new Error('red'))
    pintar()
    fireEvent.click(casilla(/Ana/))
    await act(async () => { fireEvent.click(pedir()) })
    expect(screen.getByRole('alert').textContent).toMatch(/No se pudo completar la acción/)
  })

  it('no permite enviar dos veces mientras envía', async () => {
    let fin: (v: unknown) => void = () => {}
    m.aplicarPlantilla.mockReturnValue(new Promise(r => { fin = r }))
    pintar()
    fireEvent.click(casilla(/Ana/))
    await act(async () => { fireEvent.click(pedir()) })
    expect(pedir().disabled).toBe(true)
    fireEvent.click(pedir())
    expect(m.aplicarPlantilla).toHaveBeenCalledTimes(1)
    await act(async () => { fin({ ok: true, resultados: [] }) })
  })
})
