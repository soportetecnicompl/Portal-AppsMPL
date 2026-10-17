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
    render(<PendientesView porResolver={null} mios={mios} />)
    expect(screen.queryByRole('heading', { name: 'Por resolver' })).toBeNull()
  })

  it('cada pendiente es un enlace con su etiqueta y su href', () => {
    render(<PendientesView porResolver={null} mios={mios} />)
    const a = screen.getByRole('link', { name: /Solicitud pendiente/ })
    expect(a.getAttribute('href')).toBe('/portales/rrhh/mis-vacaciones')
    expect(screen.getByRole('link', { name: /Encuesta Clima/ }).getAttribute('href'))
      .toBe('/portales/rrhh/pulse/responder')
  })

  it('lista vacía: dice que no hay solicitudes propias esperando', () => {
    render(<PendientesView porResolver={null} mios={[]} />)
    expect(screen.getByText('No tenés solicitudes propias esperando respuesta.')).toBeTruthy()
  })
})
