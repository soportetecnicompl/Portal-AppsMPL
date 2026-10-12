import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { ambitoUna } from '@/lib/empresas/ambito'
import type { RondaParaResponder } from './tipos'

const m = vi.hoisted(() => ({
  requireRrhhPerms: vi.fn(),
  miColaboradorId: vi.fn(),
  getRondasPendientes: vi.fn(),
  registrarRespuesta: vi.fn(),
  revalidatePath: vi.fn(),
}))
vi.mock('@/lib/rrhh/guard', () => ({ requireRrhhPerms: m.requireRrhhPerms, miColaboradorId: m.miColaboradorId }))
vi.mock('./pulse-server', () => ({ getRondasPendientes: m.getRondasPendientes, registrarRespuesta: m.registrarRespuesta }))
vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }))
vi.mock('@/lib/fechas', () => ({ fechaEnHonduras: () => '2026-10-15' }))

const { responderPulse } = await import('./pulse-actions')

const RONDA = '11111111-1111-4111-8111-111111111111'
const AMBITO = ambitoUna('emp-mpl')
const PENDIENTE: RondaParaResponder = {
  ronda: { id: RONDA, nombre: 'Clima de octubre', estado: 'abierta', abre: '2026-10-01', cierra: '2026-10-31' },
  preguntas: [
    { ronda_id: RONDA, orden: 1, texto: 'Me siento parte de mi equipo', tipo: 'escala' },
    { ronda_id: RONDA, orden: 2, texto: '¿Recomendarías MPL?', tipo: 'enps' },
    { ronda_id: RONDA, orden: 3, texto: '¿Qué cambiarías?', tipo: 'abierta' },
    { ronda_id: RONDA, orden: 4, texto: 'Quiero que RRHH me contacte', tipo: 'contacto' },
  ],
}
const ENVIO = {
  rondaId: RONDA,
  respuestas: [{ orden: 1, valor: 4 }, { orden: 2, valor: 9 }, { orden: 3, texto: 'Más café' }],
  contacto: { pedir: false, mensaje: '' },
}

beforeEach(() => {
  vi.clearAllMocks()
  m.requireRrhhPerms.mockResolvedValue({ email: 'ana@mpl.hn', ambito: AMBITO })
  m.miColaboradorId.mockResolvedValue('e-ana')
  m.getRondasPendientes.mockResolvedValue([PENDIENTE])
  m.registrarRespuesta.mockResolvedValue({ ok: true })
})

