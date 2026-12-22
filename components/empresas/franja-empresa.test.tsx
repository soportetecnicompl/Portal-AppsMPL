// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { FranjaEmpresa } from './franja-empresa'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'

const AVISO = /Consolidado del grupo: solo lectura/

describe('FranjaEmpresa en el celular', () => {
  it('el aviso del consolidado va en su propia línea bajo md y a la derecha desde md', () => {
    render(
      <FranjaEmpresa
        ambito={ambitoVarias(['e-mpl', 'e-aisa'])}
        modulo="Recursos Humanos"
      />,
    )
    const aviso = screen.getByText(AVISO)
    expect(aviso).toHaveClass('basis-full', 'md:basis-auto', 'md:ml-auto')
  })

  it('la franja deja pasar a la línea siguiente en vez de apretar el texto en una columna angosta', () => {
    const { container } = render(
      <FranjaEmpresa
        ambito={ambitoVarias(['e-mpl', 'e-aisa'])}
        modulo="Recursos Humanos"
      />,
    )
    expect(container.firstElementChild).toHaveClass('flex-wrap')
  })

  it('con una sola empresa no hay aviso de consolidado', () => {
    render(
      <FranjaEmpresa ambito={ambitoUna('e-mpl')} modulo="Recursos Humanos" />,
    )
    expect(screen.queryByText(AVISO)).toBeNull()
  })

  it('el texto del rol y el aviso siguen presentes con etiqueta de rol', () => {
    render(
      <FranjaEmpresa
        ambito={ambitoVarias(['e-mpl', 'e-aisa'])}
        modulo="Recursos Humanos"
        etiquetaRol="Jefatura"
        detalle=" · tu equipo"
      />,
    )
    expect(screen.getByText('Jefatura')).toBeInTheDocument()
    expect(screen.getByText(AVISO)).toBeInTheDocument()
  })

  it('sin rol ni consolidado no pinta franja: el nombre de la empresa vive en la barra superior', () => {
    const { container } = render(<FranjaEmpresa ambito={ambitoUna('e-mpl')} modulo="IT Manager" />)
    expect(container).toBeEmptyDOMElement()
  })

  it('la franja ya no trae el selector: es la píldora de la barra superior', () => {
    render(<FranjaEmpresa ambito={ambitoVarias(['e-mpl', 'e-aisa'])} modulo="IT Manager" />)
    expect(screen.queryByRole('combobox')).toBeNull()
  })
})
