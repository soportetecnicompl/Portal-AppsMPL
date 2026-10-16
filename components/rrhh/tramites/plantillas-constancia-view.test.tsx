// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { botonesSoloIconoSinNombre } from '@/lib/ui/boton-solo-icono'
import { buscarRecetas } from '@/lib/ui/receta-boton'
import type { PlantillaConstancia } from '@/lib/rrhh/tramites/plantillas-server'
import { PlantillasConstanciaView } from './plantillas-constancia-view'

const m = vi.hoisted(() => ({ crear: vi.fn(), activar: vi.fn(), refresh: vi.fn() }))
vi.mock('@/lib/rrhh/tramites/admin-actions', () => ({
  crearPlantillaConstancia: m.crear, activarPlantillaConstancia: m.activar,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

const P1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const P2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const PLANTILLAS: PlantillaConstancia[] = [
  { id: P2, modelo: 'constancia_sin_sueldo', nombre: 'Versión nueva', cuerpo: 'Nueva: {{nombre}} <b>negrita</b>', activa: false,
    creada_por_email: 'ana@mpl.hn', created_at: '2026-10-15T15:00:00Z' },
  { id: P1, modelo: 'constancia_sin_sueldo', nombre: 'Versión vieja', cuerpo: 'Vieja: {{nombre}}', activa: true,
    creada_por_email: 'beto@mpl.hn', created_at: '2026-03-03T15:00:00Z' },
]

beforeEach(() => {
  vi.clearAllMocks()
  m.crear.mockResolvedValue({ ok: true, id: 'nuevo' })
  m.activar.mockResolvedValue({ ok: true, yaEstabaActiva: false })
})

async function escribir(nombre: string, cuerpo: string) {
  const form = screen.getByRole('form', { name: 'Nueva versión' })
  await userEvent.type(within(form).getByLabelText('Nombre de la versión'), nombre)
  // `{` es especial para user-event: se escribe con `{{`.
  await userEvent.type(within(form).getByLabelText('Texto de la constancia'), cuerpo.replace(/[{[]/g, c => c + c))
  return form
}

async function activarConConfirmacion() {
  await userEvent.click(screen.getByRole('button', { name: 'Activar esta versión: Versión nueva' }))
  await userEvent.click(screen.getByRole('button', { name: 'Confirmar activación de Versión nueva' }))
}

describe('PlantillasConstanciaView', () => {
  it('activar pide confirmación, nombra la versión y dice que vale para todas las empresas', async () => {
    render(<PlantillasConstanciaView plantillas={PLANTILLAS} />)
    await userEvent.click(screen.getByRole('button', { name: 'Activar esta versión: Versión nueva' }))
    expect(m.activar).not.toHaveBeenCalled()
    const nueva = screen.getByRole('listitem', { name: 'Versión nueva' })
    expect(within(nueva).getByText(/«Versión nueva» se usará en las constancias nuevas de TODAS las empresas/)).toBeInTheDocument()
    await userEvent.click(within(nueva).getByRole('button', { name: 'Cancelar' }))
    expect(m.activar).not.toHaveBeenCalled()
    expect(within(nueva).queryByText(/TODAS las empresas/)).toBeNull()
    expect(within(nueva).getByRole('button', { name: 'Activar esta versión: Versión nueva' })).toBeInTheDocument()
  })

  it('lista las versiones de cada modelo con su estado, quién la creó y la fecha', () => {
    render(<PlantillasConstanciaView plantillas={PLANTILLAS} />)
    const vieja = screen.getByRole('listitem', { name: 'Versión vieja' })
    expect(within(vieja).getByText('Activa')).toBeInTheDocument()
    expect(within(vieja).getByText(/beto@mpl\.hn/)).toBeInTheDocument()
    expect(within(vieja).getByText(/3 de marzo de 2026/)).toBeInTheDocument()
    expect(within(vieja).queryByRole('button', { name: /Activar/ })).toBeNull()
    const nueva = screen.getByRole('listitem', { name: 'Versión nueva' })
    expect(within(nueva).getByText('Inactiva')).toBeInTheDocument()
    expect(within(nueva).getByRole('button', { name: 'Activar esta versión: Versión nueva' })).toBeInTheDocument()
  })

  it('un modelo sin versión activa avisa que no se puede emitir', () => {
    render(<PlantillasConstanciaView plantillas={PLANTILLAS} />)
    const con = screen.getByRole('region', { name: 'Constancia de trabajo con sueldo' })
    expect(within(con).getByText(/no se puede emitir todavía/)).toBeInTheDocument()
    const sin = screen.getByRole('region', { name: 'Constancia de trabajo' })
    expect(within(sin).queryByText(/no se puede emitir todavía/)).toBeNull()
  })

  it('el texto de una versión se muestra como texto: el HTML no se interpreta', () => {
    const { container } = render(<PlantillasConstanciaView plantillas={PLANTILLAS} />)
    const nueva = screen.getByRole('listitem', { name: 'Versión nueva' })
    expect(within(nueva).getByText(/Nueva: \{\{nombre\}\} <b>negrita<\/b>/)).toBeInTheDocument()
    expect(container.querySelector('b')).toBeNull()
  })

  it('activar llama a la acción con la versión, avisa y refresca', async () => {
    render(<PlantillasConstanciaView plantillas={PLANTILLAS} />)
    await activarConConfirmacion()
    expect(m.activar).toHaveBeenCalledWith(P2)
    expect(await screen.findByText(/«Versión nueva» quedó activa/)).toBeInTheDocument()
    expect(m.refresh).toHaveBeenCalled()
  })

  it('si ya estaba activa, lo dice', async () => {
    m.activar.mockResolvedValue({ ok: true, yaEstabaActiva: true })
    render(<PlantillasConstanciaView plantillas={PLANTILLAS} />)
    await activarConConfirmacion()
    expect(await screen.findByText(/ya era la activa/)).toBeInTheDocument()
  })

  it('un error al activar queda en una alerta', async () => {
    m.activar.mockResolvedValue({ ok: false, error: 'La plantilla no existe' })
    render(<PlantillasConstanciaView plantillas={PLANTILLAS} />)
    await activarConConfirmacion()
    expect(await screen.findByRole('alert')).toHaveTextContent('La plantilla no existe')
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('la vista previa usa datos de ejemplo, como texto, y avisa de los marcadores que no existen', async () => {
    render(<PlantillasConstanciaView plantillas={[]} />)
    const form = await escribir('V1', 'Hola {{nombre}}, gana {{sueldo}}')
    const previa = within(form).getByRole('region', { name: 'Vista previa con datos de ejemplo' })
    expect(previa).toHaveTextContent('Hola Ana María Pérez López, gana «DESCONOCIDO: sueldo»')
    expect(within(form).getByText(/no existen en este modelo/)).toHaveTextContent('sueldo')
    expect(within(previa).queryByText(/sueldo del expediente/)).toBeNull()
  })

  it('en el modelo con sueldo, el sueldo de la vista previa es un ejemplo rotulado', async () => {
    render(<PlantillasConstanciaView plantillas={[]} />)
    const form = screen.getByRole('form', { name: 'Nueva versión' })
    await userEvent.selectOptions(within(form).getByLabelText('Modelo'), 'constancia_con_sueldo')
    await escribir('V1', 'Gana {{sueldo}}')
    const previa = within(form).getByRole('region', { name: 'Vista previa con datos de ejemplo' })
    expect(previa).toHaveTextContent('Gana «sueldo del expediente»')
    expect(within(form).getByText(/el sueldo es un ejemplo/i)).toBeInTheDocument()
    expect(within(form).queryByText(/no existen en este modelo/)).toBeNull()
  })

  it('guardar manda modelo, nombre y texto; avisa, refresca y limpia el formulario', async () => {
    render(<PlantillasConstanciaView plantillas={PLANTILLAS} />)
    const form = await escribir('Versión 2026', 'Hacemos constar que {{nombre}}')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar versión' }))
    expect(m.crear).toHaveBeenCalledWith({ modelo: 'constancia_sin_sueldo', nombre: 'Versión 2026', cuerpo: 'Hacemos constar que {{nombre}}' })
    expect(await screen.findByText(/Versión guardada/)).toBeInTheDocument()
    expect(m.refresh).toHaveBeenCalled()
    expect(within(form).getByLabelText('Nombre de la versión')).toHaveValue('')
  })

  it('un error al guardar queda en una alerta y no borra lo escrito', async () => {
    m.crear.mockResolvedValue({ ok: false, error: 'La plantilla usa marcadores que no existen en este modelo: x' })
    render(<PlantillasConstanciaView plantillas={[]} />)
    const form = await escribir('V1', 'Hola {{x}}')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar versión' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('La plantilla usa marcadores que no existen en este modelo: x')
    expect(within(form).getByLabelText('Texto de la constancia')).toHaveValue('Hola {{x}}')
    expect(within(form).getByLabelText('Nombre de la versión')).toHaveValue('V1')
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('una acción que revienta no deja la pantalla colgada', async () => {
    m.crear.mockRejectedValue(new Error('red'))
    render(<PlantillasConstanciaView plantillas={[]} />)
    const form = await escribir('V1', 'Hola')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar versión' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo completar la acción')
    expect(within(form).getByRole('button', { name: 'Guardar versión' })).toBeEnabled()
  })

  it('no se guarda dos veces mientras la primera sigue en curso', async () => {
    let terminar: (v: { ok: true; id: string }) => void = () => {}
    m.crear.mockReturnValue(new Promise(r => { terminar = r }))
    render(<PlantillasConstanciaView plantillas={[]} />)
    const form = await escribir('V1', 'Hola')
    const boton = within(form).getByRole('button', { name: 'Guardar versión' })
    await userEvent.click(boton)
    await userEvent.click(boton)
    expect(m.crear).toHaveBeenCalledTimes(1)
    terminar({ ok: true, id: 'nuevo' })
  })

  it('el aviso de éxito sobrevive al refresh (props nuevas)', async () => {
    const { rerender } = render(<PlantillasConstanciaView plantillas={[]} />)
    const form = await escribir('V1', 'Hola')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar versión' }))
    await screen.findByText(/Versión guardada/)
    rerender(<PlantillasConstanciaView plantillas={PLANTILLAS} />)
    expect(screen.getByText(/Versión guardada/)).toBeInTheDocument()
  })
})

describe('el archivo de la vista', () => {
  const fuente = readFileSync('components/rrhh/tramites/plantillas-constancia-view.tsx', 'utf8')
  it('sin botones solo-icono sin nombre ni la receta del botón copiada', () => {
    expect(botonesSoloIconoSinNombre(fuente)).toEqual([])
    expect(buscarRecetas(fuente)).toEqual([])
  })
})
