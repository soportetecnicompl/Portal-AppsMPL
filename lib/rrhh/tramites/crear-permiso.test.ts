import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ambitoUna } from '@/lib/empresas/ambito'
import { almacen, doble } from './doble-supabase'
import { ANA, EMP, OBJ } from './fixtures'

const m = vi.hoisted(() => ({
  tipos: [{ clave: 'duelo', etiqueta: 'Duelo', dias: 3, unidad: 'dias_habiles' }] as unknown[],
  calcularRango: vi.fn(),
  revalidatePath: vi.fn(),
  notificar: vi.fn(),
  programados: [] as Promise<unknown>[],
}))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/lib/rrhh/guard', () => ({
  ErrorRrhh: class extends Error {},
  requireRrhhPerms: async () => ({
    email: 'ana@mpl.hn', perms: { role: 'colaborador', canSeeCompensation: true }, alcance: { tipo: 'propio' },
    ambito: ambitoUna('emp-mpl'), empresas: [], puedeVerConsolidado: false,
  }),
  miColaboradorId: async () => '11111111-1111-4111-8111-111111111111',
}))
vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }))
vi.mock('next/server', () => ({
  after: (fn: () => unknown) => { m.programados.push(Promise.resolve().then(fn)) },
}))
vi.mock('@/lib/rrhh/notificaciones-server', () => ({ notificar: m.notificar }))
vi.mock('@/lib/fechas', () => ({ fechaEnHonduras: () => '2026-10-15' }))
vi.mock('./permiso-server', () => ({
  getTiposPermisoEspecial: async () => m.tipos,
  calcularRango: m.calcularRango,
}))

const a = await import('./tramites-actions')
const PEDIDO = { tipo: 'permiso_especial', permiso: 'duelo', desde: '2026-10-16', descripcion: 'Mi abuela' }
const RANGO = { ok: true, rango: { hasta: '2026-10-20', fechas: ['2026-10-16', '2026-10-19', '2026-10-20'] } }

beforeEach(() => {
  doble.reiniciar()
  almacen.reiniciar()
  m.tipos = [{ clave: 'duelo', etiqueta: 'Duelo', dias: 3, unidad: 'dias_habiles' }]
  m.calcularRango.mockReset()
  m.calcularRango.mockResolvedValue(RANGO)
  m.revalidatePath.mockClear()
  m.programados.length = 0
  m.notificar.mockReset().mockResolvedValue({ filas: 0, enviados: 0, fallidos: 0, deshabilitado: false, errores: [] })
  doble.lecturas.set('employees', { data: [{ id: ANA, empresa_id: EMP }], error: null })
})

