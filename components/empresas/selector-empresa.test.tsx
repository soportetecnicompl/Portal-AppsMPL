// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SelectorEmpresa } from './selector-empresa'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'

const cambiar = vi.fn()
vi.mock('@/lib/empresas/actions', () => ({
  cambiarEmpresaActiva: (valor: string) => cambiar(valor),
}))

const MPL = { id: 'e-mpl', nombre: 'MPL Asesores', codigo: 'MPL' }
const AISA = { id: 'e-aisa', nombre: 'AISA Asistencias', codigo: 'AISA' }
const empresas = [MPL, AISA].map(e => ({
  ...e, razon_social: '', rtn: '', es_principal: false, activo: true,
  created_at: '', updated_at: '',
}))

beforeEach(() => cambiar.mockReset())

describe('SelectorEmpresa', () => {
  it('con una sola empresa NO hay desplegable, solo el nombre', () => {
    render(
      <SelectorEmpresa
        ambito={ambitoUna('e-mpl')}
        empresas={[empresas[0]]}
        puedeVerConsolidado={false}
      />,
    )
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.getByText('MPL Asesores')).toBeTruthy()
  })

  it('con dos empresas hay desplegable con las dos', () => {
    render(
      <SelectorEmpresa
        ambito={ambitoUna('e-mpl')}
        empresas={empresas}
        puedeVerConsolidado={false}
      />,
    )
    const select = screen.getByRole('combobox')
    expect(select).toBeTruthy()
    expect(screen.getByRole('option', { name: /MPL Asesores/ })).toBeTruthy()
    expect(screen.getByRole('option', { name: /AISA Asistencias/ })).toBeTruthy()
  })

  it('sin el consolidado habilitado, la opcion "Todas" NO aparece', () => {
    render(
      <SelectorEmpresa
        ambito={ambitoUna('e-mpl')}
        empresas={empresas}
        puedeVerConsolidado={false}
      />,
    )
    expect(screen.queryByRole('option', { name: /Todas las empresas/ })).toBeNull()
  })

  it('con el consolidado habilitado, aparece', () => {
    render(
      <SelectorEmpresa
        ambito={ambitoVarias(['e-mpl', 'e-aisa'])}
        empresas={empresas}
        puedeVerConsolidado
      />,
    )
    expect(screen.getByRole('option', { name: /Todas las empresas/ })).toBeTruthy()
  })

  it('con el consolidado habilitado, la etiqueta cuenta las empresas', () => {
    render(
      <SelectorEmpresa
        ambito={ambitoVarias(['e-mpl', 'e-aisa'])}
        empresas={empresas}
        puedeVerConsolidado
      />,
    )
    expect(screen.getByRole('option', { name: 'Todas las empresas (2)' })).toBeTruthy()
  })

  it('elegir una empresa llama a la accion con su id', async () => {
    render(
      <SelectorEmpresa
        ambito={ambitoUna('e-mpl')}
        empresas={empresas}
        puedeVerConsolidado={false}
      />,
    )
    await userEvent.selectOptions(screen.getByRole('combobox'), 'e-aisa')
    expect(cambiar).toHaveBeenCalledWith('e-aisa')
  })

  // La accion DEVUELVE `{ error }` en los casos de permiso en vez de lanzar: en produccion Next
  // reemplaza el mensaje de un `throw` de una server action por un generico con digest, asi que
  // por el camino del throw el texto NUNCA llegaria a la pantalla.
  it('cuando la accion devuelve un error de permiso, muestra ESE texto', async () => {
    cambiar.mockResolvedValueOnce({ error: 'No tenés acceso a esa empresa' })

    render(
      <SelectorEmpresa
        ambito={ambitoUna('e-mpl')}
        empresas={empresas}
        puedeVerConsolidado={false}
      />,
    )

    await userEvent.selectOptions(screen.getByRole('combobox'), 'e-aisa')

    const alerta = await screen.findByRole('alert')
    expect(alerta.textContent).toContain('No tenés acceso a esa empresa')
  })

  it('cuando la accion lanza de verdad, muestra un mensaje generico', async () => {
    cambiar.mockRejectedValueOnce(new Error('boom'))

    render(
      <SelectorEmpresa
        ambito={ambitoUna('e-mpl')}
        empresas={empresas}
        puedeVerConsolidado={false}
      />,
    )

    await userEvent.selectOptions(screen.getByRole('combobox'), 'e-aisa')

    const alerta = await screen.findByRole('alert')
    expect(alerta.textContent).toContain('No se pudo cambiar la empresa')
  })
})
