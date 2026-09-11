// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Modal, ConfirmDialog, BotonCrear, INP } from './ui'

/**
 * Formulario dentro de un Modal, montado como lo hacen las vistas reales:
 * `cerrar` se declara en el cuerpo del componente, así que su identidad cambia
 * en CADA render. Esa era la condición del bug del foco — el `useEffect` del
 * Modal dependía de `onClose` y se re-ejecutaba con cada tecla.
 */
function FormularioEnModal({ onCerrado }: { onCerrado?: () => void }) {
  const [texto, setTexto] = useState('')
  function cerrar() { onCerrado?.() }

  return (
    <Modal titulo="Nuevo Equipo" onClose={cerrar}>
      <input aria-label="Marca" className={INP} value={texto} onChange={e => setTexto(e.target.value)} />
      <input aria-label="Modelo" className={INP} />
      <button>Guardar</button>
    </Modal>
  )
}

describe('Modal — el foco no se escapa al escribir', () => {
  it('el foco inicial va al primer campo, no al botón de cerrar', () => {
    render(<FormularioEnModal />)
    expect(document.activeElement).toBe(screen.getByLabelText('Marca'))
  })

  // Regresión del bug reportado en uso: "cada letra que pongo se pasa
  // automático al cerrar". Cada tecla re-ejecutaba el efecto del foco y lo
  // mandaba al botón Cerrar, que es el primer enfocable del DOM.
  it('escribir varias letras no mueve el foco', async () => {
    const usuario = userEvent.setup()
    render(<FormularioEnModal />)

    const marca = screen.getByLabelText('Marca')
    await usuario.type(marca, 'Dell UltraSharp')

    expect(marca).toHaveValue('Dell UltraSharp')
    expect(document.activeElement).toBe(marca)
  })

  it('el foco nunca aterriza en el botón de cerrar por su cuenta', async () => {
    const usuario = userEvent.setup()
    render(<FormularioEnModal />)

    await usuario.type(screen.getByLabelText('Marca'), 'abc')
    expect(document.activeElement).not.toBe(screen.getByRole('button', { name: 'Cerrar' }))
  })

  it('insertar a mitad de texto respeta la posición del cursor', async () => {
    const usuario = userEvent.setup()
    render(<FormularioEnModal />)

    const marca = screen.getByLabelText('Marca') as HTMLInputElement
    await usuario.type(marca, 'Dell 24')

    // `skipClick` es necesario: por defecto user-event hace clic antes de
    // escribir, y el clic manda el cursor al final, que es justo lo que este
    // test quiere descartar.
    marca.setSelectionRange(4, 4)
    await usuario.type(marca, 'X', { skipClick: true })

    // Si el efecto del foco se re-ejecutara, el re-foco mandaría el cursor al
    // final y saldría "Dell 24X".
    expect(marca.value).toBe('DellX 24')
    expect(marca.selectionStart).toBe(5)
  })

  it('se puede escribir en un segundo campo sin perder el foco', async () => {
    const usuario = userEvent.setup()
    render(<FormularioEnModal />)

    const modelo = screen.getByLabelText('Modelo')
    await usuario.click(modelo)
    await usuario.type(modelo, 'P2419')

    expect(modelo).toHaveValue('P2419')
    expect(document.activeElement).toBe(modelo)
  })
})

