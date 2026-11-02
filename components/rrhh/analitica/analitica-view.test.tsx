// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AnaliticaView } from './analitica-view'
import type { ResultadoAnalitica } from '@/lib/rrhh/analitica/analitica-server'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))

const par = (actual: number | null, anterior: number | null = null) => ({ actual, anterior })

/** Cuatro personas en la plantilla al cierre (dos al inicio + tres altas - una baja). */
const P = {
  ana: { id: 'e1', nombre: 'Ana Pérez', departamento: 'Operaciones' },
  luis: { id: 'e2', nombre: 'Luis Mejía', departamento: 'Operaciones' },
  carla: { id: 'e3', nombre: 'Carla Ríos', departamento: 'Ventas' },
  pedro: { id: 'e6', nombre: 'Pedro Gómez', departamento: 'Ventas' },
  marco: { id: 'e4', nombre: 'Marco Díaz', departamento: 'Ventas' },
  sofia: { id: 'e5', nombre: 'Sofía Luna', departamento: 'Operaciones' },
}
const enPlantilla = (b: typeof P.ana, ingreso: string) => ({
  ...b, sede: 'TGU', puesto: 'Analista', empresa: 'MPL', tipoContrato: 'permanente', ingreso, antiguedadMeses: 0,
})
const DETALLE: ResultadoAnalitica['detalle'] = {
  plantilla: [
    enPlantilla(P.ana, '2026-05-04'), enPlantilla(P.carla, '2026-05-18'),
    enPlantilla(P.luis, '2026-05-11'), { ...enPlantilla(P.pedro, '2019-03-01'), antiguedadMeses: 86 },
  ],
  altas: [
    { ...P.ana, sede: 'TGU', puesto: 'Analista', empresa: 'MPL', tipoContrato: 'permanente', ingreso: '2026-05-04' },
    { ...P.luis, sede: 'TGU', puesto: 'Analista', empresa: 'MPL', tipoContrato: 'temporal', ingreso: '2026-05-11' },
    { ...P.carla, sede: 'TGU', puesto: 'Vendedora', empresa: 'MPL', tipoContrato: 'permanente', ingreso: '2026-05-18' },
  ],
  bajas: [
    { ...P.marco, sede: 'TGU', puesto: 'Vendedor', empresa: 'MPL', ingreso: '2024-01-15', baja: '2026-05-15', antiguedadMeses: 28 },
  ],
  incompletos: [
    { ...P.sofia, sede: 'TGU', empresa: 'MPL', estadoLaboral: 'activo', ingreso: null, baja: null, falta: 'Sin fecha de ingreso' },
  ],
  ausencias: [
    { ...P.ana, fecha: '2026-05-12', tipo: 'permiso_con_sueldo', cuenta: true },
    { ...P.luis, fecha: '2026-05-13', tipo: 'vacaciones', cuenta: false },
    { ...P.carla, fecha: '2026-05-19', tipo: 'falta_injustificada', cuenta: true },
  ],
  incapacidades: [
    { ...P.pedro, tipo: 'enfermedad', desde: '2026-05-05', hasta: '2026-05-06', dias: 2 },
  ],
  fueraHoy: [{ ...P.ana, tipos: ['permiso_con_sueldo'] }],
  saldos: [
    { ...P.pedro, saldo: 35, venceFecha: null, venceDias: null, masDe30: true, porVencer: false },
    { ...P.luis, saldo: 12, venceFecha: '2026-06-30', venceDias: 41, masDe30: false, porVencer: true },
    { ...P.carla, saldo: 8, venceFecha: '2026-07-15', venceDias: 56, masDe30: false, porVencer: true },
  ],
  contratos: [
    { ...P.pedro, tipoContrato: 'temporal', fin: '2026-05-15', diasRestantes: -5, cubeta: 'vencido' },
    { ...P.luis, tipoContrato: 'temporal', fin: '2026-05-30', diasRestantes: 10, cubeta: '0-30' },
    { ...P.carla, tipoContrato: 'temporal', fin: '2026-06-14', diasRestantes: 25, cubeta: '0-30' },
    { ...P.ana, tipoContrato: 'temporal', fin: '2026-07-04', diasRestantes: 45, cubeta: '31-60' },
  ],
  evaluaciones: [
    // Luis entra solo por "sin firmar más de 30 días": se creó en marzo, fuera del periodo de mayo.
    { ...P.luis, periodo: '2026-1', estado: 'enviada', creada: '2026-03-01', enviada: '2026-03-02', diasDesdeEnvio: 79, sinFirmar30: true, enPeriodo: false },
    { ...P.ana, periodo: '2026-1', estado: 'borrador', creada: '2026-05-05', enviada: null, diasDesdeEnvio: null, sinFirmar30: false, enPeriodo: true },
    { ...P.carla, periodo: '2026-1', estado: 'enviada', creada: '2026-05-10', enviada: '2026-05-12', diasDesdeEnvio: 8, sinFirmar30: false, enPeriodo: true },
    { ...P.pedro, periodo: '2026-1', estado: 'firmada', creada: '2026-05-06', enviada: '2026-05-07', diasDesdeEnvio: 13, sinFirmar30: false, enPeriodo: true },
  ],
  procesos: [
    { ...P.carla, tipo: 'alta', estado: 'abierto', fechaObjetivo: '2026-05-25' },
    { ...P.marco, tipo: 'baja', estado: 'abierto', fechaObjetivo: '2026-05-31' },
  ],
}
const TOTALES = Object.fromEntries(
  Object.entries(DETALLE).map(([k, v]) => [k, v.length]),
) as Record<keyof typeof DETALLE, number>

