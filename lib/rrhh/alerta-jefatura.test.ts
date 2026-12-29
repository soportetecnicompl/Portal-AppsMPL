import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ambitoVarias } from '@/lib/empresas/ambito'
import { agruparAlertas, claveDeAlerta, destinatariosDeAlerta, textosDeAlerta, type PersonaAlerta } from './alerta-jefatura'
import type { CandidatoRrhh } from './notificaciones'
import { doble } from './pulse/doble-supabase'

const m = vi.hoisted(() => ({
  umbral: 15 as number | null, saldos: new Map<string, unknown>(), candidatos: [] as unknown[], claves: new Set<string>(),
  reservar: vi.fn(), confirmar: vi.fn(), liberar: vi.fn(), entregar: vi.fn(),
}))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('./politicas', () => ({ getUmbralAlertaJefatura: async () => m.umbral }))
vi.mock('./saldo-server', () => ({ getSaldosDelPadron: async () => m.saldos }))
vi.mock('./notificaciones-server', () => ({
  getCandidatosRrhh: async () => m.candidatos, configDeCorreo: () => ({ error: 'sin configurar' }), entregarNotificacion: m.entregar,
}))
vi.mock('./avisos-server', () => ({
  ambitoDeLaCorrida: async (x: unknown) => x, getClavesEnviadas: async () => m.claves, urlDelPortal: () => 'https://portal',
  reservarClave: m.reservar, confirmar: m.confirmar, liberar: m.liberar,
}))
const { correrAlertaJefatura } = await import('./alerta-jefatura-server')

const candidato = (email: string, role: string, extra: Partial<CandidatoRrhh> = {}): CandidatoRrhh => ({
  email, role, perms: { canApprove: true, canEdit: false }, employeeId: null, empresas: ['A'], activo: true, ...extra,
} as CandidatoRrhh)
const persona = (id: string, extra: Partial<PersonaAlerta> = {}): PersonaAlerta =>
  ({ employeeId: id, nombre: id, empresaId: 'A', jefeEmail: 'jefe@x.hn', disponible: 20, anios: 3, ...extra })
const JEFE = candidato('jefe@x.hn', 'jefatura')
const RRHH = candidato('rrhh@x.hn', 'admin_rrhh', { empresas: 'todas' })

describe('a quién se le avisa', () => {
  it('a la jefatura directa con acceso', () => expect(destinatariosDeAlerta(persona('ana'), [JEFE, RRHH])).toEqual(['jefe@x.hn']))
  it.each([
    ['sin jefatura', persona('ana', { jefeEmail: '' }), JEFE],
    ['jefatura inactiva en el portal', persona('ana'), { ...JEFE, activo: false }],
    ['jefatura con rol de colaborador', persona('ana'), { ...JEFE, role: 'colaborador' as const }],
    ['jefatura sin acceso a la empresa', persona('ana', { empresaId: 'B' }), JEFE],
  ])('%s: a RRHH', (_n, p, jefe) => expect(destinatariosDeAlerta(p, [jefe, RRHH])).toEqual(['rrhh@x.hn']))
})

