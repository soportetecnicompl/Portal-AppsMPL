// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/lib/rrhh/solicitudes-actions', () => ({
  crearSolicitud: vi.fn(), editarSolicitud: vi.fn(), resolverSolicitud: vi.fn(),
}))
vi.mock('@/lib/rrhh/incapacidades-actions', () => ({ editarIncapacidad: vi.fn() }))
vi.mock('@/lib/rrhh/avisos-actions', () => ({ enviarAvisosDeVencimiento: vi.fn() }))
vi.mock('@/lib/rrhh/comentarios-actions', () => ({
  borrarComentario: vi.fn(), comentarIncapacidad: vi.fn(), comentarSolicitud: vi.fn(),
}))
vi.mock('@/lib/rrhh/tramites/tramites-actions', () => ({ comentarTramite: vi.fn() }))
// La bandeja ahora incluye los botones de los permisos guiados (acciones de servidor con next-auth).
vi.mock('@/lib/rrhh/permisos-guiado/etapas-actions', () => ({}))

import { SolicitudesView } from './solicitudes-view'
import { ModalEditarSolicitud } from './modal-editar-solicitud'
import { ModalEditarIncapacidad } from './modal-editar-incapacidad'
import type { SolicitudConPersona } from '@/lib/rrhh/solicitudes'
import type { IncapacidadResuelta } from '@/lib/rrhh/incapacidades-server'

const solicitud = {
  id: '5b1f6c3e-8d2a-4e7b-9c41-2a6d8e0f1b37', employee_id: '0c9a7d52-3b1e-4f68-a2d4-7e5c1b9f8a60',
  tipo: 'vacaciones', estado: 'pendiente', desde: '2026-10-20', hasta: '2026-10-22', dias_habiles: 3,
  motivo: '', solicitante_email: 'ana@mpl.hn', aprobador_email: '', resolucion: '', resuelto_el: null,
  modificado_por_email: '', modificado_en: null, motivo_modificacion: '', excepcion_anticipacion: '',
  created_at: '2026-10-10T12:00:00Z', colaborador: 'Ana Pérez', sede: 'SPS',
} as unknown as SolicitudConPersona

const incapacidad = {
  id: '7d3e9a14-5c28-4b6f-8e01-9a4c2d7b3f58', employee_id: '0c9a7d52-3b1e-4f68-a2d4-7e5c1b9f8a60',
  tipo: 'enfermedad', desde: '2026-10-12', hasta: '2026-10-14', dias_boleta: null, diagnostico: '',
  medico: '', centro_medico: '', boleta_documento_id: null, estado: 'reportada',
  registrado_por_email: 'ana@mpl.hn', notas: '', verDiagnostico: true, colaborador: 'Ana Pérez',
} as unknown as IncapacidadResuelta

/** Tactil bajo md (44px) y como siempre desde md: el piso solo existe en el celular. */
function esTactil(b: HTMLElement) {
  const c = b.className.split(/\s+/)
  expect(c).toContain('min-h-11')
  expect(c).toContain('md:min-h-0')
}

describe('botones de los diálogos de RRHH: 44px en el celular', () => {
  it('resolver una solicitud: Cancelar y Aprobar/Rechazar', () => {
    const props = {
      solicitudes: [solicitud], colaboradores: [], aniosFaltantes: [], solapamientos: {}, saldoPropio: null,
      miEmail: 'jefe@mpl.hn', hoy: '2026-10-16', anticipacion: null, puedeAprobar: true, puedeCrear: false,
      puedeEditar: true, comentarios: {},
    } as unknown as Parameters<typeof SolicitudesView>[0]
    render(<SolicitudesView {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Rechazar la solicitud de Ana Pérez' }))
    const dialogo = screen.getByRole('dialog')
    const botones = Array.from(dialogo.querySelectorAll('button'))
    expect(botones.map(b => b.textContent)).toEqual(['Cancelar', 'Rechazar'])
    botones.forEach(esTactil)
  })

  it('modificar una solicitud: Cancelar y Guardar cambios', () => {
    render(
      <ModalEditarSolicitud solicitud={solicitud} miEmail="jefe@mpl.hn" puedeEditar puedeAprobar
        anticipacion={null} onCerrar={() => {}} onGuardado={() => {}} />,
    )
    esTactil(screen.getByRole('button', { name: 'Cancelar' }))
    esTactil(screen.getByRole('button', { name: 'Guardar cambios' }))
  })

  it('modificar una incapacidad: Cancelar y Guardar cambios', () => {
    render(
      <ModalEditarIncapacidad incapacidad={incapacidad} miEmail="rrhh@mpl.hn" puedeEditar
        onCerrar={() => {}} onGuardado={() => {}} />,
    )
    esTactil(screen.getByRole('button', { name: 'Cancelar' }))
    esTactil(screen.getByRole('button', { name: 'Guardar cambios' }))
  })
})
