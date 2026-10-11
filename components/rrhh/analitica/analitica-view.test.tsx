// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AnaliticaView } from './analitica-view'
import type { ResultadoAnalitica } from '@/lib/rrhh/analitica/analitica-server'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))

const par = (actual: number | null, anterior: number | null = null) => ({ actual, anterior })

const DATOS: ResultadoAnalitica = {
  hoy: '2026-05-20',
  rango: { desde: '2026-05-01', hasta: '2026-05-31' },
  anterior: { desde: '2026-03-31', hasta: '2026-04-30' },
  plantilla: {
    inicial: 10, final: 12, altas: par(3, 1), bajas: par(1, 2), rotacion: par(0.0909, 0.2), promedio: par(11, 10),
    antiguedadMeses: 30,
    porDepartamento: [{ clave: 'd1', etiqueta: 'Operaciones', valor: 8 }],
    porSede: [{ clave: 'TGU', etiqueta: 'TGU', valor: 12 }],
    porEmpresa: null, datosIncompletos: 0,
  },
  ausentismo: {
    tasa: par(0.02, 0.03), diasAusencia: par(10, 12), diasHabiles: 21, serie: [{ mes: '2026-05', dias: 10 }],
    porDepartamento: [], porTipo: [], incapacidades: [], fueraHoy: [{ colaborador: 'Ana Pérez', tipos: ['permiso_con_sueldo'] }],
  },
  vacaciones: {
    total: 120, porDepartamento: [], sobreUmbral: 1, porVencer: 2, listaSobreUmbral: [], listaPorVencer: [],
  },
  contratos: {
    vencidos: 0, d30: 2, d60: 1, d90: 0, evaluaciones: { borrador: 1, enviada: 2, firmada: 3 },
    evaluacionesSinFirmar: 1, procesos: { onboarding: 1, offboarding: 0 },
  },
  detalle: {
    plantilla: [], altas: [], bajas: [], incompletos: [], ausencias: [], incapacidades: [],
    fueraHoy: [], saldos: [], contratos: [], evaluaciones: [], procesos: [],
  },
  nombresDePersonas: {},
}

beforeEach(() => { push.mockClear(); window.history.replaceState(null, '', '/portales/rrhh/analitica') })

describe('AnaliticaView — periodo', () => {
  it('el botón Trimestre navega al trimestre que contiene a hoy', async () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    await userEvent.click(screen.getByRole('button', { name: 'Trimestre' }))
    expect(push).toHaveBeenCalledTimes(1)
    expect(push.mock.calls[0]![0]).toContain('desde=2026-04-01&hasta=2026-06-30')
  })
  it('el botón del mes vigente está marcado como activo y los demás no', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    expect(screen.getByRole('button', { name: 'Mes' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Trimestre' })).toHaveAttribute('aria-pressed', 'false')
  })
  it('un rango libre no marca ningún botón rápido', () => {
    const libre = { ...DATOS, rango: { desde: '2026-05-02', hasta: '2026-05-31' } }
    render(<AnaliticaView datos={libre} pestanaInicial="plantilla" aviso={null} />)
    for (const n of ['Mes', 'Trimestre', 'Año']) {
      expect(screen.getByRole('button', { name: n })).toHaveAttribute('aria-pressed', 'false')
    }
  })
  it('cambiar la fecha Desde navega con el nuevo rango', async () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    const desde = screen.getByLabelText('Desde')
    fireEvent.change(desde, { target: { value: '2026-05-10' } })
    expect(push.mock.calls.at(-1)![0]).toContain('desde=2026-05-10&hasta=2026-05-31')
  })
  it('apagar Comparar navega con comparar=0', async () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    await userEvent.click(screen.getByLabelText('Comparar con el periodo anterior'))
    expect(push.mock.calls.at(-1)![0]).toContain('comparar=0')
  })
  it('un valor parcial en Desde no navega y el campo conserva lo escrito', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    const desde = screen.getByLabelText('Desde')
    fireEvent.change(desde, { target: { value: '0002-05-10' } })
    expect(push).not.toHaveBeenCalled()
    expect(desde).toHaveValue('0002-05-10')
  })
  it('un Desde posterior a Hasta no navega', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-06-15' } })
    expect(push).not.toHaveBeenCalled()
  })
  it('un cambio válido navega una sola vez con el nuevo desde', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-05-10' } })
    expect(push).toHaveBeenCalledTimes(1)
    expect(push.mock.calls[0]![0]).toContain('desde=2026-05-10')
  })
  it('al salir del campo con un borrador inválido vuelve al valor del servidor', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    const desde = screen.getByLabelText('Desde')
    fireEvent.change(desde, { target: { value: '0002-05-10' } })
    fireEvent.blur(desde)
    expect(desde).toHaveValue('2026-05-01')
    expect(push).not.toHaveBeenCalled()
  })
  it('cambiar el rango con Ausentismo visible conserva la pestaña en la URL', async () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    await userEvent.click(screen.getByRole('tab', { name: 'Ausentismo' }))
    await userEvent.click(screen.getByRole('button', { name: 'Trimestre' }))
    expect(push.mock.calls.at(-1)![0]).toContain('pestana=ausentismo')
  })
})

