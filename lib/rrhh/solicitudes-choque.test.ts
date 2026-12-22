import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * Dos solicitudes para los mismos días no fallaban: pasaban la validación del saldo, la segunda se
 * aprobaba escribiendo CERO filas (el índice único + `ignoreDuplicates`) y al cancelar la primera se
 * borraban los días de las dos. `choqueDeAusencias` lo rechaza al crear y al aprobar.
 */

let respuesta: { data: unknown[] | null; error: { message: string } | null }
const consulta = {
  eq: vi.fn(() => consulta),
  is: vi.fn(() => consulta),
  in: vi.fn(() => Promise.resolve(respuesta)),
}
vi.mock('@/lib/empresas/cliente', () => ({
  clienteConAmbito: () => ({ tabla: () => consulta }),
}))
vi.mock('./solicitudes', () => ({ getFeriados: vi.fn() }))

import { choqueDeAusencias } from './solicitudes-reglas-server'

const AMBITO = {} as never
const base = { ambito: AMBITO, employeeId: 'e1', tipo: 'vacaciones' }

beforeEach(() => {
  vi.clearAllMocks()
  respuesta = { data: [], error: null }
})

describe('choqueDeAusencias', () => {
  it('sin ausencias en esas fechas, no hay choque', async () => {
    expect(await choqueDeAusencias({ ...base, fechas: ['2026-05-04', '2026-05-05'] })).toEqual({ ok: true })
  })

  it('con ausencias del mismo tipo en esas fechas, rechaza y dice cuáles', async () => {
    respuesta = { data: [{ fecha: '2026-05-05', solicitud_id: 'otra' }, { fecha: '2026-05-04', solicitud_id: 'otra' }], error: null }
    const r = await choqueDeAusencias({ ...base, fechas: ['2026-05-04', '2026-05-05', '2026-05-06'] })
    expect(r.ok).toBe(false)
    expect(r.ok === false && r.error).toContain('2026-05-04, 2026-05-05')
  })

  it('las ausencias de la propia solicitud no cuentan: reintentar una aprobación no choca consigo misma', async () => {
    respuesta = { data: [{ fecha: '2026-05-04', solicitud_id: 'mia' }], error: null }
    expect(await choqueDeAusencias({ ...base, fechas: ['2026-05-04'], exceptoSolicitudId: 'mia' })).toEqual({ ok: true })
  })

  it('una ausencia sin solicitud (registrada a mano) sí choca', async () => {
    respuesta = { data: [{ fecha: '2026-05-04', solicitud_id: null }], error: null }
    const r = await choqueDeAusencias({ ...base, fechas: ['2026-05-04'], exceptoSolicitudId: 'mia' })
    expect(r.ok).toBe(false)
  })

  it('solo mira días completos de esa persona y ese tipo', async () => {
    await choqueDeAusencias({ ...base, fechas: ['2026-05-04'] })
    expect(consulta.eq).toHaveBeenCalledWith('employee_id', 'e1')
    expect(consulta.eq).toHaveBeenCalledWith('tipo', 'vacaciones')
    expect(consulta.is).toHaveBeenCalledWith('hora_desde', null)
  })

  it('si la lectura falla, rechaza: aprobar sin poder comprobar es lo que se evita', async () => {
    respuesta = { data: null, error: { message: 'boom' } }
    const r = await choqueDeAusencias({ ...base, fechas: ['2026-05-04'] })
    expect(r.ok).toBe(false)
  })

  it('sin fechas no consulta nada', async () => {
    expect(await choqueDeAusencias({ ...base, fechas: [] })).toEqual({ ok: true })
    expect(consulta.in).not.toHaveBeenCalled()
  })

  it('más de tres choques se resumen', async () => {
    respuesta = { data: ['01', '02', '03', '04', '05'].map(d => ({ fecha: `2026-05-${d}`, solicitud_id: 'x' })), error: null }
    const r = await choqueDeAusencias({ ...base, fechas: ['2026-05-01'] })
    expect(r.ok === false && r.error).toContain('y 2 más')
  })
})

describe('las cuatro puertas comprueban el cruce', () => {
  const leer = (ruta: string) => readFileSync(ruta, 'utf8').replace(/\r\n/g, '\n')

  it.each([
    ['lib/rrhh/solicitudes-actions.ts', 'crearSolicitud'],
    ['lib/rrhh/solicitudes-actions.ts', 'resolverSolicitud'],
  ])('%s: %s', (ruta, nombre) => {
    const t = leer(ruta)
    const i = t.indexOf(`export async function ${nombre}`)
    const j = t.indexOf('\nexport async function ', i + 1)
    expect(t.slice(i, j === -1 ? undefined : j)).toContain('choqueDeAusencias(')
  })

  it('la solicitud guiada se comprueba al crear y al aprobar', () => {
    expect(leer('lib/rrhh/permisos-guiado/guiadas-server.ts')).toContain('choqueDeAusencias(')
    const etapas = leer('lib/rrhh/permisos-guiado/etapas-actions.ts')
    expect(etapas).toContain('choqueDeAusencias(')
    expect(etapas).toMatch(/exceptoSolicitudId: fila\.id/)
  })

  it('el cruce se mira antes de escribir las ausencias', () => {
    const t = leer('lib/rrhh/solicitudes-actions.ts')
    const i = t.indexOf('export async function resolverSolicitud')
    const c = t.slice(i)
    expect(c.indexOf('choqueDeAusencias(')).toBeLessThan(c.indexOf("'rrhh_ausencias'"))
  })
})