describe('pedir un permiso especial', () => {
  it('guarda el tipo, las fechas y los días que fija la política', async () => {
    expect(await a.crearTramite(PEDIDO, null)).toEqual({ ok: true, id: 'nuevo' })
    const ins = doble.de('rrhh_tramites', 'insert')
    expect(ins).toHaveLength(1)
    expect(ins[0]!.payload).toEqual({
      tipo: 'permiso_especial', asunto: 'Permiso especial: Duelo', descripcion: 'Mi abuela', employee_id: ANA,
      solicitante_email: 'ana@mpl.hn', estado: 'pendiente', empresa_id: EMP,
      datos: { permiso: 'duelo', etiqueta: 'Duelo', desde: '2026-10-16', hasta: '2026-10-20', dias: 3, unidad: 'dias_habiles' },
    })
    expect(m.calcularRango).toHaveBeenCalledWith('2026-10-16', 3, 'dias_habiles')
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
    // Pedirlo no crea ausencias: eso es al aprobar.
    expect(doble.de('rrhh_ausencias')).toEqual([])
  })

  it('un permiso especial lleva su rango en el aviso, sin la descripción', async () => {
    expect(await a.crearTramite(PEDIDO, null)).toEqual({ ok: true, id: 'nuevo' })
    await Promise.allSettled(m.programados)
    expect(m.notificar).toHaveBeenCalledTimes(1)
    const evento = m.notificar.mock.calls[0][0]
    expect(evento.aviso).toEqual({
      tipo: 'tramite_nuevo', tipoTramite: 'permiso_especial', pedidoEl: '2026-10-15',
      rango: { desde: '2026-10-16', hasta: '2026-10-20' },
    })
    expect(JSON.stringify(evento)).not.toContain('Mi abuela')
  })

  it('el hasta y los días que mande el cliente no se aceptan: salen de la política y del servidor', async () => {
    expect(await a.crearTramite({ ...PEDIDO, hasta: '2030-01-01', dias: 99, unidad: 'dias_calendario', etiqueta: 'Vacaciones' }, null))
      .toEqual({ ok: true, id: 'nuevo' })
    expect(m.calcularRango).toHaveBeenCalledWith('2026-10-16', 3, 'dias_habiles')
    expect((doble.de('rrhh_tramites', 'insert')[0]!.payload as { datos: unknown }).datos)
      .toEqual({ permiso: 'duelo', etiqueta: 'Duelo', desde: '2026-10-16', hasta: '2026-10-20', dias: 3, unidad: 'dias_habiles' })
  })

  it('un permiso sin política no se pide', async () => {
    expect(await a.crearTramite({ ...PEDIDO, permiso: 'mudanza' }, null)).toEqual({ ok: false, error: 'Ese permiso especial no está disponible' })
    m.tipos = []
    expect(await a.crearTramite(PEDIDO, null)).toEqual({ ok: false, error: 'Ese permiso especial no está disponible' })
    expect(m.calcularRango).not.toHaveBeenCalled()
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('una fecha que no existe no se pide', async () => {
    expect(await a.crearTramite({ ...PEDIDO, desde: '2026-02-31' }, null)).toEqual({ ok: false, error: 'Elige una fecha de inicio válida' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('el inicio va de 30 días atrás a 180 días adelante (contados desde hoy en Honduras)', async () => {
    expect(await a.crearTramite({ ...PEDIDO, desde: '2026-09-14' }, null))
      .toEqual({ ok: false, error: 'El permiso no puede empezar más de 30 días antes de hoy' })
    expect(await a.crearTramite({ ...PEDIDO, desde: '2027-04-14' }, null))
      .toEqual({ ok: false, error: 'El permiso se puede pedir con hasta 180 días de anticipación' })
    expect(m.calcularRango).not.toHaveBeenCalled()
    expect(doble.escriturasHechas()).toEqual([])
    expect((await a.crearTramite({ ...PEDIDO, desde: '2026-10-15' }, null)).ok).toBe(true)
    expect((await a.crearTramite({ ...PEDIDO, desde: '2026-09-15' }, null)).ok).toBe(true)
    expect(m.calcularRango).toHaveBeenCalledWith('2026-09-15', 3, 'dias_habiles')
    expect((await a.crearTramite({ ...PEDIDO, desde: '2027-04-13' }, null)).ok).toBe(true)
  })

  it('sin feriados móviles cargados no se pide, con el mensaje del cálculo', async () => {
    m.calcularRango.mockResolvedValue({ ok: false, error: 'Faltan los feriados móviles de 2026: RRHH tiene que cargarlos antes de calcular el permiso.' })
    expect(await a.crearTramite(PEDIDO, null))
      .toEqual({ ok: false, error: 'Faltan los feriados móviles de 2026: RRHH tiene que cargarlos antes de calcular el permiso.' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un permiso no lleva adjunto', async () => {
    const adjunto = { storagePath: `${ANA}/${OBJ}-nota.pdf`, nombreOriginal: 'nota.pdf', tipoMime: 'application/pdf', bytes: 1000 }
    expect(await a.crearTramite(PEDIDO, adjunto)).toEqual({ ok: false, error: 'Solo una solicitud a RRHH lleva adjunto' })
    expect(doble.escriturasHechas()).toEqual([])
  })
})
