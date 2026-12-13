import { beforeEach, describe, expect, it, vi } from 'vitest'
import { doble } from '@/lib/rrhh/tramites/doble-supabase'

/**
 * Acciones que editan las tareas de firma de la checklist (catálogo global, sin empresa_id).
 * El doble ignora los filtros y los anota: se afirma sobre la consulta y el payload.
 */

const T = 'rrhh_plantilla_tareas'

const m = vi.hoisted(() => ({
  rol: 'admin_rrhh' as string,
  revalidar: vi.fn(),
  getSupabase: vi.fn(),
  catalogo: vi.fn(),
  textos: vi.fn(),
}))

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('@/lib/rrhh/tramites/doble-supabase')
  return { getSupabase: () => { m.getSupabase(); return supabaseFalso } }
})
vi.mock('next/cache', () => ({ revalidatePath: (...a: unknown[]) => m.revalidar(...a) }))
vi.mock('@/lib/rrhh/checklist-firmas-server', () => ({
  getCatalogoNombres: (...a: unknown[]) => m.catalogo(...a),
  getCatalogoTextos: (...a: unknown[]) => m.textos(...a),
}))
vi.mock('@/lib/rrhh/guard', async () => {
  const { buildPerms } = await import('@/lib/rrhh/permissions')
  const { alcanceTodos } = await import('@/lib/rrhh/alcance')
  const { ambitoUna } = await import('@/lib/empresas/ambito')
  return {
    requireRrhhPerms: async () => ({
      email: 'admin@mpl.hn',
      perms: buildPerms(m.rol as never),
      alcance: alcanceTodos(),
      ambito: ambitoUna('emp-mpl'),
      empresas: [{ id: 'emp-mpl', nombre: 'MPL', activo: true }],
    }),
  }
})

const { crearTareaFirma, actualizarTareaFirma, cambiarActivaTareaFirma } = await import('./checklist-firmas-actions')

const SOLO_ADMIN = 'Solo el administrador de RRHH puede editar la checklist'
const SIN_PLANTILLA = 'No hay ninguna plantilla PDF activa con ese nombre'
const DUPLICADA = 'Ya hay una tarea con un título parecido en este proceso: cámbiale el título'
const SIN_TEXTO = 'No hay ninguna plantilla de texto activa con ese código'
const NO_EXISTE = 'Esa tarea no existe o no es de firma'

const entrada = (extra: Record<string, unknown> = {}) => ({
  tipo: 'onboarding', carril: 'rrhh', titulo: 'Firma del reglamento', descripcion: ' Leer y firmar ',
  orden: 40, obligatoria: true, bloqueaCierre: false, plantillaNombre: 'Reglamento interno', ...extra,
})

beforeEach(() => {
  m.rol = 'admin_rrhh'
  m.revalidar.mockReset()
  m.getSupabase.mockReset()
  m.catalogo.mockReset()
  m.textos.mockReset()
  m.textos.mockResolvedValue({
    ok: true, textos: [{ codigo: 'libre_politica_ti', titulo: 'Política de TI', empresas: ['MPL'], faltaEn: [] }],
  })
  m.catalogo.mockResolvedValue({
    ok: true, nombres: [{ nombre: 'Reglamento interno', empresas: ['MPL'], faltaEn: [] }],
  })
  doble.reiniciar()
})

describe('solo admin_rrhh', () => {
  it.each(['analista_rrhh', 'jefatura', 'colaborador', 'auditor'])(
    'rol %s: negativa y NINGUNA llamada a Supabase ni al catálogo, en las tres acciones',
    async rol => {
      m.rol = rol
      expect(await crearTareaFirma(entrada())).toEqual({ ok: false, error: SOLO_ADMIN })
      expect(await actualizarTareaFirma('t1', entrada())).toEqual({ ok: false, error: SOLO_ADMIN })
      expect(await cambiarActivaTareaFirma('t1', false)).toEqual({ ok: false, error: SOLO_ADMIN })
      expect(m.getSupabase).not.toHaveBeenCalled()
      expect(m.catalogo).not.toHaveBeenCalled()
      expect(doble.anotaciones).toEqual([])
      expect(m.revalidar).not.toHaveBeenCalled()
    },
  )
})