describe('Modal — cierre', () => {
  it('Escape cierra', async () => {
    const usuario = userEvent.setup()
    const onCerrado = vi.fn()
    render(<FormularioEnModal onCerrado={onCerrado} />)

    await usuario.keyboard('{Escape}')
    expect(onCerrado).toHaveBeenCalledTimes(1)
  })

  // El efecto corre una sola vez, así que lee `onClose` por ref: si se hubiera
  // quedado con la versión del primer render, Escape llamaría a una función
  // vieja tras cualquier re-render.
  it('Escape usa el onClose vigente, no el del primer render', async () => {
    const usuario = userEvent.setup()
    const onCerrado = vi.fn()
    render(<FormularioEnModal onCerrado={onCerrado} />)

    // Fuerza varios re-renders escribiendo, y solo después cierra.
    await usuario.type(screen.getByLabelText('Marca'), 'hola')
    await usuario.keyboard('{Escape}')

    expect(onCerrado).toHaveBeenCalledTimes(1)
  })

  it('el botón de cerrar llama a onClose', async () => {
    const usuario = userEvent.setup()
    const onCerrado = vi.fn()
    render(<FormularioEnModal onCerrado={onCerrado} />)

    await usuario.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(onCerrado).toHaveBeenCalledTimes(1)
  })

  it('devuelve el foco al elemento que lo abrió', async () => {
    const usuario = userEvent.setup()

    function Pantalla() {
      const [abierto, setAbierto] = useState(false)
      return (
        <>
          <button onClick={() => setAbierto(true)}>Abrir</button>
          {abierto && (
            <Modal titulo="Nuevo Equipo" onClose={() => setAbierto(false)}>
              <input aria-label="Marca" />
            </Modal>
          )}
        </>
      )
    }

    render(<Pantalla />)
    const abrir = screen.getByRole('button', { name: 'Abrir' })
    await usuario.click(abrir)
    expect(document.activeElement).toBe(screen.getByLabelText('Marca'))

    await usuario.keyboard('{Escape}')
    expect(document.activeElement).toBe(abrir)
  })
})

describe('Modal — semántica de diálogo', () => {
  it('expone role dialog, aria-modal y su título', () => {
    render(<FormularioEnModal />)
    const dialogo = screen.getByRole('dialog')
    expect(dialogo).toHaveAttribute('aria-modal', 'true')

    const id = dialogo.getAttribute('aria-labelledby')
    expect(id).toBeTruthy()
    expect(document.getElementById(id!)?.textContent).toContain('Nuevo Equipo')
  })
})

describe('ConfirmDialog', () => {
  it('enumera las consecuencias y confirma', async () => {
    const usuario = userEvent.setup()
    const onConfirm = vi.fn()
    const onCancel = vi.fn()

    render(
      <ConfirmDialog
        titulo="Eliminar equipo"
        mensaje="Dell Latitude se eliminará del inventario."
        consecuencias={['Se pierde su historial', 'Los tickets quedan sin equipo']}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )

    expect(screen.getByText('Se pierde su historial')).toBeTruthy()
    expect(screen.getByText('Los tickets quedan sin equipo')).toBeTruthy()

    await usuario.click(screen.getByRole('button', { name: 'Eliminar' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('cancelar no confirma', async () => {
    const usuario = userEvent.setup()
    const onConfirm = vi.fn()
    const onCancel = vi.fn()

    render(
      <ConfirmDialog titulo="Eliminar" mensaje="¿Seguro?" onConfirm={onConfirm} onCancel={onCancel} />,
    )

    await usuario.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('sin consecuencias no muestra el aviso de irreversible', () => {
    render(<ConfirmDialog titulo="Eliminar" mensaje="¿Seguro?" onConfirm={() => {}} onCancel={() => {}} />)
    expect(screen.queryByText(/no se puede deshacer/i)).toBeNull()
  })
})

/**
 * §7 del diseño: «en consolidado no se crea nada. Los botones de alta se desactivan con el texto
 * "elegí una empresa para crear"».
 *
 * El test importa porque la barrera del servidor (`empresaParaEscribir`) LANZA, y los tres call
 * sites de IT Manager llaman a su server action dentro de un `startTransition` sin `try/catch`:
 * si el botón se enciende en consolidado, el clic no da ni toast ni mensaje.
 */
describe('BotonCrear — el alta se apaga en el consolidado', () => {
  it('con una empresa activa se puede clickear y dice lo que crea', async () => {
    const usuario = userEvent.setup()
    const onClick = vi.fn()
    render(<BotonCrear etiqueta="+ Nuevo Equipo" consolidado={false} onClick={onClick} />)

    const boton = screen.getByRole('button', { name: '+ Nuevo Equipo' })
    expect(boton).not.toBeDisabled()
    await usuario.click(boton)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('en consolidado esta deshabilitado y dice que hay que elegir una empresa', async () => {
    const usuario = userEvent.setup()
    const onClick = vi.fn()
    render(<BotonCrear etiqueta="+ Nuevo Equipo" consolidado onClick={onClick} />)

    const boton = screen.getByRole('button', { name: 'Elegí una empresa para crear' })
    expect(boton).toBeDisabled()
    await usuario.click(boton)
    expect(onClick).not.toHaveBeenCalled()
  })
})
