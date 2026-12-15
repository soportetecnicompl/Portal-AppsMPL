// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup, within } from '@testing-library/react'
import { ProcesosView } from './procesos-view'
import { AltasPestanas, VerTodasCerradas } from './altas-pestanas'
import type { ProcesoEnLista } from '@/lib/rrhh/procesos-server'

afterEach(cleanup)

function proceso(extra: Partial<ProcesoEnLista> = {}): ProcesoEnLista {
  return {
    id: 'p1', employee_id: 'e1', tipo: 'onboarding', estado: 'abierto', estadoReal: 'abierto',
    fecha_objetivo: '2026-12-18', cerrado_el: null,
    colaborador: 'Ana Pérez', sede: 'San Pedro Sula',
    avance: { completadas: 3, total: 10, porcentaje: 30, obligatoriasPendientes: 3 },
    faltan: { rrhh: 1, it: 2 }, bloqueos: [], montoBloqueado: 0, diasRestantes: 3,
    ...extra,
  } as unknown as ProcesoEnLista
}

const pintar = (p: ProcesoEnLista) => render(<ProcesosView procesos={[p]} hoy="2026-12-15" />)

describe('ProcesosView — tarjeta de alta', () => {
  it('dice qué falta y de quién, omitiendo el carril en cero', () => {
    pintar(proceso({ faltan: { rrhh: 1, it: 2 } }))
    expect(screen.getByText('Falta: 1 de RRHH, 2 de IT')).toBeTruthy()
    cleanup()
    pintar(proceso({ faltan: { rrhh: 0, it: 2 } }))
    expect(screen.getByText('Falta: 2 de IT')).toBeTruthy()
    cleanup()
    pintar(proceso({ faltan: { rrhh: 3, it: 0 } }))
    expect(screen.getByText('Falta: 3 de RRHH')).toBeTruthy()
  })

  it('con 0 y 0 dice que todo está listo para cerrar', () => {
    pintar(proceso({ faltan: { rrhh: 0, it: 0 } }))
    expect(screen.getByText('Todo listo para cerrar')).toBeTruthy()
    expect(screen.queryByText(/^Falta:/)).toBeNull()
  })

  it('muestra la barra con su porcentaje', () => {
    pintar(proceso())
    expect(screen.getByText('30%')).toBeTruthy()
    expect(screen.getByText('San Pedro Sula')).toBeTruthy()
  })

  it('ingresa en 3 días va en ámbar', () => {
    pintar(proceso({ diasRestantes: 3 }))
    const chip = screen.getByText('Ingresa en 3 días')
    expect(chip.className).toContain('warning')
  })

  it('ingresa en 9 días es neutral', () => {
    pintar(proceso({ diasRestantes: 9 }))
    const chip = screen.getByText('Ingresa en 9 días')
    expect(chip.className).toContain('bg-ink-10')
    expect(chip.className).toContain('text-ink-60')
    expect(chip.className).not.toMatch(/warning|error|success/)
  })

  it('ingresó hace 2 días va en rojo', () => {
    pintar(proceso({ diasRestantes: -2 }))
    expect(screen.getByText('Ingresó hace 2 días').className).toContain('error')
  })

  it('ingresa HOY va en rojo', () => {
    pintar(proceso({ diasRestantes: 0 }))
    expect(screen.getByText('Ingresa HOY').className).toContain('error')
  })
})

describe('AltasPestanas', () => {
  const cuentas = { entra_pronto: 2, en_curso: 5, cerradas: 0 }

  it('muestra las cuatro pestañas con su cuenta y marca la activa', () => {
    render(<AltasPestanas activa="en_curso" cuentas={cuentas} bajas={1} />)
    const nav = screen.getByRole('navigation')
    const enlaces = within(nav).getAllByRole('link')
    expect(enlaces.map(a => a.textContent)).toEqual(['Entra pronto2', 'En curso5', 'Cerradas0', 'Bajas1'])
    const activa = enlaces.filter(a => a.getAttribute('aria-current') === 'page')
    expect(activa).toHaveLength(1)
    expect(activa[0].textContent).toContain('En curso')
    expect(enlaces[0].getAttribute('href')).toBe('/portales/rrhh/procesos?pestana=entra_pronto')
    expect(enlaces[3].getAttribute('href')).toBe('/portales/rrhh/procesos?ver=salidas')
  })

  it('sin pestaña activa (filtro heredado) no resalta ninguna', () => {
    render(<AltasPestanas activa={null} cuentas={cuentas} bajas={0} />)
    expect(screen.getAllByRole('link').some(a => a.getAttribute('aria-current'))).toBe(false)
  })

  it('Bajas activa cuando se pide', () => {
    render(<AltasPestanas activa="bajas" cuentas={cuentas} bajas={1} />)
    expect(screen.getByRole('link', { name: /Bajas/ }).getAttribute('aria-current')).toBe('page')
  })
})

describe('VerTodasCerradas', () => {
  it('enlaza a las cerradas sin límite de 90 días', () => {
    render(<VerTodasCerradas verTodas={false} />)
    expect(screen.getByRole('link', { name: 'Ver todas' }).getAttribute('href')).toBe('/portales/rrhh/procesos?pestana=cerradas&ver=todas')
  })
  it('estando en todas, ofrece volver a los últimos 90 días', () => {
    render(<VerTodasCerradas verTodas />)
    expect(screen.getByRole('link', { name: /90 días/ }).getAttribute('href')).toBe('/portales/rrhh/procesos?pestana=cerradas')
  })
})
