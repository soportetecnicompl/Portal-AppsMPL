// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { render, screen, within } from '@testing-library/react'
import { AccesoPruebas } from './acceso-pruebas'
import { USUARIOS_PRUEBA } from '@/lib/auth/acceso-pruebas'

describe('AccesoPruebas', () => {
  it('apagado no renderiza NADA', () => {
    const { container } = render(<AccesoPruebas activo={false} usuarios={USUARIOS_PRUEBA} accion={vi.fn()} />)
    expect(container.innerHTML).toBe('')
    expect(screen.queryByText(/acceso de pruebas/i)).toBeNull()
    expect(screen.queryByText(/prueba\.local/)).toBeNull()
  })

  it('encendido muestra el título y un botón por usuario de prueba', () => {
    render(<AccesoPruebas activo usuarios={USUARIOS_PRUEBA} accion={vi.fn()} />)
    const seccion = screen.getByRole('region', { name: 'Acceso de pruebas (solo local)' })
    const botones = within(seccion).getAllByRole('button')
    expect(botones).toHaveLength(USUARIOS_PRUEBA.length)
    for (const u of USUARIOS_PRUEBA) {
      expect(within(seccion).getByRole('button', { name: new RegExp(u.email.replace(/\./g, '\\.')) })).toBeTruthy()
    }
  })

  it('cada botón manda su propio correo en el campo email', () => {
    const { container } = render(<AccesoPruebas activo usuarios={USUARIOS_PRUEBA} accion={vi.fn()} />)
    const valores = [...container.querySelectorAll('input[name="email"]')].map(i => (i as HTMLInputElement).value)
    expect(valores).toEqual(USUARIOS_PRUEBA.map(u => u.email))
  })
})

describe('estructura de app/page.tsx', () => {
  const fuente = readFileSync(path.resolve(__dirname, '..', '..', 'app', 'page.tsx'), 'utf8')

  it('la sección recibe el guard evaluado en el servidor con el entorno del proceso', () => {
    expect(fuente).toMatch(/<AccesoPruebas[\s\S]*?activo=\{accesoPruebasActivo\(entornoDelProceso\(\)\)\}/)
  })

  it('la acción vuelve a evaluar el guard antes de llamar a signIn con credenciales', () => {
    const accion = fuente.slice(fuente.indexOf('async function entrarComoUsuarioDePrueba'))
    const guard = accion.indexOf('accesoPruebasActivo(entornoDelProceso())')
    const firma = accion.indexOf('signIn("credentials"')
    expect(guard).toBeGreaterThan(-1)
    expect(firma).toBeGreaterThan(guard)
  })
})
