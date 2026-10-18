// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/lib/rrhh/solicitudes-actions', () => ({
  crearSolicitud: vi.fn(), editarSolicitud: vi.fn(), resolverSolicitud: vi.fn(),
}))
vi.mock('@/lib/rrhh/avisos-actions', () => ({ enviarAvisosDeVencimiento: vi.fn() }))
vi.mock('@/lib/rrhh/comentarios-actions', () => ({
  borrarComentario: vi.fn(), comentarIncapacidad: vi.fn(), comentarSolicitud: vi.fn(),
}))
vi.mock('@/lib/rrhh/tramites/tramites-actions', () => ({ comentarTramite: vi.fn() }))

import { SolicitudesView } from './solicitudes-view'
import type { SolicitudConPersona } from '@/lib/rrhh/solicitudes'

const solicitud = (extra: Partial<SolicitudConPersona> = {}): SolicitudConPersona => ({
  id: '5b1f6c3e-8d2a-4e7b-9c41-2a6d8e0f1b37',
  employee_id: '0c9a7d52-3b1e-4f68-a2d4-7e5c1b9f8a60',
  tipo: 'vacaciones',
  estado: 'pendiente',
  desde: '2026-10-20',
  hasta: '2026-10-22',
  dias_habiles: 3,
  motivo: '',
  solicitante_email: 'ana@mpl.hn',
  aprobador_email: '',
  resolucion: '',
  resuelto_el: null,
  modificado_por_email: '',
  modificado_en: null,
  motivo_modificacion: '',
  excepcion_anticipacion: '',
  created_at: '2026-10-10T12:00:00Z',
  colaborador: 'Ana Pérez',
  sede: 'SPS',
  ...extra,
} as SolicitudConPersona)

function props(extra: Record<string, unknown> = {}) {
  return {
    solicitudes: [solicitud()],
    colaboradores: [],
    aniosFaltantes: [],
    solapamientos: {},
    saldoPropio: null,
    miEmail: 'jefe@mpl.hn',
    hoy: '2026-10-16',
    anticipacion: null,
    puedeAprobar: true,
    puedeCrear: false,
    puedeEditar: true,
    comentarios: {},
    ...extra,
  } as Parameters<typeof SolicitudesView>[0]
}

describe('SolicitudesView: aprobar sin error de toque', () => {
  it('la pendiente de otra persona muestra Aprobar y Rechazar con texto y de 44px', () => {
    render(<SolicitudesView {...props()} />)
    const aprobar = screen.getByRole('button', { name: 'Aprobar la solicitud de Ana Pérez' })
    const rechazar = screen.getByRole('button', { name: 'Rechazar la solicitud de Ana Pérez' })
    expect(aprobar.textContent).toContain('Aprobar')
    expect(aprobar.className).toContain('min-h-11')
    expect(rechazar.textContent).toContain('Rechazar')
    expect(rechazar.className).toContain('min-h-11')
  })

  it('Aprobar y Rechazar no están pegados', () => {
    render(<SolicitudesView {...props()} />)
    const aprobar = screen.getByRole('button', { name: 'Aprobar la solicitud de Ana Pérez' })
    const rechazar = screen.getByRole('button', { name: 'Rechazar la solicitud de Ana Pérez' })
    expect(aprobar.parentElement).toBe(rechazar.parentElement)
    expect(aprobar.parentElement!.className).toContain('gap-3')
    expect(aprobar.parentElement!.className).toContain('basis-full')
  })

  it('la propia no muestra Aprobar', () => {
    render(<SolicitudesView {...props({ miEmail: 'ana@mpl.hn' })} />)
    expect(screen.queryByRole('button', { name: /^Aprobar/ })).toBeNull()
  })

  it('el diálogo de resolver se desplaza por dentro', () => {
    render(<SolicitudesView {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar la solicitud de Ana Pérez' }))
    const dialogo = screen.getByRole('dialog')
    const interno = dialogo.firstElementChild as HTMLElement
    expect(interno.className).toContain('max-h-[90vh]')
    expect(interno.className).toContain('overflow-y-auto')
  })
})

describe('SolicitudesView: la fila no se aprieta en el celular', () => {
  it('bajo md el texto va primero y a todo el ancho; desde md vuelve a la fila de siempre', () => {
    render(<SolicitudesView {...props()} />)
    const texto = screen.getByText(/Ana Pérez/, { selector: 'span.block' }).parentElement!
    const c = texto.className.split(/\s+/)
    expect(c).toContain('min-w-0')
    expect(c).toContain('order-first')
    expect(c).toContain('basis-full')
    expect(c).toContain('md:order-none')
    expect(c).toContain('md:flex-1')
  })

  it('la fila sigue siendo envolvente y el texto recupera su flex-1 desde md', () => {
    render(<SolicitudesView {...props()} />)
    const texto = screen.getByText(/Ana Pérez/, { selector: 'span.block' }).parentElement!
    expect(texto.parentElement!.className.split(/\s+/)).toContain('flex-wrap')
    // Sin estas tres clases el texto compartiría línea con el chip en el celular o, en computador,
    // dejaría de ocupar el espacio sobrante.
    for (const clase of ['basis-full', 'md:order-none', 'md:flex-1']) {
      expect(texto.className.split(/\s+/)).toContain(clase)
    }
  })
})
