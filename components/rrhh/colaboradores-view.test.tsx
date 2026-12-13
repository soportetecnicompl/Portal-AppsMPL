// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ColaboradoresView } from './colaboradores-view'
import { instalarAlmacenEnMemoria } from '@/test/almacen-memoria'
import type { Colaborador, Departamento } from '@/lib/rrhh/types'

const col = (id: string, nombre: string, apellido: string, sede = 'TGU', status = 'active') =>
  ({ id, first_name: nombre, last_name: apellido, email: `${nombre.toLowerCase()}@example.com`,
     sede, status, departamento_id: null }) as unknown as Colaborador

const colaboradores = [col('1', 'Ana', 'Prueba'), col('2', 'Beto', 'Prueba', 'SPS', 'inactive')]

function montar() {
  return render(<ColaboradoresView colaboradores={colaboradores} departamentos={[] as Departamento[]} puedeVerCompensacion={false} />)
}

describe('ColaboradoresView', () => {
  beforeEach(() => { instalarAlmacenEnMemoria() })

  it('por defecto es lista y muestra el estado con la insignia', () => {
    montar()
    expect(screen.getByRole('button', { name: 'Vista de lista' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Activo')).toHaveClass('bg-success-10')
    expect(screen.getByText('Inactivo')).toBeInTheDocument()
  })

  it('el cambio a tarjetas se recuerda y los enlaces siguen llevando a la ficha', () => {
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Vista de tarjetas' }))
    expect(screen.getByRole('button', { name: 'Vista de tarjetas' })).toHaveAttribute('aria-pressed', 'true')
    expect(window.localStorage.getItem('mpl_vista_colaboradores')).toBe('tarjetas')
    expect(screen.getAllByRole('link').map(a => a.getAttribute('href')))
      .toEqual(['/portales/rrhh/colaboradores/1', '/portales/rrhh/colaboradores/2'])
  })

  it('el filtro por sede funciona en cualquier vista', () => {
    montar()
    fireEvent.change(screen.getByLabelText('Filtrar por sede'), { target: { value: 'SPS' } })
    expect(screen.queryByText('Ana Prueba')).toBeNull()
    expect(screen.getByText('Beto Prueba')).toBeInTheDocument()
  })

  it('sin coincidencias dice que ninguno coincide', () => {
    montar()
    fireEvent.change(screen.getByLabelText('Buscar colaborador'), { target: { value: 'zzz' } })
    expect(screen.getByText('Ningún colaborador coincide con los filtros.')).toBeInTheDocument()
  })
})
