// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const m = vi.hoisted(() => ({ llamadas: [] as [string, boolean][], respuesta: {} as { error?: string; success?: true }, refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))
vi.mock('@/lib/portal-admin/modulos-actions', () => ({
  setModuloHabilitado: async (id: string, h: boolean) => { m.llamadas.push([id, h]); return m.respuesta },
}))

const { ModulosView } = await import('./modulos-view')

const fila = (o: Partial<Parameters<typeof ModulosView>[0]['filas'][number]> = {}) => ({
  id: 'reclamos', nombre: 'Reclamos', descripcion: 'Gestión de reclamos', icon: 'ClipboardList' as const,
  habilitado: true, actualizadoPor: null, actualizadoEl: null, ...o,
})

beforeEach(() => { m.llamadas = []; m.respuesta = { success: true }; m.refresh.mockClear() })

describe('ModulosView', () => {
  it('cada módulo es un interruptor con su estado', () => {
    render(<ModulosView filas={[fila(), fila({ id: 'rrhh', nombre: 'Recursos Humanos', habilitado: false })]} />)
    expect(screen.getByRole('switch', { name: 'Reclamos: habilitado' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('switch', { name: 'Recursos Humanos: deshabilitado' })).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByText('Deshabilitado')).toBeInTheDocument()
  })

  it('apagar pide confirmación y no escribe hasta que se confirma', async () => {
    render(<ModulosView filas={[fila()]} />)
    fireEvent.click(screen.getByRole('switch'))
    expect(m.llamadas).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Sí, deshabilitar' }))
    await waitFor(() => expect(m.llamadas).toEqual([['reclamos', false]]))
    await waitFor(() => expect(m.refresh).toHaveBeenCalled())
  })

  it('cancelar la confirmación no escribe nada', () => {
    render(<ModulosView filas={[fila()]} />)
    fireEvent.click(screen.getByRole('switch'))
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(m.llamadas).toEqual([])
    expect(screen.getByRole('switch')).toBeInTheDocument()
  })

  it('encender no pide confirmación', async () => {
    render(<ModulosView filas={[fila({ habilitado: false })]} />)
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(m.llamadas).toEqual([['reclamos', true]]))
  })

  it('si la acción falla muestra el error y no refresca', async () => {
    m.respuesta = { error: 'No se pudo guardar el cambio. Intente de nuevo.' }
    render(<ModulosView filas={[fila({ habilitado: false })]} />)
    fireEvent.click(screen.getByRole('switch'))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo guardar')
    expect(m.refresh).not.toHaveBeenCalled()
  })
})
