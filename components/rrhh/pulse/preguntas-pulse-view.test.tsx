// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PreguntaPulse } from '@/lib/rrhh/pulse/tipos'
import { PreguntasPulseView } from './preguntas-pulse-view'

const m = vi.hoisted(() => ({ guardarPreguntaPulse: vi.fn(), activarPreguntaPulse: vi.fn(), refresh: vi.fn() }))
vi.mock('@/lib/rrhh/pulse/admin-actions', () => ({
  guardarPreguntaPulse: m.guardarPreguntaPulse, activarPreguntaPulse: m.activarPreguntaPulse,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

const PREGUNTAS: PreguntaPulse[] = [
  { id: 'p1', texto: 'Me siento parte de mi equipo', tipo: 'escala', categoria: 'Equipo', orden: 1, activo: true },
  { id: 'p2', texto: 'Pregunta vieja', tipo: 'abierta', categoria: '', orden: 2, activo: false },
]

beforeEach(() => {
  vi.clearAllMocks()
  m.guardarPreguntaPulse.mockResolvedValue({ ok: true })
  m.activarPreguntaPulse.mockResolvedValue({ ok: true })
})

describe('PreguntasPulseView', () => {
  it('lista las preguntas con su tipo y marca las desactivadas', () => {
    render(<PreguntasPulseView preguntas={PREGUNTAS} />)
    const activa = screen.getByRole('listitem', { name: 'Me siento parte de mi equipo' })
    expect(within(activa).getByText(/Escala 1 a 5/)).toBeInTheDocument()
    const vieja = screen.getByRole('listitem', { name: 'Pregunta vieja' })
    expect(within(vieja).getByText(/Desactivada/)).toBeInTheDocument()
    expect(within(vieja).getByRole('button', { name: /^Activar/ })).toBeInTheDocument()
  })

  it('los botones de cada pregunta nombran la pregunta', () => {
    render(<PreguntasPulseView preguntas={PREGUNTAS} />)
    expect(screen.getByRole('button', { name: 'Desactivar «Me siento parte de mi equipo»' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Activar «Pregunta vieja»' })).toBeInTheDocument()
  })

  it('agregar una pregunta manda los cuatro campos', async () => {
    render(<PreguntasPulseView preguntas={PREGUNTAS} />)
    const form = screen.getByRole('form', { name: 'Nueva pregunta' })
    await userEvent.type(within(form).getByRole('textbox', { name: 'Texto de la pregunta' }), '¿Recomendarías MPL?')
    await userEvent.selectOptions(within(form).getByRole('combobox', { name: 'Tipo' }), 'enps')
    await userEvent.type(within(form).getByRole('combobox', { name: 'Categoría' }), 'Recomendación')
    const orden = within(form).getByRole('spinbutton', { name: 'Orden' })
    await userEvent.clear(orden)
    await userEvent.type(orden, '5')
    await userEvent.click(within(form).getByRole('button', { name: 'Agregar pregunta' }))
    expect(m.guardarPreguntaPulse).toHaveBeenCalledWith(null, {
      texto: '¿Recomendarías MPL?', tipo: 'enps', categoria: 'Recomendación', orden: 5,
    })
    expect(m.refresh).toHaveBeenCalled()
  })

  it('el formulario cuenta los caracteres contra el máximo', async () => {
    render(<PreguntasPulseView preguntas={PREGUNTAS} />)
    const form = screen.getByRole('form', { name: 'Nueva pregunta' })
    await userEvent.type(within(form).getByRole('textbox', { name: 'Texto de la pregunta' }), 'Hola')
    expect(within(form).getByText('4/300')).toBeInTheDocument()
  })

  it('desactivar llama a la acción con la pregunta y el estado nuevo', async () => {
    render(<PreguntasPulseView preguntas={PREGUNTAS} />)
    const activa = screen.getByRole('listitem', { name: 'Me siento parte de mi equipo' })
    await userEvent.click(within(activa).getByRole('button', { name: /^Desactivar/ }))
    expect(m.activarPreguntaPulse).toHaveBeenCalledWith('p1', false)
  })

  it('activar una desactivada la vuelve a activar', async () => {
    render(<PreguntasPulseView preguntas={PREGUNTAS} />)
    const vieja = screen.getByRole('listitem', { name: 'Pregunta vieja' })
    await userEvent.click(within(vieja).getByRole('button', { name: /^Activar/ }))
    expect(m.activarPreguntaPulse).toHaveBeenCalledWith('p2', true)
  })

  it('editar guarda sobre la misma pregunta', async () => {
    render(<PreguntasPulseView preguntas={PREGUNTAS} />)
    const activa = screen.getByRole('listitem', { name: 'Me siento parte de mi equipo' })
    await userEvent.click(within(activa).getByRole('button', { name: /^Editar/ }))
    const form = screen.getByRole('form', { name: 'Editar Me siento parte de mi equipo' })
    const texto = within(form).getByRole('textbox', { name: 'Texto de la pregunta' })
    await userEvent.clear(texto)
    await userEvent.type(texto, 'Me siento parte de mi área')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }))
    expect(m.guardarPreguntaPulse).toHaveBeenCalledWith('p1', {
      texto: 'Me siento parte de mi área', tipo: 'escala', categoria: 'Equipo', orden: 1,
    })
  })

  it('un error de la acción se muestra', async () => {
    m.activarPreguntaPulse.mockResolvedValue({ ok: false, error: 'Solo RRHH administra el Pulse' })
    render(<PreguntasPulseView preguntas={PREGUNTAS} />)
    const activa = screen.getByRole('listitem', { name: 'Me siento parte de mi equipo' })
    await userEvent.click(within(activa).getByRole('button', { name: /^Desactivar/ }))
    expect(await screen.findByRole('status')).toHaveTextContent('Solo RRHH administra el Pulse')
  })

  it('un error al guardar se muestra y no borra lo escrito', async () => {
    m.guardarPreguntaPulse.mockResolvedValue({ ok: false, error: 'La pregunta necesita un texto' })
    render(<PreguntasPulseView preguntas={PREGUNTAS} />)
    const form = screen.getByRole('form', { name: 'Nueva pregunta' })
    const texto = within(form).getByRole('textbox', { name: 'Texto de la pregunta' })
    await userEvent.type(texto, 'Algo')
    await userEvent.click(within(form).getByRole('button', { name: 'Agregar pregunta' }))
    expect(await screen.findByRole('status')).toHaveTextContent('La pregunta necesita un texto')
    expect(texto).toHaveValue('Algo')
    expect(m.refresh).not.toHaveBeenCalled()
  })

  describe('por categoría', () => {
    const VARIAS: PreguntaPulse[] = [
      { id: 'a', texto: 'Sin etiqueta', tipo: 'abierta', categoria: '', orden: 0, activo: true },
      { id: 'b', texto: 'Mi sede tiene lo necesario', tipo: 'escala', categoria: 'por sede ', orden: 4, activo: true },
      { id: 'c', texto: 'Mi jefe me escucha', tipo: 'escala', categoria: 'Equipo', orden: 1, activo: true },
      { id: 'd', texto: 'La sede está limpia', tipo: 'escala', categoria: 'Por sede', orden: 2, activo: true },
    ]

    it('agrupa con un encabezado por categoría, en orden, y las sin categoría al final', () => {
      render(<PreguntasPulseView preguntas={VARIAS} />)
      const titulos = screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent)
      expect(titulos).toEqual(['Equipo', 'Por sede', 'Sin categoría', 'Nueva pregunta'])
      const sede = screen.getByRole('group', { name: 'Por sede' })
      expect(within(sede).getAllByRole('listitem').map(li => li.getAttribute('aria-label')))
        .toEqual(['La sede está limpia', 'Mi sede tiene lo necesario'])
      expect(within(screen.getByRole('group', { name: 'Sin categoría' })).getByRole('listitem', { name: 'Sin etiqueta' }))
        .toBeInTheDocument()
    })

    it('la categoría ofrece como sugerencias las que ya existen', () => {
      render(<PreguntasPulseView preguntas={VARIAS} />)
      const campo = within(screen.getByRole('form', { name: 'Nueva pregunta' })).getByRole('combobox', { name: 'Categoría' })
      const lista = document.getElementById(campo.getAttribute('list') ?? '')
      expect(lista?.tagName).toBe('DATALIST')
      expect([...lista!.querySelectorAll('option')].map(o => o.getAttribute('value'))).toEqual(['Equipo', 'Por sede'])
    })

    it('si lo escrito coincide con una existente salvo mayúsculas o tildes, manda la existente', async () => {
      render(<PreguntasPulseView preguntas={VARIAS} />)
      const form = screen.getByRole('form', { name: 'Nueva pregunta' })
      await userEvent.type(within(form).getByRole('textbox', { name: 'Texto de la pregunta' }), 'Otra')
      await userEvent.type(within(form).getByRole('combobox', { name: 'Categoría' }), '  POR SEDE ')
      await userEvent.click(within(form).getByRole('button', { name: 'Agregar pregunta' }))
      expect(m.guardarPreguntaPulse).toHaveBeenCalledWith(null, expect.objectContaining({ categoria: 'Por sede' }))
    })
  })

  it('no se envía dos veces mientras la primera sigue en curso', async () => {
    let terminar: (v: { ok: true }) => void = () => {}
    m.guardarPreguntaPulse.mockReturnValue(new Promise(r => { terminar = r }))
    render(<PreguntasPulseView preguntas={PREGUNTAS} />)
    const form = screen.getByRole('form', { name: 'Nueva pregunta' })
    await userEvent.type(within(form).getByRole('textbox', { name: 'Texto de la pregunta' }), 'Algo')
    const boton = within(form).getByRole('button', { name: 'Agregar pregunta' })
    await userEvent.click(boton)
    await userEvent.click(boton)
    expect(m.guardarPreguntaPulse).toHaveBeenCalledTimes(1)
    terminar({ ok: true })
  })
})