const DATOS: ResultadoAnalitica = {
  hoy: '2026-05-20',
  rango: { desde: '2026-05-01', hasta: '2026-05-31' },
  anterior: { desde: '2026-03-31', hasta: '2026-04-30' },
  plantilla: {
    inicial: 2, final: 4, altas: par(3, 1), bajas: par(1, 2), rotacion: par(0.3333, 0.2), promedio: par(3, 2),
    antiguedadMeses: 30,
    porDepartamento: [{ clave: 'd1', etiqueta: 'Operaciones', valor: 2 }, { clave: 'd2', etiqueta: 'Ventas', valor: 2 }],
    porSede: [{ clave: 'TGU', etiqueta: 'TGU', valor: 4 }],
    porEmpresa: null, datosIncompletos: 0,
  },
  ausentismo: {
    tasa: par(0.02, 0.03), diasAusencia: par(2, 3), diasHabiles: 21, serie: [{ mes: '2026-05', dias: 2 }],
    porDepartamento: [],
    porTipo: [
      { tipo: 'permiso_con_sueldo', dias: 1, cuenta: true }, { tipo: 'falta_injustificada', dias: 1, cuenta: true },
      { tipo: 'vacaciones', dias: 1, cuenta: false },
    ],
    incapacidades: [{ tipo: 'enfermedad', casos: 1, dias: 2 }],
    fueraHoy: [{ colaborador: 'Ana Pérez', tipos: ['permiso_con_sueldo'] }],
  },
  vacaciones: {
    total: 55, porDepartamento: [], sobreUmbral: 1, porVencer: 2, listaSobreUmbral: [], listaPorVencer: [],
  },
  contratos: {
    vencidos: 1, d30: 2, d60: 1, d90: 0, evaluaciones: { borrador: 1, enviada: 1, firmada: 1 },
    evaluacionesSinFirmar: 1, procesos: { onboarding: 1, offboarding: 1 },
  },
  detalle: DETALLE,
}

beforeEach(() => { push.mockClear(); window.history.replaceState(null, '', '/portales/rrhh/analitica') })

