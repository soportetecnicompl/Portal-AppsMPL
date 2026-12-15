// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Las acciones del servidor y los hijos pesados no son lo que se prueba acá: la cabecera y las pestañas.
vi.mock('@/lib/rrhh/actions', () => ({ asignarDepartamento: vi.fn(), asignarPuesto: vi.fn() }))
vi.mock('@/lib/rrhh/expediente-actions', () => ({
  guardarContacto: vi.fn(), guardarCorreoPersonal: vi.fn(), guardarIdentidad: vi.fn(),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => '/' }))
vi.mock('./documentos-drop', () => ({ DocumentosDrop: () => <div>documentos</div> }))
vi.mock('./detalle-view', () => ({ DetalleView: () => <div>detalle</div> }))
vi.mock('@/components/rrhh/contrato-documento-panel', () => ({ ContratoDocumentoPanel: () => <div /> }))

const { FichaView } = await import('./ficha-view')

const colaborador = {
  id: 'c1', first_name: 'Ana', last_name: 'Pérez', email: 'ana.perez@example.com', status: 'active',
  departamento_id: null, puesto_id: null, sede: 'TGU', start_date: '2021-03-12',
} as unknown as Parameters<typeof FichaView>[0]['colaborador']

const props = (over: Partial<Parameters<typeof FichaView>[0]> = {}): Parameters<typeof FichaView>[0] => ({
  colaborador, departamentos: [], puestos: [], expediente: null, contratos: [], movimientos: [],
  equipos: [], licencias: [], documentos: [], dependientes: [], educacion: [], empleos: [],
  hoy: '2026-12-11', costo: { total: 0, salarioAnual: null, licenciasAnual: 0, equipoAnual: 0, parcial: true },
  puedeVerCompensacion: false, puedeEditar: false, puedeEditarContacto: false, correoPersonal: '',
  puedeEliminar: false, contratoDocumento: null, contratoVistaPrevia: null, hayPlantillaContrato: false,
  esPropio: false, consolidado: false, ...over,
} as Parameters<typeof FichaView>[0])

describe('FichaView: cabecera y pestañas', () => {
  it('muestra el nombre y el estado como barra segmentada', () => {
    render(<FichaView {...props()} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Ana Pérez' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Estado: Activo' })).toBeInTheDocument()
  })

  it('una persona inactiva lo dice en la barra', () => {
    render(<FichaView {...props({ colaborador: { ...colaborador, status: 'inactive' } as typeof colaborador })} />)
    expect(screen.getByRole('img', { name: 'Estado: Inactivo' })).toBeInTheDocument()
  })

  it('la pestaña activa se marca con el acento y cambia al pulsar otra', async () => {
    render(<FichaView {...props()} />)
    const expediente = screen.getByRole('button', { name: /^Datos/ })
    expect(expediente).toHaveClass('border-accent', 'text-accent')
    const documentos = screen.getByRole('button', { name: /Documentos/ })
    expect(documentos).not.toHaveClass('border-accent')
    await userEvent.click(documentos)
    expect(documentos).toHaveClass('border-accent', 'text-accent')
    expect(expediente).not.toHaveClass('border-accent')
  })

  it('los bloques de ausencias y desempeño van en su pestaña y los procesos bajo el encabezado', async () => {
    render(<FichaView {...props({ procesos: <p>PROCESOS</p>, ausencias: <p>AUSENCIAS</p>, desempeno: <p>DESEMPENO</p> })} />)
    expect(screen.getByText('PROCESOS')).toBeInTheDocument()
    expect(screen.queryByText('AUSENCIAS')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /^Ausencias/ }))
    expect(screen.getByText('AUSENCIAS')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^Desempeño/ }))
    expect(screen.getByText('DESEMPENO')).toBeInTheDocument()
  })

  it('quien abre su propia ficha ve «Mi expediente» y las pestañas «Mis…»', () => {
    render(<FichaView {...props({ esPropio: true })} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Mi expediente' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Mis datos/ })).toBeInTheDocument()
  })

  it('el colaborador no ve la tarjeta de costo en su propia ficha; RRHH sí, también la suya', () => {
    const { unmount } = render(<FichaView {...props({ esPropio: true, puedeEditar: false })} />)
    expect(screen.queryByText(/Costo anual/)).toBeNull()
    unmount()
    render(<FichaView {...props({ esPropio: true, puedeEditar: true })} />)
    expect(screen.getByText(/Costo anual/)).toBeInTheDocument()
  })

  it('con la ficha de otra persona la tarjeta de costo se ve', () => {
    render(<FichaView {...props({ esPropio: false, puedeEditar: false })} />)
    expect(screen.getByText(/Costo anual/)).toBeInTheDocument()
  })

  it('sin permiso de compensación no hay pestaña de contrato', () => {
    render(<FichaView {...props({ puedeVerCompensacion: false })} />)
    expect(screen.queryByRole('button', { name: /^Contrato/ })).toBeNull()
  })
})