describe('agruparAlertas', () => {
  it('igual al umbral avisa, por debajo no, lo ya avisado no se repite, y va una lista por jefatura', () => {
    const ps = [persona('a', { disponible: 15 }), persona('b', { disponible: 14.5 }), persona('c'), persona('d', { disponible: 30 })]
    const r = agruparAlertas(ps, 15, [JEFE, RRHH], new Set([claveDeAlerta(ps[2]!, 15)]))
    expect(r.grupos).toHaveLength(1)
    expect(r.grupos[0]!.personas.map(p => p.employeeId)).toEqual(['d', 'a'])
  })
  it('otro umbral u otro año de servicio vuelven a avisar', () => {
    expect(new Set([claveDeAlerta(persona('a'), 15), claveDeAlerta(persona('a'), 20), claveDeAlerta(persona('a', { anios: 4 }), 15)]).size).toBe(3)
  })
  it('no mezcla empresas y cuenta a quien no tiene a nadie', () => {
    const ps = [persona('a'), persona('b', { empresaId: 'B', jefeEmail: '' }), persona('c', { jefeEmail: '' })]
    expect(agruparAlertas(ps, 15, [RRHH], new Set()).grupos.map(g => g.empresaId).sort()).toEqual(['A', 'B'])
    expect(agruparAlertas(ps, 15, [], new Set()).sinDestinatario).toBe(3)
  })
  it('el texto dice cuántos días tiene cada quien', () => {
    expect(textosDeAlerta([persona('Ana Paz')], 15).asunto).toBe('Vacaciones acumuladas: Ana Paz tiene 15 días o más')
    expect(textosDeAlerta([persona('Ana'), persona('Beto')], 15)).toMatchObject({
      asunto: 'Vacaciones acumuladas: 2 personas tienen 15 días o más', lista: ['Ana: 20 días', 'Beto: 20 días'],
    })
  })
})

describe('correrAlertaJefatura', () => {
  const ambito = ambitoVarias(['A', 'B'])
  beforeEach(() => {
    doble.reiniciar()
    m.umbral = 15
    m.claves = new Set()
    m.candidatos = [JEFE, RRHH]
    m.saldos = new Map([['ana', { saldo: { disponible: 18 } }], ['jefe', { saldo: { disponible: 2 } }]])
    doble.lecturas.set('employees', { error: null, data: [
      { id: 'ana', first_name: 'Ana', last_name: 'Paz', email: 'ana@x.hn', empresa_id: 'A', jefe_id: 'jefe', start_date: '2020-01-01' },
      { id: 'jefe', first_name: 'Je', last_name: 'Fe', email: 'jefe@x.hn', empresa_id: 'A', jefe_id: null, start_date: '2020-01-01' },
    ] })
    m.reservar.mockReset().mockResolvedValue('reservada')
    m.confirmar.mockReset()
    m.liberar.mockReset()
    m.entregar.mockReset().mockResolvedValue('deshabilitado')
  })

  it('apagada no lee ni avisa', async () => {
    m.umbral = null
    expect(await correrAlertaJefatura('2026-12-29', ambito)).toMatchObject({ umbral: null, avisos: 0 })
    expect(doble.anotaciones).toEqual([])
  })

  it('reserva, deja el aviso a la jefatura aunque el correo no salga, y confirma', async () => {
    expect(await correrAlertaJefatura('2026-12-29', ambito)).toEqual({ umbral: 15, avisos: 1, personas: 1, sinDestinatario: 0, fallidos: 0 })
    expect(m.reservar.mock.calls[0]!.slice(1)).toEqual(['alerta_jefatura:ana:15:6', 'ana', 'A', 'jefe@x.hn'])
    expect(m.entregar.mock.calls[0]![0]).toMatchObject({ destinatario: 'jefe@x.hn', empresaId: 'A', tipo: 'alerta_vacaciones' })
    expect(m.confirmar).toHaveBeenCalledTimes(1)
    expect(m.liberar).not.toHaveBeenCalled()
  })

  it('si la fila no quedó, libera para reintentar mañana', async () => {
    m.entregar.mockResolvedValue('sin-fila')
    expect(await correrAlertaJefatura('2026-12-29', ambito)).toMatchObject({ avisos: 0, personas: 0, fallidos: 1 })
    expect(m.liberar).toHaveBeenCalledTimes(1)
    expect(m.confirmar).not.toHaveBeenCalled()
  })

  it('si otra corrida ya la reservó, no avisa', async () => {
    m.reservar.mockResolvedValue('duplicada')
    expect(await correrAlertaJefatura('2026-12-29', ambito)).toMatchObject({ avisos: 0, fallidos: 0 })
    expect(m.entregar).not.toHaveBeenCalled()
  })
})