describe('AnaliticaView — periodo', () => {
  it('el botón Trimestre navega al trimestre que contiene a hoy', async () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    await userEvent.click(screen.getByRole('button', { name: 'Trimestre' }))
    expect(push).toHaveBeenCalledTimes(1)
    expect(push.mock.calls[0]![0]).toContain('desde=2026-04-01&hasta=2026-06-30')
  })
  it('el botón del mes vigente está marcado como activo y los demás no', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    expect(screen.getByRole('button', { name: 'Mes' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Trimestre' })).toHaveAttribute('aria-pressed', 'false')
  })
  it('un rango libre no marca ningún botón rápido', () => {
    const libre = { ...DATOS, rango: { desde: '2026-05-02', hasta: '2026-05-31' } }
    render(<AnaliticaView datos={libre} pestanaInicial="plantilla" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    for (const n of ['Mes', 'Trimestre', 'Año']) {
      expect(screen.getByRole('button', { name: n })).toHaveAttribute('aria-pressed', 'false')
    }
  })
  it('cambiar la fecha Desde navega con el nuevo rango', async () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    const desde = screen.getByLabelText('Desde')
    fireEvent.change(desde, { target: { value: '2026-05-10' } })
    expect(push.mock.calls.at(-1)![0]).toContain('desde=2026-05-10&hasta=2026-05-31')
  })
  it('apagar Comparar navega con comparar=0', async () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    await userEvent.click(screen.getByLabelText('Comparar con el periodo anterior'))
    expect(push.mock.calls.at(-1)![0]).toContain('comparar=0')
  })
  it('un valor parcial en Desde no navega y el campo conserva lo escrito', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    const desde = screen.getByLabelText('Desde')
    fireEvent.change(desde, { target: { value: '0002-05-10' } })
    expect(push).not.toHaveBeenCalled()
    expect(desde).toHaveValue('0002-05-10')
  })
  it('un Desde posterior a Hasta no navega', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-06-15' } })
    expect(push).not.toHaveBeenCalled()
  })
  it('un cambio válido navega una sola vez con el nuevo desde', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-05-10' } })
    expect(push).toHaveBeenCalledTimes(1)
    expect(push.mock.calls[0]![0]).toContain('desde=2026-05-10')
  })
  it('al salir del campo con un borrador inválido vuelve al valor del servidor', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    const desde = screen.getByLabelText('Desde')
    fireEvent.change(desde, { target: { value: '0002-05-10' } })
    fireEvent.blur(desde)
    expect(desde).toHaveValue('2026-05-01')
    expect(push).not.toHaveBeenCalled()
  })
  it('cambiar el rango con Ausentismo visible conserva la pestaña en la URL', async () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    await userEvent.click(screen.getByRole('tab', { name: 'Ausentismo' }))
    await userEvent.click(screen.getByRole('button', { name: 'Trimestre' }))
    expect(push.mock.calls.at(-1)![0]).toContain('pestana=ausentismo')
  })
})