describe('AnaliticaView — pestañas y contenido', () => {
  it('cambia de pestaña, lo anuncia y guarda la pestaña en la URL', async () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    await userEvent.click(screen.getByRole('tab', { name: 'Ausentismo' }))
    expect(screen.getByRole('tab', { name: 'Ausentismo' })).toHaveAttribute('aria-selected', 'true')
    expect(window.location.search).toContain('pestana=ausentismo')
  })
  it('la plantilla muestra las altas con su variación en texto', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    const tarjeta = screen.getByRole('group', { name: 'Altas' })
    expect(within(tarjeta).getByText('3')).toBeInTheDocument()
    expect(within(tarjeta).getByText(/▲ \+2/)).toBeInTheDocument()
  })
  it('sin comparar no hay variaciones', () => {
    render(<AnaliticaView datos={{ ...DATOS, anterior: null }} pestanaInicial="plantilla" aviso={null} />)
    expect(screen.queryByText(/▲|▼/)).toBeNull()
  })
  it('una razón sin base se muestra como raya, no como cero', () => {
    const sinBase = { ...DATOS, plantilla: { ...DATOS.plantilla, rotacion: par(null, null) } }
    render(<AnaliticaView datos={sinBase} pestanaInicial="plantilla" aviso={null} />)
    expect(within(screen.getByRole('group', { name: 'Rotación' })).getByText('—')).toBeInTheDocument()
  })
  it('avisa de los datos incompletos cuando los hay', () => {
    const sucio = { ...DATOS, plantilla: { ...DATOS.plantilla, datosIncompletos: 2 } }
    render(<AnaliticaView datos={sucio} pestanaInicial="plantilla" aviso={null} />)
    expect(screen.getByText(/2 personas con fechas/)).toBeInTheDocument()
  })
  it('la pestaña de vacaciones avisa que es una foto de hoy, sin importar el periodo', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="vacaciones" aviso={null} />)
    expect(screen.getByText(/Foto de hoy/)).toHaveTextContent(
      `Foto de hoy (${DATOS.hoy}): los saldos no dependen del periodo seleccionado.`,
    )
  })
  it('muestra el aviso de rango corregido', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso="El rango supera los 5 años; se muestra el mes en curso." />)
    expect(screen.getByRole('status')).toHaveTextContent('supera los 5 años')
  })
  it('lista quién está fuera hoy en la pestaña de ausentismo', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="ausentismo" aviso={null} />)
    expect(screen.getByText('Ana Pérez')).toBeInTheDocument()
  })
  it('el desglose por empresa solo aparece en el consolidado', () => {
    const { rerender } = render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    expect(screen.queryByText('Por empresa')).toBeNull()
    rerender(<AnaliticaView datos={{ ...DATOS, plantilla: { ...DATOS.plantilla, porEmpresa: [{ clave: 'e1', etiqueta: 'MPL', valor: 12 }] } }} pestanaInicial="plantilla" aviso={null} />)
    expect(screen.getByText('Por empresa')).toBeInTheDocument()
  })
})

vi.mock('@/lib/csv', async orig => ({ ...(await orig<typeof import('@/lib/csv')>()), descargarCsv: vi.fn() }))

describe('AnaliticaView — exportar', () => {
  it('Exportar CSV descarga la pestaña visible con su nombre', async () => {
    const { descargarCsv } = await import('@/lib/csv')
    vi.mocked(descargarCsv).mockClear()
    render(<AnaliticaView datos={DATOS} pestanaInicial="ausentismo" aviso={null} />)
    await userEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }))
    expect(descargarCsv).toHaveBeenCalledTimes(1)
    const [nombre, contenido] = vi.mocked(descargarCsv).mock.calls[0]!
    expect(nombre).toBe('analitica-ausentismo-2026-05-01-a-2026-05-31.csv')
    expect(contenido.split('\r\n')[0]).toBe('Indicador,Detalle,Periodo,Valor')
  })
})
