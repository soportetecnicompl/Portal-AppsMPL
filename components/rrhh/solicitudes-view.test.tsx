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
const etapas = vi.hoisted(() => ({
  aprobarComoJefe: vi.fn(), aprobarComoRrhh: vi.fn(), confirmarSueldo: vi.fn(),
  rechazarGuiada: vi.fn(), cancelarGuiada: vi.fn(),
}))
vi.mock('@/lib/rrhh/permisos-guiado/etapas-actions', () => etapas)

import userEvent from '@testing-library/user-event'
import { within } from '@testing-library/react'
import { SolicitudesView } from './solicitudes-view'
import { crearSolicitud, resolverSolicitud } from '@/lib/rrhh/solicitudes-actions'
import type { SolicitudConPersona } from '@/lib/rrhh/solicitudes'
import { fechaDeDia } from '@/lib/rrhh/permisos-guiado/presentacion'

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

const S2 = '6c2a7d4f-9e3b-4f8c-8d52-3b7e9f1a2c48'
const S3 = '7d3b8e5a-0f4c-4a9d-9e63-4c8f0a2b3d59'
const S4 = '8e4c9f6b-1a5d-4b0e-8f74-5d9a1b3c4e60'
const S5 = '9f5d0a7c-2b6e-4c1f-9a85-6e0b2c4d5f71'
const beto = (extra: Partial<SolicitudConPersona> = {}) => solicitud({
  id: S2, flujo: 2, colaborador: 'Beto Díaz', solicitante_email: 'beto@mpl.hn', ...extra,
})
const ETAPA_JEFE = { acciones: ['aprobar_jefe', 'rechazar'], sueldoAlAprobar: null }

