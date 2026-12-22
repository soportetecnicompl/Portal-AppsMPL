import { beforeEach, describe, expect, it, vi } from 'vitest'
import { doble } from '@/lib/rrhh/tramites/doble-supabase'

/**
 * Lecturas y acciones de las plantillas de texto. El doble de Supabase IGNORA los filtros: la
 * empresa se afirma sobre el payload del rpc y las consultas anotadas.
 */

const MPL = 'emp-mpl'
const AISA = 'emp-aisa'
const T = 'rrhh_plantillas_documento'
const G = 'rrhh_plantillas_gestores'
const HOJA = 'hoja_responsabilidad_equipos'

const m = vi.hoisted(() => ({
  rol: 'admin_rrhh' as string,
  consolidado: false,
  email: 'admin@mpl.hn',
  revalidar: vi.fn(),
}))

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('@/lib/rrhh/tramites/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('next/cache', () => ({ revalidatePath: (...a: unknown[]) => m.revalidar(...a) }))
vi.mock('@/lib/rrhh/guard', async () => {
  const { buildPerms } = await import('@/lib/rrhh/permissions')
  const { alcanceTodos } = await import('@/lib/rrhh/alcance')
  const { ambitoUna, ambitoVarias } = await import('@/lib/empresas/ambito')
  return {
    requireRrhhPerms: async () => ({
      email: m.email,
      perms: buildPerms(m.rol as never),
      alcance: alcanceTodos(),
      ambito: m.consolidado ? ambitoVarias([MPL, AISA]) : ambitoUna(MPL),
    }),
  }
})
vi.mock('@/lib/portal-admin/queries', () => ({ getPortalUserByEmail: vi.fn(), getPortalUsers: vi.fn() }))

const { guardarVersionTexto, crearPlantillaLibre, vistaPreviaTexto } = await import('./actions')
const { getPlantillasTexto } = await import('./server')
const { ambitoUna } = await import('@/lib/empresas/ambito')

const CONSOLIDADO = 'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar'
const SIN_PERMISO = 'No tienes permiso para gestionar plantillas'
const TEXTO_HOJA = 'Yo {{persona_nombre}} recibí:\n\n{{equipos}}\n\nFirma de {{encargado_nombre}}'
const TEXTO_LIBRE = 'Hola {{persona_nombre}}, hoy es {{fecha}}.'

beforeEach(() => {
  m.rol = 'admin_rrhh'
  m.consolidado = false
  m.email = 'admin@mpl.hn'
  m.revalidar.mockReset()
  doble.reiniciar()
  doble.rpcRespuesta = { data: 2, error: null }
})

const sinEfectos = () => {
  expect(doble.rpcs).toEqual([])
  expect(doble.escriturasHechas()).toEqual([])
  expect(doble.de(T)).toEqual([])
}

describe('sin permiso', () => {
  it.each([
    ['guardarVersionTexto', () => guardarVersionTexto(HOJA, 'Hoja', TEXTO_HOJA)],
    ['crearPlantillaLibre', () => crearPlantillaLibre('Carta', TEXTO_LIBRE)],
    ['vistaPreviaTexto', () => vistaPreviaTexto(HOJA, 'Hoja', TEXTO_HOJA)],
  ])('%s: un rol sin habilitar recibe la negativa y no lee ni escribe plantillas', async (_n, accion) => {
    m.rol = 'analista_rrhh'
    doble.lecturas.set(G, { data: [], error: null })
    expect(await accion()).toEqual({ ok: false, error: SIN_PERMISO })
    sinEfectos()
  })
})

describe('guardarVersionTexto', () => {
  it('con varias empresas activas devuelve el motivo estándar y no llama a nada', async () => {
    m.consolidado = true
    expect(await guardarVersionTexto(HOJA, 'Hoja', TEXTO_HOJA)).toEqual({ ok: false, error: CONSOLIDADO })
    sinEfectos()
  })

  it('un marcador desconocido devuelve el error y no llama al rpc', async () => {
    const r = await guardarVersionTexto('libre_carta', 'Carta', 'Hola {{inventado}}')
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toMatch(/inventado/)
    expect(doble.rpcs).toEqual([])
  })

  it('un código arbitrario que no es de sistema ni existe en la empresa se rechaza', async () => {
    doble.lecturas.set(T, { data: [], error: null })
    const r = await guardarVersionTexto('libre_nueva', 'Nueva', TEXTO_LIBRE)
    expect(r.ok).toBe(false)
    expect(doble.rpcs).toEqual([])
  })

  it('un código de sistema sin fila previa se guarda: el rpc recibe la empresa del ámbito', async () => {
    doble.lecturas.set(T, { data: [], error: null })
    // El cliente podría mandar una empresa de más; la acción no la lee.
    const r = await (guardarVersionTexto as (...a: unknown[]) => ReturnType<typeof guardarVersionTexto>)(
      HOJA, 'Hoja de equipos', TEXTO_HOJA, AISA,
    )
    expect(r).toEqual({ ok: true, version: 2 })
    expect(doble.rpcs).toEqual([{
      nombre: 'rrhh_plantilla_nueva_version',
      params: { p_empresa: MPL, p_codigo: HOJA, p_titulo: 'Hoja de equipos', p_texto: TEXTO_HOJA },
    }])
    expect(m.revalidar).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('una libre existente de la empresa se guarda como nueva versión', async () => {
    doble.lecturas.set(T, { data: [{ codigo: 'libre_carta' }], error: null })
    const r = await guardarVersionTexto('libre_carta', 'Carta', TEXTO_LIBRE)
    expect(r).toEqual({ ok: true, version: 2 })
    expect(doble.rpcs[0].params).toMatchObject({ p_empresa: MPL, p_codigo: 'libre_carta' })
  })

  it('un error del rpc vuelve como { ok: false } en español', async () => {
    doble.rpcRespuesta = { data: null, error: { message: 'boom' } }
    const r = await guardarVersionTexto(HOJA, 'Hoja', TEXTO_HOJA)
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toMatch(/No se pudo guardar/)
    expect(m.revalidar).not.toHaveBeenCalled()
  })
})

describe('crearPlantillaLibre', () => {
  it('con varias empresas activas devuelve el motivo estándar', async () => {
    m.consolidado = true
    expect(await crearPlantillaLibre('Carta', TEXTO_LIBRE)).toEqual({ ok: false, error: CONSOLIDADO })
    sinEfectos()
  })

  it('crea la versión 1 con el código derivado y el título recortado, en la empresa del ámbito', async () => {
    doble.lecturas.set(T, { data: [], error: null })
    doble.rpcRespuesta = { data: 1, error: null }
    const r = await crearPlantillaLibre('  Carta de Bienvenida ', TEXTO_LIBRE)
    expect(r).toEqual({ ok: true, codigo: 'libre_carta_de_bienvenida' })
    expect(doble.rpcs).toEqual([{
      nombre: 'rrhh_plantilla_nueva_version',
      params: { p_empresa: MPL, p_codigo: 'libre_carta_de_bienvenida', p_titulo: 'Carta de Bienvenida', p_texto: TEXTO_LIBRE },
    }])
    expect(m.revalidar).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('un nombre sin letras ni números devuelve un error legible', async () => {
    const r = await crearPlantillaLibre('***', TEXTO_LIBRE)
    expect(r.ok).toBe(false)
    expect(doble.rpcs).toEqual([])
  })

  it('un texto inválido no llama al rpc', async () => {
    const r = await crearPlantillaLibre('Carta', 'Hola {{inventado}}')
    expect(r.ok).toBe(false)
    expect(doble.rpcs).toEqual([])
  })

  it('una libre duplicada se rechaza', async () => {
    doble.lecturas.set(T, { data: [{ codigo: 'libre_carta' }], error: null })
    expect(await crearPlantillaLibre('Carta', TEXTO_LIBRE)).toEqual({ ok: false, error: 'Ya existe una plantilla con ese nombre' })
    expect(doble.rpcs).toEqual([])
  })
})

describe('vistaPreviaTexto', () => {
  it('devuelve un PDF en base64 y no escribe nada', async () => {
    const r = await vistaPreviaTexto(HOJA, 'Hoja', TEXTO_HOJA)
    expect(r.ok).toBe(true)
    const bytes = Buffer.from((r as { pdfBase64: string }).pdfBase64, 'base64')
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    expect(doble.rpcs).toEqual([])
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('una libre se renderiza sin equipos', async () => {
    const r = await vistaPreviaTexto('libre_carta', 'Carta', TEXTO_LIBRE)
    expect(r.ok).toBe(true)
  })

  it('un texto inválido devuelve el error', async () => {
    const r = await vistaPreviaTexto('libre_carta', 'Carta', 'Hola {{inventado}}')
    expect(r.ok).toBe(false)
  })

  it('funciona en el consolidado (no escribe)', async () => {
    m.consolidado = true
    expect((await vistaPreviaTexto(HOJA, 'Hoja', TEXTO_HOJA)).ok).toBe(true)
  })
})

describe('getPlantillasTexto', () => {
  it('incluye el código de sistema con versión 0 y texto vacío si la empresa no tiene fila', async () => {
    doble.lecturas.set(T, { data: [], error: null })
    const r = await getPlantillasTexto(ambitoUna(MPL))
    expect(r.ok).toBe(true)
    const hoja = (r as { plantillas: { codigo: string }[] }).plantillas.find(p => p.codigo === HOJA)
    expect(hoja).toMatchObject({ codigo: HOJA, version: 0, texto: '', deSistema: true, versiones: [] })
  })

  it('un código de sistema sin versión aparece con su título de sistema', async () => {
    doble.lecturas.set(T, { data: [], error: null })
    const r = await getPlantillasTexto(ambitoUna(MPL))
    const dev = (r as { plantillas: { codigo: string }[] }).plantillas.find(p => p.codigo === 'devolucion_equipos')
    expect(dev).toMatchObject({
      titulo: 'Constancia de devolución de equipos', version: 0, texto: '', deSistema: true, versiones: [],
    })
  })

  it('devuelve la versión activa y el historial, y las libres', async () => {
    doble.lecturas.set(T, {
      data: [
        { empresa_id: MPL, codigo: HOJA, version: 1, titulo: 'Hoja v1', texto: 'viejo', activa: false, created_at: '2026-01-01T00:00:00Z' },
        { empresa_id: MPL, codigo: HOJA, version: 2, titulo: 'Hoja v2', texto: 'nuevo', activa: true, created_at: '2026-02-01T00:00:00Z' },
        { empresa_id: MPL, codigo: 'libre_carta', version: 1, titulo: 'Carta', texto: 'hola', activa: true, created_at: '2026-03-01T00:00:00Z' },
      ],
      error: null,
    })
    const r = await getPlantillasTexto(ambitoUna(MPL))
    expect(r.ok).toBe(true)
    expect((r as { plantillas: unknown[] }).plantillas).toEqual([
      {
        codigo: HOJA, titulo: 'Hoja v2', texto: 'nuevo', version: 2, deSistema: true,
        versiones: [
          { version: 2, activa: true, creada: '2026-02-01T00:00:00Z' },
          { version: 1, activa: false, creada: '2026-01-01T00:00:00Z' },
        ],
      },
      {
        codigo: 'devolucion_equipos', titulo: 'Constancia de devolución de equipos', texto: '', version: 0,
        deSistema: true, versiones: [],
      },
      {
        codigo: 'libre_carta', titulo: 'Carta', texto: 'hola', version: 1, deSistema: false,
        versiones: [{ version: 1, activa: true, creada: '2026-03-01T00:00:00Z' }],
      },
    ])
  })

  it('un fallo de lectura devuelve { ok: false, error } en español', async () => {
    doble.lecturas.set(T, { data: null, error: { message: 'boom' } })
    const r = await getPlantillasTexto(ambitoUna(MPL))
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toMatch(/No se pudo leer/)
  })
})

describe('entradas que no son texto', () => {
  const raros: [string, unknown][] = [['número', 42], ['arreglo', ['a']], ['objeto', { a: 1 }], ['undefined', undefined]]
  it.each(raros)('un título %s se rechaza sin lanzar y sin escribir', async (_n, v) => {
    expect(await guardarVersionTexto(HOJA, v as never, TEXTO_HOJA)).toMatchObject({ ok: false })
    expect(await crearPlantillaLibre(v as never, TEXTO_LIBRE)).toMatchObject({ ok: false })
    expect(await vistaPreviaTexto(HOJA, v as never, TEXTO_HOJA)).toMatchObject({ ok: false })
    sinEfectos()
  })
  it.each(raros)('un texto %s se rechaza sin lanzar y sin escribir', async (_n, v) => {
    expect(await guardarVersionTexto(HOJA, 'Hoja', v as never)).toMatchObject({ ok: false })
    expect(await crearPlantillaLibre('Carta', v as never)).toMatchObject({ ok: false })
    expect(await vistaPreviaTexto(HOJA, 'Hoja', v as never)).toMatchObject({ ok: false })
    sinEfectos()
  })
  it('un título de 121 caracteres se rechaza y uno de 120 se acepta', async () => {
    expect(await guardarVersionTexto(HOJA, 'a'.repeat(121), TEXTO_HOJA)).toMatchObject({ ok: false })
    sinEfectos()
    expect(await guardarVersionTexto(HOJA, 'a'.repeat(120), TEXTO_HOJA)).toMatchObject({ ok: true })
  })
})
