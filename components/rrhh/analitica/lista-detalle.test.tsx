// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ListaDetalle } from './lista-detalle'
import type { ColumnaDeLista } from '@/lib/rrhh/analitica/listas'

interface Fila { id: string; nombre: string; fin: string | null; dias: number }
const columnas: ColumnaDeLista<Fila>[] = [
  { encabezado: 'Nombre', tipo: 'texto', valor: f => f.nombre },
  { encabezado: 'Fecha de fin', tipo: 'fecha', valor: f => f.fin },
  { encabezado: 'Días', tipo: 'numero', valor: f => f.dias },
]
const filas: Fila[] = [
  { id: 'a1', nombre: 'Ana Pérez', fin: '2026-03-25', dias: 5 },
  { id: 'b2', nombre: 'Beto Ruiz', fin: null, dias: 0 },
  { id: 'c3', nombre: 'Carla Soto', fin: '2026-04-01', dias: 12 },
]
const base = { titulo: 'Contratos que vencen en 30 días', columnas, filas, total: 3, onCerrar: () => {} }

describe('ListaDetalle', () => {
  it('muestra el título, el número de personas y una fila por persona', () => {
    render(<ListaDetalle {...base} />)
    expect(screen.getByRole('region', { name: 'Contratos que vencen en 30 días' })).toBeInTheDocument()
    expect(screen.getByText('3 personas')).toBeInTheDocument()
    expect(screen.getAllByRole('row')).toHaveLength(4) // encabezado + 3
  })
  it('el nombre es un enlace a la ficha del colaborador', () => {
    render(<ListaDetalle {...base} />)
    expect(screen.getByRole('link', { name: 'Ana Pérez' })).toHaveAttribute('href', '/portales/rrhh/colaboradores/a1')
    expect(screen.getByRole('link', { name: 'Carla Soto' })).toHaveAttribute('href', '/portales/rrhh/colaboradores/c3')
  })
  it('las celdas vacías muestran una raya, no "null"', () => {
    render(<ListaDetalle {...base} />)
    const fila = screen.getByRole('row', { name: /Beto Ruiz/ })
    expect(within(fila).getByText('—')).toBeInTheDocument()
    expect(screen.queryByText('null')).toBeNull()
  })
  it('el buscador filtra por nombre sin distinguir mayúsculas ni acentos', async () => {
    render(<ListaDetalle {...base} />)
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar por nombre' }), 'perez')
    expect(screen.getByRole('link', { name: 'Ana Pérez' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Beto Ruiz' })).toBeNull()
    expect(screen.getByText('1 de 3 personas')).toBeInTheDocument()
  })
  it('sin coincidencias muestra un estado vacío', async () => {
    render(<ListaDetalle {...base} />)
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar por nombre' }), 'zzz')
    expect(screen.getByText('Nadie coincide con la búsqueda.')).toBeInTheDocument()
  })
  it('una lista vacía muestra el estado vacío', () => {
    render(<ListaDetalle {...base} filas={[]} total={0} />)
    expect(screen.getByText('Nadie en esta lista.')).toBeInTheDocument()
  })
  it('avisa cuando la lista está recortada', () => {
    render(<ListaDetalle {...base} total={1500} />)
    expect(screen.getByText(/Mostrando 3 de 1500; el Excel trae todas\./)).toBeInTheDocument()
  })
  it('un aviso propio reemplaza el texto de recorte', () => {
    render(<ListaDetalle {...base} total={1500} aviso="Lista parcial: otra cosa." />)
    expect(screen.getByRole('status')).toHaveTextContent('Lista parcial: otra cosa.')
    expect(screen.queryByText(/Mostrando/)).toBeNull()
  })
  it('cuenta con la unidad que se le pasa, también al buscar', async () => {
    render(<ListaDetalle {...base} unidad={['día', 'días']} />)
    expect(screen.getByText('3 días')).toBeInTheDocument()
    expect(screen.queryByText(/personas/)).toBeNull()
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar por nombre' }), 'perez')
    expect(screen.getByText('1 de 3 días')).toBeInTheDocument()
  })
  it('usa el singular de la unidad con una sola fila', () => {
    render(<ListaDetalle {...base} filas={[filas[0]!]} total={1} unidad={['caso', 'casos']} />)
    expect(screen.getByText('1 caso')).toBeInTheDocument()
  })
  it('el botón Cerrar llama a onCerrar', async () => {
    const onCerrar = vi.fn()
    render(<ListaDetalle {...base} onCerrar={onCerrar} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(onCerrar).toHaveBeenCalledTimes(1)
  })
  it('las fechas se muestran como día/mes/año', () => {
    render(<ListaDetalle {...base} />)
    expect(screen.getByText('25/03/2026')).toBeInTheDocument()
  })
})