describe('SolicitudesView: etapas de los permisos guiados', () => {
  it('una solicitud flujo 1 muestra los botones de siempre y una flujo 2 los de su etapa', async () => {
    const user = userEvent.setup()
    etapas.rechazarGuiada.mockResolvedValue({ ok: true })
    etapas.aprobarComoJefe.mockResolvedValue({ ok: true })
    render(<SolicitudesView {...props({
      solicitudes: [
        solicitud({ flujo: 1 }),
        beto(),
        solicitud({ id: S3, flujo: 2, colaborador: 'Carla Ruiz', solicitante_email: 'carla@mpl.hn' }),
      ],
      acciones: { [S2]: ETAPA_JEFE },
    })} />)

    expect(screen.getByRole('button', { name: 'Aprobar la solicitud de Ana Pérez' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Aprobar la solicitud de Beto Díaz' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Aprobar como jefe la solicitud de Beto Díaz' })).toBeTruthy()
    // La edición de la vía de siempre tampoco aplica a una guiada.
    expect(screen.getByRole('button', { name: 'Modificar la solicitud de Ana Pérez' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Modificar la solicitud de Beto Díaz' })).toBeNull()
    // Una flujo 2 sin acciones del servidor no muestra ningún botón de resolver.
    expect(screen.queryByRole('button', { name: /(Aprobar|Rechazar).*Carla Ruiz/ })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Rechazar la solicitud de Beto Díaz' }))
    await user.type(screen.getByRole('textbox', { name: 'Motivo del rechazo' }), 'Cierre de mes')
    await user.click(screen.getByRole('button', { name: 'Confirmar el rechazo' }))
    expect(etapas.rechazarGuiada).toHaveBeenCalledWith(S2, 'Cierre de mes')

    await user.click(screen.getByRole('button', { name: 'Aprobar como jefe la solicitud de Beto Díaz' }))
    expect(screen.queryByRole('radiogroup')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Confirmar la aprobación' }))
    expect(etapas.aprobarComoJefe.mock.calls[0]).toEqual([S2, undefined])
    expect(resolverSolicitud).not.toHaveBeenCalled()
  }, 15000)

  it('el jefe propone el sueldo al aprobar una diligencia y RRHH lo confirma', async () => {
    const user = userEvent.setup()
    for (const f of Object.values(etapas)) f.mockReset().mockResolvedValue({ ok: true })

    const jefe = render(<SolicitudesView {...props({
      solicitudes: [beto({ tipo: 'diligencia_personal' })],
      acciones: { [S2]: { ...ETAPA_JEFE, sueldoAlAprobar: 'proponer' } },
    })} />)
    await user.click(screen.getByRole('button', { name: 'Aprobar como jefe la solicitud de Beto Díaz' }))
    const grupo = screen.getByRole('radiogroup', { name: 'Con o sin sueldo' })
    expect((within(grupo).getByRole('radio', { name: 'Con sueldo' }) as HTMLInputElement).checked).toBe(true)
    await user.click(within(grupo).getByRole('radio', { name: 'Sin sueldo' }))
    await user.click(screen.getByRole('button', { name: 'Confirmar la aprobación' }))
    expect(etapas.aprobarComoJefe).toHaveBeenCalledWith(S2, 'sin_sueldo')
    jefe.unmount()

    const rrhh = render(<SolicitudesView {...props({
      miEmail: 'rrhh@mpl.hn',
      solicitudes: [beto({ tipo: 'diligencia_personal', estado: 'aprobada', sueldo_propuesto: 'sin_sueldo' })],
      acciones: { [S2]: { acciones: ['confirmar_sueldo', 'cancelar'], sueldoAlAprobar: null } },
    })} />)
    expect(screen.getByText('Sin sueldo · propuesto por el jefe')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Confirmar el sueldo de la solicitud de Beto Díaz' }))
    const confirma = screen.getByRole('radiogroup', { name: 'Con o sin sueldo' })
    expect((within(confirma).getByRole('radio', { name: 'Sin sueldo' }) as HTMLInputElement).checked).toBe(true)
    await user.click(within(confirma).getByRole('radio', { name: 'Con sueldo' }))
    await user.click(screen.getByRole('button', { name: 'Guardar el sueldo' }))
    expect(etapas.confirmarSueldo).toHaveBeenCalledWith(S2, 'con_sueldo')
    rrhh.unmount()
  }, 15000)

  it('RRHH aprueba un Home Office confirmando el sueldo que propuso el jefe', async () => {
    const user = userEvent.setup()
    etapas.aprobarComoRrhh.mockReset().mockResolvedValue({ ok: true })
    render(<SolicitudesView {...props({
      miEmail: 'rrhh@mpl.hn',
      solicitudes: [beto({ tipo: 'home_office', estado: 'pendiente_rrhh', sueldo_propuesto: 'sin_sueldo' })],
      acciones: { [S2]: { acciones: ['aprobar_rrhh', 'rechazar'], sueldoAlAprobar: 'confirmar' } },
    })} />)
    await user.click(screen.getByRole('button', { name: 'Aprobar en RRHH la solicitud de Beto Díaz' }))
    expect((screen.getByRole('radio', { name: 'Sin sueldo' }) as HTMLInputElement).checked).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Confirmar la aprobación' }))
    expect(etapas.aprobarComoRrhh).toHaveBeenCalledWith(S2, 'sin_sueldo')
  }, 15000)

  it('el error de la acción se muestra tal cual, como alerta, y cancelar usa cancelarGuiada', async () => {
    const user = userEvent.setup()
    etapas.aprobarComoJefe.mockReset().mockResolvedValue({ ok: false, error: 'Alguien resolvió esta solicitud al mismo tiempo.' })
    etapas.cancelarGuiada.mockReset().mockResolvedValue({ ok: true })
    render(<SolicitudesView {...props({
      solicitudes: [beto(), solicitud({ id: S3, flujo: 2, estado: 'aprobada', colaborador: 'Carla Ruiz' })],
      acciones: { [S2]: ETAPA_JEFE, [S3]: { acciones: ['cancelar'], sueldoAlAprobar: null } },
    })} />)
    await user.click(screen.getByRole('button', { name: 'Aprobar como jefe la solicitud de Beto Díaz' }))
    await user.click(screen.getByRole('button', { name: 'Confirmar la aprobación' }))
    expect(screen.getByRole('alert').textContent).toBe('Alguien resolvió esta solicitud al mismo tiempo.')

    await user.click(screen.getByRole('button', { name: /Todas/ }))
    await user.click(screen.getByRole('button', { name: 'Cancelar esta solicitud' }))
    await user.click(screen.getByRole('button', { name: 'Sí, cancelar' }))
    expect(etapas.cancelarGuiada).toHaveBeenCalledWith(S3)
  }, 15000)

  it('los botones de las etapas miden 44px en el celular', () => {
    render(<SolicitudesView {...props({ solicitudes: [beto()], acciones: { [S2]: ETAPA_JEFE } })} />)
    for (const nombre of ['Aprobar como jefe la solicitud de Beto Díaz', 'Rechazar la solicitud de Beto Díaz']) {
      const c = screen.getByRole('button', { name: nombre }).className
      expect(c).toContain('min-h-11')
      expect(c).toContain('md:min-h-0')
    }
  })

  it('con el sueldo ya confirmado el botón dice "Cambiar sueldo"', () => {
    render(<SolicitudesView {...props({
      miEmail: 'rrhh@mpl.hn',
      solicitudes: [beto({ tipo: 'diligencia_personal', estado: 'aprobada', sueldo_confirmado: 'con_sueldo' })],
      acciones: { [S2]: { acciones: ['confirmar_sueldo'], sueldoAlAprobar: null } },
    })} />)
    // Ya confirmada no espera nada: está en "Todas".
    fireEvent.click(screen.getByRole('button', { name: /Todas/ }))
    const boton = screen.getByRole('button', { name: 'Cambiar el sueldo de la solicitud de Beto Díaz' })
    expect(boton.textContent).toBe('Cambiar sueldo')
    expect(screen.queryByRole('button', { name: /Confirmar el sueldo/ })).toBeNull()
  })

  it('la salida por trabajo muestra su destino en la bandeja', () => {
    render(<SolicitudesView {...props({
      solicitudes: [beto({
        tipo: 'salida_trabajo', estado: 'registrada', desde: '2026-10-22', hasta: '2026-10-22',
        hora_desde: '14:00:00', hora_hasta: '16:00:00', destino: 'Alcaldía de SPS',
      })],
    })} />)
    fireEvent.click(screen.getByRole('button', { name: /Todas/ }))
    expect(screen.getByText(/Beto Díaz/, { selector: 'span.block' }).parentElement!.textContent)
      .toContain('Destino: Alcaldía de SPS')
  })

  it('un día se muestra con una sola fecha legible y en singular', () => {
    render(<SolicitudesView {...props({
      solicitudes: [solicitud({ desde: '2026-10-23', hasta: '2026-10-23', dias_habiles: 1 })],
    })} />)
    const linea = screen.getByText(/día hábil/)
    expect(linea.textContent).toContain(`${fechaDeDia('2026-10-23')} · 1 día hábil`)
    expect(linea.textContent).not.toContain('2026-10-23')
  })

  it('la pestaña «Para RRHH» incluye la etapa de RRHH y el sueldo por confirmar', () => {
    render(<SolicitudesView {...props({
      solicitudes: [
        beto({ estado: 'pendiente_rrhh' }),
        solicitud({ id: S3, flujo: 2, tipo: 'diligencia_personal', estado: 'aprobada', colaborador: 'Carla Ruiz' }),
        solicitud({ id: S4, flujo: 2, estado: 'aprobada', colaborador: 'Dora Paz' }),
        // Ya confirmada: RRHH puede cambiarla desde Todas, pero no espera nada.
        solicitud({
          id: S5, flujo: 2, tipo: 'diligencia_personal', estado: 'aprobada', colaborador: 'Elena Mejía',
          sueldo_confirmado: 'con_sueldo',
        }),
      ],
      acciones: {
        [S3]: { acciones: ['confirmar_sueldo'], sueldoAlAprobar: null },
        [S5]: { acciones: ['confirmar_sueldo'], sueldoAlAprobar: null },
      },
    })} />)
    expect(screen.getByText(/Beto Díaz/, { selector: 'span.block' })).toBeTruthy()
    expect(screen.getByText(/Carla Ruiz/, { selector: 'span.block' })).toBeTruthy()
    expect(screen.queryByText(/Dora Paz/, { selector: 'span.block' })).toBeNull()
    expect(screen.queryByText(/Elena Mejía/, { selector: 'span.block' })).toBeNull()
    expect(screen.getByRole('button', { name: /Para RRHH/ }).textContent).toContain('2')
  })
})

describe('SolicitudesView: los tres grupos, el atraso y el recordatorio', () => {
  const jefe = { id: 'j1', first_name: 'Luis', last_name: 'Mejía', email: 'luis@mpl.hn', jefe_id: null }
  const ana = { id: '0c9a7d52-3b1e-4f68-a2d4-7e5c1b9f8a60', first_name: 'Ana', last_name: 'Pérez', email: 'ana@mpl.hn', jefe_id: 'j1' }
  // Creada el 1 oct y hoy es el 16: lleva 15 días con la jefatura.
  const conJefatura = (extra: Partial<SolicitudConPersona> = {}) =>
    solicitud({ id: S2, flujo: 2, created_at: '2026-10-01T12:00:00Z', ...extra })

  it('hay tres grupos más «Todas», cada uno con su cuenta', () => {
    render(<SolicitudesView {...props({
      solicitudes: [conJefatura(), solicitud({ id: S3, flujo: 2, estado: 'pendiente_rrhh' }), solicitud({ id: S4, flujo: 2, estado: 'aprobada' })],
    })} />)
    for (const [nombre, n] of [['Para RRHH', '1'], ['Con jefatura', '1'], ['Listas', '1'], ['Todas', '3']] as const) {
      expect(screen.getByRole('button', { name: new RegExp(nombre) }).textContent).toContain(n)
    }
  })

  it('RRHH abre en «Para RRHH»; una jefatura, en «Con jefatura»', () => {
    const { unmount } = render(<SolicitudesView {...props()} />)
    expect(screen.getByRole('button', { name: /Para RRHH/ })).toHaveAttribute('aria-current', 'page')
    unmount()
    render(<SolicitudesView {...props({ puedeEditar: false })} />)
    expect(screen.getByRole('button', { name: /Con jefatura/ })).toHaveAttribute('aria-current', 'page')
  })

  it('una con la jefatura más de 3 días se marca Atrasada y RRHH puede recordarle al jefe', () => {
    render(<SolicitudesView {...props({
      grupoInicial: 'jefatura', colaboradores: [ana, jefe], solicitudes: [conJefatura()],
    })} />)
    expect(screen.getByText(/Atrasada · 15 días con la jefatura/)).toBeInTheDocument()
    const enlace = screen.getByRole('link', { name: 'Recordarle a Luis Mejía' })
    expect(enlace.getAttribute('href')).toMatch(/^mailto:luis@mpl\.hn\?subject=/)
  })

  it('una con la jefatura hace poco no está atrasada ni lleva recordatorio', () => {
    render(<SolicitudesView {...props({
      grupoInicial: 'jefatura', colaboradores: [ana, jefe],
      solicitudes: [conJefatura({ created_at: '2026-10-15T12:00:00Z' })],
    })} />)
    expect(screen.queryByText(/Atrasada/)).toBeNull()
    expect(screen.queryByRole('link', { name: /Recordarle/ })).toBeNull()
  })

  it('sin jefe conocido se marca Atrasada pero no se inventa a quién recordarle', () => {
    render(<SolicitudesView {...props({
      grupoInicial: 'jefatura', colaboradores: [{ ...ana, jefe_id: null }], solicitudes: [conJefatura()],
    })} />)
    expect(screen.getByText(/Atrasada/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Recordarle/ })).toBeNull()
  })

  it('quien no es RRHH ve que está atrasada pero no el botón de recordar', () => {
    render(<SolicitudesView {...props({
      puedeEditar: false, colaboradores: [ana, jefe], solicitudes: [conJefatura()],
    })} />)
    expect(screen.getByText(/Atrasada/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Recordarle/ })).toBeNull()
  })
})

describe('SolicitudesView: pedir sin canEdit va por Nueva solicitud (NOTA I6)', () => {
  const YO = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
  const OTRO = '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e'
  const equipo = [
    { id: YO, first_name: 'Yo', last_name: 'Mismo' },
    { id: OTRO, first_name: 'Otro', last_name: 'Pérez' },
    { id: '3c4d5e6f-7a8b-4c9d-8e1f-2a3b4c5d6e7f', first_name: 'Tercera', last_name: 'Ruiz' },
  ]
  const opciones = (select: HTMLElement) => within(select).getAllByRole('option').map(o => o.textContent)

  it('el colaborador (sin canEdit ni canApprove) no tiene formulario de una etapa: el botón lleva a /mis-vacaciones/nueva', () => {
    render(<SolicitudesView {...props({ puedeCrear: true, puedeEditar: false, puedeAprobar: false })} />)
    const enlace = screen.getByRole('link', { name: 'Nueva solicitud' })
    expect(enlace.getAttribute('href')).toBe('/portales/rrhh/mis-vacaciones/nueva')
    expect(enlace.className).toContain('min-h-11')
    expect(screen.queryByRole('button', { name: /Solicitar/ })).toBeNull()
  })

  it('la jefatura conserva el formulario solo con permisos y para otra persona de su equipo, más el enlace', () => {
    render(<SolicitudesView {...props({
      puedeCrear: true, puedeEditar: false, puedeAprobar: true, colaboradores: equipo, miColaboradorId: YO,
    })} />)
    expect(screen.getByRole('link', { name: 'Nueva solicitud' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Solicitar/ })).toBeTruthy()
    const [persona, tipo] = screen.getAllByRole('combobox')
    expect(opciones(persona!)).toEqual(['Colaborador…', 'Otro Pérez', 'Tercera Ruiz'])
    expect(opciones(tipo!)).toEqual(['Permiso con sueldo', 'Permiso sin sueldo'])
  })

  it('los selectores del formulario tienen nombre accesible', () => {
    render(<SolicitudesView {...props({ puedeCrear: true, puedeEditar: true, colaboradores: equipo })} />)
    expect(screen.getByRole('combobox', { name: 'Colaborador' })).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Tipo de solicitud' })).toBeTruthy()
  })

  it('la analista (canEdit sin canApprove) eligiéndose a sí misma solo ve los permisos', async () => {
    const user = userEvent.setup()
    render(<SolicitudesView {...props({
      puedeCrear: true, puedeEditar: true, puedeAprobar: false, colaboradores: equipo, miColaboradorId: YO,
    })} />)
    const [persona, tipo] = screen.getAllByRole('combobox')
    await user.selectOptions(persona!, YO)
    expect(opciones(tipo!)).toEqual(['Permiso con sueldo', 'Permiso sin sueldo'])
  }, 15000)

  it('RRHH con canEdit captura vacaciones por otra persona, pero no para sí misma', async () => {
    const user = userEvent.setup()
    render(<SolicitudesView {...props({
      puedeCrear: true, puedeEditar: true, colaboradores: equipo, miColaboradorId: YO,
    })} />)
    expect(screen.getByRole('button', { name: /Solicitar/ })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Nueva solicitud' })).toBeNull()
    const [persona, tipo] = screen.getAllByRole('combobox')
    await user.selectOptions(persona!, OTRO)
    expect(opciones(tipo!)).toContain('Vacaciones')
    await user.selectOptions(persona!, YO)
    expect(opciones(tipo!)).toEqual(['Permiso con sueldo', 'Permiso sin sueldo'])
    expect((tipo as HTMLSelectElement).value).toBe('permiso_con_sueldo')

    // Lo que viaja es el tipo que se ve, no las vacaciones que quedaron en el estado del formulario.
    vi.mocked(crearSolicitud).mockResolvedValue({ ok: true, id: S2 })
    const [desde, hasta] = document.querySelectorAll('input[type="date"]')
    fireEvent.change(desde!, { target: { value: '2026-11-02' } })
    fireEvent.change(hasta!, { target: { value: '2026-11-03' } })
    await user.click(screen.getByRole('button', { name: /Solicitar/ }))
    expect(vi.mocked(crearSolicitud).mock.calls[0]![0]).toMatchObject({ employeeId: YO, tipo: 'permiso_con_sueldo' })
  }, 15000)
})

describe('SolicitudesView: el saldo propio no se pudo calcular', () => {
  it('lo dice en vez de callarlo, y no da ningún número', () => {
    render(<SolicitudesView {...props({ puedeCrear: true, puedeEditar: false, saldoPropio: null, saldoPropioFallo: true })} />)
    expect(screen.getAllByText(/No se pudo calcular tu saldo/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/días de vacaciones disponibles/)).toBeNull()
  })

  it('sin fallo no dice nada del saldo', () => {
    render(<SolicitudesView {...props({ puedeCrear: true, puedeEditar: false, saldoPropio: 7 })} />)
    expect(screen.queryByText(/No se pudo calcular tu saldo/)).toBeNull()
    expect(screen.getAllByText(/días de vacaciones disponibles/)[0]!.textContent).toContain('7')
  })
})

describe('SolicitudesView: aviso de los correos diarios', () => {
  it('con las evaluaciones anteriores en solo lectura dice que el recordatorio de firma está apagado', () => {
    render(<SolicitudesView {...props({ soloLecturaEvaluaciones: true })} />)
    expect(screen.getByText(/recordatorio de firma de evaluaciones está apagado/)).toBeTruthy()
    expect(screen.queryByText(/lleva una semana sin firmar su evaluación/)).toBeNull()
  })

  it('con el flujo anterior activo restaura el texto original del recordatorio', () => {
    render(<SolicitudesView {...props({ soloLecturaEvaluaciones: false })} />)
    expect(screen.getByText(
      /vencimiento— y a quien lleva una semana sin firmar su evaluación\. Corre solo una vez al día;/,
    )).toBeTruthy()
  })
})
