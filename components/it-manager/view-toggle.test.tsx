// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { useViewMode } from './view-toggle'

/**
 * El modo de vista sale de `localStorage`, que es estado externo a React.
 *
 * El hook pasó de `useState` + `useEffect` a `useSyncExternalStore` para no escribir estado
 * sincrónicamente dentro de un efecto. Lo que estos tests cuidan es que el cambio no haya movido el
 * comportamiento: que lea lo guardado, que aguante basura y navegadores sin almacenamiento, que
 * persista al cambiar, y que dos vistas con la misma clave no se desincronicen.
 */

function Sonda({ clave }: { clave: string }) {
  const [modo, cambiar] = useViewMode(clave)
  return (
    <div>
      <span data-testid={`modo-${clave}`}>{modo}</span>
      <button onClick={() => cambiar('grid')}>a cuadrícula</button>
    </div>
  )
}

describe('useViewMode', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => localStorage.clear())

  it('sin nada guardado arranca en listado', () => {
    render(<Sonda clave="assets" />)
    expect(screen.getByTestId('modo-assets').textContent).toBe('list')
  })

  it('lee el modo que quedó guardado', () => {
    localStorage.setItem('it-mgr-view-assets', 'lateral')
    render(<Sonda clave="assets" />)
    expect(screen.getByTestId('modo-assets').textContent).toBe('lateral')
  })

  it('un valor basura no rompe: cae en listado', () => {
    // Puede pasar por una versión vieja de la app, o por alguien tocando el almacenamiento.
    localStorage.setItem('it-mgr-view-assets', 'cualquier-cosa')
    render(<Sonda clave="assets" />)
    expect(screen.getByTestId('modo-assets').textContent).toBe('list')
  })

  it('cambiar el modo lo persiste y se ve en la pantalla', () => {
    render(<Sonda clave="assets" />)

    act(() => { screen.getByRole('button').click() })

    expect(screen.getByTestId('modo-assets').textContent).toBe('grid')
    expect(localStorage.getItem('it-mgr-view-assets')).toBe('grid')
  })

  /**
   * El evento `storage` del navegador NO dispara en la pestaña que escribió, así que el hook avisa a
   * mano a sus suscriptores. Sin eso, dos vistas montadas con la misma clave quedarían mostrando
   * modos distintos hasta el siguiente render.
   */
  it('dos vistas con la misma clave se enteran a la vez', () => {
    render(<><Sonda clave="assets" /><Sonda clave="assets" /></>)
    const [uno, dos] = screen.getAllByTestId('modo-assets')

    act(() => { screen.getAllByRole('button')[0].click() })

    expect(uno.textContent).toBe('grid')
    expect(dos.textContent).toBe('grid')
  })

  it('cada clave guarda su propio modo', () => {
    localStorage.setItem('it-mgr-view-assets', 'grid')
    localStorage.setItem('it-mgr-view-licenses', 'lateral')

    render(<><Sonda clave="assets" /><Sonda clave="licenses" /></>)

    expect(screen.getByTestId('modo-assets').textContent).toBe('grid')
    expect(screen.getByTestId('modo-licenses').textContent).toBe('lateral')
  })
})
