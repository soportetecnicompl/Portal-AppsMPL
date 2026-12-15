// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react'

const m = vi.hoisted(() => ({
  guardarVersionTexto: vi.fn(),
  crearPlantillaLibre: vi.fn(),
  vistaPreviaTexto: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock('@/lib/plantillas/actions', () => ({
  guardarVersionTexto: m.guardarVersionTexto,
  crearPlantillaLibre: m.crearPlantillaLibre,
  vistaPreviaTexto: m.vistaPreviaTexto,
}))
vi.mock('@/lib/plantillas/aplicar-actions', () => ({ aplicarPlantilla: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

import { EditorPlantillas } from './editor-plantilla'
import type { PlantillaTexto } from '@/lib/plantillas/server'
import type { PersonaAplicable } from '@/lib/plantillas/aplicar-server'

const HOJA: PlantillaTexto = {
  codigo: 'hoja_responsabilidad_equipos',
  titulo: 'Hoja de responsabilidad de equipos',
  texto: 'Yo, {{persona_nombre}}, recibo:\n\n{{equipos}}',
  version: 3,
  deSistema: true,
  versiones: [],
}
const LIBRE: PlantillaTexto = {
  codigo: 'libre_carta', titulo: 'Carta', texto: 'Hola {{persona_nombre}}', version: 1, deSistema: false, versiones: [],
}
const VACIA: PlantillaTexto = { ...HOJA, texto: '', version: 0 }

const pintar = (plantillas: PlantillaTexto[] = [HOJA, LIBRE], personas?: PersonaAplicable[] | null) =>
  render(<EditorPlantillas plantillas={plantillas} personas={personas} />)
const texto = () => screen.getByLabelText('Texto de la plantilla') as HTMLTextAreaElement
const titulo = () => screen.getByLabelText('Título') as HTMLInputElement
const guardar = () => screen.getByRole('button', { name: /guardar nueva versión/i }) as HTMLButtonElement

beforeEach(() => {
  Object.values(m).forEach(f => f.mockReset())
})
afterEach(cleanup)

describe('lista', () => {
  it('muestra título, versión activa y si es de sistema o libre', () => {
    pintar([HOJA, LIBRE, { ...HOJA, codigo: 'libre_otra', titulo: 'Otra', version: 0, deSistema: false }])
    expect(screen.getByRole('button', { name: /Hoja de responsabilidad de equipos/ }).textContent).toMatch(/Versión 3[^]*De sistema/)
    expect(screen.getByRole('button', { name: /Carta/ }).textContent).toMatch(/Versión 1[^]*Libre/)
    expect(screen.getByRole('button', { name: /Otra/ }).textContent).toMatch(/Sin texto/)
  })

  it('tiene el enlace a Firmas para los PDF subidos', () => {
    pintar()
    const a = screen.getByRole('link', { name: /PDF subidos: se administran en Firmas/ })
    expect(a.getAttribute('href')).toBe('/portales/rrhh/firmas')
  })

  it('al elegir otra plantilla carga su texto', () => {
    pintar()
    fireEvent.click(screen.getByRole('button', { name: /Carta/ }))
    expect(texto().value).toBe('Hola {{persona_nombre}}')
    expect(titulo().value).toBe('Carta')
  })
})

describe('editor', () => {
  it('sin cambios, guardar está deshabilitado', () => {
    pintar()
    expect(guardar().disabled).toBe(true)
  })

  it('al cambiar el texto válido se habilita y guarda la versión, avisa y refresca', async () => {
    m.guardarVersionTexto.mockResolvedValue({ ok: true, version: 4 })
    pintar()
    fireEvent.change(texto(), { target: { value: 'Yo, {{persona_nombre}}, recibo:\n\n{{equipos}}\n\nGracias' } })
    expect(guardar().disabled).toBe(false)
    await act(async () => { fireEvent.click(guardar()) })
    expect(m.guardarVersionTexto).toHaveBeenCalledWith(
      'hoja_responsabilidad_equipos', 'Hoja de responsabilidad de equipos',
      'Yo, {{persona_nombre}}, recibo:\n\n{{equipos}}\n\nGracias',
    )
    expect(screen.getByRole('status').textContent).toMatch(/versión 4/i)
    expect(m.refresh).toHaveBeenCalled()
    expect(guardar().disabled).toBe(true)
  })

  it('con errores de validarTexto muestra los mensajes en alert y no deja guardar', () => {
    pintar([LIBRE])
    fireEvent.change(texto(), { target: { value: 'Hola {{no_existe}} y **negrita' } })
    const alerta = screen.getByRole('alert')
    expect(alerta.textContent).toMatch(/\{\{no_existe\}\}/)
    expect(guardar().disabled).toBe(true)
  })

  it('un título vacío es un error y no deja guardar', () => {
    pintar()
    fireEvent.change(titulo(), { target: { value: '  ' } })
    expect(screen.getByRole('alert').textContent).toMatch(/título/i)
    expect(guardar().disabled).toBe(true)
  })

  it('el código de una plantilla no se puede renombrar: no hay campo de código', () => {
    pintar()
    expect(screen.queryByLabelText(/código/i)).toBeNull()
  })

  it('si el servidor rechaza, muestra el motivo y no refresca', async () => {
    m.guardarVersionTexto.mockResolvedValue({ ok: false, error: 'No tienes permiso para gestionar plantillas' })
    pintar([LIBRE])
    fireEvent.change(texto(), { target: { value: 'Otro texto' } })
    await act(async () => { fireEvent.click(guardar()) })
    expect(screen.getByRole('alert').textContent).toMatch(/No tienes permiso/)
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('si la acción lanza, muestra un error genérico', async () => {
    m.guardarVersionTexto.mockRejectedValue(new Error('red'))
    pintar([LIBRE])
    fireEvent.change(texto(), { target: { value: 'Otro texto' } })
    await act(async () => { fireEvent.click(guardar()) })
    expect(screen.getByRole('alert').textContent).toMatch(/No se pudo/)
  })
})

describe('marcadores', () => {
  it('lista los marcadores del código: la hoja tiene equipos, la libre no', () => {
    pintar()
    expect(screen.getByRole('button', { name: /Insertar \{\{equipos\}\}/ })).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Carta/ }))
    expect(screen.queryByRole('button', { name: /Insertar \{\{equipos\}\}/ })).toBeNull()
    expect(screen.getByRole('button', { name: /Insertar \{\{fecha\}\}/ })).not.toBeNull()
  })

  it('inserta el marcador en la posición del cursor', () => {
    pintar([LIBRE])
    const t = texto()
    t.focus()
    t.setSelectionRange(5, 5) // «Hola |{{persona_nombre}}»
    fireEvent.click(screen.getByRole('button', { name: /Insertar \{\{fecha\}\}/ }))
    expect(t.value).toBe('Hola {{fecha}}{{persona_nombre}}')
  })

  it('reemplaza la selección y deja el cursor tras el marcador', () => {
    pintar([LIBRE])
    const t = texto()
    t.setSelectionRange(5, 23) // selecciona «{{persona_nombre}}»
    fireEvent.click(screen.getByRole('button', { name: /Insertar \{\{empresa_nombre\}\}/ }))
    expect(t.value).toBe('Hola {{empresa_nombre}}')
    expect(t.selectionStart).toBe('Hola {{empresa_nombre}}'.length)
  })
})

describe('vista previa', () => {
  beforeEach(() => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() }))
  })

  it('pide el PDF y lo muestra en un iframe con blob:', async () => {
    m.vistaPreviaTexto.mockResolvedValue({ ok: true, pdfBase64: 'JVBERi0=' })
    pintar([LIBRE])
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /vista previa/i })) })
    expect(m.vistaPreviaTexto).toHaveBeenCalledWith('libre_carta', 'Carta', 'Hola {{persona_nombre}}')
    const f = screen.getByTitle(/Vista previa de Carta/) as HTMLIFrameElement
    expect(f.getAttribute('src')).toBe('blob:x')
  })

  it('con errores de validación no se puede pedir', () => {
    pintar([LIBRE])
    fireEvent.change(texto(), { target: { value: '' } })
    expect((screen.getByRole('button', { name: /vista previa/i }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('si falla muestra el motivo', async () => {
    m.vistaPreviaTexto.mockResolvedValue({ ok: false, error: 'No se pudo generar la vista previa: x' })
    pintar([LIBRE])
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /vista previa/i })) })
    expect(screen.getByRole('alert').textContent).toMatch(/No se pudo generar/)
  })
})

