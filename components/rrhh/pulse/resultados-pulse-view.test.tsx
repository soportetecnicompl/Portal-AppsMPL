// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import type { ResultadoCorte, ResultadosPulse } from '@/lib/rrhh/pulse/agregados'
import type { VistaResultados } from '@/lib/rrhh/pulse/resultados-server'
import { fechaCorta } from '@/lib/formato'
import { ResultadosPulseView } from './resultados-pulse-view'

const RONDA = { id: 'r1', nombre: 'Clima de octubre', estado: 'cerrada' as const, abre: '2026-10-01', cierra: '2026-10-31' }
const VISIBLE: ResultadoCorte = {
  clave: 'total', etiqueta: 'Toda la ronda', visible: true, respuestas: 12, elegibles: 20, tasa: 60,
  preguntas: [
    { orden: 1, texto: 'Me siento parte de mi equipo', tipo: 'escala', visible: true, n: 12, promedio: 4.2, distribucion: [0, 1, 1, 4, 6], enps: null },
    { orden: 2, texto: '¿Recomendarías MPL?', tipo: 'enps', visible: true, n: 12, promedio: 8.1, distribucion: [0, 0, 0, 0, 0, 0, 2, 2, 2, 3, 3], enps: { promotores: 6, pasivos: 4, detractores: 2, valor: 33 } },
    { orden: 3, texto: 'Tengo las herramientas que necesito', tipo: 'escala', visible: false },
  ],
}
const OCULTO: ResultadoCorte = { clave: 'otros', etiqueta: 'Otros grupos (menores al mínimo)', visible: false }
const DEPTO_VISIBLE: ResultadoCorte = { ...VISIBLE, clave: '7a1c2d3e-4b5f-4a6b-9c8d-0e1f2a3b4c5d', etiqueta: 'Operaciones', respuestas: 7, elegibles: 9, tasa: 78 } as ResultadoCorte

function empresa(r: Partial<ResultadosPulse> = {}, extra: Partial<Extract<VistaResultados, { tipo: 'empresa' }>> = {}): VistaResultados {
  return {
    tipo: 'empresa', ronda: RONDA, terminada: true, preparando: false, participaciones: 12,
    resultados: { total: VISIBLE, corte: 'departamento', cortes: [], comentarios: [], ...r },
    ...extra,
  }
}

