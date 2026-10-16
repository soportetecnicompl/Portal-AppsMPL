// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Home, Users } from 'lucide-react'
import type { SeccionMenu } from '@/components/portal-sidebar'
import { BarraInferiorRrhh } from './barra-inferior'

/** `usePathname` se simula: de él sale cuál botón queda marcado como página actual. */
const m = vi.hoisted(() => ({ ruta: '/portales/rrhh' }))
vi.mock('next/navigation', () => ({ usePathname: () => m.ruta }))

const SECCIONES: SeccionMenu[] = [
  {
    title: 'Personas',
    items: [
      { label: 'Colaboradores', href: '/portales/rrhh/colaboradores', icon: Users },
      { label: 'Organigrama', href: '/portales/rrhh/organigrama', icon: Users },
    ],
  },
  {
    title: 'Tiempo',
    items: [{ label: 'Vacaciones', href: '/portales/rrhh/vacaciones', icon: Home }],
  },
]

beforeEach(() => {
  m.ruta = '/portales/rrhh'
})

describe('BarraInferiorRrhh', () => {
  it('tiene Inicio, Pendientes y Menú, cada uno con nombre', () => {
    render(<BarraInferiorRrhh secciones={SECCIONES} />)
    expect(screen.getByRole('link', { name: 'Inicio' })).toHaveAttribute('href', '/portales/rrhh')
    expect(screen.getByRole('link', { name: /Pendientes/ })).toHaveAttribute('href', '/portales/rrhh/pendientes')
    expect(screen.getByRole('button', { name: 'Menú' })).toBeInTheDocument()
  })

  it('Menú abre un diálogo con las entradas de las secciones y Volver al portal', async () => {
    const user = userEvent.setup()
    render(<BarraInferiorRrhh secciones={SECCIONES} />)
    await user.click(screen.getByRole('button', { name: 'Menú' }))
    const dialogo = screen.getByRole('dialog', { name: 'Menú de Recursos Humanos' })
    for (const nombre of ['Colaboradores', 'Organigrama', 'Vacaciones']) {
      expect(within(dialogo).getByRole('link', { name: nombre })).toBeInTheDocument()
    }
    expect(within(dialogo).getByRole('link', { name: /Volver al portal/ })).toHaveAttribute('href', '/portales')
  })

  it('se cierra con Esc y el foco vuelve al botón Menú', async () => {
    const user = userEvent.setup()
    render(<BarraInferiorRrhh secciones={SECCIONES} />)
    const boton = screen.getByRole('button', { name: 'Menú' })
    await user.click(boton)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(boton)
  })

  it('se cierra al elegir un enlace', async () => {
    const user = userEvent.setup()
    render(<BarraInferiorRrhh secciones={SECCIONES} />)
    await user.click(screen.getByRole('button', { name: 'Menú' }))
    await user.click(screen.getByRole('link', { name: 'Organigrama' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('marca la página actual', () => {
    m.ruta = '/portales/rrhh/pendientes'
    render(<BarraInferiorRrhh secciones={SECCIONES} />)
    expect(screen.getByRole('link', { name: /Pendientes/ })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Inicio' })).not.toHaveAttribute('aria-current')
  })
})