describe('plantilla de sistema sin texto', () => {
  it('con versión 0 el texto parte vacío: hay error y no se guarda', () => {
    pintar([VACIA])
    expect(texto().value).toBe('')
    expect(screen.getByRole('alert').textContent).toMatch(/texto no puede estar vacío/i)
    expect(guardar().disabled).toBe(true)
  })
})

describe('nueva plantilla de texto', () => {
  const abrir = () => fireEvent.click(screen.getByRole('button', { name: /nueva plantilla de texto/i }))
  const crear = () => screen.getByRole('button', { name: /crear plantilla/i }) as HTMLButtonElement

  it('pide nombre y texto, valida y crea; luego refresca', async () => {
    m.crearPlantillaLibre.mockResolvedValue({ ok: true, codigo: 'libre_nueva' })
    pintar()
    abrir()
    expect(crear().disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Nombre de la plantilla'), { target: { value: 'Nueva' } })
    fireEvent.change(screen.getByLabelText('Texto de la plantilla'), { target: { value: 'Hola {{fecha}}' } })
    expect(crear().disabled).toBe(false)
    await act(async () => { fireEvent.click(crear()) })
    expect(m.crearPlantillaLibre).toHaveBeenCalledWith('Nueva', 'Hola {{fecha}}')
    expect(m.refresh).toHaveBeenCalled()
  })

  it('un marcador que no existe bloquea la creación y se avisa', () => {
    pintar()
    abrir()
    fireEvent.change(screen.getByLabelText('Nombre de la plantilla'), { target: { value: 'Nueva' } })
    fireEvent.change(screen.getByLabelText('Texto de la plantilla'), { target: { value: 'Hola {{equipos}}' } })
    expect(crear().disabled).toBe(true)
    expect(screen.getByRole('alert').textContent).toMatch(/equipos/)
  })

  it('muestra el rechazo del servidor (p. ej. nombre repetido)', async () => {
    m.crearPlantillaLibre.mockResolvedValue({ ok: false, error: 'Ya existe una plantilla con ese nombre' })
    pintar()
    abrir()
    fireEvent.change(screen.getByLabelText('Nombre de la plantilla'), { target: { value: 'Carta' } })
    fireEvent.change(screen.getByLabelText('Texto de la plantilla'), { target: { value: 'Hola' } })
    await act(async () => { fireEvent.click(crear()) })
    expect(screen.getByRole('alert').textContent).toMatch(/Ya existe/)
  })
})

describe('botón Aplicar', () => {
  const PERSONAS: PersonaAplicable[] = [{ id: 'p1', nombre: 'Ana', tieneCorreoPersonal: true }]
  const aplicar = () => screen.queryByRole('button', { name: /^Aplicar$/ })

  it('aparece en una libre con versión y abre el panel', () => {
    pintar([LIBRE], PERSONAS)
    fireEvent.click(aplicar()!)
    expect(screen.getByRole('button', { name: /pedir firma/i })).toBeTruthy()
  })

  it('no aparece en la de sistema, sin versión ni sin personas', () => {
    pintar([HOJA], PERSONAS)
    expect(aplicar()).toBeNull()
    cleanup()
    pintar([{ ...LIBRE, version: 0 }], PERSONAS)
    expect(aplicar()).toBeNull()
    cleanup()
    pintar([LIBRE], null)
    expect(aplicar()).toBeNull()
  })
})