describe('responderPulse', () => {
  it('un usuario sin vínculo con el padrón no responde', async () => {
    m.miColaboradorId.mockResolvedValue(null)
    expect(await responderPulse(ENVIO)).toEqual({ ok: false, error: 'Tu usuario no está vinculado a un colaborador del padrón' })
    expect(m.registrarRespuesta).not.toHaveBeenCalled()
  })

  it('sin sesión o sin acceso devuelve { ok: false }, sin filtrar el motivo interno ni escribir', async () => {
    m.requireRrhhPerms.mockRejectedValue(new Error('No autenticado: detalle interno'))
    const r = await responderPulse(ENVIO)
    expect(r.ok).toBe(false)
    expect(JSON.stringify(r)).not.toContain('detalle interno')
    expect(m.getRondasPendientes).not.toHaveBeenCalled()
    expect(m.registrarRespuesta).not.toHaveBeenCalled()
  })

  it('una entrada malformada se rechaza antes de leer nada', async () => {
    expect(await responderPulse({ ...ENVIO, rondaId: 'x' })).toEqual({ ok: false, error: 'La encuesta no es válida' })
    expect(m.getRondasPendientes).not.toHaveBeenCalled()
  })

  it('una ronda que no está entre sus pendientes se rechaza (otro grupo, ya respondida o cerrada)', async () => {
    m.getRondasPendientes.mockResolvedValue([])
    const r = await responderPulse(ENVIO)
    expect(r).toEqual({
      ok: false, error: 'Esta encuesta no está disponible: ya la respondiste, se cerró o no es para tu grupo',
    })
    expect(m.registrarRespuesta).not.toHaveBeenCalled()
  })

  it('los pendientes se piden con el ámbito, la persona de la sesión y el día de Honduras', async () => {
    await responderPulse(ENVIO)
    expect(m.getRondasPendientes).toHaveBeenCalledWith(AMBITO, 'e-ana', '2026-10-15')
  })

  it('faltan obligatorias: no se escribe nada', async () => {
    const r = await responderPulse({ ...ENVIO, respuestas: [{ orden: 1, valor: 4 }] })
    expect(r).toEqual({ ok: false, error: 'Falta 1 pregunta por responder' })
    expect(m.registrarRespuesta).not.toHaveBeenCalled()
  })

  it('la persona sale de la sesión, nunca de la entrada', async () => {
    await responderPulse({ ...ENVIO, employeeId: 'otra-persona' })
    expect(m.registrarRespuesta).toHaveBeenCalledWith(expect.objectContaining({ employeeId: 'e-ana', rondaId: RONDA }))
  })

  it('empleado, empresa, grupo, fecha y jefe de la entrada no llegan a registrarRespuesta', async () => {
    await responderPulse({
      ...ENVIO,
      employeeId: 'otra', empleado_id: 'otra', empresaId: 'emp-x', departamentoId: 'd1', sede: 'SPS',
      fecha: '2020-01-01', jefeId: 'j1',
    })
    const arg = m.registrarRespuesta.mock.calls[0]![0] as Record<string, unknown>
    expect(Object.keys(arg).sort()).toEqual(['contacto', 'employeeId', 'filas', 'rondaId'])
    const s = JSON.stringify(arg)
    for (const x of ['otra', 'emp-x', 'd1', 'SPS', '2020-01-01', 'j1']) expect(s).not.toContain(`"${x}"`)
    expect(m.getRondasPendientes).toHaveBeenCalledWith(AMBITO, 'e-ana', '2026-10-15')
  })

  it('baraja las filas antes de mandarlas', async () => {
    const azar = vi.spyOn(Math, 'random').mockReturnValue(0)
    try {
      await responderPulse(ENVIO)
    } finally {
      azar.mockRestore()
    }
    // Fisher-Yates con azar 0 sobre [1, 2, 3] da [2, 3, 1].
    const { filas } = m.registrarRespuesta.mock.calls[0]![0] as { filas: { orden: number }[] }
    expect(filas.map(f => f.orden)).toEqual([2, 3, 1])
  })

  it('el contacto viaja aparte, con su mensaje', async () => {
    await responderPulse({ ...ENVIO, contacto: { pedir: true, mensaje: ' Llámenme ' } })
    const arg = m.registrarRespuesta.mock.calls[0]![0] as { contacto: string | null; filas: unknown[] }
    expect(arg.contacto).toBe('Llámenme')
    expect(JSON.stringify(arg.filas)).not.toContain('Llámenme')
  })

  it('al terminar revalida el portal entero (el pendiente de Inicio desaparece)', async () => {
    expect(await responderPulse(ENVIO)).toEqual({ ok: true })
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('si la base rechaza (p. ej. una segunda pestaña ya respondió), devuelve su mensaje y no revalida', async () => {
    m.registrarRespuesta.mockResolvedValue({ ok: false, error: 'Ya respondiste esta encuesta' })
    expect(await responderPulse(ENVIO)).toEqual({ ok: false, error: 'Ya respondiste esta encuesta' })
    expect(m.revalidatePath).not.toHaveBeenCalled()
  })

  it('no registra nada en consola: ni respuestas ni la persona', async () => {
    const espias = (['log', 'info', 'warn', 'error', 'debug'] as const).map(k => vi.spyOn(console, k).mockImplementation(() => {}))
    try {
      await responderPulse(ENVIO)
      await responderPulse({ ...ENVIO, rondaId: 'x' })
      m.registrarRespuesta.mockResolvedValue({ ok: false, error: 'Ya respondiste esta encuesta' })
      await responderPulse(ENVIO)
      for (const e of espias) expect(e).not.toHaveBeenCalled()
    } finally {
      espias.forEach(e => e.mockRestore())
    }
  })
})

describe('el archivo de acciones', () => {
  it("es 'use server' y solo exporta funciones async: un helper exportado sería un endpoint público", () => {
    const s = readFileSync('lib/rrhh/pulse/pulse-actions.ts', 'utf8')
    expect(s.trimStart().startsWith("'use server'")).toBe(true)
    const exportadas = s.split(/\r?\n/).filter(x => x.startsWith('export '))
    expect(exportadas.length).toBeGreaterThan(0)
    for (const l of exportadas) {
      expect(l).toMatch(/^export (async function|type|interface) /)
    }
  })
})
