import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { alcanceEquipo, alcanceTodos } from '../alcance'
import { doble } from '../pulse/doble-supabase'

/**
 * Lo que las acciones de etapas y de crear una salida leen y escriben, una función a la vez: cada
 * una lleva el filtro de EMPRESA en la consulta (el doble de Supabase lo registra) y, donde la
 * respuesta decide algo, el doble cerrojo en memoria.
 *
 * El doble ignora los filtros a propósito: lo que separa una fila ajena de un resultado es la
 * comprobación en memoria del código bajo prueba, y los filtros pedidos quedan anotados.
 */

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('../guard', () => ({}))
vi.mock('./guiadas-server', () => ({ hayJefeVigente: async () => true }))

const { leerFilaGuiada, materializarDias, borrarAusencias, escribirSiSigue, revertirSiNoQuedoAprobada, FalloDeLectura } =
  await import('./etapas-server')
const { escribirAusenciasPorHoras } = await import('./ausencias-server')

const A = 'empresa-a'
const B = 'empresa-b'
const ANA = 'ana'
const S1 = 'solicitud-1'

const fila = (extra: Record<string, unknown> = {}) => ({
  id: S1, empresa_id: A, employee_id: ANA, tipo: 'vacaciones', estado: 'pendiente', flujo: 2,
  desde: '2026-11-02', hasta: '2026-11-04', hora_desde: null, hora_hasta: null, solicitante_email: 'ana@mpl.hn',
  sueldo_propuesto: null, sueldo_confirmado: null, jefe_aprobo_email: null, ...extra,
})

beforeEach(() => doble.reiniciar())

describe('leerFilaGuiada', () => {
  it('lee con el ámbito Y el alcance, los dos en la consulta', async () => {
    doble.lecturas.set('rrhh_solicitudes', { data: [fila()], error: null })
    expect(await leerFilaGuiada(ambitoUna(A), alcanceEquipo([ANA]), S1)).toMatchObject({ id: S1, empresa_id: A })
    const l = doble.de('rrhh_solicitudes', 'select')[0]!
    expect(l.columnas).toContain('empresa_id')
    expect(l.filtros).toEqual([`eq:empresa_id=${A}`, `eq:id=${S1}`, `in:employee_id=[${ANA}]`])
  })

  it('en consolidado filtra por las empresas del ámbito', async () => {
    doble.lecturas.set('rrhh_solicitudes', { data: [fila({ empresa_id: B })], error: null })
    expect(await leerFilaGuiada(ambitoVarias([A, B]), alcanceTodos(), S1)).toMatchObject({ empresa_id: B })
    expect(doble.de('rrhh_solicitudes', 'select')[0]!.filtros[0]).toBe(`in:empresa_id=[${A}|${B}]`)
  })

  it('una fila de otra empresa (el doble no filtra) es null: doble cerrojo', async () => {
    doble.lecturas.set('rrhh_solicitudes', { data: [fila({ empresa_id: B })], error: null })
    expect(await leerFilaGuiada(ambitoUna(A), alcanceTodos(), S1)).toBeNull()
  })

  it('una fila de una persona fuera del alcance es null', async () => {
    doble.lecturas.set('rrhh_solicitudes', { data: [fila({ employee_id: 'otra' })], error: null })
    expect(await leerFilaGuiada(ambitoUna(A), alcanceEquipo([ANA]), S1)).toBeNull()
  })

  it('una lectura que falla lanza sin el texto de la base', async () => {
    doble.lecturas.set('rrhh_solicitudes', { data: null, error: { message: 'SECRETO-DE-LA-BASE' } })
    const falla = leerFilaGuiada(ambitoUna(A), alcanceTodos(), S1)
    await expect(falla).rejects.toBeInstanceOf(FalloDeLectura)
    await expect(falla).rejects.not.toThrow(/SECRETO/)
  })
})

