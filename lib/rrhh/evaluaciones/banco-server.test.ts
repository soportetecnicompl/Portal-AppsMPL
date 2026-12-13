import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { doble } from '../pulse/doble-supabase'

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})

const { getBanco } = await import('./banco-server')

const EMP = 'emp-mpl'
const OTRA = 'emp-aisa'

const sec = (id: string, orden: number, nombre: string, empresa_id = EMP, activo = true) => (
  { id, empresa_id, nombre, orden, activo }
)
const pre = (id: string, seccion_id: string, orden: number, empresa_id = EMP) => ({
  id, empresa_id, seccion_id, orden, activo: true, aplica_auto: true, aplica_lider: false, aplica_equipo: true,
})
const ver = (id: string, pregunta_id: string, version: number, texto: string, empresa_id = EMP) => ({
  id, empresa_id, pregunta_id, version, texto, texto_otro: 'otro', tipo: 'niveles',
  niveles: ['Bajo', 'Alto'], obligatoria: true, permite_sin_info: true,
})

beforeEach(() => doble.reiniciar())

describe('getBanco', () => {
  it('getBanco devuelve la versión de mayor número por pregunta y secciones ordenadas', async () => {
    doble.lecturas.set('rrhh_eval_secciones', {
      data: [sec('s2', 2, 'Equipo'), sec('s1', 1, 'Liderazgo')], error: null,
    })
    doble.lecturas.set('rrhh_eval_preguntas', {
      data: [pre('p3', 's1', 2), pre('p1', 's1', 1), pre('p2', 's2', 1)], error: null,
    })
    doble.lecturas.set('rrhh_eval_pregunta_versiones', {
      data: [
        ver('v1b', 'p1', 2, 'P1 segunda'), ver('v1a', 'p1', 1, 'P1 primera'),
        ver('v2a', 'p2', 1, 'P2'), ver('v3a', 'p3', 1, 'P3'),
      ],
      error: null,
    })
    const banco = await getBanco(ambitoUna(EMP))
    expect(banco.map(s => s.id)).toEqual(['s1', 's2'])
    expect(banco[0]!.preguntas.map(p => p.id)).toEqual(['p1', 'p3'])
    expect(banco[0]!.preguntas[0]).toEqual({
      id: 'p1', seccionId: 's1', orden: 1, activo: true, aplicaAuto: true, aplicaLider: false, aplicaEquipo: true,
      versionId: 'v1b', version: 2, texto: 'P1 segunda', textoOtro: 'otro', tipo: 'niveles',
      niveles: ['Bajo', 'Alto'], obligatoria: true, permiteSinInfo: true,
    })
    expect(banco[1]!.preguntas.map(p => p.texto)).toEqual(['P2'])
  })

  it('getBanco solo devuelve filas de la empresa del ámbito', async () => {
    doble.lecturas.set('rrhh_eval_secciones', {
      data: [sec('s1', 1, 'Mía'), sec('sx', 2, 'Ajena', OTRA)], error: null,
    })
    doble.lecturas.set('rrhh_eval_preguntas', {
      data: [pre('p1', 's1', 1), pre('px', 'sx', 1, OTRA), pre('py', 's1', 2, OTRA)], error: null,
    })
    doble.lecturas.set('rrhh_eval_pregunta_versiones', {
      data: [ver('v1', 'p1', 1, 'Mía'), ver('vx', 'px', 1, 'Ajena', OTRA), ver('vy', 'p1', 9, 'Intrusa', OTRA)],
      error: null,
    })
    const banco = await getBanco(ambitoUna(EMP))
    expect(banco.map(s => s.nombre)).toEqual(['Mía'])
    expect(banco[0]!.preguntas.map(p => [p.id, p.texto])).toEqual([['p1', 'Mía']])
    for (const x of doble.de('rrhh_eval_secciones', 'select')) expect(x.filtros).toContain(`eq:empresa_id=${EMP}`)
    for (const x of doble.de('rrhh_eval_preguntas', 'select')) expect(x.filtros).toContain(`eq:empresa_id=${EMP}`)
    for (const x of doble.de('rrhh_eval_pregunta_versiones', 'select')) expect(x.filtros).toContain(`eq:empresa_id=${EMP}`)
  })

  it('getBanco omite una pregunta sin versión en vez de inventarla', async () => {
    doble.lecturas.set('rrhh_eval_secciones', { data: [sec('s1', 1, 'S')], error: null })
    doble.lecturas.set('rrhh_eval_preguntas', { data: [pre('p1', 's1', 1)], error: null })
    const banco = await getBanco(ambitoUna(EMP))
    expect(banco[0]!.preguntas).toEqual([])
  })

  it('getBanco en el consolidado lee las empresas del ámbito', async () => {
    doble.lecturas.set('rrhh_eval_secciones', {
      data: [sec('s1', 1, 'MPL'), sec('sx', 1, 'AISA', OTRA)], error: null,
    })
    const banco = await getBanco(ambitoVarias([EMP, OTRA]))
    expect(banco.map(s => s.nombre).sort()).toEqual(['AISA', 'MPL'])
  })

  it('getBanco lanza si la base falla', async () => {
    doble.lecturas.set('rrhh_eval_secciones', { data: null, error: { message: 'boom' } })
    await expect(getBanco(ambitoUna(EMP))).rejects.toThrow(/boom/)
  })
})
