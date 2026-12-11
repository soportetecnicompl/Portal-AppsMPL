// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SeccionDelBanco } from '@/lib/rrhh/evaluaciones/banco-server'
import { BancoView } from './banco-view'

const m = vi.hoisted(() => ({
  guardarSeccion: vi.fn(), activarSeccion: vi.fn(), guardarPreguntaBanco: vi.fn(),
  activarPreguntaBanco: vi.fn(), moverPreguntaBanco: vi.fn(), moverSeccionBanco: vi.fn(), refresh: vi.fn(),
}))
vi.mock('@/lib/rrhh/evaluaciones/banco-actions', () => ({
  guardarSeccion: m.guardarSeccion, activarSeccion: m.activarSeccion, guardarPreguntaBanco: m.guardarPreguntaBanco,
  activarPreguntaBanco: m.activarPreguntaBanco, moverPreguntaBanco: m.moverPreguntaBanco,
  moverSeccionBanco: m.moverSeccionBanco,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

const base = {
  seccionId: 's1', activo: true, versionId: 'v', version: 1, textoOtro: '', niveles: [] as string[],
  obligatoria: true, permiteSinInfo: false,
}
const SECCIONES: SeccionDelBanco[] = [{
  id: 's1', nombre: 'Liderazgo', orden: 1, activo: true,
  preguntas: [
    { ...base, id: 'p1', orden: 1, texto: 'Comunica con claridad', tipo: 'niveles', niveles: ['Nunca', 'A veces', 'Siempre'],
      aplicaAuto: true, aplicaLider: true, aplicaEquipo: false },
    { ...base, id: 'p2', orden: 2, texto: 'Comenta algo más', tipo: 'texto', obligatoria: false,
      aplicaAuto: false, aplicaLider: false, aplicaEquipo: true },
    { ...base, id: 'p3', orden: 3, texto: 'Pregunta vieja', tipo: 'escala5', activo: false,
      aplicaAuto: true, aplicaLider: false, aplicaEquipo: false },
  ],
}]

beforeEach(() => {
  vi.clearAllMocks()
  for (const k of ['guardarSeccion', 'activarSeccion', 'guardarPreguntaBanco', 'activarPreguntaBanco', 'moverPreguntaBanco', 'moverSeccionBanco'] as const) {
    m[k].mockResolvedValue({ ok: true })
  }
})

describe('BancoView', () => {
  it('muestra secciones y preguntas con sus etiquetas Auto / Líder / Equipo', () => {
    render(<BancoView secciones={SECCIONES} />)
    expect(screen.getByRole('heading', { name: /Liderazgo/ })).toBeInTheDocument()
    const p1 = screen.getByRole('listitem', { name: 'Comunica con claridad' })
    expect(within(p1).getByText('Auto')).toBeInTheDocument()
    expect(within(p1).getByText('Líder')).toBeInTheDocument()
    expect(within(p1).queryByText('Equipo')).not.toBeInTheDocument()
    const p2 = screen.getByRole('listitem', { name: 'Comenta algo más' })
    expect(within(p2).getByText('Equipo')).toBeInTheDocument()
    expect(within(p2).queryByText('Auto')).not.toBeInTheDocument()
  })

  it('Desactivar llama a activarPreguntaBanco(id, false) y refresca', async () => {
    render(<BancoView secciones={SECCIONES} />)
    const p1 = screen.getByRole('listitem', { name: 'Comunica con claridad' })
    await userEvent.click(within(p1).getByRole('button', { name: /^Desactivar/ }))
    expect(m.activarPreguntaBanco).toHaveBeenCalledWith('p1', false)
    expect(m.refresh).toHaveBeenCalled()
  })

  it('la pregunta desactivada se ve atenuada y ofrece Activar', async () => {
    render(<BancoView secciones={SECCIONES} />)
    const p3 = screen.getByRole('listitem', { name: 'Pregunta vieja' })
    expect(p3.className).toMatch(/opacity-60/)
    expect(within(p3).getByText(/Desactivada/)).toBeInTheDocument()
    await userEvent.click(within(p3).getByRole('button', { name: /^Activar/ }))
    expect(m.activarPreguntaBanco).toHaveBeenCalledWith('p3', true)
  })

  it('Subir y Bajar llaman a moverPreguntaBanco', async () => {
    render(<BancoView secciones={SECCIONES} />)
    const p2 = screen.getByRole('listitem', { name: 'Comenta algo más' })
    await userEvent.click(within(p2).getByRole('button', { name: /^Subir/ }))
    expect(m.moverPreguntaBanco).toHaveBeenCalledWith('p2', 'arriba')
    await userEvent.click(within(p2).getByRole('button', { name: /^Bajar/ }))
    expect(m.moverPreguntaBanco).toHaveBeenCalledWith('p2', 'abajo')
  })

  it('niveles repetidos muestran el error de validarPregunta y no llaman a la acción', async () => {
    render(<BancoView secciones={SECCIONES} />)
    const form = screen.getByRole('form', { name: 'Nueva pregunta en Liderazgo' })
    await userEvent.type(within(form).getByRole('textbox', { name: 'Texto de la pregunta' }), '¿Escucha?')
    await userEvent.type(within(form).getByRole('textbox', { name: 'Nivel 1' }), 'Siempre')
    await userEvent.type(within(form).getByRole('textbox', { name: 'Nivel 2' }), 'siempre')
    await userEvent.click(within(form).getByRole('button', { name: 'Agregar pregunta' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Los niveles no pueden repetirse')
    expect(m.guardarPreguntaBanco).not.toHaveBeenCalled()
  })

  it('un formulario válido manda la entrada completa a guardarPreguntaBanco', async () => {
    render(<BancoView secciones={SECCIONES} />)
    const form = screen.getByRole('form', { name: 'Nueva pregunta en Liderazgo' })
    await userEvent.type(within(form).getByRole('textbox', { name: 'Texto de la pregunta' }), '¿Escucha?')
    await userEvent.type(within(form).getByRole('textbox', { name: 'Nivel 1' }), 'Nunca')
    await userEvent.type(within(form).getByRole('textbox', { name: 'Nivel 2' }), 'Siempre')
    await userEvent.click(within(form).getByRole('checkbox', { name: 'Auto' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Agregar pregunta' }))
    expect(m.guardarPreguntaBanco).toHaveBeenCalledWith(null, expect.objectContaining({
      seccionId: 's1', texto: '¿Escucha?', tipo: 'niveles', niveles: ['Nunca', 'Siempre'], aplicaAuto: true,
    }))
    expect(m.refresh).toHaveBeenCalled()
  })

  it('con tipo texto se oculta «sin información» y se manda en false', async () => {
    render(<BancoView secciones={SECCIONES} />)
    const form = screen.getByRole('form', { name: 'Nueva pregunta en Liderazgo' })
    await userEvent.click(within(form).getByRole('checkbox', { name: /Permite sin información/ }))
    await userEvent.selectOptions(within(form).getByRole('combobox', { name: 'Tipo de respuesta' }), 'texto')
    expect(within(form).queryByRole('checkbox', { name: /Permite sin información/ })).not.toBeInTheDocument()
    await userEvent.type(within(form).getByRole('textbox', { name: 'Texto de la pregunta' }), 'Comentarios')
    await userEvent.click(within(form).getByRole('checkbox', { name: 'Equipo' }))
    await userEvent.click(within(form).getByRole('checkbox', { name: 'Obligatoria' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Agregar pregunta' }))
    expect(m.guardarPreguntaBanco).toHaveBeenCalledWith(null, expect.objectContaining({
      tipo: 'texto', permiteSinInfo: false, niveles: [],
    }))
  })

  it('el editor de niveles agrega y quita filas entre 2 y 6', async () => {
    render(<BancoView secciones={SECCIONES} />)
    const form = screen.getByRole('form', { name: 'Nueva pregunta en Liderazgo' })
    expect(within(form).getAllByRole('textbox', { name: /^Nivel \d/ })).toHaveLength(2)
    for (let i = 0; i < 6; i++) {
      const b = within(form).queryByRole('button', { name: 'Agregar nivel' })
      if (b && !(b as HTMLButtonElement).disabled) await userEvent.click(b)
    }
    expect(within(form).getAllByRole('textbox', { name: /^Nivel \d/ })).toHaveLength(6)
    expect(within(form).getByRole('button', { name: 'Agregar nivel' })).toBeDisabled()
    await userEvent.click(within(form).getByRole('button', { name: 'Quitar nivel 6' }))
    expect(within(form).getAllByRole('textbox', { name: /^Nivel \d/ })).toHaveLength(5)
  })

  it('muestra el error de una acción', async () => {
    m.activarPreguntaBanco.mockResolvedValue({ ok: false, error: 'Solo RRHH administra las evaluaciones' })
    render(<BancoView secciones={SECCIONES} />)
    const p1 = screen.getByRole('listitem', { name: 'Comunica con claridad' })
    await userEvent.click(within(p1).getByRole('button', { name: /^Desactivar/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Solo RRHH administra')
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('Editar y Guardar manda la entrada exacta a guardarPreguntaBanco(id, entrada)', async () => {
    render(<BancoView secciones={SECCIONES} />)
    const p1 = screen.getByRole('listitem', { name: 'Comunica con claridad' })
    await userEvent.click(within(p1).getByRole('button', { name: /^Editar/ }))
    const form = within(p1).getByRole('form')
    const texto = within(form).getByRole('textbox', { name: 'Texto de la pregunta' })
    await userEvent.clear(texto)
    await userEvent.type(texto, 'Comunica mejor')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }))
    expect(m.guardarPreguntaBanco).toHaveBeenCalledWith('p1', {
      seccionId: 's1', texto: 'Comunica mejor', textoOtro: '', tipo: 'niveles', niveles: ['Nunca', 'A veces', 'Siempre'],
      obligatoria: true, permiteSinInfo: false, aplicaAuto: true, aplicaLider: true, aplicaEquipo: false,
    })
    expect(m.refresh).toHaveBeenCalled()
  })

  it('Editar y Cancelar descarta sin llamar a la acción', async () => {
    render(<BancoView secciones={SECCIONES} />)
    const p1 = screen.getByRole('listitem', { name: 'Comunica con claridad' })
    await userEvent.click(within(p1).getByRole('button', { name: /^Editar/ }))
    await userEvent.click(within(p1).getByRole('button', { name: 'Cancelar' }))
    expect(m.guardarPreguntaBanco).not.toHaveBeenCalled()
    expect(within(p1).queryByRole('form')).not.toBeInTheDocument()
  })

  it('las acciones de sección llaman a moverSeccionBanco y activarSeccion', async () => {
    render(<BancoView secciones={[...SECCIONES, { ...SECCIONES[0]!, id: 's2', nombre: 'Equipo', preguntas: [] }]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Bajar sección Liderazgo' }))
    expect(m.moverSeccionBanco).toHaveBeenCalledWith('s1', 'abajo')
    await userEvent.click(screen.getByRole('button', { name: 'Subir sección Equipo' }))
    expect(m.moverSeccionBanco).toHaveBeenCalledWith('s2', 'arriba')
    await userEvent.click(screen.getByRole('button', { name: 'Desactivar sección Liderazgo' }))
    expect(m.activarSeccion).toHaveBeenCalledWith('s1', false)
  })

  it('crear una sección llama a guardarSeccion(null, { nombre })', async () => {
    render(<BancoView secciones={SECCIONES} />)
    const form = screen.getByRole('form', { name: 'Nueva sección' })
    await userEvent.type(within(form).getByRole('textbox', { name: 'Nombre de la sección' }), 'Comunicación')
    await userEvent.click(within(form).getByRole('button', { name: 'Agregar sección' }))
    expect(m.guardarSeccion).toHaveBeenCalledWith(null, { nombre: 'Comunicación' })
    expect(m.refresh).toHaveBeenCalled()
  })

  it('Renombrar abre el campo con el nombre, Guardar llama a guardarSeccion(id, { nombre })', async () => {
    render(<BancoView secciones={SECCIONES} />)
    await userEvent.click(screen.getByRole('button', { name: 'Renombrar sección Liderazgo' }))
    const campo = screen.getByRole('textbox', { name: 'Nuevo nombre de la sección' })
    expect(campo).toHaveValue('Liderazgo')
    await userEvent.clear(campo)
    await userEvent.type(campo, 'Liderazgo y mando')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(m.guardarSeccion).toHaveBeenCalledWith('s1', { nombre: 'Liderazgo y mando' })
    expect(m.refresh).toHaveBeenCalled()
  })

  it('Renombrar muestra el error de la acción y Cancelar descarta', async () => {
    m.guardarSeccion.mockResolvedValue({ ok: false, error: 'Ya existe una sección con ese nombre' })
    render(<BancoView secciones={SECCIONES} />)
    await userEvent.click(screen.getByRole('button', { name: 'Renombrar sección Liderazgo' }))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe una sección')
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('textbox', { name: 'Nuevo nombre de la sección' })).not.toBeInTheDocument()
    expect(m.refresh).not.toHaveBeenCalled()
  })
})
