// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const m = vi.hoisted(() => ({ crear: vi.fn() }))
vi.mock('@/lib/portal-admin/empresas-actions', () => ({
  crearEmpresa: m.crear, editarEmpresa: vi.fn(), alternarEmpresaActiva: vi.fn(),
}))

import { EmpresasView } from './empresas-view'
import { CAMPOS_EMPRESA } from '@/lib/portal-admin/empresa-datos'

afterEach(cleanup)

describe('EmpresasView', () => {
  it('al crear pide todos los datos y deja guardar solo con el nombre', async () => {
    m.crear.mockResolvedValue({ success: true })
    render(<EmpresasView empresas={[]} />)
    fireEvent.click(screen.getByRole('button', { name: /agregar empresa/i }))
    for (const c of CAMPOS_EMPRESA) {
      expect((screen.getByLabelText(c.etiqueta) as HTMLInputElement).required).toBe(false)
    }
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Nueva' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }))
    await waitFor(() => expect(m.crear).toHaveBeenCalled())
    expect(Object.keys(m.crear.mock.calls[0][0]).sort())
      .toEqual(['codigo', 'nombre', ...CAMPOS_EMPRESA.map(c => c.campo)].sort())
  })

  it('marca en la lista lo que falta por llenar', () => {
    const empresa = { id: '1', nombre: 'ACC', codigo: 'ACC', razon_social: 'ACC S.A.', activo: true }
    render(<EmpresasView empresas={[empresa as never]} />)
    expect(screen.getByText(/^Pendiente de llenar: RTN, Dirección/)).toBeTruthy()
  })
})
