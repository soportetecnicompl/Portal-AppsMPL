// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/lib/rrhh/actions', () => ({
  actualizarCentroCosto: vi.fn(), actualizarDepartamento: vi.fn(), asignarDepartamento: vi.fn(),
  crearCentroCosto: vi.fn(), crearDepartamento: vi.fn(), crearPuesto: vi.fn(), fusionarDepartamentos: vi.fn(),
}))
vi.mock('@/lib/rrhh/expediente-actions', () => ({ asignarJefe: vi.fn() }))
vi.mock('@/lib/rrhh/desempeno-actions', () => ({
  eliminarAmonestacion: vi.fn(), registrarAmonestacion: vi.fn(), registrarDescargo: vi.fn(),
  crearEvaluacion: vi.fn(), eliminarEvaluacion: vi.fn(), enviarEvaluacion: vi.fn(),
  firmarEvaluacion: vi.fn(), guardarRespuesta: vi.fn(),
}))
vi.mock('@/lib/rrhh/documentos-actions', () => ({ crearUrlSubida: vi.fn(), registrarDocumento: vi.fn() }))
vi.mock('@/lib/firma/actions', () => ({ crearSolicitudFirma: vi.fn(), reenviarSolicitudFirma: vi.fn() }))
vi.mock('@/lib/rrhh/procesos-actions', () => ({
  cancelarProceso: vi.fn(), cerrarProceso: vi.fn(), completarTarea: vi.fn(),
  desmarcarTarea: vi.fn(), materializarTickets: vi.fn(),
}))

import { CatalogosView } from './catalogos-view'
import { OrganigramaView } from './organigrama-view'
import { AmonestacionesView } from './amonestaciones-view'
import { EvaluacionesView } from './evaluaciones-view'
import { ProcesoDetalleView } from './proceso-detalle-view'

/** Táctil bajo md (44px) y como siempre desde md: el piso solo existe en el celular. */
function esTactil(b: HTMLElement) {
  const c = b.className.split(/\s+/)
  expect(c).toContain('min-h-11')
  expect(c).toContain('md:min-h-0')
}

