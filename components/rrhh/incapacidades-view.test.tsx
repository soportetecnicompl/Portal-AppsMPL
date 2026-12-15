// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/lib/rrhh/incapacidades-actions', () => ({
  anularIncapacidad: vi.fn(), confirmarIncapacidad: vi.fn(), registrarIncapacidad: vi.fn(),
  reportarIncapacidad: vi.fn(), repararDias: vi.fn(),
}))
vi.mock('@/lib/rrhh/documentos-actions', () => ({
  crearUrlSubida: vi.fn(), registrarDocumento: vi.fn(),
}))
vi.mock('@/lib/rrhh/boleta-actions', () => ({
  adjuntarBoleta: vi.fn(), crearUrlSubidaBoleta: vi.fn(),
}))
vi.mock('@/lib/rrhh/comentarios-actions', () => ({
  borrarComentario: vi.fn(), comentarIncapacidad: vi.fn(), comentarSolicitud: vi.fn(),
}))
vi.mock('@/lib/rrhh/tramites/tramites-actions', () => ({ comentarTramite: vi.fn() }))

import { IncapacidadesView } from './incapacidades-view'
import type { IncapacidadResuelta } from '@/lib/rrhh/incapacidades-server'

const incapacidad = (extra: Partial<IncapacidadResuelta> = {}): IncapacidadResuelta => ({
  id: '7d3e9a14-5c28-4b6f-8e01-9a4c2d7b3f58',
  employee_id: '0c9a7d52-3b1e-4f68-a2d4-7e5c1b9f8a60',
  tipo: 'enfermedad',
  desde: '2026-10-12',
  hasta: '2026-10-14',
  dias_boleta: null,
  diagnostico: '',
  medico: '',
  centro_medico: '',
  boleta_documento_id: null,
  estado: 'reportada',
  registrado_por_email: 'ana@mpl.hn',
  confirmado_por_email: '',
  confirmado_en: null,
  modificado_por_email: '',
  modificado_en: null,
  motivo_modificacion: '',
  notas: '',
  anulado_por_email: '',
  anulado_en: null,
  motivo_anulacion: '',
  created_at: '2026-10-10T12:00:00Z',
  colaborador: 'Ana Pérez',
  conteo: { calendario: 3, habiles: 3 },
  reparto: { ok: false, motivo: 'sin_parametro', clave: 'x' },
  contraste: { estado: 'sin_boleta' },
  diasRegistrados: 0,
  diasIncompletos: false,
  verDiagnostico: true,
  ...extra,
} as unknown as IncapacidadResuelta)

describe('IncapacidadesView: acciones táctiles', () => {
  it('Confirmar y Anular son táctiles y con texto', () => {
    render(
      <IncapacidadesView
        incapacidades={[incapacidad()]}
        colaboradores={[]}
        puedeEditar
        puedeReportar={false}
        miEmail="rrhh@mpl.hn"
        miEmployeeId={null}
        comentarios={{}}
      />,
    )
    const confirmar = screen.getByRole('button', { name: /Confirmar y registrar los días/ })
    const anular = screen.getByRole('button', { name: 'Anular' })
    for (const b of [confirmar, anular]) {
      expect(b.className).toContain('min-h-11')
    }
    expect(confirmar.textContent).toContain('Confirmar y registrar los días')
    expect(confirmar.parentElement).toBe(anular.parentElement)
    expect(confirmar.parentElement!.className).toContain('gap-3')
    expect(confirmar.parentElement!.className).toContain('basis-full')
  })
})

describe('IncapacidadesView: la fila no se aprieta en el celular', () => {
  it('bajo md el texto y el reparto ocupan cada uno el ancho completo; desde md como siempre', () => {
    render(
      <IncapacidadesView
        incapacidades={[incapacidad()]}
        colaboradores={[]}
        puedeEditar
        puedeReportar={false}
        miEmail="rrhh@mpl.hn"
        miEmployeeId={null}
        comentarios={{}}
      />,
    )
    const texto = screen.getByText('Ana Pérez').closest('div')!.parentElement!
    const reparto = texto.nextElementSibling as HTMLElement
    for (const el of [texto, reparto]) {
      const c = el.className.split(/\s+/)
      expect(c).toContain('basis-full')
      expect(c).toContain('md:basis-auto')
    }
    expect(reparto.className.split(/\s+/)).toContain('min-w-0')
    expect(reparto.className.split(/\s+/)).toContain('md:shrink-0')
    expect(reparto.className.split(/\s+/)).toContain('text-left')
    expect(reparto.className.split(/\s+/)).toContain('md:text-right')
    expect(reparto.className.split(/\s+/)).not.toContain('shrink-0')
  })
})

describe('IncapacidadesView: quién puede registrar', () => {
  const props = { incapacidades: [], colaboradores: [], miEmail: 'ana@mpl.hn', miEmployeeId: 'e1', comentarios: {} }

  it('quien reporta la suya ve un botón de verdad, táctil, y al abrirlo el formulario con campos de 44 px', async () => {
    render(<IncapacidadesView {...props} puedeEditar={false} puedeReportar />)
    const boton = screen.getByRole('button', { name: 'Reportar mi incapacidad' })
    expect(boton.className).toContain('min-h-11')
    await userEvent.click(boton)
    expect(screen.getByLabelText('Médico').className).toContain('min-h-11')
  })

  it('RRHH ve «Registrar una incapacidad» y no el reporte propio', () => {
    render(<IncapacidadesView {...props} puedeEditar puedeReportar={false} />)
    expect(screen.getByRole('button', { name: 'Registrar una incapacidad' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Reportar mi incapacidad' })).toBeNull()
  })

  it('en el consolidado no abre un formulario que fallaría: dice que hay que elegir una empresa', async () => {
    render(<IncapacidadesView {...props} puedeEditar puedeReportar={false} sinEmpresaActiva />)
    await userEvent.click(screen.getByRole('button', { name: 'Registrar una incapacidad' }))
    expect(screen.getByRole('status').textContent).toContain('Elegí una empresa')
    expect(screen.queryByLabelText('Médico')).toBeNull()
  })
})
