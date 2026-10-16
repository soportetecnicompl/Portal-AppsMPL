import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { ambitoUna } from '@/lib/empresas/ambito'
import { doble } from './doble-supabase'
import { plantillaSchema } from './esquemas'
import { EMP, T1, T2 } from './fixtures'

const m = vi.hoisted(() => ({
  ErrorRrhh: class ErrorRrhh extends Error {
    constructor(public readonly motivo: string, mensaje: string) { super(mensaje) }
  },
  role: 'analista_rrhh',
  falloGuard: null as Error | null,
  revalidatePath: vi.fn(),
  consola: [] as unknown[][],
}))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/lib/rrhh/guard', () => ({
  ErrorRrhh: m.ErrorRrhh,
  requireRrhhPerms: async () => {
    if (m.falloGuard) throw m.falloGuard
    return {
      email: 'rrhh@mpl.hn', perms: { role: m.role, canSeeCompensation: true }, alcance: { tipo: 'todos' },
      ambito: ambitoUna(EMP), empresas: [], puedeVerConsolidado: false,
    }
  },
  miColaboradorId: async () => null,
}))
vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }))

const a = await import('./admin-actions')
const srv = await import('./plantillas-server')
const NUEVA = { modelo: 'constancia_sin_sueldo', nombre: 'Versión 2026', cuerpo: 'Hacemos constar que {{nombre}} trabaja en {{empresa}}.' }
const SIN_PERMISO = { ok: false, error: 'Solo RRHH resuelve trámites' }
const NO_EXISTE = { ok: false, error: 'La plantilla no existe' }

function fila(extra: Record<string, unknown> = {}) {
  return {
    id: T1, modelo: 'constancia_sin_sueldo', nombre: 'Versión 1', cuerpo: 'Texto {{nombre}}', activa: false,
    creada_por_email: 'rrhh@mpl.hn', created_at: '2026-10-15T15:00:00Z', ...extra,
  }
}

beforeEach(() => {
  doble.reiniciar()
  m.role = 'analista_rrhh'
  m.falloGuard = null
  m.revalidatePath.mockClear()
  m.consola = []
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { m.consola.push(args) })
})

describe('plantillaSchema', () => {
  it('recorta y acepta los dos modelos', () => {
    expect(plantillaSchema.parse({ modelo: 'constancia_con_sueldo', nombre: ' V1 ', cuerpo: ' Hola {{sueldo}} ' }))
      .toEqual({ modelo: 'constancia_con_sueldo', nombre: 'V1', cuerpo: 'Hola {{sueldo}}' })
  })

  it.each([
    [{ ...NUEVA, modelo: 'libre' }, 'El modelo no es válido'],
    [{ ...NUEVA, modelo: undefined }, 'El modelo no es válido'],
    [{ ...NUEVA, nombre: '   ' }, 'La versión necesita un nombre'],
    [{ ...NUEVA, nombre: 'x'.repeat(121) }, 'El nombre no puede pasar de 120 caracteres'],
    [{ ...NUEVA, cuerpo: '' }, 'Pega el texto de la constancia'],
    [{ ...NUEVA, cuerpo: 'x'.repeat(15001) }, 'El texto no puede pasar de 15000 caracteres'],
  ])('rechaza %j', (entrada, mensaje) => {
    const r = plantillaSchema.safeParse(entrada)
    expect(r.success).toBe(false)
    expect(r.error?.issues[0]?.message).toBe(mensaje)
  })

  it('en los topes exactos pasa, y no inventa campos (sin defaults: activa y el correo no vienen del cliente)', () => {
    const r = plantillaSchema.parse({ ...NUEVA, nombre: 'x'.repeat(120), cuerpo: 'y'.repeat(15000), activa: true, creada_por_email: 'otro@x' })
    expect(Object.keys(r).sort()).toEqual(['cuerpo', 'modelo', 'nombre'])
    expect(() => plantillaSchema.parse({})).toThrow()
  })
})

describe('caracteresNoImprimibles (constancia-pdf)', () => {
  it('con la misma limpieza que el PDF: NFC y sin ancho cero', async () => {
    const { caracteresNoImprimibles } = await import('./constancia-pdf')
    expect(await caracteresNoImprimibles('Ña¿¡ “comillas” é​﻿⁠\n\t')).toEqual([])
    expect(await caracteresNoImprimibles('a → b 😀 →')).toEqual(['→', '😀'])
  })
})

