// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { SLADashboard } from './sla'
import type { Ticket } from '@/lib/it-manager/types'

/**
 * El aviso de feriados faltantes.
 *
 * El cálculo del SLA no se prueba acá —eso vive en `lib/it-manager/sla.test.ts` y en
 * `sla-horario.test.ts`, sin DOM—. Lo que se comprueba es lo único que el panel decide por su
 * cuenta: si avisa o no. Un año sin feriados cargados acorta el plazo de todos los tickets de esa
 * semana y el número sale plausible, así que el aviso es la diferencia entre un dato incompleto y un
 * dato incompleto que nadie ve.
 *
 * Los años se derivan del año en curso y no se escriben a mano: el panel mira el rango que va del
 * ticket más viejo hasta HOY, así que un '2026' hardcodeado convertiría estos tests en una bomba de
 * tiempo para el 1 de enero.
 *
 * Se lee por `textContent` y no con `getByText` a propósito: la advertencia lleva un icono en medio,
 * que parte el texto en varios nodos.
 */

// El año en Honduras, con `Intl` y zona explícita por el mismo motivo que el resto del módulo.
const ANIO = Number(
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa', year: 'numeric' })
    .format(new Date()),
)

function ticket(anio: number = ANIO): Ticket {
  return {
    id: 'id', empresa_id: 'emp-1', number: 1, title: 't', description: '', type: 'soporte',
    status: 'abierto', priority: 'media', employee_id: null, asset_id: null,
    license_id: null, assigned_to: '', created_by: '', created_by_email: '',
    notes: '', resolved_at: null,
    created_at: `${anio}-01-02T15:00:00Z`,
    updated_at: `${anio}-01-02T15:00:00Z`,
  }
}

describe('SLADashboard', () => {
  it('dice siempre en qué horario corre el plazo', () => {
    const { container } = render(
      <SLADashboard tickets={[ticket()]} feriados={new Set()} aniosConMoviles={[ANIO]} />,
    )
    expect(container.textContent).toContain('lunes a viernes de 8:30 a 17:30')
  })

  it('avisa cuando al año de un ticket le faltan los feriados', () => {
    const { container } = render(
      <SLADashboard tickets={[ticket()]} feriados={new Set()} aniosConMoviles={[]} />,
    )
    expect(container.textContent).toContain(`Sin feriados cargados de ${ANIO}`)
  })

  it('no avisa cuando el año está cargado', () => {
    const { container } = render(
      <SLADashboard tickets={[ticket()]} feriados={new Set()} aniosConMoviles={[ANIO]} />,
    )
    expect(container.textContent).not.toContain('Sin feriados cargados')
  })

  it('nombra todos los años faltantes, no sólo el primero', () => {
    // Un ticket de hace dos años, con sólo el año intermedio cargado: el aviso tiene que nombrar el
    // primero y el actual, y no el que sí está.
    const { container } = render(
      <SLADashboard tickets={[ticket(ANIO - 2)]} feriados={new Set()} aniosConMoviles={[ANIO - 1]} />,
    )
    expect(container.textContent).toContain(`Sin feriados cargados de ${ANIO - 2}, ${ANIO}`)
    expect(container.textContent).not.toContain(String(ANIO - 1))
  })

  it('sin tickets no avisa nada: no hay plazo que calcular', () => {
    const { container } = render(
      <SLADashboard tickets={[]} feriados={new Set()} aniosConMoviles={[]} />,
    )
    expect(container.textContent).not.toContain('Sin feriados cargados')
  })
})