describe('botones de confirmación de RRHH: 44px en el celular', () => {
  it('catálogos: las opciones de fusionar un departamento', () => {
    const dep = (id: string, nombre: string) => ({ id, nombre, activo: true, sede: '', centro_costo_id: null })
    const props = {
      empresas: [], empresaActiva: 'MPL', departamentos: [dep('d1', 'Ventas'), dep('d2', 'Compras'), dep('d3', 'Cobros')],
      centrosCosto: [], puestos: [], conteos: { porDepartamento: {}, sinDepartamento: 0 },
      resumenPuestos: {}, colaboradores: [], puedeEditar: true, puedeEliminar: false,
    } as unknown as Parameters<typeof CatalogosView>[0]
    render(<CatalogosView {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Fusionar Ventas' }))
    const dialogo = screen.getByRole('dialog')
    const opciones = Array.from(dialogo.querySelectorAll('button')).filter(b => b.getAttribute('aria-label') !== 'Cerrar')
    expect(opciones.map(b => b.textContent)).toEqual(['Compras0', 'Cobros0'])
    opciones.forEach(esTactil)
  })

  it('organigrama: las opciones de jefatura y Cancelar', () => {
    const persona = (id: string, n: string, jefe: string | null = null) =>
      ({ id, first_name: n, last_name: 'X', jefe_id: jefe, dept: 'Ventas', start_date: '2020-01-01' })
    const props = {
      padron: [persona('p1', 'Ana'), persona('p2', 'Beto', 'p1'), persona('p3', 'Cris', 'p1')], departamentos: [], hoy: '2026-10-16', puedeEditar: true,
    } as unknown as Parameters<typeof OrganigramaView>[0]
    render(<OrganigramaView {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar jefatura de Ana X' }))
    const dialogo = screen.getByRole('dialog')
    const botones = Array.from(dialogo.querySelectorAll('button'))
    expect(botones.map(b => b.textContent)).toEqual(['Sin jefatura', expect.stringContaining('Beto'), expect.stringContaining('Cris'), 'Cancelar'])
    botones.forEach(esTactil)
  })

  it('amonestaciones: Borrar, Escribir descargo, Guardar y Cancelar', () => {
    const props = {
      amonestaciones: [{
        id: 'a1', employee_id: 'e1', tipo: 'verbal', fecha: '2026-10-01', motivo: 'Tarde', descargo: '',
        descargo_el: null, dias_suspension: 0, documento_id: null, notas: '', colaborador: 'Ana Pérez',
      }],
      colaboradores: [], miEmail: 'x@mpl.hn', miEmployeeId: null, hoy: '2026-10-16', ventanaMeses: 12,
      puedeEditar: true, puedeBorrar: true,
    } as unknown as Parameters<typeof AmonestacionesView>[0]
    render(<AmonestacionesView {...props} />)
    esTactil(screen.getByRole('button', { name: 'Borrar' }))
    esTactil(screen.getByRole('button', { name: /descargo/i }))
    fireEvent.click(screen.getByRole('button', { name: /descargo/i }))
    esTactil(screen.getByRole('button', { name: 'Guardar' }))
    esTactil(screen.getByRole('button', { name: 'Cancelar' }))
  })

  it('evaluaciones: Enviar, Borrar, Firmar mi evaluación, Firmar y Cancelar', () => {
    const base = {
      periodo: '2026', evaluador_email: '', firmada_el: null, global: { ok: false, motivo: '' },
      progreso: { respondidas: 0, total: 0, faltan: [] }, respuestas: [], catalogo: [],
      plan_accion: '', comentario_evaluador: '', comentario_colaborador: '',
    }
    const props = {
      evaluaciones: [
        { ...base, id: 'v1', colaborador: 'Ana Pérez', colaborador_email: 'ana@mpl.hn', estado: 'borrador' },
        { ...base, id: 'v2', colaborador: 'Beto Ruiz', colaborador_email: 'yo@mpl.hn', estado: 'enviada' },
      ],
      colaboradores: [], miEmail: 'yo@mpl.hn', politicaAuto: { activa: false }, puedeCrear: true, puedeBorrar: true, soloLectura: false,
    } as unknown as Parameters<typeof EvaluacionesView>[0]
    render(<EvaluacionesView {...props} />)
    fireEvent.click(screen.getByRole('button', { name: /Ana Pérez/ }))
    esTactil(screen.getByRole('button', { name: /Enviar al colaborador/ }))
    esTactil(screen.getByRole('button', { name: /Borrar borrador/ }))
    fireEvent.click(screen.getByRole('button', { name: /Beto Ruiz/ }))
    esTactil(screen.getByRole('button', { name: /Firmar mi evaluación/ }))
    fireEvent.click(screen.getByRole('button', { name: /Firmar mi evaluación/ }))
    esTactil(screen.getByRole('button', { name: 'Firmar' }))
    esTactil(screen.getByRole('button', { name: 'Cancelar' }))
  })

  it('proceso: Cerrar, Cancelar el proceso y Volver', () => {
    const props = {
      proceso: {
        id: 'pr1', estado: 'en_curso', tipo: 'baja', notas: '', tareas: [], bloqueos: [], montoBloqueado: 0,
        avance: { noComprobables: 0, porCarril: { rrhh: { hechas: 0, total: 0 }, it: { hechas: 0, total: 0 } } },
        cierre: { ok: true }, realidad: {},
      },
      puedeEditar: true, puedeAbrirTickets: false,
    } as unknown as Parameters<typeof ProcesoDetalleView>[0]
    render(<ProcesoDetalleView {...props} />)
    esTactil(screen.getByRole('button', { name: /Cerrar la baja/ }))
    esTactil(screen.getByRole('button', { name: /Cancelar el proceso/ }))
    fireEvent.click(screen.getByRole('button', { name: /Cancelar el proceso/ }))
    esTactil(screen.getByRole('button', { name: 'Cancelar el proceso' }))
    esTactil(screen.getByRole('button', { name: 'Volver' }))
  })
})