describe('AnaliticaView — pestañas y contenido', () => {
  it('cambia de pestaña, lo anuncia y guarda la pestaña en la URL', async () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    await userEvent.click(screen.getByRole('tab', { name: 'Ausentismo' }))
    expect(screen.getByRole('tab', { name: 'Ausentismo' })).toHaveAttribute('aria-selected', 'true')
    expect(window.location.search).toContain('pestana=ausentismo')
  })
  it('la plantilla muestra las altas con su variación en texto', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    const tarjeta = screen.getByRole('group', { name: 'Altas' })
    expect(within(tarjeta).getByText('3')).toBeInTheDocument()
    expect(within(tarjeta).getByText(/▲ \+2/)).toBeInTheDocument()
  })
  it('sin comparar no hay variaciones', () => {
    render(<AnaliticaView datos={{ ...DATOS, anterior: null }} pestanaInicial="plantilla" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    expect(screen.queryByText(/▲|▼/)).toBeNull()
  })
  it('una razón sin base se muestra como raya, no como cero', () => {
    const sinBase = { ...DATOS, plantilla: { ...DATOS.plantilla, rotacion: par(null, null) } }
    render(<AnaliticaView datos={sinBase} pestanaInicial="plantilla" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    expect(within(screen.getByRole('group', { name: 'Rotación' })).getByText('—')).toBeInTheDocument()
  })
  it('avisa de los datos incompletos cuando los hay', () => {
    const sucio = { ...DATOS, plantilla: { ...DATOS.plantilla, datosIncompletos: 2 } }
    render(<AnaliticaView datos={sucio} pestanaInicial="plantilla" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    expect(screen.getByText(/2 personas con fechas/)).toBeInTheDocument()
  })
  it('la pestaña de vacaciones avisa que es una foto de hoy, sin importar el periodo', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="vacaciones" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    expect(screen.getByText(/Foto de hoy/)).toHaveTextContent(
      `Foto de hoy (${DATOS.hoy}): los saldos no dependen del periodo seleccionado.`,
    )
  })
  it('si los saldos no se pudieron calcular, la pestaña de vacaciones lo dice y no pinta ceros', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="vacaciones" aviso={null} detalle={DETALLE} totales={TOTALES} saldosEnError />)
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudieron calcular los saldos de vacaciones')
    expect(screen.queryByText('Días de vacaciones acumulados')).not.toBeInTheDocument()
  })
  it('muestra el aviso de rango corregido', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso="El rango supera los 5 años; se muestra el mes en curso." detalle={DETALLE} totales={TOTALES} />)
    expect(screen.getByRole('status')).toHaveTextContent('supera los 5 años')
  })
  it('lista quién está fuera hoy en la pestaña de ausentismo', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="ausentismo" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    expect(screen.getByText('Ana Pérez')).toBeInTheDocument()
  })
  it('el desglose por empresa solo aparece en el consolidado', () => {
    const { rerender } = render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    expect(screen.queryByText('Por empresa')).toBeNull()
    rerender(<AnaliticaView datos={{ ...DATOS, plantilla: { ...DATOS.plantilla, porEmpresa: [{ clave: 'e1', etiqueta: 'MPL', valor: 12 }] } }} pestanaInicial="plantilla" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    expect(screen.getByText('Por empresa')).toBeInTheDocument()
  })
})

