// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { RondaParaLista } from '@/lib/rrhh/pulse/rondas'
import type { PreguntaPulse } from '@/lib/rrhh/pulse/tipos'
import { RondasView } from './rondas-view'

const m = vi.hoisted(() => ({
  crearRonda: vi.fn(), editarRonda: vi.fn(), duplicarRonda: vi.fn(), abrirRonda: vi.fn(),
  cerrarRonda: vi.fn(), eliminarRonda: vi.fn(), refresh: vi.fn(),
}))
vi.mock('@/lib/rrhh/pulse/admin-actions', () => ({
  crearRonda: m.crearRonda, editarRonda: m.editarRonda, duplicarRonda: m.duplicarRonda,
  abrirRonda: m.abrirRonda, cerrarRonda: m.cerrarRonda, eliminarRonda: m.eliminarRonda,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

const HOY = '2026-10-14'
const base = {
  destino: 'Toda la empresa', departamentoId: null, sede: null, corte: 'departamento' as const, preguntas: 4, mezclada: false,
}
const RONDAS: RondaParaLista[] = [
  { ...base, id: 'r1', nombre: 'Clima de septiembre', estado: 'cerrada', abre: '2026-09-01', cierra: '2026-09-15', participaciones: 18, mezclada: true },
  { ...base, id: 'r2', nombre: 'Clima de octubre', estado: 'abierta', abre: '2026-10-01', cierra: '2026-10-31', participaciones: 3 },
  { ...base, id: 'r3', nombre: 'Clima de noviembre', estado: 'borrador', abre: null, cierra: null, participaciones: 0, corte: 'sede' },
  { ...base, id: 'r4', nombre: 'Clima de agosto', estado: 'cerrada', abre: '2026-08-01', cierra: '2026-08-15', participaciones: 9, corte: 'sede' },
]
const CATALOGO: PreguntaPulse[] = [
  { id: 'p1', texto: 'Me siento parte de mi equipo', tipo: 'escala', categoria: 'Equipo', orden: 1, activo: true },
  { id: 'p2', texto: '¿Qué cambiarías?', tipo: 'abierta', categoria: 'Comentarios', orden: 2, activo: true },
]
const DEPARTAMENTOS = [{ id: 'd1', nombre: 'Operaciones', activo: true }]
const fila = (nombre: string) => screen.getByRole('row', { name: nombre })
const botones = (nombre: string) => within(fila(nombre)).queryAllByRole('button').map(b => b.textContent)

function rrhh(props: Partial<Parameters<typeof RondasView>[0]> = {}) {
  return render(
    <RondasView rondas={RONDAS} administrar departamentos={DEPARTAMENTOS} catalogo={CATALOGO}
                consolidado={false} hoy={HOY} {...props} />,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  for (const f of [m.crearRonda, m.editarRonda, m.duplicarRonda, m.abrirRonda, m.cerrarRonda, m.eliminarRonda]) {
    f.mockResolvedValue({ ok: true })
  }
})

describe('RondasView para la jefatura', () => {
  it('solo ve y enlaza resultados: ni crear, ni abrir, ni cerrar, ni duplicar, ni participación', () => {
    render(<RondasView rondas={RONDAS.slice(0, 2)} administrar={false} departamentos={[]} catalogo={[]} consolidado={false} hoy={HOY} />)
    expect(screen.queryByRole('button', { name: 'Nueva ronda' })).toBeNull()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(screen.queryByRole('columnheader', { name: 'Respondieron' })).toBeNull()
    expect(within(fila('Clima de septiembre')).getByRole('link', { name: 'Ver resultados' }))
      .toHaveAttribute('href', '/portales/rrhh/pulse/r1')
  })

  it('una ronda que no terminó enlaza a "Ver participación"', () => {
    render(<RondasView rondas={RONDAS.slice(0, 2)} administrar={false} departamentos={[]} catalogo={[]} consolidado={false} hoy={HOY} />)
    expect(within(fila('Clima de octubre')).getByRole('link', { name: 'Ver participación' }))
      .toHaveAttribute('href', '/portales/rrhh/pulse/r2')
  })
})

describe('RondasView para RRHH', () => {
  it('cada estado ofrece solo sus acciones, y ninguna reabre ni devuelve a borrador', () => {
    rrhh()
    expect(botones('Clima de noviembre')).toEqual(['Editar', 'Abrir', 'Duplicar', 'Eliminar'])
    expect(botones('Clima de octubre')).toEqual(['Cerrar', 'Duplicar'])
    expect(botones('Clima de septiembre')).toEqual(['Duplicar'])
    expect(botones('Clima de agosto')).toEqual(['Reintentar mezcla', 'Duplicar'])
    expect(screen.queryByRole('button', { name: /Reabrir/ })).toBeNull()
    expect(within(fila('Clima de noviembre')).queryByRole('link')).toBeNull()
  })

  it('muestra las fechas abreviadas, no en ISO, en una sola línea', () => {
    rrhh()
    const octubre = fila('Clima de octubre')
    const celda = within(octubre).getByText('1–31 oct 2026')
    expect(celda).toHaveClass('whitespace-nowrap')
    expect(octubre.textContent).not.toContain('2026-10-01')
    expect(within(fila('Clima de noviembre')).getByText('Sin fechas')).toBeInTheDocument()
  })

  it('abrir pide confirmación, llama a la acción con la ronda y refresca', async () => {
    rrhh()
    await userEvent.click(within(fila('Clima de noviembre')).getByRole('button', { name: 'Abrir' }))
    expect(window.confirm).toHaveBeenCalled()
    expect(m.abrirRonda).toHaveBeenCalledWith('r3')
    expect(m.refresh).toHaveBeenCalled()
    expect(await screen.findByRole('status')).toHaveTextContent('Ronda abierta')
  })

  it('si se cancela la confirmación no pasa nada', async () => {
    vi.mocked(window.confirm).mockReturnValue(false)
    rrhh()
    await userEvent.click(within(fila('Clima de octubre')).getByRole('button', { name: 'Cerrar' }))
    expect(m.cerrarRonda).not.toHaveBeenCalled()
  })

  it('eliminar un borrador pide confirmación', async () => {
    vi.mocked(window.confirm).mockReturnValue(false)
    rrhh()
    await userEvent.click(within(fila('Clima de noviembre')).getByRole('button', { name: 'Eliminar' }))
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('No se puede deshacer'))
    expect(m.eliminarRonda).not.toHaveBeenCalled()
  })

  it('si la mezcla falla al cerrar, el aviso del servidor queda a la vista como advertencia', async () => {
    m.cerrarRonda.mockResolvedValue({ ok: true, aviso: 'La encuesta se cerró, pero las respuestas aún no se mezclaron' })
    rrhh()
    await userEvent.click(within(fila('Clima de octubre')).getByRole('button', { name: 'Cerrar' }))
    const alerta = await screen.findByRole('alert')
    expect(alerta).toHaveTextContent('La encuesta se cerró, pero las respuestas aún no se mezclaron')
    expect(screen.queryByRole('status')).toBeNull()
    expect(m.refresh).toHaveBeenCalled()
  })

  it('"Reintentar mezcla" vuelve a llamar al cierre, que es idempotente', async () => {
    rrhh()
    await userEvent.click(within(fila('Clima de agosto')).getByRole('button', { name: 'Reintentar mezcla' }))
    expect(m.cerrarRonda).toHaveBeenCalledWith('r4')
  })

  it('un segundo clic mientras la acción corre no la repite', async () => {
    m.duplicarRonda.mockReturnValue(new Promise(() => {}))
    rrhh()
    const boton = within(fila('Clima de septiembre')).getByRole('button', { name: 'Duplicar' })
    await userEvent.click(boton)
    await userEvent.click(boton)
    expect(m.duplicarRonda).toHaveBeenCalledTimes(1)
  })

  it('crear manda las preguntas en el orden del catálogo y el corte por departamento por defecto', async () => {
    rrhh()
    await userEvent.click(screen.getByRole('button', { name: 'Nueva ronda' }))
    const form = screen.getByRole('form', { name: 'Nueva ronda' })
    expect(within(form).getByRole('radio', { name: 'Departamento' })).toBeChecked()
    expect(within(form).getByText(/No se puede cambiar después de abrir la ronda/)).toBeInTheDocument()
    await userEvent.type(within(form).getByRole('textbox', { name: 'Nombre' }), 'Clima de diciembre')
    await userEvent.click(within(form).getByRole('checkbox', { name: /¿Qué cambiarías\?/ }))
    await userEvent.click(within(form).getByRole('checkbox', { name: /Me siento parte de mi equipo/ }))
    await userEvent.click(within(form).getByRole('button', { name: 'Crear ronda' }))
    expect(m.crearRonda).toHaveBeenCalledWith({
      nombre: 'Clima de diciembre', abre: '', cierra: '', departamentoId: '', sede: '', corte: 'departamento',
      preguntaIds: ['p1', 'p2'],
    })
  })

  it('crear con corte por sede lo manda así', async () => {
    rrhh()
    await userEvent.click(screen.getByRole('button', { name: 'Nueva ronda' }))
    const form = screen.getByRole('form', { name: 'Nueva ronda' })
    await userEvent.type(within(form).getByRole('textbox', { name: 'Nombre' }), 'Por sede')
    await userEvent.click(within(form).getByRole('radio', { name: 'Sede' }))
    await userEvent.click(within(form).getByRole('checkbox', { name: /Me siento parte de mi equipo/ }))
    await userEvent.click(within(form).getByRole('button', { name: 'Crear ronda' }))
    expect(m.crearRonda).toHaveBeenCalledWith(expect.objectContaining({ corte: 'sede' }))
  })

  it('un error al crear se muestra y lo escrito se conserva', async () => {
    m.crearRonda.mockResolvedValue({ ok: false, error: 'Elige al menos una pregunta' })
    rrhh()
    await userEvent.click(screen.getByRole('button', { name: 'Nueva ronda' }))
    const form = screen.getByRole('form', { name: 'Nueva ronda' })
    await userEvent.type(within(form).getByRole('textbox', { name: 'Nombre' }), 'Clima de diciembre')
    await userEvent.click(within(form).getByRole('button', { name: 'Crear ronda' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Elige al menos una pregunta')
    expect(screen.getByRole('textbox', { name: 'Nombre' })).toHaveValue('Clima de diciembre')
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('editar un borrador no ofrece cambiar las preguntas y conserva su corte', async () => {
    rrhh()
    await userEvent.click(within(fila('Clima de noviembre')).getByRole('button', { name: 'Editar' }))
    const form = screen.getByRole('form', { name: 'Editar Clima de noviembre' })
    expect(within(form).queryAllByRole('checkbox')).toHaveLength(0)
    expect(within(form).getByRole('radio', { name: 'Sede' })).toBeChecked()
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }))
    expect(m.editarRonda).toHaveBeenCalledWith('r3', {
      nombre: 'Clima de noviembre', abre: '', cierra: '', departamentoId: '', sede: '', corte: 'sede',
    })
  })

  it('un error de la acción se muestra', async () => {
    m.abrirRonda.mockResolvedValue({ ok: false, error: 'La ronda necesita al menos una pregunta de escala o de eNPS' })
    rrhh()
    await userEvent.click(within(fila('Clima de noviembre')).getByRole('button', { name: 'Abrir' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('La ronda necesita al menos una pregunta de escala o de eNPS')
  })
})

describe('una ronda abierta cuyo cierre ya pasó', () => {
  const TERMINADA: RondaParaLista = {
    ...base, id: 'r6', nombre: 'Clima vencido', estado: 'abierta', abre: '2026-10-01', cierra: '2026-10-10', participaciones: 7,
  }

  it('se lista como "Terminada", enlaza a resultados y ofrece reintentar la mezcla', async () => {
    rrhh({ rondas: [TERMINADA] })
    const f = fila('Clima vencido')
    expect(within(f).getByText('Terminada')).toBeInTheDocument()
    expect(within(f).queryByText('Abierta')).toBeNull()
    expect(within(f).getByRole('link', { name: 'Ver resultados' })).toBeInTheDocument()
    expect(botones('Clima vencido')).toEqual(['Cerrar', 'Reintentar mezcla', 'Duplicar'])
    await userEvent.click(within(f).getByRole('button', { name: 'Reintentar mezcla' }))
    expect(m.cerrarRonda).toHaveBeenCalledWith('r6')
  })

  it('si ya se mezcló, no ofrece reintentar', () => {
    rrhh({ rondas: [{ ...TERMINADA, mezclada: true }] })
    expect(botones('Clima vencido')).toEqual(['Cerrar', 'Duplicar'])
  })

  it('el día del cierre todavía es "Abierta"', () => {
    rrhh({ rondas: [{ ...TERMINADA, cierra: HOY }] })
    expect(within(fila('Clima vencido')).getByText('Abierta')).toBeInTheDocument()
    expect(botones('Clima vencido')).toEqual(['Cerrar', 'Duplicar'])
  })
})

describe('las preguntas de una ronda nueva, por categoría', () => {
  const POR_CATEGORIA: PreguntaPulse[] = [
    { id: 'g1', texto: 'Me siento parte de mi equipo', tipo: 'escala', categoria: 'Equipo', orden: 1, activo: true },
    { id: 's1', texto: 'Mi sede tiene lo necesario', tipo: 'escala', categoria: 'Por sede', orden: 2, activo: true },
    { id: 'g2', texto: 'Mi jefe me escucha', tipo: 'escala', categoria: 'equipo', orden: 3, activo: true },
    { id: 'x1', texto: '¿Algo más?', tipo: 'abierta', categoria: '', orden: 4, activo: true },
    { id: 's2', texto: 'La sede está limpia', tipo: 'escala', categoria: 'Por sede', orden: 5, activo: true },
  ]

  async function abrirFormulario() {
    rrhh({ catalogo: POR_CATEGORIA })
    await userEvent.click(screen.getByRole('button', { name: 'Nueva ronda' }))
    return screen.getByRole('form', { name: 'Nueva ronda' })
  }
  const grupo = (form: HTMLElement, nombre: string) => within(form).getByRole('group', { name: nombre })
  const casillas = (el: HTMLElement) => within(el).getAllByRole('checkbox') as HTMLInputElement[]

  it('muestra un encabezado por categoría, con sus preguntas, y las sin categoría al final', async () => {
    const form = await abrirFormulario()
    expect(within(form).getAllByRole('heading').map(h => h.textContent)).toEqual(['Equipo', 'Por sede', 'Sin categoría'])
    expect(casillas(grupo(form, 'Equipo')).map(c => c.closest('label')!.textContent))
      .toEqual([expect.stringContaining('Me siento parte'), expect.stringContaining('Mi jefe me escucha')])
    expect(casillas(grupo(form, 'Sin categoría'))).toHaveLength(1)
  })

  it('un grupo de una sola pregunta no ofrece "Marcar todas" ni cuenta: basta la casilla', async () => {
    const form = await abrirFormulario()
    const sin = grupo(form, 'Sin categoría')
    expect(within(sin).queryByRole('button')).toBeNull()
    await userEvent.click(within(sin).getByRole('checkbox'))
    expect(within(sin).getByRole('checkbox')).toBeChecked()
    expect(within(sin).queryByText(/de 1/)).toBeNull()
    expect(within(grupo(form, 'Equipo')).getByRole('button', { name: /^Marcar todas/ })).toBeInTheDocument()
  })

  it('"Marcar todas" marca solo las del grupo, y entonces pasa a "Quitar todas"', async () => {
    const form = await abrirFormulario()
    const sede = grupo(form, 'Por sede')
    await userEvent.click(within(sede).getByRole('button', { name: 'Marcar todas las preguntas de «Por sede»' }))
    expect(casillas(sede).every(c => c.checked)).toBe(true)
    expect([...casillas(grupo(form, 'Equipo')), ...casillas(grupo(form, 'Sin categoría'))].some(c => c.checked)).toBe(false)
    const quitar = within(sede).getByRole('button', { name: 'Quitar todas las preguntas de «Por sede»' })
    expect(quitar).toHaveTextContent('Quitar todas')
    await userEvent.click(quitar)
    expect(casillas(sede).some(c => c.checked)).toBe(false)
    expect(within(sede).getByRole('button', { name: /^Marcar todas/ })).toHaveTextContent('Marcar todas')
  })

  it('quitar todas de un grupo no desmarca las de otro', async () => {
    const form = await abrirFormulario()
    await userEvent.click(within(grupo(form, 'Equipo')).getByRole('checkbox', { name: /Mi jefe me escucha/ }))
    const sede = grupo(form, 'Por sede')
    await userEvent.click(within(sede).getByRole('button', { name: /^Marcar todas/ }))
    await userEvent.click(within(sede).getByRole('button', { name: /^Quitar todas/ }))
    expect(within(grupo(form, 'Equipo')).getByRole('checkbox', { name: /Mi jefe me escucha/ })).toBeChecked()
  })

  it('con algunas marcadas, el grupo dice cuántas de cuántas y sigue ofreciendo "Marcar todas"', async () => {
    const form = await abrirFormulario()
    const equipo = grupo(form, 'Equipo')
    expect(within(equipo).queryByText(/de 2/)).toBeNull()
    await userEvent.click(within(equipo).getByRole('checkbox', { name: /Mi jefe me escucha/ }))
    expect(within(equipo).getByText('1 de 2')).toBeInTheDocument()
    expect(within(equipo).getByRole('button', { name: /^Marcar todas/ })).toBeInTheDocument()
    await userEvent.click(within(equipo).getByRole('button', { name: /^Marcar todas/ }))
    expect(within(equipo).getByText('2 de 2')).toBeInTheDocument()
  })

  it('crear manda las elegidas en el orden del catálogo, no en el de los grupos ni en el de los clics', async () => {
    const form = await abrirFormulario()
    await userEvent.type(within(form).getByRole('textbox', { name: 'Nombre' }), 'Clima por sede')
    await userEvent.click(within(grupo(form, 'Sin categoría')).getByRole('checkbox'))
    await userEvent.click(within(grupo(form, 'Por sede')).getByRole('button', { name: /^Marcar todas/ }))
    await userEvent.click(within(grupo(form, 'Equipo')).getByRole('checkbox', { name: /Mi jefe me escucha/ }))
    await userEvent.click(within(form).getByRole('button', { name: 'Crear ronda' }))
    expect(m.crearRonda).toHaveBeenCalledWith(expect.objectContaining({ preguntaIds: ['s1', 'g2', 'x1', 's2'] }))
  })
})

describe('RondasView en el consolidado', () => {
  it('no deja crear, duplicar ni editar, y dice por qué', () => {
    rrhh({ consolidado: true })
    expect(screen.getByRole('button', { name: 'Nueva ronda' })).toBeDisabled()
    expect(screen.getByText('Elige una empresa para crear una ronda')).toBeInTheDocument()
    expect(screen.queryAllByRole('button', { name: 'Duplicar' })).toHaveLength(0)
    expect(screen.queryAllByRole('button', { name: 'Editar' })).toHaveLength(0)
    expect(botones('Clima de octubre')).toEqual(['Cerrar'])
    expect(botones('Clima de noviembre')).toEqual(['Abrir', 'Eliminar'])
    expect(screen.queryByRole('form')).toBeNull()
  })
})

describe('el departamento de un borrador', () => {
  const DEPTOS = [
    { id: 'd1', nombre: 'Operaciones', activo: true },
    { id: 'd2', nombre: 'Archivo', activo: false },
  ]
  const BORRADOR: RondaParaLista = {
    ...base, id: 'r5', nombre: 'Clima de Archivo', estado: 'borrador', abre: null, cierra: null,
    participaciones: 0, departamentoId: 'd2', destino: 'Archivo',
  }

  it('al editar, su departamento actual sigue en el selector aunque esté inactivo, y se reenvía tal cual', async () => {
    rrhh({ rondas: [BORRADOR], departamentos: DEPTOS })
    await userEvent.click(within(fila('Clima de Archivo')).getByRole('button', { name: 'Editar' }))
    const form = screen.getByRole('form', { name: 'Editar Clima de Archivo' })
    const selector = within(form).getByRole('combobox', { name: 'Departamento' })
    expect(selector).toHaveValue('d2')
    expect(within(selector).getByRole('option', { name: /Archivo/ })).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }))
    expect(m.editarRonda).toHaveBeenCalledWith('r5', expect.objectContaining({ departamentoId: 'd2' }))
  })

  it('al crear, un departamento inactivo no se ofrece', async () => {
    rrhh({ rondas: [BORRADOR], departamentos: DEPTOS })
    await userEvent.click(screen.getByRole('button', { name: 'Nueva ronda' }))
    const form = screen.getByRole('form', { name: 'Nueva ronda' })
    const selector = within(form).getByRole('combobox', { name: 'Departamento' })
    expect(within(selector).queryByRole('option', { name: /Archivo/ })).toBeNull()
    expect(within(selector).getByRole('option', { name: 'Operaciones' })).toBeInTheDocument()
  })
})

describe('la tabla de rondas', () => {
  const VARIAS: RondaParaLista[] = [
    ...RONDAS,
    { ...base, id: 'r7', nombre: 'Pulso de Operaciones', estado: 'cerrada', abre: '2026-07-01', cierra: '2026-07-10',
      participaciones: 6, mezclada: true, destino: 'Operaciones', departamentoId: 'd1', corte: 'sede' },
  ]
  const filtros = () => screen.getByRole('search', { name: 'Filtrar rondas' })
  const combo = (nombre: string) => within(filtros()).getByRole('combobox', { name: nombre })
  const opciones = (nombre: string) => within(combo(nombre)).getAllByRole('option').map(o => o.textContent)
  const nombresDeFilas = () => screen.getAllByRole('row').slice(1).map(f => f.getAttribute('aria-label'))

  it('ya no tiene la columna "Resultados por", y Destino sigue', () => {
    rrhh()
    expect(screen.queryByRole('columnheader', { name: 'Resultados por' })).toBeNull()
    expect(screen.getByRole('columnheader', { name: 'Destino' })).toBeInTheDocument()
  })

  it('el estado se dice con texto y con color: cerrada verde, abierta azul, borrador gris, terminada ámbar', () => {
    rrhh({ rondas: [...RONDAS, { ...RONDAS[1]!, id: 'r9', nombre: 'Clima vencido', cierra: '2026-10-10' }] })
    const chip = (ronda: string, texto: string) => within(fila(ronda)).getByText(texto)
    expect(chip('Clima de septiembre', 'Cerrada')).toHaveClass('bg-success-10')
    expect(chip('Clima de octubre', 'Abierta')).toHaveClass('bg-info-10')
    expect(chip('Clima de noviembre', 'Borrador')).toHaveClass('bg-ink-10')
    expect(chip('Clima vencido', 'Terminada')).toHaveClass('bg-warning-10')
  })

  it('los botones de acción tienen el mismo tamaño mínimo y alto táctil, y van centrados', () => {
    rrhh()
    const acciones = [
      ...within(fila('Clima de noviembre')).getAllByRole('button'),
      ...within(fila('Clima de octubre')).getAllByRole('link'),
    ]
    for (const a of acciones) expect(a).toHaveClass('min-w-36', 'min-h-11', 'md:min-h-0')
    expect(within(fila('Clima de noviembre')).getByRole('button', { name: 'Editar' }).parentElement).toHaveClass('justify-center')
  })

  it('los filtros ofrecen solo lo que hay en las rondas, con "Todos" primero', () => {
    rrhh({ rondas: VARIAS })
    expect(opciones('Estado')).toEqual(['Todos', 'Borrador', 'Abierta', 'Cerrada'])
    expect(opciones('Destino')).toEqual(['Todos', 'Operaciones', 'Toda la empresa'])
    expect(opciones('Resultados por')).toEqual(['Todos', 'Departamento', 'Sede'])
    expect(screen.getByText('Mostrando 5 de 5 rondas')).toBeInTheDocument()
    expect(within(filtros()).queryByRole('button', { name: 'Limpiar filtros' })).toBeNull()
  })

  it('los filtros se combinan con Y, cuentan lo que se ve y se limpian de una vez', async () => {
    rrhh({ rondas: VARIAS })
    await userEvent.selectOptions(combo('Estado'), 'cerrada')
    expect(nombresDeFilas()).toEqual(['Clima de septiembre', 'Clima de agosto', 'Pulso de Operaciones'])
    await userEvent.selectOptions(combo('Resultados por'), 'sede')
    expect(nombresDeFilas()).toEqual(['Clima de agosto', 'Pulso de Operaciones'])
    await userEvent.selectOptions(combo('Destino'), 'Operaciones')
    expect(nombresDeFilas()).toEqual(['Pulso de Operaciones'])
    expect(screen.getByText('Mostrando 1 de 5 rondas')).toBeInTheDocument()
    await userEvent.click(within(filtros()).getByRole('button', { name: 'Limpiar filtros' }))
    expect(nombresDeFilas()).toHaveLength(5)
    expect(combo('Estado')).toHaveValue('')
  })

  it('el buscador filtra por nombre, sin tildes ni mayúsculas, y sin resultados lo dice', async () => {
    rrhh({ rondas: VARIAS })
    const buscar = within(filtros()).getByRole('searchbox', { name: 'Buscar por nombre' })
    await userEvent.type(buscar, 'PULSO')
    expect(nombresDeFilas()).toEqual(['Pulso de Operaciones'])
    await userEvent.type(buscar, ' xyz')
    expect(screen.getByText('Ninguna ronda coincide con los filtros.')).toBeInTheDocument()
    expect(screen.getByText('Mostrando 0 de 5 rondas')).toBeInTheDocument()
  })

  it('los filtros no se pierden al editar ni tras una acción que refresca', async () => {
    rrhh({ rondas: VARIAS })
    await userEvent.selectOptions(combo('Estado'), 'borrador')
    await userEvent.click(within(fila('Clima de noviembre')).getByRole('button', { name: 'Editar' }))
    await userEvent.click(within(screen.getByRole('form', { name: 'Editar Clima de noviembre' })).getByRole('button', { name: 'Cancelar' }))
    await userEvent.click(within(fila('Clima de noviembre')).getByRole('button', { name: 'Duplicar' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Copia creada en borrador')
    expect(combo('Estado')).toHaveValue('borrador')
    expect(nombresDeFilas()).toEqual(['Clima de noviembre'])
  })

  it('con más de 20 rondas muestra 20 y "Ver más" suma las siguientes', async () => {
    const muchas = Array.from({ length: 45 }, (_, i): RondaParaLista => ({
      ...base, id: `m${i}`, nombre: `Ronda ${i + 1}`, estado: 'borrador', abre: null, cierra: null, participaciones: 0,
    }))
    rrhh({ rondas: muchas })
    expect(nombresDeFilas()).toHaveLength(20)
    expect(screen.getByText('Mostrando 20 de 45 rondas')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ver más (25 restantes)' }))
    expect(nombresDeFilas()).toHaveLength(40)
    await userEvent.click(screen.getByRole('button', { name: /^Ver más/ }))
    expect(nombresDeFilas()).toHaveLength(45)
    expect(screen.queryByRole('button', { name: /^Ver más/ })).toBeNull()
  })

  it('cambiar un filtro vuelve a la primera página', async () => {
    const muchas = Array.from({ length: 45 }, (_, i): RondaParaLista => ({
      ...base, id: `m${i}`, nombre: `Ronda ${i + 1}`, estado: i < 30 ? 'borrador' : 'cerrada',
      abre: null, cierra: null, participaciones: 0,
    }))
    rrhh({ rondas: muchas })
    await userEvent.click(screen.getByRole('button', { name: /^Ver más/ }))
    expect(nombresDeFilas()).toHaveLength(40)
    await userEvent.selectOptions(combo('Estado'), 'borrador')
    expect(nombresDeFilas()).toHaveLength(20)
  })
})
