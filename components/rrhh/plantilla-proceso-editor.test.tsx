// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react'

const m = vi.hoisted(() => ({ guardar: vi.fn(), refresh: vi.fn() }))
vi.mock('@/lib/rrhh/plantilla-proceso-actions', () => ({ guardarTareaPlantilla: m.guardar }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh, push: vi.fn() }) }))

import { PlantillaProcesoEditor } from './plantilla-proceso-editor'
import type { TareaPlantilla } from '@/lib/rrhh/plantilla-proceso-actions'

const FIRMAS = [{ id: 'pf', nombre: 'Contrato laboral' }, { id: 'pf2', nombre: 'Reglamento' }]

const T = (p: Partial<TareaPlantilla>): TareaPlantilla => ({
  id: 'x', tipo_proceso: 'onboarding', carril: 'rrhh', clase: 'declarativa', clave: 'x', titulo: 'X', orden: 10,
  obligatoria: true, ticket_type: '', tipo_documento: '', dato_requerido: '', plantilla_firma_id: null, activo: true, ...p,
})

const TAREAS: TareaPlantilla[] = [
  T({ id: 'a', clave: 'contrato_firmado', titulo: 'Contrato firmado', clase: 'firma', tipo_documento: 'contrato', plantilla_firma_id: 'pf', orden: 10 }),
  T({ id: 'b', clave: 'alta_ihss', titulo: 'Alta en IHSS', clase: 'subida', tipo_documento: 'carnet_ihss', dato_requerido: 'num_ihss', orden: 20 }),
  T({ id: 'c', clave: 'expediente_completo', titulo: 'Expediente completo', clase: 'derivada', orden: 40 }),
  T({ id: 'd', clave: 'cuenta_correo', titulo: 'Crear correo', carril: 'it', clase: 'ticket', ticket_type: 'acceso', orden: 50, obligatoria: false }),
  T({ id: 'e', clave: 'viejo', titulo: 'Paso viejo', orden: 60, activo: false }),
]

beforeEach(() => { m.guardar.mockReset(); m.refresh.mockReset() })
afterEach(cleanup)

const pintar = (tipo: 'onboarding' | 'offboarding' = 'onboarding') =>
  render(<PlantillaProcesoEditor tipo={tipo} tareas={TAREAS} plantillasFirma={FIRMAS} />)

describe('lista', () => {
  it('muestra las pestañas, el aviso y cada paso con su chip y su subtítulo', () => {
    pintar()
    expect(screen.getByRole('link', { name: 'Ingreso' })).toHaveAttribute('href', '?tipo=onboarding')
    expect(screen.getByRole('link', { name: 'Salida' })).toHaveAttribute('href', '?tipo=offboarding')
    expect(screen.getByText(/Los cambios valen para los procesos nuevos/)).toBeTruthy()
    const ihss = screen.getByRole('button', { name: /Alta en IHSS/ })
    expect(ihss).toHaveTextContent('RRHH · Subida')
    expect(ihss).toHaveTextContent('Obligatorio · pide número IHSS · Orden 20')
    expect(screen.getByRole('button', { name: /Crear correo/ })).toHaveTextContent('IT · Ticket')
    expect(screen.getByRole('button', { name: /Crear correo/ })).not.toHaveTextContent('Obligatorio')
  })

  it('marca los pasos inactivos', () => {
    pintar()
    expect(screen.getByRole('button', { name: /Paso viejo/ })).toHaveTextContent('Desactivado')
  })

  it('ordena por orden', () => {
    pintar()
    const titulos = screen.getAllByRole('button', { name: /Orden \d+/ }).map(b => b.textContent)
    expect(titulos[0]).toContain('Contrato firmado')
    expect(titulos[titulos.length - 1]).toContain('Paso viejo')
  })
})