describe('AnaliticaView — las cifras abren su lista', () => {
  const vista = (pestana: 'plantilla' | 'ausentismo' | 'vacaciones' | 'contratos', extra: Partial<{
    datos: ResultadoAnalitica; totales: typeof TOTALES
  }> = {}) => render(
    <AnaliticaView datos={extra.datos ?? DATOS} pestanaInicial={pestana} aviso={null}
                   detalle={DETALLE} totales={extra.totales ?? TOTALES} />,
  )
  /** El botón de una tarjeta, dentro de su grupo con nombre. */
  const cifra = (nombre: string) => within(screen.getByRole('group', { name: nombre })).getByRole('button')
  const lista = (nombre: string) => screen.getByRole('region', { name: nombre })
  const nombresEn = (region: HTMLElement) => within(region).getAllByRole('link').map(a => a.textContent)

  it('Contratos que vencen en 30 días abre su lista con solo la cubeta 0-30 y el nombre enlaza a la ficha', async () => {
    vista('contratos')
    await userEvent.click(cifra('Contratos que vencen en 30 días'))
    const r = lista('Contratos que vencen en 30 días')
    expect(nombresEn(r)).toEqual(['Luis Mejía', 'Carla Ríos'])
    expect(within(r).getByRole('link', { name: 'Luis Mejía' })).toHaveAttribute('href', '/portales/rrhh/colaboradores/e2')
  })

  it('Vencidos sin cerrar muestra solo los vencidos y reemplaza la lista abierta', async () => {
    vista('contratos')
    await userEvent.click(cifra('Contratos que vencen en 30 días'))
    await userEvent.click(cifra('Vencidos sin cerrar'))
    expect(screen.getAllByRole('region')).toHaveLength(1)
    expect(nombresEn(lista('Vencidos sin cerrar'))).toEqual(['Pedro Gómez'])
  })

  it('el texto del buscador no pasa de una lista a otra', async () => {
    vista('contratos')
    await userEvent.click(cifra('Contratos que vencen en 30 días'))
    await userEvent.type(within(lista('Contratos que vencen en 30 días')).getByLabelText('Buscar por nombre'), 'Luis')
    await userEvent.click(cifra('En 31 a 60 días'))
    expect(within(lista('En 31 a 60 días')).getByLabelText('Buscar por nombre')).toHaveValue('')
    expect(nombresEn(lista('En 31 a 60 días'))).toEqual(['Ana Pérez'])
  })

  it('cambiar de pestaña cierra la lista abierta', async () => {
    vista('contratos')
    await userEvent.click(cifra('Vencidos sin cerrar'))
    await userEvent.click(screen.getByRole('tab', { name: 'Ausentismo' }))
    await userEvent.click(screen.getByRole('tab', { name: 'Contratos y desempeño' }))
    expect(screen.queryByRole('region')).toBeNull()
    expect(cifra('Vencidos sin cerrar')).toHaveAttribute('aria-expanded', 'false')
  })

  it('Cerrar cierra la lista', async () => {
    vista('contratos')
    await userEvent.click(cifra('Vencidos sin cerrar'))
    await userEvent.click(within(lista('Vencidos sin cerrar')).getByRole('button', { name: 'Cerrar' }))
    expect(screen.queryByRole('region')).toBeNull()
  })

  it('plantilla: Altas, Bajas y Plantilla al cierre abren cada una su lista', async () => {
    vista('plantilla')
    await userEvent.click(cifra('Altas'))
    expect(nombresEn(lista('Altas'))).toEqual(['Ana Pérez', 'Luis Mejía', 'Carla Ríos'])
    await userEvent.click(cifra('Bajas'))
    expect(nombresEn(lista('Bajas'))).toEqual(['Marco Díaz'])
    await userEvent.click(cifra('Plantilla al cierre'))
    expect(nombresEn(lista('Plantilla al cierre'))).toEqual(['Ana Pérez', 'Carla Ríos', 'Luis Mejía', 'Pedro Gómez'])
  })

  it('el aviso de datos incompletos trae "Ver quiénes", que abre la lista de incompletos', async () => {
    vista('plantilla', { datos: { ...DATOS, plantilla: { ...DATOS.plantilla, datosIncompletos: 1 } } })
    await userEvent.click(screen.getByRole('button', { name: 'Ver quiénes' }))
    const r = lista('Personas con fechas incompletas')
    expect(nombresEn(r)).toEqual(['Sofía Luna'])
    expect(within(r).getByText('Sin fecha de ingreso')).toBeInTheDocument()
  })

  it('ausentismo: Días de ausencia abre solo las que cuentan', async () => {
    vista('ausentismo')
    await userEvent.click(cifra('Días de ausencia'))
    expect(nombresEn(lista('Días de ausencia'))).toEqual(['Ana Pérez', 'Carla Ríos'])
  })

  it('ausentismo: la barra de un tipo abre las ausencias de ese tipo', async () => {
    vista('ausentismo')
    const boton = screen.getByRole('button', { name: /Falta injustificada/ })
    expect(boton).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(boton)
    expect(boton).toHaveAttribute('aria-expanded', 'true')
    expect(nombresEn(screen.getByRole('region'))).toEqual(['Carla Ríos'])
  })

  it('ausentismo: la barra de incapacidades registradas abre las incapacidades de ese tipo', async () => {
    vista('ausentismo')
    await userEvent.click(screen.getByRole('button', { name: /Enfermedad · 1 caso/ }))
    expect(nombresEn(screen.getByRole('region'))).toEqual(['Pedro Gómez'])
  })

  it('ausentismo: Fuera hoy enlaza cada nombre a su ficha', () => {
    vista('ausentismo')
    expect(screen.getByRole('link', { name: 'Ana Pérez' })).toHaveAttribute('href', '/portales/rrhh/colaboradores/e1')
  })

  it('ausentismo: sin nadie fuera hoy lo dice', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="ausentismo" aviso={null}
                          detalle={{ ...DETALLE, fueraHoy: [] }} totales={TOTALES} />)
    expect(screen.getByText('Nadie está fuera hoy.')).toBeInTheDocument()
  })

  it('vacaciones: Con más de 30 días y Por vencer en 90 días abren los saldos filtrados', async () => {
    vista('vacaciones')
    await userEvent.click(cifra('Con más de 30 días'))
    expect(nombresEn(lista('Con más de 30 días'))).toEqual(['Pedro Gómez'])
    await userEvent.click(cifra('Por vencer en 90 días'))
    expect(nombresEn(lista('Por vencer en 90 días'))).toEqual(['Luis Mejía', 'Carla Ríos'])
  })

  it('contratos y desempeño: los estados de evaluación, sin firmar y los procesos abren su lista filtrada', async () => {
    vista('contratos')
    await userEvent.click(cifra('Evaluaciones en borrador'))
    expect(nombresEn(lista('Evaluaciones en borrador'))).toEqual(['Ana Pérez'])
    await userEvent.click(cifra('Evaluaciones enviadas'))
    expect(nombresEn(lista('Evaluaciones enviadas'))).toEqual(['Carla Ríos'])
    await userEvent.click(cifra('Evaluaciones firmadas'))
    expect(nombresEn(lista('Evaluaciones firmadas'))).toEqual(['Pedro Gómez'])
    await userEvent.click(cifra('Sin firmar hace más de 30 días'))
    expect(nombresEn(lista('Sin firmar hace más de 30 días'))).toEqual(['Luis Mejía'])
    await userEvent.click(cifra('Altas en curso'))
    expect(nombresEn(lista('Altas en curso'))).toEqual(['Carla Ríos'])
    await userEvent.click(cifra('Bajas en curso'))
    expect(nombresEn(lista('Bajas en curso'))).toEqual(['Marco Díaz'])
  })

  it('al abrir una lista, la desplaza a la vista (para que el clic no parezca inerte)', async () => {
    const scroll = vi.fn()
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scroll
    try {
      vista('contratos')
      await userEvent.click(cifra('Vencidos sin cerrar'))
      expect(scroll).toHaveBeenCalledTimes(1)
      expect(scroll.mock.contexts[0]).toBe(lista('Vencidos sin cerrar'))
      expect(scroll).toHaveBeenCalledWith({ block: 'nearest', behavior: 'smooth' })
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })

  it('la lista de un estado de evaluación trae solo las del periodo, como la cifra; sin firmar trae también las viejas', async () => {
    vista('contratos')
    const enviadas = cifra('Evaluaciones enviadas')
    expect(within(enviadas).getByText('1')).toBeInTheDocument()
    await userEvent.click(enviadas)
    expect(nombresEn(lista('Evaluaciones enviadas'))).toEqual(['Carla Ríos'])
    await userEvent.click(cifra('Sin firmar hace más de 30 días'))
    expect(nombresEn(lista('Sin firmar hace más de 30 días'))).toEqual(['Luis Mejía'])
  })

  it('si una cifra filtra una lista recortada, avisa que la lista es parcial sin inventar un total', async () => {
    vista('ausentismo', { totales: { ...TOTALES, ausencias: 1500 } })
    await userEvent.click(cifra('Días de ausencia'))
    const aviso = within(lista('Días de ausencia')).getByRole('status')
    expect(aviso).toHaveTextContent('Lista parcial: solo se revisaron las primeras 3 de 1500 filas; el Excel trae todas.')
    expect(aviso).not.toHaveTextContent('Mostrando')
  })

  it('si una lista sin filtro llegó recortada, dice cuántas muestra de cuántas', async () => {
    vista('plantilla', { totales: { ...TOTALES, plantilla: 1500 } })
    await userEvent.click(cifra('Plantilla al cierre'))
    expect(within(lista('Plantilla al cierre')).getByRole('status'))
      .toHaveTextContent('Mostrando 4 de 1500; el Excel trae todas.')
  })

  it('Días de ausencia cuenta días e incapacidades cuenta casos, no personas', async () => {
    vista('ausentismo')
    await userEvent.click(cifra('Días de ausencia'))
    expect(within(lista('Días de ausencia')).getByText('2 días')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Enfermedad · 1 caso/ }))
    expect(within(screen.getByRole('region')).getByText('1 caso')).toBeInTheDocument()
    expect(within(screen.getByRole('region')).queryByText(/persona/)).toBeNull()
  })

  it('una tarjeta abierta cambia su borde, sin dejar el de cerrada', async () => {
    vista('contratos')
    const boton = cifra('Vencidos sin cerrar')
    expect(boton.className).toContain('border-brand-10')
    await userEvent.click(boton)
    expect(boton.className).toContain('border-brand-30')
    expect(boton.className.split(/\s+/)).not.toContain('border-brand-10')
  })

  it('una lista completa y filtrada no avisa de recorte', async () => {
    vista('ausentismo')
    await userEvent.click(cifra('Días de ausencia'))
    expect(within(lista('Días de ausencia')).queryByRole('status')).toBeNull()
  })

  it('una cifra sin personas detrás no es un botón', () => {
    vista('ausentismo')
    expect(within(screen.getByRole('group', { name: 'Días hábiles del periodo' })).queryByRole('button')).toBeNull()
    expect(within(screen.getByRole('group', { name: 'Tasa de ausentismo' })).queryByRole('button')).toBeNull()
  })

  it('Rotación no es un botón', () => {
    vista('plantilla')
    expect(within(screen.getByRole('group', { name: 'Rotación' })).queryByRole('button')).toBeNull()
  })

  it('aria-expanded refleja qué lista está abierta', async () => {
    vista('contratos')
    const d30 = cifra('Contratos que vencen en 30 días')
    const vencidos = cifra('Vencidos sin cerrar')
    expect(d30).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(d30)
    expect(d30).toHaveAttribute('aria-expanded', 'true')
    expect(vencidos).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(vencidos)
    expect(d30).toHaveAttribute('aria-expanded', 'false')
    expect(vencidos).toHaveAttribute('aria-expanded', 'true')
  })

  it('las listas no muestran compensación, salud ni contacto', async () => {
    vista('ausentismo')
    await userEvent.click(screen.getByRole('button', { name: /Enfermedad · 1 caso/ }))
    const texto = screen.getByRole('region').textContent!.toLowerCase()
    for (const palabra of ['salario', 'diagnóstico', 'médico', 'motivo', 'comentario', 'correo', '@']) {
      expect(texto).not.toContain(palabra)
    }
  })
})

describe('AnaliticaView — exportar', () => {
  it('Exportar a Excel es un enlace a la ruta de descarga con el rango y comparar actuales', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="ausentismo" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    const enlace = screen.getByRole('link', { name: 'Exportar a Excel' })
    expect(enlace).toHaveAttribute('href', '/portales/rrhh/analitica/exportar?desde=2026-05-01&hasta=2026-05-31&comparar=1')
    expect(enlace).toHaveAttribute('download')
  })
  it('con comparar apagado el enlace lleva comparar=0', () => {
    render(<AnaliticaView datos={{ ...DATOS, anterior: null }} pestanaInicial="ausentismo" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    expect(screen.getByRole('link', { name: 'Exportar a Excel' }).getAttribute('href')).toContain('comparar=0')
  })
  it('ya no existe el botón Exportar CSV', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="ausentismo" aviso={null} detalle={DETALLE} totales={TOTALES} />)
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).toBeNull()
  })
})