describe('ResultadosPulseView', () => {
  it('con la ronda abierta RRHH ve el aviso y cuántos respondieron, sin una cifra de resultados', () => {
    const vista: VistaResultados = { tipo: 'empresa', ronda: { ...RONDA, estado: 'abierta' }, terminada: false, preparando: false, participaciones: 3, resultados: null }
    const { container } = render(<ResultadosPulseView vista={vista} />)
    expect(screen.getByText(/Esta encuesta sigue abierta\. Los resultados se muestran cuando termina para que nadie pueda deducir qué respondió quien llegó último\./)).toBeInTheDocument()
    expect(screen.getByText(/3 respuestas/)).toBeInTheDocument()
    expect(screen.queryByText(/de 5/)).toBeNull()
    expect(screen.queryByText(/eNPS/)).toBeNull()
    expect(container.querySelector('table')).toBeNull()
  })

  it('con la ronda abierta la jefatura ve el aviso SIN ningún número', () => {
    const vista: VistaResultados = { tipo: 'equipo', ronda: { ...RONDA, estado: 'abierta', abre: 'x', cierra: 'y' }, terminada: false, preparando: false, resultado: null }
    const { container } = render(<ResultadosPulseView vista={vista} />)
    expect(screen.getByText(/Esta encuesta sigue abierta/)).toBeInTheDocument()
    const zona = container.querySelector('[data-estado="abierta"]')
    expect(zona).not.toBeNull()
    expect(zona!.textContent).not.toMatch(/\d/)
  })

  it('terminada pero preparando: solo el aviso, ninguna cifra', () => {
    const vista: VistaResultados = { tipo: 'empresa', ronda: RONDA, terminada: true, preparando: true, participaciones: 12, resultados: null }
    const { container } = render(<ResultadosPulseView vista={vista} />)
    expect(screen.getByText('Las respuestas se están preparando. Vuelve a intentarlo en unos minutos.')).toBeInTheDocument()
    expect(container.querySelector('table')).toBeNull()
    expect(screen.queryByText(/12/)).toBeNull()
    expect(screen.queryByText(/respuestas ·/)).toBeNull()
  })

  it('preparando en la vista de equipo tampoco muestra cifras', () => {
    const vista: VistaResultados = { tipo: 'equipo', ronda: RONDA, terminada: true, preparando: true, resultado: null }
    render(<ResultadosPulseView vista={vista} />)
    expect(screen.getByText(/Las respuestas se están preparando/)).toBeInTheDocument()
    expect(screen.queryByRole('region')).toBeNull()
  })

  it('RRHH ve el total con tasa, promedio con un decimal y eNPS', () => {
    render(<ResultadosPulseView vista={empresa()} />)
    const total = screen.getByRole('region', { name: 'Toda la ronda' })
    expect(within(total).getByText('12 respuestas · 60 % de participación')).toBeInTheDocument()
    expect(within(total).getByText('4.2 de 5')).toBeInTheDocument()
    expect(within(total).getByText(/eNPS \+33/)).toBeInTheDocument()
    expect(within(total).getByText(/6 promotores/)).toBeInTheDocument()
    expect(within(total).getByText(/2 detractores/)).toBeInTheDocument()
  })

  it('una pregunta con pocas respuestas dice "Pocas respuestas" y no trae números en su fila', () => {
    render(<ResultadosPulseView vista={empresa()} />)
    const total = screen.getByRole('region', { name: 'Toda la ronda' })
    const fila = within(total).getByText('Tengo las herramientas que necesito').closest('tr')!
    expect(within(fila).getByText('Pocas respuestas')).toBeInTheDocument()
    expect(fila.textContent!.replace('Tengo las herramientas que necesito', '')).not.toMatch(/\d/)
  })

  it('la distribución tiene alternativa de texto con las cantidades, no solo barras', () => {
    render(<ResultadosPulseView vista={empresa()} />)
    const total = screen.getByRole('region', { name: 'Toda la ronda' })
    const tablas = within(total).getAllByRole('table')
    expect(tablas.length).toBeGreaterThan(0)
    for (const t of tablas) expect(t.querySelector('caption')).not.toBeNull()
    expect(total.textContent).toMatch(/6/)
  })

  it('los grupos chicos van en UNA tarjeta "Otros grupos (menores al mínimo)", al final, sin nombre ni cifra', () => {
    render(<ResultadosPulseView vista={empresa({ cortes: [DEPTO_VISIBLE, OCULTO] })} />)
    const otros = screen.getByRole('region', { name: 'Otros grupos (menores al mínimo)' })
    const tarjetas = screen.getAllByRole('region').map(r => r.getAttribute('aria-labelledby'))
    expect(tarjetas.at(-1)).toBe(otros.getAttribute('aria-labelledby'))
    // Atributos incluidos (data-*, title, aria-*, style); solo se quitan el dibujo del icono y las clases de Tailwind.
    const html = otros.outerHTML.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/ class="[^"]*"/g, '').replace(/<\/?[a-z0-9]+/g, '<')
    expect(html).not.toMatch(/\d/)
    expect(otros.querySelector('table, [role="img"], progress, meter')).toBeNull()
    expect(otros.textContent).not.toMatch(/respuestas|participación|%|Ventas/)
    expect(screen.getAllByText(/menores al mínimo/)).toHaveLength(1)
    expect(within(otros).getByText('Sin cifras, para que nadie pueda ser identificado')).toBeInTheDocument()
  })

  it('muestra solo el nivel de la ronda: "por departamento" no nombra sedes y viceversa', () => {
    const { rerender } = render(<ResultadosPulseView vista={empresa({ cortes: [DEPTO_VISIBLE] })} />)
    expect(screen.getByRole('heading', { name: 'Resultados por departamento' })).toBeInTheDocument()
    expect(screen.queryByText(/por sede/i)).toBeNull()
    rerender(<ResultadosPulseView vista={empresa({ corte: 'sede', cortes: [{ ...DEPTO_VISIBLE, clave: 'TGU', etiqueta: 'TGU' } as ResultadoCorte] })} />)
    expect(screen.getByRole('heading', { name: 'Resultados por sede' })).toBeInTheDocument()
    expect(screen.queryByText(/por departamento/i)).toBeNull()
  })

  it('los comentarios salen como lista, sin nombre, grupo ni hora, en el orden recibido', () => {
    const vista = empresa({ comentarios: [{ orden: 4, texto: '¿Qué cambiarías?', comentarios: ['Zeta', 'alfa', 'Mejorar el café'] }] })
    render(<ResultadosPulseView vista={vista} />)
    const lista = screen.getByRole('list', { name: '¿Qué cambiarías?' })
    expect(within(lista).getAllByRole('listitem').map(li => li.textContent)).toEqual(['Zeta', 'alfa', 'Mejorar el café'])
  })

  it('el total oculto no inventa cifras', () => {
    const vista = empresa({ total: { clave: 'total', etiqueta: 'Toda la ronda', visible: false } })
    render(<ResultadosPulseView vista={vista} />)
    const total = screen.getByRole('region', { name: 'Toda la ronda' })
    expect(within(total).getByText('Grupo menor al mínimo')).toBeInTheDocument()
    expect(total.textContent!.replace('Toda la ronda', '')).not.toMatch(/\d/)
  })

  it('la jefatura con menos de 5 respuestas en su equipo ve el aviso y nada más', () => {
    const vista: VistaResultados = {
      tipo: 'equipo', ronda: RONDA, terminada: true, preparando: false,
      resultado: { equipo: { clave: 'equipo', etiqueta: 'Tu equipo', visible: false }, comentarios: [] },
    }
    render(<ResultadosPulseView vista={vista} />)
    const equipo = screen.getByRole('region', { name: 'Tu equipo' })
    expect(within(equipo).getByText('Grupo menor al mínimo')).toBeInTheDocument()
    expect(equipo.textContent!.replace('Tu equipo', '')).not.toMatch(/\d/)
    expect(screen.queryByText(/Resultados por/)).toBeNull()
  })

  it('la jefatura con equipo visible ve sus cifras', () => {
    const vista: VistaResultados = {
      tipo: 'equipo', ronda: RONDA, terminada: true, preparando: false,
      resultado: { equipo: { ...VISIBLE, clave: 'equipo', etiqueta: 'Tu equipo' } as ResultadoCorte, comentarios: [] },
    }
    render(<ResultadosPulseView vista={vista} />)
    expect(within(screen.getByRole('region', { name: 'Tu equipo' })).getByText('4.2 de 5')).toBeInTheDocument()
  })

  it('las fechas de la ronda salen en formato corto, no en ISO', () => {
    render(<ResultadosPulseView vista={empresa()} />)
    const linea = screen.getByText(/Cerrada/)
    expect(linea.textContent).toContain(`${fechaCorta('2026-10-01T12:00:00Z')} al ${fechaCorta('2026-10-31T12:00:00Z')}`)
    expect(linea.textContent).not.toMatch(/\d{4}-\d\d-\d\d/)
  })

  it('el DOM no trae uuids ni marcas de tiempo', () => {
    const { container } = render(<ResultadosPulseView vista={empresa({ cortes: [DEPTO_VISIBLE, OCULTO] })} />)
    expect(container.innerHTML).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i)
    expect(container.innerHTML).not.toMatch(/\d{4}-\d\d-\d\dT\d\d:\d\d/)
  })
})