describe('crearPlantillaConstancia', () => {
  it('guarda una versión nueva, inactiva, con quién la creó', async () => {
    expect(await a.crearPlantillaConstancia(NUEVA)).toEqual({ ok: true, id: 'nuevo' })
    expect(doble.de('rrhh_tramite_plantillas', 'insert')[0]!.payload).toEqual({ ...NUEVA, activa: false, creada_por_email: 'rrhh@mpl.hn' })
    expect(doble.escriturasHechas()).toHaveLength(1)
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('lo que el cliente mande de más (activa, el correo, el id) se descarta', async () => {
    await a.crearPlantillaConstancia({ ...NUEVA, activa: true, creada_por_email: 'intruso@x', id: T2 })
    expect(doble.de('rrhh_tramite_plantillas', 'insert')[0]!.payload).toEqual({ ...NUEVA, activa: false, creada_por_email: 'rrhh@mpl.hn' })
  })

  it('una plantilla con un marcador que su modelo no conoce no se guarda: {{sueldo}} en la sin sueldo', async () => {
    const r = await a.crearPlantillaConstancia({ ...NUEVA, cuerpo: 'Gana {{sueldo}} y es {{colaboradr}}' })
    expect(r).toEqual({ ok: false, error: 'La plantilla usa marcadores que no existen en este modelo: colaboradr, sueldo' })
    expect(doble.escriturasHechas()).toEqual([])
    expect(m.revalidatePath).not.toHaveBeenCalled()
  })

  it('los marcadores mal formados también se niegan', async () => {
    const r = await a.crearPlantillaConstancia({ ...NUEVA, cuerpo: 'Hola {{nómbre}}, {{nombre completo}} y {{}}' })
    expect(r).toEqual({ ok: false, error: 'La plantilla usa marcadores que no existen en este modelo: (vacío), nombre completo, nómbre' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('{{sueldo}} sí vale en la constancia con sueldo, y las mayúsculas y espacios se toleran', async () => {
    const r = await a.crearPlantillaConstancia({ modelo: 'constancia_con_sueldo', nombre: 'Con sueldo', cuerpo: '{{ Nombre }} gana {{sueldo}}' })
    expect(r).toEqual({ ok: true, id: 'nuevo' })
  })

  it('sin {{nombre}} no se guarda: una carta pegada con un nombre real certificaría a esa persona para todos', async () => {
    const r = await a.crearPlantillaConstancia({ ...NUEVA, cuerpo: 'Hacemos constar que Juan Pérez trabaja en {{empresa}}.' })
    expect(r).toEqual({ ok: false, error: 'La plantilla tiene que usar {{nombre}}: sin él, la constancia no dice de quién es.' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it.each([
    ['Hola {{nombre}', '«Hola {{nombre}»'],
    ['Hola {{{nombre}}} y más', '«Hola {'],
    ['Hola {{nombre}} y {{nom{bre}}', '{{nom{bre}}'],
    ['{{nombre}} y {nombre}}', '{nombre}}'],
  ])('las llaves sueltas no se guardan: %s', async (cuerpo, fragmento) => {
    const r = await a.crearPlantillaConstancia({ ...NUEVA, cuerpo })
    expect(r.ok).toBe(false)
    const error = (r as { error: string }).error
    expect(error).toMatch(/^La plantilla tiene llaves sueltas que saldrían impresas en la constancia: «.*»\. /)
    expect(error).toContain(fragmento.replace(/^«/, '').replace(/»$/, ''))
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('el fragmento de las llaves sueltas se recorta', async () => {
    const r = await a.crearPlantillaConstancia({ ...NUEVA, cuerpo: `{{nombre}} ${'x'.repeat(200)} { ${'y'.repeat(200)}` })
    const fragmento = /«(.*)»/.exec((r as { error: string }).error)![1]!
    expect(fragmento.length).toBeLessThanOrEqual(41)
    expect(fragmento).toContain('{')
  })

  it.each([
    ['un emoji', 'Hola {{nombre}} 😀', '«😀» (U+1F600)'],
    ['una flecha', 'Hola {{nombre}} → ya', '«→» (U+2192)'],
    ['otro alfabeto', 'Привет {{nombre}}', '(U+041F)'],
  ])('%s en el texto no se guarda: el PDF no lo puede escribir', async (_q, cuerpo, detalle) => {
    const r = await a.crearPlantillaConstancia({ ...NUEVA, cuerpo })
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toMatch(/^El texto tiene caracteres que el PDF no puede escribir: /)
    expect((r as { error: string }).error).toContain(detalle)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('el nombre de la versión también se comprueba', async () => {
    const r = await a.crearPlantillaConstancia({ ...NUEVA, nombre: 'Versión ✓' })
    expect(r).toEqual({ ok: false, error: 'El nombre de la versión tiene caracteres que el PDF no puede escribir: «✓» (U+2713)' })
  })

  it('una tilde descompuesta (NFD) y los caracteres de ancho cero se aceptan, como en el PDF', async () => {
    const cuerpo = `Hacemos constar que {{nombre}} trabaja en Tegucigalpa${'́'}.​ Fin⁠.`
    expect(await a.crearPlantillaConstancia({ ...NUEVA, nombre: 'Versión', cuerpo })).toEqual({ ok: true, id: 'nuevo' })
  })

  it.each(['​​', '⁠ ﻿', ' ‌‍ '])('un texto o un nombre hecho solo de invisibles no se guarda (%j)', async invisible => {
    expect(await a.crearPlantillaConstancia({ ...NUEVA, cuerpo: invisible })).toEqual({ ok: false, error: 'Pega el texto de la constancia' })
    expect(await a.crearPlantillaConstancia({ ...NUEVA, nombre: invisible })).toEqual({ ok: false, error: 'La versión necesita un nombre' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('dos versiones del mismo modelo no se llaman igual (mayúsculas y espacios aparte); en el otro modelo, sí', async () => {
    doble.lecturas.set('rrhh_tramite_plantillas', { data: [fila({ nombre: 'versión 2026 ' })], error: null })
    expect(await a.crearPlantillaConstancia(NUEVA)).toEqual({
      ok: false, error: 'Ya hay una versión de esta constancia con ese nombre: ponle otro para distinguirlas.',
    })
    expect(doble.de('rrhh_tramite_plantillas', 'select')[0]!.filtros).toEqual(['eq:modelo=constancia_sin_sueldo'])
    expect(doble.escriturasHechas()).toEqual([])
    // El doble ignora el filtro: la fila de otro modelo se descarta en memoria.
    doble.lecturas.set('rrhh_tramite_plantillas', { data: [fila({ nombre: 'Versión 2026', modelo: 'constancia_con_sueldo' })], error: null })
    expect(await a.crearPlantillaConstancia(NUEVA)).toEqual({ ok: true, id: 'nuevo' })
  })

  it('si no se puede leer para comprobar el nombre, no se guarda', async () => {
    doble.lecturas.set('rrhh_tramite_plantillas', { data: null, error: { message: 'timeout' } })
    expect(await a.crearPlantillaConstancia(NUEVA)).toEqual({ ok: false, error: 'No se pudo guardar la plantilla. Inténtalo de nuevo en un momento.' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('los datos inválidos dan el mensaje del esquema y no escriben', async () => {
    expect(await a.crearPlantillaConstancia({ ...NUEVA, nombre: '' })).toEqual({ ok: false, error: 'La versión necesita un nombre' })
    expect(await a.crearPlantillaConstancia(null)).toEqual({ ok: false, error: 'Los datos no son válidos' })
    expect(await a.crearPlantillaConstancia({ ...NUEVA, cuerpo: 42 })).toEqual({ ok: false, error: 'Los datos no son válidos' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('si la base falla, un mensaje en limpio; la consola recibe solo el mensaje, nunca el texto', async () => {
    doble.escrituras.set('rrhh_tramite_plantillas', { data: null, error: { message: 'violates check constraint' } })
    expect(await a.crearPlantillaConstancia(NUEVA)).toEqual({ ok: false, error: 'No se pudo guardar la plantilla. Inténtalo de nuevo en un momento.' })
    expect(m.revalidatePath).not.toHaveBeenCalled()
    expect(JSON.stringify(m.consola)).not.toContain('Hacemos constar')
  })

  it.each(['jefatura', 'colaborador', 'auditor', 'super_jefe'])('%s no administra plantillas', async role => {
    m.role = role
    expect(await a.crearPlantillaConstancia(NUEVA)).toEqual(SIN_PERMISO)
    expect(await a.activarPlantillaConstancia(T1)).toEqual(SIN_PERMISO)
    expect(doble.anotaciones).toEqual([])
    expect(doble.rpcs).toEqual([])
  })

  it.each([
    ['no_autenticado', 'Tu sesión expiró: vuelve a iniciar sesión'],
    ['sin_acceso', 'Solo RRHH resuelve trámites'],
  ])('el motivo %s del guard se traduce', async (motivo, mensaje) => {
    m.falloGuard = new m.ErrorRrhh(motivo, 'detalle')
    expect(await a.crearPlantillaConstancia(NUEVA)).toEqual({ ok: false, error: mensaje })
    expect(await a.activarPlantillaConstancia(T1)).toEqual({ ok: false, error: mensaje })
    expect(doble.anotaciones).toEqual([])
  })

  it('un error que no es del guard se relanza', async () => {
    m.falloGuard = new Error('base en pausa')
    await expect(a.crearPlantillaConstancia(NUEVA)).rejects.toThrow('base en pausa')
    await expect(a.activarPlantillaConstancia(T1)).rejects.toThrow('base en pausa')
  })
})

describe('activarPlantillaConstancia', () => {
  beforeEach(() => {
    doble.lecturas.set('rrhh_tramite_plantillas', { data: [fila()], error: null })
  })

  it('activa con la función SQL, que apaga la anterior en la misma transacción', async () => {
    expect(await a.activarPlantillaConstancia(T1)).toEqual({ ok: true, yaEstabaActiva: false })
    expect(doble.rpcs).toEqual([{ nombre: 'rrhh_tramite_plantilla_activar', params: { p_id: T1 } }])
    expect(doble.escriturasHechas()).toEqual([])
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('una versión que ya está activa no se vuelve a activar, y se dice', async () => {
    doble.lecturas.set('rrhh_tramite_plantillas', { data: [fila({ activa: true })], error: null })
    expect(await a.activarPlantillaConstancia(T1)).toEqual({ ok: true, yaEstabaActiva: true })
    expect(doble.rpcs).toEqual([])
  })

  it('una que no existe, o un id que no es uuid, no llega a la función', async () => {
    doble.lecturas.set('rrhh_tramite_plantillas', { data: [], error: null })
    expect(await a.activarPlantillaConstancia(T1)).toEqual(NO_EXISTE)
    expect(await a.activarPlantillaConstancia('x')).toEqual(NO_EXISTE)
    expect(await a.activarPlantillaConstancia(42 as unknown as string)).toEqual(NO_EXISTE)
    expect(doble.rpcs).toEqual([])
  })

  it('un uuid en MAYÚSCULAS es la misma plantilla: se busca y se activa en minúsculas', async () => {
    const ID = 'abcdef01-2345-4678-89ab-cdef01234567'
    doble.lecturas.set('rrhh_tramite_plantillas', { data: [fila({ id: ID })], error: null })
    expect(await a.activarPlantillaConstancia(ID.toUpperCase())).toEqual({ ok: true, yaEstabaActiva: false })
    expect(doble.de('rrhh_tramite_plantillas', 'select')[0]!.filtros).toContain(`eq:id=${ID}`)
    expect(doble.rpcs).toEqual([{ nombre: 'rrhh_tramite_plantilla_activar', params: { p_id: ID } }])
  })

  it('el doble cerrojo: si la lectura trae otra fila, no se activa nada', async () => {
    doble.lecturas.set('rrhh_tramite_plantillas', { data: [fila({ id: T2 })], error: null })
    expect(await a.activarPlantillaConstancia(T1)).toEqual(NO_EXISTE)
    expect(doble.rpcs).toEqual([])
  })

  it('el error de la base se muestra en limpio', async () => {
    doble.rpcRespuesta = { data: null, error: { message: 'La plantilla no existe' } }
    expect(await a.activarPlantillaConstancia(T1)).toEqual(NO_EXISTE)
    expect(m.revalidatePath).not.toHaveBeenCalled()
  })

  it('si dos activan a la vez y el índice de una sola activa salta, se pide recargar', async () => {
    doble.rpcRespuesta = { data: null, error: { message: 'duplicate key value violates unique constraint "rrhh_tramite_plantillas_una_activa"' } }
    expect(await a.activarPlantillaConstancia(T1)).toEqual({
      ok: false, error: 'Otra persona activó una versión al mismo tiempo: recarga la página y revisa cuál quedó activa.',
    })
  })

  it('cualquier otro error de la base no se muestra tal cual', async () => {
    doble.rpcRespuesta = { data: null, error: { message: 'connection reset' } }
    expect(await a.activarPlantillaConstancia(T1)).toEqual({ ok: false, error: 'No se pudo activar la plantilla. Inténtalo de nuevo en un momento.' })
    doble.lecturas.set('rrhh_tramite_plantillas', { data: null, error: { message: 'timeout' } })
    expect(await a.activarPlantillaConstancia(T1)).toEqual({ ok: false, error: 'No se pudo activar la plantilla. Inténtalo de nuevo en un momento.' })
  })

  it('dos activaciones simultáneas van las dos a la función SQL, que las ordena', async () => {
    doble.lecturas.set('rrhh_tramite_plantillas', { data: [fila(), fila({ id: T2 })], error: null })
    const r = await Promise.all([a.activarPlantillaConstancia(T1), a.activarPlantillaConstancia(T2)])
    expect(r).toEqual([{ ok: true, yaEstabaActiva: false }, { ok: true, yaEstabaActiva: false }])
    expect(doble.rpcs.map(x => x.params.p_id).sort()).toEqual([T1, T2].sort())
  })
})

describe('la función SQL de activación', () => {
  const sql = readFileSync('supabase/migrations/20261015000000_rrhh_tramites.sql', 'utf8')
  const cuerpo = sql.slice(sql.indexOf('create or replace function rrhh_tramite_plantilla_activar'), sql.indexOf('grant execute on function rrhh_tramite_plantilla_activar'))

  it('bloquea las del modelo antes de tocar, y solo toca las de SU modelo (nunca las del otro)', () => {
    expect(cuerpo).toMatch(/for update;/)
    expect(cuerpo.indexOf('for update')).toBeLessThan(cuerpo.indexOf('update rrhh_tramite_plantillas set activa = false'))
    expect(cuerpo).toMatch(/set activa = false where modelo = v_modelo and activa and id <> p_id/)
    expect(cuerpo).toMatch(/set activa = true where id = p_id/)
    expect(cuerpo).toMatch(/raise exception 'La plantilla no existe'/)
  })
})

describe('getPlantillasConstancia', () => {
  it('lee todas las versiones, la más nueva primero, y descarta un modelo que no conoce', async () => {
    doble.lecturas.set('rrhh_tramite_plantillas', { data: [fila(), fila({ id: T2, modelo: 'libre' })], error: null })
    expect(await srv.getPlantillasConstancia()).toEqual([fila()])
    expect(doble.de('rrhh_tramite_plantillas', 'select')[0]!.columnas).toBe('id,modelo,nombre,cuerpo,activa,creada_por_email,created_at')
  })

  it('si la base falla, lanza', async () => {
    doble.lecturas.set('rrhh_tramite_plantillas', { data: null, error: { message: 'x' } })
    await expect(srv.getPlantillasConstancia()).rejects.toThrow('No se pudieron leer las plantillas de constancia')
  })
})

describe('getPlantillaActiva', () => {
  it('la activa del modelo, o null si la fila no es activa o es de otro modelo', async () => {
    doble.lecturas.set('rrhh_tramite_plantillas', { data: [fila({ activa: true })], error: null })
    expect(await srv.getPlantillaActiva('constancia_sin_sueldo')).toEqual(fila({ activa: true }))
    expect(doble.de('rrhh_tramite_plantillas', 'select')[0]!.filtros).toEqual(['eq:modelo=constancia_sin_sueldo', 'eq:activa=true'])
    expect(await srv.getPlantillaActiva('constancia_con_sueldo')).toBeNull()
    doble.lecturas.set('rrhh_tramite_plantillas', { data: [fila()], error: null })
    expect(await srv.getPlantillaActiva('constancia_sin_sueldo')).toBeNull()
  })
})

describe('Catálogos', () => {
  it('la sección y su lectura solo existen para quien resuelve trámites', () => {
    const s = readFileSync('app/portales/rrhh/catalogos/page.tsx', 'utf8')
    expect(s).toMatch(/const resuelveTramites = puedeResolverTramites\(perms\.role\)/)
    expect(s).toMatch(/resuelveTramites \? getPlantillasConstancia\(\) : Promise\.resolve\(\[\]\)/)
    expect(s).toMatch(/\{resuelveTramites && <PlantillasConstanciaView plantillas=\{plantillasConstancia\} \/>\}/)
    expect(s.match(/getPlantillasConstancia\(/g)).toHaveLength(1)
    expect(s.match(/<PlantillasConstanciaView/g)).toHaveLength(1)
  })

  it('el cliente nunca toca la tabla: solo el módulo de servidor la nombra', () => {
    const vista = readFileSync('components/rrhh/tramites/plantillas-constancia-view.tsx', 'utf8')
    expect(vista).not.toMatch(/rrhh_tramite_plantillas|supabase/i)
    expect(vista).toMatch(/^import type \{ PlantillaConstancia \} from '@\/lib\/rrhh\/tramites\/plantillas-server'$/m)
    expect(vista).not.toMatch(/dangerouslySetInnerHTML/)
    const servidor = readFileSync('lib/rrhh/tramites/plantillas-server.ts', 'utf8')
    expect(servidor.split(/\r?\n/)[0]).toBe("import 'server-only'")
    // Nunca un UPDATE del texto: solo se inserta, y `activa` cambia en la función SQL.
    expect(servidor).not.toMatch(/\.update\(/)
  })
})