describe('materializarDias', () => {
  const datos = (ambito = ambitoUna(A), empresaId = A) => ({
    ambito, empresaId, solicitudId: S1, employeeId: ANA, tipo: 'vacaciones',
    fechas: ['2026-11-02', '2026-11-03'], registradoPorEmail: 'rrhh@mpl.hn',
  })

  it('escribe las ausencias en la empresa de la solicitud, sin pisar las que ya existen', async () => {
    expect(await materializarDias(datos())).toBe(true)
    const [u] = doble.de('rrhh_ausencias', 'upsert')
    expect((u!.payload as { empresa_id: string }[]).map(f => f.empresa_id)).toEqual([A, A])
    expect(u!.filtros).toEqual(['onConflict:employee_id,fecha,tipo,hora_desde', 'ignoreDuplicates'])
  })

  it('en consolidado escribe en la empresa de la solicitud, que está en el ámbito', async () => {
    expect(await materializarDias(datos(ambitoVarias([A, B]), B))).toBe(true)
    expect((doble.de('rrhh_ausencias', 'upsert')[0]!.payload as { empresa_id: string }[]).map(f => f.empresa_id)).toEqual([B, B])
  })

  it('una empresa fuera del ámbito no escribe nada', async () => {
    expect(await materializarDias(datos(ambitoUna(A), B))).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('devuelve false, sin lanzar, si la base falla', async () => {
    doble.escrituras.set('rrhh_ausencias', { data: null, error: { message: 'timeout' } })
    expect(await materializarDias(datos())).toBe(false)
  })
})

describe('escribirAusenciasPorHoras', () => {
  const franja = (ambito = ambitoUna(A), empresaId = A) => ({
    ambito, empresaId, solicitudId: S1, employeeId: ANA, tipo: 'salida_trabajo' as const,
    fecha: '2026-10-21', horaDesde: '10:00', horaHasta: '12:00', registradoPorEmail: 'ana@mpl.hn',
  })

  it('escribe la franja en la empresa de la solicitud', async () => {
    expect(await escribirAusenciasPorHoras(franja())).toBe(true)
    expect(doble.de('rrhh_ausencias', 'upsert')[0]!.payload).toEqual([expect.objectContaining({ empresa_id: A, hora_desde: '10:00' })])
  })

  it('una empresa fuera del ámbito no escribe nada', async () => {
    expect(await escribirAusenciasPorHoras(franja(ambitoUna(A), B))).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('borrarAusencias', () => {
  it('borra por la solicitud y por la empresa, nada más', async () => {
    expect(await borrarAusencias(ambitoUna(A), S1)).toBe(true)
    expect(doble.de('rrhh_ausencias', 'delete')[0]!.filtros).toEqual([`eq:solicitud_id=${S1}`, `eq:empresa_id=${A}`])
  })

  it('en consolidado lanza: un borrado en bloque no elige empresa', async () => {
    await expect(borrarAusencias(ambitoVarias([A, B]), S1)).rejects.toThrow(/consolidado/)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('devuelve false si la base falla', async () => {
    doble.escrituras.set('rrhh_ausencias', { data: null, error: { message: 'timeout' } })
    expect(await borrarAusencias(ambitoUna(A), S1)).toBe(false)
  })
})

describe('escribirSiSigue', () => {
  it('escribe con el estado, el flujo y la empresa en el WHERE', async () => {
    expect(await escribirSiSigue(ambitoUna(A), S1, 'pendiente', { estado: 'aprobada' })).toBe('ok')
    const u = doble.de('rrhh_solicitudes', 'update')[0]!
    expect(u.filtros).toEqual([`eq:id=${S1}`, 'eq:estado=pendiente', 'eq:flujo=2', `eq:empresa_id=${A}`])
  })

  it('cero filas tocadas es «perdió la carrera», no éxito', async () => {
    doble.escrituras.set('rrhh_solicitudes', { data: [], error: null })
    expect(await escribirSiSigue(ambitoUna(A), S1, 'pendiente', { estado: 'aprobada' })).toBe('perdio')
  })

  it('un error de la base es «error», no «perdió»', async () => {
    doble.escrituras.set('rrhh_solicitudes', { data: null, error: { message: 'timeout' } })
    expect(await escribirSiSigue(ambitoUna(A), S1, 'pendiente', { estado: 'aprobada' })).toBe('error')
  })

  it('en consolidado el WHERE lleva las empresas del ámbito', async () => {
    await escribirSiSigue(ambitoVarias([A, B]), S1, 'pendiente', { estado: 'aprobada' })
    expect(doble.de('rrhh_solicitudes', 'update')[0]!.filtros).toContain(`in:empresa_id=[${A}|${B}]`)
  })
})

describe('revertirSiNoQuedoAprobada', () => {
  let consola: ReturnType<typeof vi.spyOn>
  beforeEach(() => { consola = vi.spyOn(console, 'error').mockImplementation(() => {}) })

  it('relee el estado con el ámbito; si quedó aprobada no borra nada', async () => {
    doble.lecturas.set('rrhh_solicitudes', { data: [{ estado: 'aprobada' }], error: null })
    await revertirSiNoQuedoAprobada(ambitoUna(A), S1)
    expect(doble.de('rrhh_solicitudes', 'select')[0]!.filtros).toEqual([`eq:empresa_id=${A}`, `eq:id=${S1}`])
    expect(doble.de('rrhh_ausencias')).toEqual([])
  })

  it('si no quedó aprobada, borra las ausencias de la solicitud en la empresa', async () => {
    doble.lecturas.set('rrhh_solicitudes', { data: [{ estado: 'cancelada' }], error: null })
    await revertirSiNoQuedoAprobada(ambitoUna(A), S1)
    expect(doble.de('rrhh_ausencias', 'delete')[0]!.filtros).toEqual([`eq:solicitud_id=${S1}`, `eq:empresa_id=${A}`])
    consola.mockRestore()
  })

  it('nunca lanza: si no puede, lo anota sin datos', async () => {
    doble.lecturas.set('rrhh_solicitudes', { data: null, error: { message: 'SECRETO-DE-LA-BASE' } })
    await expect(revertirSiNoQuedoAprobada(ambitoUna(A), S1)).resolves.toBeUndefined()
    expect(JSON.stringify(consola.mock.calls)).not.toContain('SECRETO')
    consola.mockRestore()
  })
})
