// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { FranjaEmpresa } from './franja-empresa'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'

vi.mock('@/lib/empresas/actions', () => ({ cambiarEmpresaActiva: vi.fn() }))

const empresas = [
  { id: 'e-mpl', nombre: 'MPL Asesores', codigo: 'MPL' },
  { id: 'e-aisa', nombre: 'AISA Asistencias', codigo: 'AISA' },
].map(e => ({
  ...e, razon_social: '', rtn: '', es_principal: false, activo: true, created_at: '', updated_at: '',
}))

const AVISO = /Consolidado del grupo: solo lectura/

describe('FranjaEmpresa en el celular', () => {
  it('el aviso del consolidado va en su propia línea bajo md y a la derecha desde md', () => {
    render(
      <FranjaEmpresa
        ambito={ambitoVarias(['e-mpl', 'e-aisa'])}
        empresas={empresas}
        puedeVerConsolidado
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
        empresas={empresas}
        puedeVerConsolidado
        modulo="Recursos Humanos"
      />,
    )
    expect(container.firstElementChild).toHaveClass('flex-wrap')
  })

  it('con una sola empresa no hay aviso de consolidado', () => {
    render(
      <FranjaEmpresa ambito={ambitoUna('e-mpl')} empresas={empresas} puedeVerConsolidado={false} modulo="Recursos Humanos" />,
    )
    expect(screen.queryByText(AVISO)).toBeNull()
  })

  it('el texto del rol y el aviso siguen presentes con etiqueta de rol', () => {
    render(
      <FranjaEmpresa
        ambito={ambitoVarias(['e-mpl', 'e-aisa'])}
        empresas={empresas}
        puedeVerConsolidado
        modulo="Recursos Humanos"
        etiquetaRol="Jefatura"
        detalle=" · tu equipo"
      />,
    )
    expect(screen.getByText('Jefatura')).toBeInTheDocument()
    expect(screen.getByText(AVISO)).toBeInTheDocument()
  })
})
