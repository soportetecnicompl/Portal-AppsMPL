// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act, fireEvent, cleanup, within } from '@testing-library/react'
import type { NombreDelCatalogo, TareaFirmaChecklist, TextoDelCatalogo } from '@/lib/rrhh/checklist-firmas'

const m = vi.hoisted(() => ({
  crearTareaFirma: vi.fn(),
  actualizarTareaFirma: vi.fn(),
  cambiarActivaTareaFirma: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock('@/lib/rrhh/checklist-firmas-actions', () => ({
  crearTareaFirma: m.crearTareaFirma,
  actualizarTareaFirma: m.actualizarTareaFirma,
  cambiarActivaTareaFirma: m.cambiarActivaTareaFirma,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

import { ChecklistFirmas } from './checklist-firmas'

const tarea = (o: Partial<TareaFirmaChecklist>): TareaFirmaChecklist => ({
  id: 't1', tipo: 'onboarding', carril: 'rrhh', clave: 'reglamento', titulo: 'Firma del reglamento',
  descripcion: '', orden: 10, obligatoria: true, bloqueaCierre: false, activo: true,
  plantillaTipo: 'pdf', plantillaNombre: 'Reglamento', plantillaCodigo: '', ...o,
})

const TAREAS = [
  tarea({}),
  tarea({ id: 't2', tipo: 'offboarding', clave: 'finiquito', titulo: 'Firma del finiquito', orden: 20, activo: false, plantillaNombre: 'Finiquito' }),
  tarea({ id: 't3', clave: 'huerfana', titulo: 'Tarea huérfana', orden: 30, plantillaNombre: 'Borrado' }),
]
const CATALOGO: NombreDelCatalogo[] = [
  { nombre: 'Reglamento', empresas: ['MPL', 'AISA'], faltaEn: [] },
  { nombre: 'Finiquito', empresas: ['MPL'], faltaEn: ['AISA', 'Ventas'] },
]
const TEXTOS: TextoDelCatalogo[] = [
  { codigo: 'libre_acta', titulo: 'Acta de entrega', empresas: ['MPL', 'AISA'], faltaEn: [] },
  { codigo: 'libre_carta', titulo: 'Carta de bienvenida', empresas: ['MPL'], faltaEn: ['AISA', 'Ventas'] },
]

beforeEach(() => { Object.values(m).forEach(f => f.mockReset()) })
afterEach(cleanup)

describe('ChecklistFirmas', () => {
  it('muestra el aviso fijo y agrupa las tareas por proceso con sus datos', () => {
    render(<ChecklistFirmas tareas={TAREAS} catalogo={CATALOGO} textos={TEXTOS} />)
    expect(screen.getByText('Los cambios aplican a los procesos que se inicien después')).not.toBeNull()
    const on = screen.getByRole('region', { name: 'Onboarding' })
    const off = screen.getByRole('region', { name: 'Offboarding' })
    expect(within(on).getByText('Firma del reglamento')).not.toBeNull()
    expect(within(on).getByText(/Orden 10/)).not.toBeNull()
    expect(within(on).getByText(/Reglamento/)).not.toBeNull()
    expect(within(off).getByText('Firma del finiquito')).not.toBeNull()
    expect(within(off).getByText('Desactivada')).not.toBeNull()
    expect(within(on).getAllByText('Activa').length).toBeGreaterThan(0)
  })

  it('una tarea cuyo documento ya no está en el catálogo lo avisa en la lista', () => {
    render(<ChecklistFirmas tareas={TAREAS} catalogo={CATALOGO} textos={TEXTOS} />)
    expect(screen.getByText('Este documento ya no existe en el catálogo')).not.toBeNull()
  })

  it('el selector ofrece el catálogo y marca "Falta en" donde corresponde', () => {
    render(<ChecklistFirmas tareas={TAREAS} catalogo={CATALOGO} textos={TEXTOS} />)
    fireEvent.click(screen.getByRole('button', { name: 'Agregar tarea' }))
    expect(screen.getByRole('option', { name: 'Reglamento' })).not.toBeNull()
    expect(screen.getByRole('option', { name: /Finiquito.*Falta en: AISA, Ventas/ })).not.toBeNull()
  })

  it('Agregar tarea llama a crearTareaFirma con la entrada y refresca', async () => {
    m.crearTareaFirma.mockResolvedValue({ ok: true, id: 'n1' })
    render(<ChecklistFirmas tareas={TAREAS} catalogo={CATALOGO} textos={TEXTOS} />)
    fireEvent.click(screen.getByRole('button', { name: 'Agregar tarea' }))
    fireEvent.change(screen.getByLabelText('Proceso'), { target: { value: 'offboarding' } })
    fireEvent.change(screen.getByLabelText('Carril'), { target: { value: 'it' } })
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Devolución de equipo' } })
    fireEvent.change(screen.getByLabelText('Descripción'), { target: { value: 'Acta' } })
    fireEvent.change(screen.getByLabelText('Orden'), { target: { value: '40' } })
    fireEvent.click(screen.getByLabelText('Obligatoria'))
    fireEvent.click(screen.getByLabelText('Bloquea el cierre'))
    fireEvent.change(screen.getByLabelText('Documento'), { target: { value: 'pdf:Finiquito' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar' })) })
    expect(m.crearTareaFirma).toHaveBeenCalledTimes(1)
    expect(m.crearTareaFirma.mock.calls[0][0]).toMatchObject({
      tipo: 'offboarding', carril: 'it', titulo: 'Devolución de equipo', descripcion: 'Acta',
      orden: 40, bloqueaCierre: true, plantillaTipo: 'pdf', plantillaNombre: 'Finiquito',
    })
    expect(m.crearTareaFirma.mock.calls[0][0]).toMatchObject({ plantillaCodigo: '' })
    expect(m.refresh).toHaveBeenCalled()
  })

  it('muestra en un alert el error que devuelve el servidor y deja el formulario abierto', async () => {
    m.crearTareaFirma.mockResolvedValue({ ok: false, error: 'Ya hay una tarea con un título parecido' })
    render(<ChecklistFirmas tareas={TAREAS} catalogo={CATALOGO} textos={TEXTOS} />)
    fireEvent.click(screen.getByRole('button', { name: 'Agregar tarea' }))
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'X' } })
    fireEvent.change(screen.getByLabelText('Documento'), { target: { value: 'pdf:Reglamento' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar' })) })
    expect(screen.getByRole('alert').textContent).toMatch(/título parecido/)
    expect(screen.getByLabelText('Título')).not.toBeNull()
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('sin elegir documento no llama al servidor y lo dice', async () => {
    render(<ChecklistFirmas tareas={TAREAS} catalogo={CATALOGO} textos={TEXTOS} />)
    fireEvent.click(screen.getByRole('button', { name: 'Agregar tarea' }))
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'X' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar' })) })
    expect(m.crearTareaFirma).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/plantilla/i)
  })

  it('no envía dos veces mientras guarda', async () => {
    let resolver: (v: unknown) => void = () => {}
    m.crearTareaFirma.mockReturnValue(new Promise(r => { resolver = r }))
    render(<ChecklistFirmas tareas={TAREAS} catalogo={CATALOGO} textos={TEXTOS} />)
    fireEvent.click(screen.getByRole('button', { name: 'Agregar tarea' }))
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'X' } })
    fireEvent.change(screen.getByLabelText('Documento'), { target: { value: 'pdf:Reglamento' } })
    const guardar = screen.getByRole('button', { name: 'Guardar' })
    await act(async () => { fireEvent.click(guardar) })
    await act(async () => { fireEvent.click(guardar) })
    expect(m.crearTareaFirma).toHaveBeenCalledTimes(1)
    await act(async () => { resolver({ ok: true, id: 'n' }) })
  })

  it('si la acción lanza muestra un mensaje de conexión', async () => {
    m.crearTareaFirma.mockRejectedValue(new Error('network'))
    render(<ChecklistFirmas tareas={TAREAS} catalogo={CATALOGO} textos={TEXTOS} />)
    fireEvent.click(screen.getByRole('button', { name: 'Agregar tarea' }))
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'X' } })
    fireEvent.change(screen.getByLabelText('Documento'), { target: { value: 'pdf:Reglamento' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar' })) })
    expect(screen.getByRole('alert').textContent).toMatch(/conexión/)
  })

  it('al editar el proceso es de solo lectura y guarda con actualizarTareaFirma', async () => {
    m.actualizarTareaFirma.mockResolvedValue({ ok: true })
    render(<ChecklistFirmas tareas={TAREAS} catalogo={CATALOGO} textos={TEXTOS} />)
    fireEvent.click(screen.getByRole('button', { name: 'Editar Firma del reglamento' }))
    expect((screen.getByLabelText('Proceso') as HTMLSelectElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Reglamento nuevo' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar' })) })
    expect(m.actualizarTareaFirma).toHaveBeenCalledWith('t1', expect.objectContaining({
      tipo: 'onboarding', titulo: 'Reglamento nuevo', plantillaNombre: 'Reglamento',
    }))
    expect(m.refresh).toHaveBeenCalled()
  })

  it('editar una tarea con documento desaparecido exige elegir otro antes de guardar', async () => {
    render(<ChecklistFirmas tareas={TAREAS} catalogo={CATALOGO} textos={TEXTOS} />)
    fireEvent.click(screen.getByRole('button', { name: 'Editar Tarea huérfana' }))
    expect(screen.getByText(/Este documento ya no existe en el catálogo/)).not.toBeNull()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar' })) })
    expect(m.actualizarTareaFirma).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/documento/i)
  })

  it('Desactivar y Reactivar llaman a cambiarActivaTareaFirma', async () => {
    m.cambiarActivaTareaFirma.mockResolvedValue({ ok: true })
    render(<ChecklistFirmas tareas={TAREAS} catalogo={CATALOGO} textos={TEXTOS} />)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Desactivar Firma del reglamento' })) })
    expect(m.cambiarActivaTareaFirma).toHaveBeenCalledWith('t1', false)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reactivar Firma del finiquito' })) })
    expect(m.cambiarActivaTareaFirma).toHaveBeenCalledWith('t2', true)
    expect(m.refresh).toHaveBeenCalledTimes(2)
  })

  it('si cambiar el estado falla muestra el error', async () => {
    m.cambiarActivaTareaFirma.mockResolvedValue({ ok: false, error: 'Esa tarea no existe o no es de firma' })
    render(<ChecklistFirmas tareas={TAREAS} catalogo={CATALOGO} textos={TEXTOS} />)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Desactivar Firma del reglamento' })) })
    expect(screen.getByRole('alert').textContent).toMatch(/no existe/)
  })

  it('el selector tiene dos grupos: PDF subidos y Textos redactados, con "Falta en" en un texto', () => {
    render(<ChecklistFirmas tareas={TAREAS} catalogo={CATALOGO} textos={TEXTOS} />)
    fireEvent.click(screen.getByRole('button', { name: 'Agregar tarea' }))
    expect(screen.getByRole('group', { name: 'PDF subidos' })).not.toBeNull()
    const grupo = screen.getByRole('group', { name: 'Textos redactados' })
    expect(within(grupo).getByRole('option', { name: 'Acta de entrega' })).not.toBeNull()
    expect(within(grupo).getByRole('option', { name: /Carta de bienvenida.*Falta en: AISA, Ventas/ })).not.toBeNull()
  })

  it('elegir un texto y guardar llama a crearTareaFirma con plantillaTipo texto y solo plantillaCodigo', async () => {
    m.crearTareaFirma.mockResolvedValue({ ok: true, id: 'n1' })
    render(<ChecklistFirmas tareas={TAREAS} catalogo={CATALOGO} textos={TEXTOS} />)
    fireEvent.click(screen.getByRole('button', { name: 'Agregar tarea' }))
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Acta' } })
    fireEvent.change(screen.getByLabelText('Documento'), { target: { value: 'texto:libre_acta' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar' })) })
    expect(m.crearTareaFirma).toHaveBeenCalledTimes(1)
    const entrada = m.crearTareaFirma.mock.calls[0][0]
    expect(entrada).toMatchObject({ plantillaTipo: 'texto', plantillaCodigo: 'libre_acta', plantillaNombre: '' })
  })

  it('una tarea de texto cuyo código ya no existe vacía el selector, avisa y bloquea guardar', async () => {
    const t = tarea({ id: 't9', titulo: 'Texto viejo', plantillaTipo: 'texto', plantillaNombre: '', plantillaCodigo: 'libre_borrado' })
    render(<ChecklistFirmas tareas={[t]} catalogo={CATALOGO} textos={TEXTOS} />)
    fireEvent.click(screen.getByRole('button', { name: 'Editar Texto viejo' }))
    expect(screen.getByText(/Este documento ya no existe en el catálogo/)).not.toBeNull()
    expect((screen.getByLabelText('Documento') as HTMLSelectElement).value).toBe('')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar' })) })
    expect(m.actualizarTareaFirma).not.toHaveBeenCalled()
  })

  it('editar una tarea de texto existente la preselecciona y guarda con su código', async () => {
    m.actualizarTareaFirma.mockResolvedValue({ ok: true })
    const t = tarea({ id: 't8', titulo: 'Texto ok', plantillaTipo: 'texto', plantillaNombre: '', plantillaCodigo: 'libre_acta' })
    render(<ChecklistFirmas tareas={[t]} catalogo={CATALOGO} textos={TEXTOS} />)
    fireEvent.click(screen.getByRole('button', { name: 'Editar Texto ok' }))
    expect((screen.getByLabelText('Documento') as HTMLSelectElement).value).toBe('texto:libre_acta')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar' })) })
    expect(m.actualizarTareaFirma).toHaveBeenCalledWith('t8', expect.objectContaining({ plantillaTipo: 'texto', plantillaCodigo: 'libre_acta' }))
  })

  it('la lista muestra el título del texto (o el código si ya no existe), sin "Sin documento"', () => {
    const a = tarea({ id: 'ta', titulo: 'Con texto', plantillaTipo: 'texto', plantillaNombre: '', plantillaCodigo: 'libre_acta' })
    const b = tarea({ id: 'tb', titulo: 'Texto perdido', plantillaTipo: 'texto', plantillaNombre: '', plantillaCodigo: 'libre_zzz' })
    render(<ChecklistFirmas tareas={[a, b]} catalogo={CATALOGO} textos={TEXTOS} />)
    expect(screen.getByText(/Acta de entrega/)).not.toBeNull()
    expect(screen.getByText(/libre_zzz/)).not.toBeNull()
    expect(screen.queryByText(/Sin documento/)).toBeNull()
    expect(screen.getAllByText('Este documento ya no existe en el catálogo')).toHaveLength(1)
  })
})
