// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { usePestanas } from './ui'

/**
 * Réplica mínima de cómo usan `usePestanas` los cuatro paneles del portal
 * (detalle de ticket, asignaciones de licencia, detalle de equipo y expediente).
 */
const IDS = ['detalle', 'comentarios', 'editar'] as const

function PanelConPestanas() {
  const [activa, setActiva] = useState<(typeof IDS)[number]>('detalle')
  const aria = usePestanas(IDS, activa, setActiva)

  return (
    <>
      <div {...aria.tablist}>
        {IDS.map(id => (
          <button key={id} {...aria.tab(id)}>{id}</button>
        ))}
      </div>
      <div {...aria.panel}>Contenido de {activa}</div>
    </>
  )
}

describe('usePestanas — semántica ARIA', () => {
  it('expone tablist, tabs y tabpanel', () => {
    render(<PanelConPestanas />)
    expect(screen.getByRole('tablist')).toBeTruthy()
    expect(screen.getAllByRole('tab')).toHaveLength(3)
    expect(screen.getByRole('tabpanel')).toBeTruthy()
  })

  it('solo la pestaña activa está seleccionada', () => {
    render(<PanelConPestanas />)
    const [detalle, comentarios, editar] = screen.getAllByRole('tab')
    expect(detalle).toHaveAttribute('aria-selected', 'true')
    expect(comentarios).toHaveAttribute('aria-selected', 'false')
    expect(editar).toHaveAttribute('aria-selected', 'false')
  })

  it('el panel está etiquetado por la pestaña activa', async () => {
    const usuario = userEvent.setup()
    render(<PanelConPestanas />)

    const panel = screen.getByRole('tabpanel')
    const [detalle] = screen.getAllByRole('tab')
    expect(panel).toHaveAttribute('aria-labelledby', detalle.id)

    // Al cambiar de pestaña, la etiqueta del panel la sigue.
    await usuario.click(screen.getByRole('tab', { name: 'editar' }))
    expect(screen.getByRole('tabpanel')).toHaveAttribute(
      'aria-labelledby',
      screen.getByRole('tab', { name: 'editar' }).id,
    )
  })

  it('cada pestaña apunta al panel con aria-controls', () => {
    render(<PanelConPestanas />)
    const panelId = screen.getByRole('tabpanel').id
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab).toHaveAttribute('aria-controls', panelId)
    }
  })

  // Tabindex móvil: Tab entra y sale del grupo en vez de recorrer las tres.
  it('solo la pestaña activa es tabulable', async () => {
    const usuario = userEvent.setup()
    render(<PanelConPestanas />)

    const [detalle, comentarios, editar] = screen.getAllByRole('tab')
    expect(detalle).toHaveAttribute('tabindex', '0')
    expect(comentarios).toHaveAttribute('tabindex', '-1')
    expect(editar).toHaveAttribute('tabindex', '-1')

    await usuario.click(comentarios)
    expect(screen.getByRole('tab', { name: 'comentarios' })).toHaveAttribute('tabindex', '0')
    expect(screen.getByRole('tab', { name: 'detalle' })).toHaveAttribute('tabindex', '-1')
  })
})

describe('usePestanas — navegación por teclado', () => {
  it('la flecha derecha avanza y mueve el foco', async () => {
    const usuario = userEvent.setup()
    render(<PanelConPestanas />)

    screen.getByRole('tab', { name: 'detalle' }).focus()
    await usuario.keyboard('{ArrowRight}')

    const comentarios = screen.getByRole('tab', { name: 'comentarios' })
    expect(comentarios).toHaveAttribute('aria-selected', 'true')
    expect(document.activeElement).toBe(comentarios)
  })

  it('la flecha izquierda desde la primera envuelve a la última', async () => {
    const usuario = userEvent.setup()
    render(<PanelConPestanas />)

    screen.getByRole('tab', { name: 'detalle' }).focus()
    await usuario.keyboard('{ArrowLeft}')

    expect(screen.getByRole('tab', { name: 'editar' })).toHaveAttribute('aria-selected', 'true')
  })

  it('la flecha derecha desde la última envuelve a la primera', async () => {
    const usuario = userEvent.setup()
    render(<PanelConPestanas />)

    await usuario.click(screen.getByRole('tab', { name: 'editar' }))
    await usuario.keyboard('{ArrowRight}')

    expect(screen.getByRole('tab', { name: 'detalle' })).toHaveAttribute('aria-selected', 'true')
  })

  it('Home va a la primera y End a la última', async () => {
    const usuario = userEvent.setup()
    render(<PanelConPestanas />)

    await usuario.click(screen.getByRole('tab', { name: 'comentarios' }))

    await usuario.keyboard('{End}')
    expect(screen.getByRole('tab', { name: 'editar' })).toHaveAttribute('aria-selected', 'true')

    await usuario.keyboard('{Home}')
    expect(screen.getByRole('tab', { name: 'detalle' })).toHaveAttribute('aria-selected', 'true')
  })

  it('las teclas que no navegan no cambian de pestaña', async () => {
    const usuario = userEvent.setup()
    render(<PanelConPestanas />)

    screen.getByRole('tab', { name: 'detalle' }).focus()
    await usuario.keyboard('{ArrowUp}')
    await usuario.keyboard('a')

    expect(screen.getByRole('tab', { name: 'detalle' })).toHaveAttribute('aria-selected', 'true')
  })
})