describe('crearTareaFirma', () => {
  it('una entrada inválida devuelve el error de validarTareaFirma y no toca Supabase', async () => {
    expect(await crearTareaFirma(entrada({ titulo: '  ' }))).toEqual({ ok: false, error: 'El título es obligatorio.' })
    expect(await crearTareaFirma(null)).toEqual({ ok: false, error: 'Datos inválidos.' })
    expect(m.getSupabase).not.toHaveBeenCalled()
  })

  it('un nombre fuera del catálogo se rechaza sin escribir', async () => {
    const r = await crearTareaFirma(entrada({ plantillaNombre: 'Inventada' }))
    expect(r).toEqual({ ok: false, error: SIN_PLANTILLA })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('si el catálogo no se puede leer, devuelve su error y no escribe', async () => {
    m.catalogo.mockResolvedValue({ ok: false, error: 'boom' })
    const r = await crearTareaFirma(entrada())
    expect(r).toEqual({ ok: false, error: 'boom' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un título sin letras ni números da clave vacía: error y no escribe', async () => {
    const r = await crearTareaFirma(entrada({ titulo: '¿¿??' }))
    expect(r.ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('éxito: inserta la fila de firma completa, devuelve el id y revalida', async () => {
    const r = await crearTareaFirma(entrada())
    expect(r).toEqual({ ok: true, id: 'nuevo' })
    const [ins] = doble.de(T, 'insert')
    expect(ins.payload).toEqual({
      tipo_proceso: 'onboarding', carril: 'rrhh', clase: 'firma', clave: 'firma_del_reglamento',
      titulo: 'Firma del reglamento', descripcion: 'Leer y firmar', orden: 40, obligatoria: true,
      bloquea_cierre: false, ticket_type: '', tipo_documento: '', plantilla_firma_tipo: 'pdf',
      plantilla_firma_id: null, plantilla_firma_codigo: null, plantilla_firma_nombre: 'Reglamento interno', activo: true,
    })
    expect(ins.payload).not.toHaveProperty('updated_at')
    expect(m.revalidar).toHaveBeenCalledWith('/portales/rrhh', 'layout')
    // El catálogo se consulta con las empresas del usuario que devolvió el guard.
    expect(m.catalogo).toHaveBeenCalledWith([{ id: 'emp-mpl', nombre: 'MPL', activo: true }])
  })

  it('clave repetida (23505) devuelve el mensaje amable', async () => {
    doble.escrituras.set(T, { data: null, error: { message: 'dup', code: '23505' } as never })
    const r = await crearTareaFirma(entrada())
    expect(r).toEqual({ ok: false, error: DUPLICADA })
    expect(m.revalidar).not.toHaveBeenCalled()
  })

  it('otro error de escritura vuelve como { ok: false }', async () => {
    doble.escrituras.set(T, { data: null, error: { message: 'boom' } })
    const r = await crearTareaFirma(entrada())
    expect(r.ok).toBe(false)
    expect(m.revalidar).not.toHaveBeenCalled()
  })

  it('un error lanzado se devuelve como { ok: false }, no se propaga', async () => {
    m.catalogo.mockRejectedValue(new Error('se cayó'))
    expect(await crearTareaFirma(entrada())).toEqual({ ok: false, error: 'se cayó' })
  })
})

describe('crearTareaFirma con plantilla de texto', () => {
  const texto = (extra: Record<string, unknown> = {}) =>
    entrada({ plantillaTipo: 'texto', plantillaNombre: '', plantillaCodigo: 'libre_politica_ti', ...extra })

  it('un código del catálogo inserta tipo texto, código y nombre null', async () => {
    expect(await crearTareaFirma(texto())).toEqual({ ok: true, id: 'nuevo' })
    const [ins] = doble.de(T, 'insert')
    expect(ins.payload).toMatchObject({
      plantilla_firma_tipo: 'texto', plantilla_firma_codigo: 'libre_politica_ti', plantilla_firma_nombre: null,
      plantilla_firma_id: null,
    })
    expect(m.catalogo).not.toHaveBeenCalled()
    expect(m.textos).toHaveBeenCalledWith([{ id: 'emp-mpl', nombre: 'MPL', activo: true }])
  })

  it('un código fuera del catálogo se rechaza sin escribir', async () => {
    const r = await crearTareaFirma(texto({ plantillaCodigo: 'libre_inventada' }))
    expect(r).toEqual({ ok: false, error: SIN_TEXTO })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('si el catálogo de textos falla, devuelve su error y no escribe', async () => {
    m.textos.mockResolvedValue({ ok: false, error: 'boom' })
    expect(await crearTareaFirma(texto())).toEqual({ ok: false, error: 'boom' })
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('actualizarTareaFirma', () => {
  beforeEach(() => {
    doble.lecturas.set(T, { data: [{ id: 't1', clase: 'firma' }], error: null })
  })

  it('una tarea inexistente o que no es de firma se rechaza sin escribir', async () => {
    doble.lecturas.set(T, { data: [], error: null })
    expect(await actualizarTareaFirma('t1', entrada())).toEqual({ ok: false, error: NO_EXISTE })
    doble.lecturas.set(T, { data: [{ id: 't1', clase: 'ticket' }], error: null })
    expect(await actualizarTareaFirma('t1', entrada())).toEqual({ ok: false, error: NO_EXISTE })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('una entrada inválida o un nombre fuera del catálogo se rechazan sin escribir', async () => {
    expect(await actualizarTareaFirma('t1', entrada({ orden: -1 })).then(r => r.ok)).toBe(false)
    expect(await actualizarTareaFirma('t1', entrada({ plantillaNombre: 'Inventada' }))).toEqual({ ok: false, error: SIN_PLANTILLA })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un id vacío se rechaza sin tocar Supabase', async () => {
    expect((await actualizarTareaFirma('', entrada())).ok).toBe(false)
    expect(m.getSupabase).not.toHaveBeenCalled()
  })

  it('éxito: solo cambia los campos editables; NO clave, tipo_proceso ni updated_at; filtra por id y clase', async () => {
    const r = await actualizarTareaFirma('t1', entrada({ tipo: 'offboarding', carril: 'it', titulo: 'Otro título' }))
    expect(r).toEqual({ ok: true })
    const [up] = doble.de(T, 'update')
    expect(up.payload).toEqual({
      carril: 'it', titulo: 'Otro título', descripcion: 'Leer y firmar', orden: 40, obligatoria: true,
      bloquea_cierre: false, plantilla_firma_tipo: 'pdf', plantilla_firma_codigo: null,
      plantilla_firma_nombre: 'Reglamento interno', plantilla_firma_id: null,
    })
    expect(up.filtros).toEqual(expect.arrayContaining(['eq:id=t1', 'eq:clase=firma']))
    expect(m.revalidar).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('de pdf a texto limpia el nombre y guarda el código', async () => {
    const r = await actualizarTareaFirma('t1', entrada({ plantillaTipo: 'texto', plantillaNombre: '', plantillaCodigo: 'libre_politica_ti' }))
    expect(r).toEqual({ ok: true })
    const [up] = doble.de(T, 'update')
    expect(up.payload).toMatchObject({
      plantilla_firma_tipo: 'texto', plantilla_firma_codigo: 'libre_politica_ti', plantilla_firma_nombre: null,
      plantilla_firma_id: null,
    })
  })

  it('de texto a pdf limpia el código y guarda el nombre', async () => {
    await actualizarTareaFirma('t1', entrada({ plantillaTipo: 'pdf' }))
    const [up] = doble.de(T, 'update')
    expect(up.payload).toMatchObject({
      plantilla_firma_tipo: 'pdf', plantilla_firma_codigo: null, plantilla_firma_nombre: 'Reglamento interno',
    })
  })

  it('un código de texto fuera del catálogo se rechaza sin escribir', async () => {
    const r = await actualizarTareaFirma('t1', entrada({ plantillaTipo: 'texto', plantillaCodigo: 'libre_x' }))
    expect(r).toEqual({ ok: false, error: SIN_TEXTO })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un error de escritura vuelve como { ok: false } y no revalida', async () => {
    doble.escrituras.set(T, { data: null, error: { message: 'boom' } })
    expect((await actualizarTareaFirma('t1', entrada())).ok).toBe(false)
    expect(m.revalidar).not.toHaveBeenCalled()
  })

  it('un error lanzado se devuelve como { ok: false }', async () => {
    m.catalogo.mockRejectedValue(new Error('se cayó'))
    expect(await actualizarTareaFirma('t1', entrada())).toEqual({ ok: false, error: 'se cayó' })
  })
})

describe('cambiarActivaTareaFirma', () => {
  beforeEach(() => {
    doble.lecturas.set(T, { data: [{ id: 't1', clase: 'firma' }], error: null })
  })

  it('una tarea inexistente o que no es de firma se rechaza sin escribir', async () => {
    doble.lecturas.set(T, { data: [{ id: 't1', clase: 'ticket' }], error: null })
    expect(await cambiarActivaTareaFirma('t1', false)).toEqual({ ok: false, error: NO_EXISTE })
    doble.lecturas.set(T, { data: [], error: null })
    expect(await cambiarActivaTareaFirma('t1', false)).toEqual({ ok: false, error: NO_EXISTE })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('éxito: update solo de activo, filtrado por id y clase, y revalida', async () => {
    expect(await cambiarActivaTareaFirma('t1', false)).toEqual({ ok: true })
    const [up] = doble.de(T, 'update')
    expect(up.payload).toEqual({ activo: false })
    expect(up.filtros).toEqual(expect.arrayContaining(['eq:id=t1', 'eq:clase=firma']))
    expect(m.revalidar).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('un activo que no es booleano o un id vacío se rechazan sin escribir', async () => {
    expect((await cambiarActivaTareaFirma('t1', 'si' as never)).ok).toBe(false)
    expect((await cambiarActivaTareaFirma('', true)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un error de lectura o de escritura vuelve como { ok: false }', async () => {
    doble.lecturas.set(T, { data: null, error: { message: 'boom' } })
    expect((await cambiarActivaTareaFirma('t1', true)).ok).toBe(false)
    doble.lecturas.set(T, { data: [{ id: 't1', clase: 'firma' }], error: null })
    doble.escrituras.set(T, { data: null, error: { message: 'boom' } })
    expect((await cambiarActivaTareaFirma('t1', true)).ok).toBe(false)
    expect(m.revalidar).not.toHaveBeenCalled()
  })
})
