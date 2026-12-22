// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/lib/rrhh/documentos-actions', () => ({ crearUrlSubida: vi.fn(), registrarDocumento: vi.fn() }))
vi.mock('@/lib/firma/actions', () => ({ crearSolicitudFirma: vi.fn(), reenviarSolicitudFirma: vi.fn() }))
vi.mock('@/lib/rrhh/procesos-actions', () => ({
  cancelarProceso: vi.fn(), cerrarProceso: vi.fn(), completarTarea: vi.fn(),
  desmarcarTarea: vi.fn(), materializarTickets: vi.fn(),
}))

import { ProcesoDetalleView } from './proceso-detalle-view'

function vista(o: { estadoTarea?: string; estadoProceso?: string; puedeVerContrato?: boolean; clave?: string }) {
  const tarea = {
    id: 't1', carril: 'rrhh', clase: 'derivada', clave: o.clave ?? 'contrato_firmado',
    titulo: 'Contrato firmado', obligatoria: true, bloquea_cierre: true,
    estado: o.estadoTarea ?? 'pendiente', comprobacion: 'El contrato vigente tiene su firma', ticket_id: null,
  }
  const porCarril = { rrhh: { completadas: 0, total: 1, porcentaje: 0 }, it: { completadas: 0, total: 0, porcentaje: 0 } }
  const props = {
    proceso: {
      id: 'pr1', estado: o.estadoProceso ?? 'en_curso', tipo: 'onboarding', notas: '', employee_id: 'emp-9',
      tareas: [tarea], bloqueos: [], montoBloqueado: 0, solicitudesFirma: {},
      avance: { noComprobables: 0, porCarril }, cierre: { ok: true }, realidad: {},
    },
    puedeEditar: true, puedeAbrirTickets: false, consolidado: false,
    puedeVerContrato: o.puedeVerContrato ?? true,
  } as unknown as Parameters<typeof ProcesoDetalleView>[0]
  return render(<ProcesoDetalleView {...props} />)
}

describe('«Ir a su contrato» en el paso de contrato firmado', () => {
  it('con permiso, proceso abierto y tarea pendiente enlaza a la pestaña Contrato de la ficha', () => {
    vista({})
    const a = screen.getByRole('link', { name: /Ir a su contrato/ })
    expect(a.getAttribute('href')).toBe('/portales/rrhh/colaboradores/emp-9?pestania=contrato')
    expect(a.className.split(/\s+/)).toContain('min-h-11')
    expect(a.className.split(/\s+/)).toContain('md:min-h-0')
  })

  it('sin permiso de compensación no aparece', () => {
    vista({ puedeVerContrato: false })
    expect(screen.queryByRole('link', { name: /Ir a su contrato/ })).toBeNull()
  })

  it('con el proceso cerrado no aparece', () => {
    vista({ estadoProceso: 'completado' })
    expect(screen.queryByRole('link', { name: /Ir a su contrato/ })).toBeNull()
  })

  it('con la tarea completada no aparece', () => {
    vista({ estadoTarea: 'completada' })
    expect(screen.queryByRole('link', { name: /Ir a su contrato/ })).toBeNull()
  })

  it('otra clave derivada no lo lleva', () => {
    vista({ clave: 'otra_clave' })
    expect(screen.queryByRole('link', { name: /Ir a su contrato/ })).toBeNull()
  })
})
