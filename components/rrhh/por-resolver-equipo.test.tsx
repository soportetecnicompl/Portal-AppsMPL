// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PorResolverEquipoView } from './por-resolver-equipo'
import { porResolverDelEquipo, type FilaEquipo } from '@/lib/rrhh/por-resolver-equipo'
import type { AccionesSolicitud } from '@/lib/rrhh/permisos-guiado/acciones'

// Los botones arrastran server actions y next-auth: no es lo que se prueba acá.
vi.mock('@/components/rrhh/permisos/acciones-guiadas', () => ({
  AccionesGuiadas: ({ etiquetaAprobar }: { etiquetaAprobar?: string }) => <button>{etiquetaAprobar}</button>,
}))

const fila = (id: string, o: Partial<FilaEquipo> = {}): FilaEquipo => ({
  id, tipo: 'vacaciones', estado: 'pendiente', flujo: 2, desde: '2026-12-20', hasta: '2026-12-24',
  dias_habiles: 3, created_at: '2026-12-10T12:00:00Z', colaborador: 'Ana Pérez', ...o,
})
const jefe: AccionesSolicitud = { acciones: ['aprobar_jefe', 'rechazar'], sueldoAlAprobar: null }

describe('PorResolverEquipoView', () => {
  it('sin nada que resolver no pinta la franja', () => {
    const { container } = render(
      <PorResolverEquipoView datos={porResolverDelEquipo([], {}, '2026-12-15')} acciones={{}} />,
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('cada fila dice quién, qué, cuánto lleva esperando, y ofrece aprobar y pasar a RRHH', () => {
    const solicitudes = [fila('a')]
    render(<PorResolverEquipoView
      datos={porResolverDelEquipo(solicitudes, { a: jefe }, '2026-12-15')} acciones={{ a: jefe }} />)
    expect(screen.getByText('Ana Pérez')).toBeInTheDocument()
    expect(screen.getByText(/Espera tu respuesta hace 5 días/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Aprobar y pasar a RRHH' })).toBeInTheDocument()
  })

  it('una diligencia, que queda resuelta con la jefatura, dice solo «Aprobar»', () => {
    const solicitudes = [fila('d', { tipo: 'diligencia_personal', created_at: '2026-12-15T08:00:00Z' })]
    render(<PorResolverEquipoView
      datos={porResolverDelEquipo(solicitudes, { d: jefe }, '2026-12-15')} acciones={{ d: jefe }} />)
    expect(screen.getByRole('button', { name: 'Aprobar' })).toBeInTheDocument()
    expect(screen.getByText(/Llegó hoy/)).toBeInTheDocument()
    expect(screen.getByText(/queda resuelta contigo/)).toBeInTheDocument()
  })

  it('las de una sola etapa mandan a la bandeja en vez de pintar botones', () => {
    render(<PorResolverEquipoView
      datos={porResolverDelEquipo([fila('x', { flujo: 1 })], {}, '2026-12-15')} acciones={{}} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByRole('link', { name: /bandeja de solicitudes/ })).toHaveAttribute('href', '/portales/rrhh/vacaciones')
  })

  it("muestra el motivo, el saldo que le quedaría y con quién coincide", () => {
    const s = fila("a", { motivo: "Viaje familiar", employee_id: "e1", dias_habiles: 3 })
    render(<PorResolverEquipoView
      datos={porResolverDelEquipo([s], { a: jefe }, "2026-12-15")} acciones={{ a: jefe }}
      contexto={{ a: { saldoDisponible: 10, coinciden: ["Luis Mora"] } }} />)
    expect(screen.getByText(/Viaje familiar/)).toBeInTheDocument()
    expect(screen.getByText("Le quedarían 7 días")).toBeInTheDocument()
    expect(screen.getByText("Coincide con Luis Mora")).toBeInTheDocument()
  })

  it("avisa cuando la solicitud excede el saldo", () => {
    const s = fila("a", { employee_id: "e1", dias_habiles: 5 })
    render(<PorResolverEquipoView
      datos={porResolverDelEquipo([s], { a: jefe }, "2026-12-15")} acciones={{ a: jefe }}
      contexto={{ a: { saldoDisponible: 2, coinciden: [] } }} />)
    expect(screen.getByText("Excede su saldo por 3 días")).toBeInTheDocument()
    expect(screen.queryByText(/Coincide/)).toBeNull()
  })

  it("sin contexto la fila sale igual, sin pistas", () => {
    render(<PorResolverEquipoView
      datos={porResolverDelEquipo([fila("a")], { a: jefe }, "2026-12-15")} acciones={{ a: jefe }} />)
    expect(screen.queryByRole("list", { name: "Para decidir" })).toBeNull()
  })
})
