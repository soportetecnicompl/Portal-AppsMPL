import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { ambitoUna, ambitoVarias, type Ambito } from '@/lib/empresas/ambito'
import { doble } from './pulse/doble-supabase'
import { ANA, EMP, EMP_AISA, fila, T1 } from './tramites/fixtures'

/**
 * `rrhh_comentarios` lleva `empresa_id` PROPIA, y todo lo que la toca pasa por el cliente con ámbito.
 *
 * Es la tabla polimórfica: cuelga de una solicitud, de una incapacidad o de un trámite. El filtro
 * por padre dice de qué hilo es cada comentario; el de empresa es el que impide el cruce. Estos
 * tests fijan que van LOS DOS, y que la empresa de un comentario nuevo la pone el ámbito.
 *
 * El doble de Supabase IGNORA los filtros y anota cada consulta, así que lo que se afirma son los
 * filtros que se pidieron (`eq:empresa_id=…`, `eq:solicitud_id=…`) y los payloads. Un update o delete
 * acotado que no toca filas contesta `error: null`; se simula con `data: []`.
 */

const SOL = '55555555-5555-4555-8555-555555555555'
const INC = '77777777-7777-4777-8777-777777777777'
const C = '88888888-8888-4888-8888-888888888888'

const m = vi.hoisted(() => ({
  ambito: undefined as unknown as Ambito,
  getSolicitud: vi.fn(),
  getIncapacidad: vi.fn(),
}))

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('./guard', async () => {
  const { alcanceTodos } = await import('./alcance')
  return {
    requireRrhhPerms: async () => ({ email: 'ana@mpl.hn', alcance: alcanceTodos(), ambito: m.ambito }),
  }
})
vi.mock('./solicitudes', () => ({ getSolicitud: (...a: unknown[]) => m.getSolicitud(...a) }))
vi.mock('./incapacidades-server', () => ({ getIncapacidad: (...a: unknown[]) => m.getIncapacidad(...a) }))

const lecturas = await import('./comentarios-server')
const { comentarSolicitud, comentarIncapacidad, borrarComentario } = await import('./comentarios-actions')

const MENSAJE_CONSOLIDADO =
  'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar'

beforeEach(() => {
  m.ambito = ambitoUna(EMP)
  m.getSolicitud.mockReset().mockResolvedValue({ id: SOL, empresa_id: EMP, employee_id: ANA })
  m.getIncapacidad.mockReset().mockResolvedValue({ id: INC, empresa_id: EMP, employee_id: ANA })
  doble.reiniciar()
  doble.escrituras.set('rrhh_comentarios', { data: [{ id: C }], error: null })
})

describe('las lecturas de los hilos filtran por empresa Y por padre', () => {
  it('el hilo de UNA solicitud lleva el filtro de empresa y el de su padre', async () => {
    doble.lecturas.set('rrhh_comentarios', { data: [], error: null })
    // Pedir el hilo de una solicitud de otra empresa con el ámbito de ésta no trae nada: el filtro
    // de empresa está puesto aunque el id del padre sea conocido.
    expect(await lecturas.getComentariosDeSolicitud(ambitoUna(EMP), SOL)).toEqual([])
    const a = doble.de('rrhh_comentarios', 'select')[0]!
    expect(a.filtros).toEqual([`eq:empresa_id=${EMP}`, `eq:solicitud_id=${SOL}`])
  })

  it('el de una incapacidad, igual, con su propia columna', async () => {
    await lecturas.getComentariosDeIncapacidad(ambitoUna(EMP_AISA), INC)
    expect(doble.de('rrhh_comentarios', 'select')[0]!.filtros).toEqual([
      `eq:empresa_id=${EMP_AISA}`, `eq:incapacidad_id=${INC}`,
    ])
  })

  it('las lecturas de varios hilos y los conteos también', async () => {
    await lecturas.getComentariosDeSolicitudes(ambitoUna(EMP), [SOL])
    await lecturas.getComentariosDeIncapacidades(ambitoUna(EMP), [INC])
    await lecturas.contarComentariosDeSolicitudes(ambitoUna(EMP), [SOL])
    await lecturas.contarComentariosDeIncapacidades(ambitoUna(EMP), [INC])
    expect(doble.de('rrhh_comentarios', 'select').map(a => a.filtros)).toEqual([
      [`eq:empresa_id=${EMP}`, `in:solicitud_id=[${SOL}]`],
      [`eq:empresa_id=${EMP}`, `in:incapacidad_id=[${INC}]`],
      [`eq:empresa_id=${EMP}`, `in:solicitud_id=[${SOL}]`],
      [`eq:empresa_id=${EMP}`, `in:incapacidad_id=[${INC}]`],
    ])
  })

  it('en consolidado se lee, con las empresas del ámbito', async () => {
    await lecturas.getComentariosDeSolicitud(ambitoVarias([EMP, EMP_AISA]), SOL)
    const f = doble.de('rrhh_comentarios', 'select')[0]!.filtros
    expect(f).toHaveLength(2)
    expect(f[0]).toMatch(/^in:empresa_id=/)
    expect(f[1]).toBe(`eq:solicitud_id=${SOL}`)
  })
})

