// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SCOPES } from '@/lib/google/llave'

const m = vi.hoisted(() => ({
  guardar: vi.fn(),
  reintentar: vi.fn(),
  refresh: vi.fn(),
}))

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))
vi.mock('@/lib/rrhh/permisos-guiado/calendario-config-actions', () => ({
  guardarCalendarioCompartido: m.guardar,
  reintentarEventosDeEmpresa: m.reintentar,
}))

const { CalendarioConfig } = await import('./calendario-config')

const EMPRESA_A = '33333333-3333-4333-8333-333333333333'
const ID_OK = 'c_0a1b2c3d4e5f@group.calendar.google.com'

type Estado = 'al_dia' | 'con_errores' | 'sin_permiso'
const datos = (estado: Estado, extra: { calendarId?: string | null; errores?: number } = {}) => ({
  ok: true as const,
  empresas: [{
    id: EMPRESA_A, nombre: 'MPL',
    config: { calendarId: extra.calendarId ?? null, activo: extra.calendarId != null, estado, errores: extra.errores ?? 0 },
  }],
})

beforeEach(() => {
  m.guardar.mockReset().mockResolvedValue({ ok: true })
  m.reintentar.mockReset().mockResolvedValue({ ok: true, reintentados: 2 })
  m.refresh.mockReset()
})

describe('CalendarioConfig', () => {
  it('la pantalla explica qué autorizar cuando falta el permiso', () => {
    render(<CalendarioConfig datos={datos('sin_permiso', { errores: 3 })} />)
    // Ya está en la pantalla al cargar: es un estado, no una alerta (con varias empresas no se
    // anuncian varias alertas juntas).
    expect(screen.queryByRole('alert')).toBeNull()
    const aviso = screen.getByRole('status')
    const texto = aviso.textContent ?? ''
    expect(within(aviso).getByText('Google Calendar no está autorizado')).toBeTruthy()
    expect(texto).toContain('Seguridad → Acceso y control de datos → Controles de API → Delegación de todo el dominio')
    expect(texto).toContain('Edita la entrada del ID de cliente de la cuenta de servicio')
    // La lista COMPLETA, en el orden y con las comas que se pegan en la consola.
    expect(within(aviso).getByText(SCOPES.join(','))).toBeTruthy()
    expect(texto).toContain('Si pegas solo calendar.events, reemplazas los otros tres y dejas de gestionar usuarios y licencias desde IT Manager.')
    expect(texto).toContain('Crea el calendario «Ausencias MPL»')
    expect(texto).toContain(
      'compártelo con la cuenta configurada como administradora de la integración (admin_subject de la empresa) con el permiso «Hacer cambios en los eventos»')
    expect(texto).toContain('pega aquí su ID')
  })

  it('con la autorización al día no muestra el aviso de permiso', () => {
    render(<CalendarioConfig datos={datos('al_dia', { calendarId: ID_OK })} />)
    expect(screen.queryByText('Google Calendar no está autorizado')).toBeNull()
    expect(screen.queryByRole('button', { name: /Reintentar/ })).toBeNull()
  })

  it('dice que editar la configuración no da acceso a datos de solicitudes', () => {
    render(<CalendarioConfig datos={datos('al_dia')} />)
    expect(screen.getByText(/no da acceso a ningún dato de solicitudes/)).toBeTruthy()
  })

  it('el campo tiene etiqueta y muestra el id guardado', () => {
    render(<CalendarioConfig datos={datos('al_dia', { calendarId: ID_OK })} />)
    const campo = screen.getByLabelText('ID del calendario «Ausencias MPL» de MPL') as HTMLInputElement
    expect(campo.value).toBe(ID_OK)
  })

  it('guardar pide confirmación antes de llamar a la acción', async () => {
    const u = userEvent.setup()
    render(<CalendarioConfig datos={datos('al_dia')} />)
    await u.type(screen.getByLabelText('ID del calendario «Ausencias MPL» de MPL'), `  ${ID_OK} `)
    await u.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(m.guardar).not.toHaveBeenCalled()
    expect(screen.getByText('¿Guardar este calendario para MPL? Los eventos nuevos se escribirán ahí.')).toBeTruthy()
    await u.click(screen.getByRole('button', { name: 'Sí, guardar' }))
    expect(m.guardar).toHaveBeenCalledWith(EMPRESA_A, ID_OK)
    expect(m.refresh).toHaveBeenCalled()
  })

  it('en la confirmación, "No" vuelve sin guardar', async () => {
    const u = userEvent.setup()
    render(<CalendarioConfig datos={datos('al_dia', { calendarId: ID_OK })} />)
    await u.click(screen.getByRole('button', { name: 'Guardar' }))
    await u.click(screen.getByRole('button', { name: 'No' }))
    expect(m.guardar).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeTruthy()
  })

  it('el error de la acción se muestra como alerta', async () => {
    m.guardar.mockResolvedValue({ ok: false, error: 'El ID del calendario no lleva espacios.' })
    const u = userEvent.setup()
    render(<CalendarioConfig datos={datos('al_dia', { calendarId: ID_OK })} />)
    await u.click(screen.getByRole('button', { name: 'Guardar' }))
    await u.click(screen.getByRole('button', { name: 'Sí, guardar' }))
    expect(screen.getByRole('alert').textContent).toBe('El ID del calendario no lleva espacios.')
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('con eventos en error, "Reintentar" llama a la acción con la empresa', async () => {
    const u = userEvent.setup()
    render(<CalendarioConfig datos={datos('con_errores', { calendarId: ID_OK, errores: 2 })} />)
    expect(screen.getByText('2 eventos no se pudieron escribir en Google Calendar.')).toBeTruthy()
    await u.click(screen.getByRole('button', { name: 'Reintentar los eventos de MPL' }))
    expect(m.reintentar).toHaveBeenCalledWith(EMPRESA_A)
    expect(screen.getByRole('status').textContent).toBe('Se reintentarán 2 eventos en la próxima corrida diaria.')
  })

  it('si la lectura falló, aviso fijo', () => {
    render(<CalendarioConfig datos={{ ok: false }} />)
    expect(screen.getByRole('alert').textContent)
      .toBe('No se pudo leer la configuración del calendario de ausencias. El resto de Catálogos sí está al día: recarga en un momento.')
  })
})
