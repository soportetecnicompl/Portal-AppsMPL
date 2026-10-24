// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PendientesView } from './pendientes-view'

const mios = [
  { clave: 'solicitud:s1', etiqueta: 'Solicitud pendiente', detalle: '2026-10-20 al 2026-10-22', href: '/portales/rrhh/mis-vacaciones' },
  { clave: 'pulse:r1', etiqueta: 'Encuesta Clima', detalle: 'cierra 20 oct', href: '/portales/rrhh/pulse/responder' },
]

describe('PendientesView', () => {
  it('con porResolver null no muestra la sección Por resolver', () => {
    render(<PendientesView porResolver={null} mios={mios} loMio={[]} />)
    expect(screen.queryByRole('heading', { name: 'Por resolver' })).toBeNull()
  })

  it('cada pendiente es un enlace con su etiqueta y su href', () => {
    render(<PendientesView porResolver={null} mios={mios} loMio={[]} />)
    const a = screen.getByRole('link', { name: /Solicitud pendiente/ })
    expect(a.getAttribute('href')).toBe('/portales/rrhh/mis-vacaciones')
    expect(screen.getByRole('link', { name: /Encuesta Clima/ }).getAttribute('href'))
      .toBe('/portales/rrhh/pulse/responder')
  })

  it('lista vacía: dice que no hay solicitudes propias esperando', () => {
    render(<PendientesView porResolver={null} mios={[]} loMio={[]} />)
    expect(screen.getByText('No tenés solicitudes propias esperando respuesta.')).toBeTruthy()
  })

  it('con porResolver muestra la sección con persona, detalle y enlace', () => {
    const porResolver = [{
      clave: 'solicitud:s9', clase: 'solicitud' as const, etiqueta: 'Solicitud por resolver', persona: 'Carla',
      detalle: 'Vacaciones · 2026-10-20 al 2026-10-22', href: '/portales/rrhh/vacaciones', creada: '2026-10-10T15:00:00Z',
    }]
    render(<PendientesView porResolver={porResolver} mios={[]} loMio={[]} />)
    expect(screen.getByRole('heading', { name: 'Por resolver' })).toBeTruthy()
    const a = screen.getByRole('link', { name: /Solicitud por resolver · Carla/ })
    expect(a.getAttribute('href')).toBe('/portales/rrhh/vacaciones')
    // Lo propio sigue diciendo lo suyo aunque haya algo por resolver.
    expect(screen.getByText('No tenés solicitudes propias esperando respuesta.')).toBeTruthy()
  })

  it('porResolver vacío (no null): dice que no hay nada por resolver', () => {
    render(<PendientesView porResolver={[]} mios={mios} loMio={[]} />)
    expect(screen.getByText('No tenés nada por resolver.')).toBeTruthy()
  })

  it('mios null (sin vínculo) oculta "Esperando respuesta" y su vacío', () => {
    render(<PendientesView porResolver={[]} mios={null} loMio={[]} />)
    expect(screen.queryByRole('heading', { name: 'Esperando respuesta' })).toBeNull()
    expect(screen.queryByText('No tenés solicitudes propias esperando respuesta.')).toBeNull()
  })

  it('porResolver incompleto y vacío: no dice que no hay nada (lo dice la alerta)', () => {
    render(<PendientesView porResolver={[]} porResolverIncompleto mios={mios} loMio={[]} />)
    expect(screen.queryByText('No tenés nada por resolver.')).toBeNull()
  })

  it('porResolver incompleto con algo: muestra lo que sí se leyó', () => {
    const porResolver = [{
      clave: 'solicitud:s9', clase: 'solicitud' as const, etiqueta: 'Solicitud por resolver', persona: 'Carla',
      detalle: 'Vacaciones · 2026-10-20 al 2026-10-22', href: '/portales/rrhh/vacaciones', creada: '2026-10-10T15:00:00Z',
    }]
    render(<PendientesView porResolver={porResolver} porResolverIncompleto mios={mios} loMio={[]} />)
    expect(screen.getByRole('link', { name: /Solicitud por resolver · Carla/ })).toBeTruthy()
  })

  it('lo último que pediste muestra el estado como chip', () => {
    const loMio = [{
      clave: 'solicitud:s1', etiqueta: 'Vacaciones', estado: 'Aprobada', detalle: '2026-10-20 al 2026-10-22',
      href: '/portales/rrhh/mis-vacaciones', creada: '2026-10-10T15:00:00Z',
    }]
    render(<PendientesView porResolver={null} mios={[]} loMio={loMio} />)
    expect(screen.getByRole('heading', { name: 'Lo último que pediste' })).toBeTruthy()
    expect(screen.getByText('Aprobada')).toBeTruthy()
  })
})

describe('PendientesView: filas que no desbordan en el celular', () => {
  const porResolver = [{
    clave: 'solicitud:s9', clase: 'solicitud' as const, etiqueta: 'Solicitud por resolver', persona: 'Carla',
    detalle: 'Vacaciones · 2026-12-07 al 2026-12-09', href: '/portales/rrhh/vacaciones', creada: '2026-10-10T15:00:00Z',
  }]
  const loMio = [{
    clave: 'solicitud:s1', etiqueta: 'Vacaciones', estado: 'Aprobada', detalle: '2026-12-07 al 2026-12-09',
    href: '/portales/rrhh/mis-vacaciones', creada: '2026-10-10T15:00:00Z',
  }]

  function enlaces() {
    render(<PendientesView porResolver={porResolver} mios={mios} loMio={loMio} />)
    return screen.getAllByRole('link')
  }

  it('bajo md el enlace apila (columna) y desde md va en una fila como antes', () => {
    const todos = enlaces()
    expect(todos).toHaveLength(porResolver.length + mios.length + loMio.length)
    for (const a of todos) {
      const c = a.className.split(/\s+/)
      expect(c).toContain('flex-col')
      expect(c).toContain('md:flex-row')
      expect(c).toContain('md:justify-between')
      expect(c).toContain('md:items-center')
      expect(c).toContain('md:gap-3')
      expect(c).toContain('min-w-0')
    }
  })

  it('título y detalle pueden encogerse y partir palabras; ninguno lleva whitespace-nowrap', () => {
    for (const a of enlaces()) {
      for (const hijo of Array.from(a.children)) {
        const c = hijo.className.split(/\s+/)
        expect(c).toContain('min-w-0')
        expect(c).toContain('break-words')
        expect(c).not.toContain('whitespace-nowrap')
        // `shrink-0` sin prefijo era la causa del desborde: solo desde md.
        expect(c).not.toContain('shrink-0')
      }
      expect(a.className).not.toMatch(/whitespace-nowrap/)
      // El detalle (último hijo) conserva su `shrink-0` de antes, pero solo desde md.
      expect(a.lastElementChild!.className.split(/\s+/)).toContain('md:shrink-0')
    }
  })
})