describe('comentar: la empresa del comentario es la del ámbito', () => {
  it('una solicitud: el comentario nuevo hereda la empresa del ámbito, no la del padre que mandaron', async () => {
    // El padre que devuelve la lectura dice otra empresa: no se usa para decidir la del comentario.
    m.getSolicitud.mockResolvedValue({ id: SOL, empresa_id: EMP_AISA, employee_id: ANA })
    expect(await comentarSolicitud(SOL, ' hola ')).toEqual({ ok: true, id: C })
    expect(doble.de('rrhh_comentarios', 'insert')[0]!.payload).toEqual({
      solicitud_id: SOL, autor_email: 'ana@mpl.hn', texto: 'hola', empresa_id: EMP,
    })
  })

  it('una incapacidad: igual', async () => {
    m.getIncapacidad.mockResolvedValue({ id: INC, empresa_id: EMP_AISA, employee_id: ANA })
    expect(await comentarIncapacidad(INC, 'hola')).toEqual({ ok: true, id: C })
    expect(doble.de('rrhh_comentarios', 'insert')[0]!.payload).toEqual({
      incapacidad_id: INC, autor_email: 'ana@mpl.hn', texto: 'hola', empresa_id: EMP,
    })
  })

  it('una solicitud que el ámbito no alcanza no se comenta', async () => {
    m.getSolicitud.mockResolvedValue(null)
    const r = await comentarSolicitud(SOL, 'hola')
    expect(r.ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('si el insert no devuelve la fila, no se reporta como guardado', async () => {
    doble.escrituras.set('rrhh_comentarios', { data: [], error: null })
    const r = await comentarSolicitud(SOL, 'hola')
    expect(r.ok).toBe(false)
  })
})

describe('en consolidado no se escribe', () => {
  beforeEach(() => {
    m.ambito = ambitoVarias([EMP, EMP_AISA])
  })

  it('comentar una solicitud rechaza sin leer ni escribir nada', async () => {
    expect(await comentarSolicitud(SOL, 'hola')).toEqual({ ok: false, error: MENSAJE_CONSOLIDADO })
    expect(m.getSolicitud).not.toHaveBeenCalled()
    expect(doble.anotaciones).toEqual([])
  })

  it('comentar una incapacidad, igual', async () => {
    expect(await comentarIncapacidad(INC, 'hola')).toEqual({ ok: false, error: MENSAJE_CONSOLIDADO })
    expect(m.getIncapacidad).not.toHaveBeenCalled()
    expect(doble.anotaciones).toEqual([])
  })

  it('borrar un comentario, igual', async () => {
    expect(await borrarComentario(C)).toEqual({ ok: false, error: MENSAJE_CONSOLIDADO })
    expect(doble.anotaciones).toEqual([])
  })
})

describe('borrarComentario acota por empresa y cuenta filas', () => {
  const propio = (extra: Record<string, unknown> = {}) =>
    doble.lecturas.set('rrhh_comentarios', {
      data: [{ id: C, autor_email: 'ana@mpl.hn', tramite_id: null, ...extra }], error: null,
    })

  it('lee y borra con el filtro de empresa', async () => {
    propio({ solicitud_id: SOL })
    expect(await borrarComentario(C)).toEqual({ ok: true })
    expect(doble.de('rrhh_comentarios', 'select')[0]!.filtros).toEqual([`eq:empresa_id=${EMP}`, `eq:id=${C}`])
    expect(doble.de('rrhh_comentarios', 'delete')[0]!.filtros).toEqual([`eq:id=${C}`, `eq:empresa_id=${EMP}`])
  })

  it('un delete que no toca ninguna fila es un error, no un éxito silencioso', async () => {
    propio({ solicitud_id: SOL })
    doble.escrituras.set('rrhh_comentarios', { data: [], error: null })
    const r = await borrarComentario(C)
    expect(r.ok).toBe(false)
  })

  it('un comentario que la lectura con ámbito no devuelve se trata como ausente y no se borra', async () => {
    doble.lecturas.set('rrhh_comentarios', { data: [], error: null })
    expect(await borrarComentario(C)).toEqual({ ok: true })
    expect(doble.de('rrhh_comentarios', 'delete')).toEqual([])
  })

  it('el trámite de un hilo de trámite se lee con ámbito', async () => {
    propio({ tramite_id: T1 })
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    expect(await borrarComentario(C)).toEqual({ ok: true })
    expect(doble.de('rrhh_tramites', 'select')[0]!.filtros).toContain(`eq:empresa_id=${EMP}`)
  })
})

/**
 * Estructurales: lo que un refactor bienintencionado podría invertir sin que ningún test de
 * comportamiento se queje. Leen el fuente; lo que NO cubren es el comportamiento (arriba).
 */
describe('las acciones de comentarios, por dentro', () => {
  const fuente = readFileSync('lib/rrhh/comentarios-actions.ts', 'utf8')

  function bloque(nombre: string): string {
    const i = fuente.indexOf(`export async function ${nombre}`)
    expect(i, `no existe la acción ${nombre}`).toBeGreaterThan(-1)
    const j = fuente.indexOf('\nexport async function ', i + 1)
    return fuente.slice(i, j === -1 ? undefined : j)
  }

  /** Sólo el código: los comentarios explican las decisiones y no cuentan como implementación. */
  function codigo(texto: string): string {
    return texto.split('\n')
      .filter(l => {
        const t = l.trimStart()
        return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
      })
      .join('\n')
  }

  const ACCIONES = ['comentarSolicitud', 'comentarIncapacidad', 'borrarComentario']
  const EFECTOS = [
    'getSolicitud(', 'getIncapacidad(', 'getTramite(', 'clienteConAmbito(', 'insertar(', 'db.',
  ]

  it('toda acción rechaza el consolidado después del guard y antes de leer o escribir nada', () => {
    for (const nombre of ACCIONES) {
      const c = codigo(bloque(nombre))
      const guard = c.indexOf('requireRrhhPerms')
      const rechazo = c.indexOf('motivoSinEmpresaActiva(ambito)')
      expect(guard, `${nombre} no llama al guard`).toBeGreaterThan(-1)
      expect(rechazo, `${nombre} no rechaza el consolidado`).toBeGreaterThan(guard)
      for (const efecto of EFECTOS) {
        const pos = c.indexOf(efecto)
        if (pos > -1) expect(rechazo, `${nombre}: ${efecto} aparece antes del rechazo`).toBeLessThan(pos)
      }
    }
  })

  it('comentarTramite también rechaza el consolidado antes de leer o escribir nada', () => {
    const t = readFileSync('lib/rrhh/tramites/tramites-actions.ts', 'utf8')
    const i = t.indexOf('export async function comentarTramite')
    expect(i).toBeGreaterThan(-1)
    const c = codigo(t.slice(i, t.indexOf('\nexport async function ', i + 1)))
    const rechazo = c.indexOf('motivoSinEmpresaActiva(s.ctx.ambito)')
    expect(rechazo, 'comentarTramite no rechaza el consolidado').toBeGreaterThan(-1)
    for (const efecto of ['getTramite(', 'clienteConAmbito(', '.insertar']) {
      expect(rechazo, `${efecto} aparece antes del rechazo`).toBeLessThan(c.indexOf(efecto))
    }
  })

  it('ni las acciones ni las lecturas tocan la tabla sin el cliente con ámbito', () => {
    for (const ruta of ['lib/rrhh/comentarios-actions.ts', 'lib/rrhh/comentarios-server.ts']) {
      const c = codigo(readFileSync(ruta, 'utf8'))
      expect(c, ruta).not.toContain('getSupabase')
      expect(c, ruta).not.toContain('.from(')
    }
  })

  it('las escrituras van por los verbos del cliente, no por un update/delete a pelo', () => {
    const c = codigo(fuente)
    expect(c).toContain(".insertar('rrhh_comentarios'")
    expect(c).toContain(".borrar('rrhh_comentarios'")
    expect(c).not.toMatch(/\.(update|delete|insert)\(/)
  })
})