describe('formulario', () => {
  it('los campos miden 44 px en el celular', () => {
    pintar()
    fireEvent.click(screen.getByRole('button', { name: /Agregar un paso/ }))
    for (const c of [screen.getByLabelText('Título'), screen.getByLabelText('Quién lo hace'), screen.getByLabelText('Cómo se comprueba'), screen.getByLabelText('Orden')]) {
      expect(c.className).toContain('min-h-11')
      expect(c.className).toContain('md:min-h-0')
      expect(c.className).toContain('text-base')
      expect(c.className).toContain('md:text-sm')
    }
  })

  it('un paso nuevo no ofrece «se comprueba sola» y solo muestra los campos que aplican', () => {
    pintar()
    fireEvent.click(screen.getByRole('button', { name: /Agregar un paso/ }))
    const como = screen.getByLabelText('Cómo se comprueba') as HTMLSelectElement
    expect([...como.options].map(o => o.value)).not.toContain('derivada')
    expect(screen.queryByLabelText('Tipo de documento')).toBeNull()
    expect(screen.queryByLabelText('Tipo de ticket')).toBeNull()
    fireEvent.change(como, { target: { value: 'subida' } })
    expect(screen.getByLabelText('Tipo de documento')).toBeTruthy()
    expect(screen.getByLabelText('Dato que se pide al subirlo')).toBeTruthy()
    fireEvent.change(como, { target: { value: 'firma' } })
    expect(screen.getByLabelText('Tipo de documento')).toBeTruthy()
    expect(screen.queryByLabelText('Dato que se pide al subirlo')).toBeNull()
    fireEvent.change(como, { target: { value: 'ticket' } })
    expect(screen.getByLabelText('Tipo de ticket')).toBeTruthy()
  })

  it('guarda un paso nuevo con una clave derivada del título y única', async () => {
    m.guardar.mockResolvedValue({ ok: true })
    pintar()
    fireEvent.click(screen.getByRole('button', { name: /Agregar un paso/ }))
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Alta en IHSS' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar' })) })
    expect(m.guardar).toHaveBeenCalledWith(expect.objectContaining({
      id: undefined, tipo_proceso: 'onboarding', clave: 'alta_en_ihss', titulo: 'Alta en IHSS', clase: 'declarativa', carril: 'rrhh',
    }))
    expect(m.refresh).toHaveBeenCalled()
  })

  it('si la clave ya existe agrega un sufijo', async () => {
    m.guardar.mockResolvedValue({ ok: true })
    pintar()
    fireEvent.click(screen.getByRole('button', { name: /Agregar un paso/ }))
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Alta en IHSS' } })
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Expediente  completo!' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar' })) })
    expect(m.guardar).toHaveBeenCalledWith(expect.objectContaining({ clave: 'expediente_completo_2' }))
  })

  it('editar un paso conserva su clave y no deja cambiarla', async () => {
    m.guardar.mockResolvedValue({ ok: true })
    pintar()
    fireEvent.click(screen.getByRole('button', { name: /Alta en IHSS/ }))
    expect(screen.queryByLabelText('Clave')).toBeNull()
    expect((screen.getByLabelText('Dato que se pide al subirlo') as HTMLSelectElement).value).toBe('num_ihss')
    fireEvent.change(screen.getByLabelText('Orden'), { target: { value: '25' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar' })) })
    expect(m.guardar).toHaveBeenCalledWith(expect.objectContaining({
      id: 'b', clave: 'alta_ihss', orden: 25, clase: 'subida', tipo_documento: 'carnet_ihss', dato_requerido: 'num_ihss',
    }))
  })

  it('un paso derivado bloquea la forma de comprobarlo y el responsable', () => {
    pintar()
    fireEvent.click(screen.getByRole('button', { name: /Expediente completo/ }))
    expect(screen.getByLabelText('Cómo se comprueba')).toBeDisabled()
    expect(screen.getByLabelText('Quién lo hace')).toBeDisabled()
    expect(screen.getByLabelText('Título')).not.toBeDisabled()
    expect(screen.getByLabelText('Orden')).not.toBeDisabled()
  })

  it('muestra el error del servidor y no cierra el formulario', async () => {
    m.guardar.mockResolvedValue({ ok: false, error: 'No hay una plantilla de firma activa.' })
    pintar()
    fireEvent.click(screen.getByRole('button', { name: /Contrato firmado/ }))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar' })) })
    expect(screen.getByRole('alert')).toHaveTextContent('No hay una plantilla de firma activa.')
    expect(m.refresh).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeTruthy()
  })

  it('Cancelar cierra el formulario sin guardar', () => {
    pintar()
    fireEvent.click(screen.getByRole('button', { name: /Agregar un paso/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(m.guardar).not.toHaveBeenCalled()
    expect(screen.queryByLabelText('Título')).toBeNull()
  })

  it('un paso de firma pide el documento a firmar y lo envía', async () => {
    m.guardar.mockResolvedValue({ ok: true })
    pintar()
    fireEvent.click(screen.getByRole('button', { name: /Agregar un paso/ }))
    expect(screen.queryByLabelText('Documento a firmar')).toBeNull()
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Reglamento firmado' } })
    fireEvent.change(screen.getByLabelText('Cómo se comprueba'), { target: { value: 'firma' } })
    fireEvent.change(screen.getByLabelText('Tipo de documento'), { target: { value: 'contrato' } })
    const doc = screen.getByLabelText('Documento a firmar') as HTMLSelectElement
    expect([...doc.options].map(o => o.text)).toEqual(expect.arrayContaining(['Contrato laboral', 'Reglamento']))
    fireEvent.change(doc, { target: { value: 'pf2' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar' })) })
    expect(m.guardar).toHaveBeenCalledWith(expect.objectContaining({ clase: 'firma', plantilla_firma_id: 'pf2' }))
  })

  it('al editar un paso de firma el documento viene preseleccionado', () => {
    pintar()
    fireEvent.click(screen.getByRole('button', { name: /Contrato firmado/ }))
    expect((screen.getByLabelText('Documento a firmar') as HTMLSelectElement).value).toBe('pf')
  })

  it('sin plantillas activas avisa y no deja guardar un paso de firma', () => {
    render(<PlantillaProcesoEditor tipo="onboarding" tareas={TAREAS} plantillasFirma={[]} />)
    fireEvent.click(screen.getByRole('button', { name: /Agregar un paso/ }))
    fireEvent.change(screen.getByLabelText('Cómo se comprueba'), { target: { value: 'firma' } })
    expect(screen.getByText('Primero sube la plantilla en Plantillas')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
  })

  it('un orden vacío o no entero no se envía', async () => {
    pintar()
    fireEvent.click(screen.getByRole('button', { name: /Agregar un paso/ }))
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Algo' } })
    for (const malo of ['', '1.5', '10000']) {
      fireEvent.change(screen.getByLabelText('Orden'), { target: { value: malo } })
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar' })) })
      expect(screen.getByRole('alert')).toHaveTextContent(/orden/i)
    }
    expect(m.guardar).not.toHaveBeenCalled()
  })
})
