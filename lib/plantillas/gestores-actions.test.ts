import { beforeEach, describe, expect, it, vi } from 'vitest'
import { doble } from '@/lib/rrhh/tramites/doble-supabase'

/**
 * Los gestores de plantillas: quién puede editar los textos además del administrador.
 *
 * El doble de Supabase IGNORA los filtros y los anota: los casos de «otra empresa» se simulan con
 * una lectura vacía y lo que se afirma es sobre la consulta y el payload.
 */

const MPL = 'emp-mpl'
const AISA = 'emp-aisa'
const T = 'rrhh_plantillas_gestores'

const m = vi.hoisted(() => ({
  rol: 'admin_rrhh' as string,
  consolidado: false,
  email: 'admin@mpl.hn',
  revalidar: vi.fn(),
  usuario: vi.fn(),
  usuarios: vi.fn(),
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
vi.mock('@/lib/portal-admin/queries', () => ({
  getPortalUserByEmail: (e: string) => m.usuario(e),
  getPortalUsers: () => m.usuarios(),
}))

const { habilitarGestor } = await import('./gestores-actions')
const { esGestorDePlantillas, getGestores, exigirGestorPlantillas } = await import('./gestores-server')
const { ambitoUna, ambitoVarias } = await import('@/lib/empresas/ambito')

const CONSOLIDADO = 'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar'
const SIN_PERMISO = 'No tienes permiso para gestionar plantillas'

const acceso = (role: string, portal = 'rrhh') => ({ id: 'a', user_id: 'u', portal_id: portal, role, created_at: '' })
const usuario = (email: string, extra: Record<string, unknown> = {}) => ({
  id: `id-${email}`, email, full_name: `Nombre ${email}`, is_super_admin: false, active: true,
  access: [acceso('analista_rrhh')], empresas: [MPL], ...extra,
})

beforeEach(() => {
  m.rol = 'admin_rrhh'
  m.consolidado = false
  m.email = 'admin@mpl.hn'
  m.revalidar.mockReset()
  m.usuario.mockReset()
  m.usuarios.mockReset()
  m.usuario.mockImplementation(async (e: string) => usuario(e))
  doble.reiniciar()
})

describe('habilitarGestor', () => {
  it('solo admin_rrhh: el resto recibe la negativa y no se toca nada', async () => {
    for (const rol of ['analista_rrhh', 'jefatura', 'colaborador', 'auditor']) {
      m.rol = rol
      const r = await habilitarGestor('ana@mpl.hn', true)
      expect(r).toEqual({ ok: false, error: 'Solo el administrador de RRHH puede habilitar gestores de plantillas' })
    }
    expect(doble.anotaciones).toEqual([])
    expect(m.usuario).not.toHaveBeenCalled()
  })

  it('con varias empresas activas devuelve el motivo estándar y no escribe', async () => {
    m.consolidado = true
    const r = await habilitarGestor('ana@mpl.hn', true)
    expect(r).toEqual({ ok: false, error: CONSOLIDADO })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un correo sin usuario del portal se rechaza', async () => {
    m.usuario.mockResolvedValue(null)
    const r = await habilitarGestor('nadie@mpl.hn', true)
    expect(r.ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un usuario sin acceso al portal RRHH se rechaza', async () => {
    m.usuario.mockResolvedValue(usuario('ana@mpl.hn', { access: [acceso('admin', 'it')] }))
    const r = await habilitarGestor('ana@mpl.hn', true)
    expect(r).toEqual({ ok: false, error: 'Ese correo no pertenece a un usuario con acceso al portal de RRHH' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it.each(['colaborador', 'auditor'])('no se puede habilitar a un %s', async rol => {
    m.usuario.mockResolvedValue(usuario('ana@mpl.hn', { access: [acceso(rol)] }))
    const r = await habilitarGestor('ana@mpl.hn', true)
    expect(r).toEqual({ ok: false, error: 'Solo analistas y jefaturas de RRHH pueden gestionar plantillas' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un jefatura sí se puede habilitar', async () => {
    doble.lecturas.set(T, { data: [], error: null })
    m.usuario.mockResolvedValue(usuario('beto@mpl.hn', { access: [acceso('jefatura')] }))
    expect(await habilitarGestor('beto@mpl.hn', true)).toEqual({ ok: true })
  })

  it('deshabilitar a un colaborador con fila vieja sí funciona', async () => {
    m.usuario.mockResolvedValue(usuario('ana@mpl.hn', { access: [acceso('colaborador')] }))
    doble.lecturas.set(T, { data: [{ id: 'g1', email: 'ana@mpl.hn' }], error: null })
    expect(await habilitarGestor('ana@mpl.hn', false)).toEqual({ ok: true })
    expect(doble.de(T, 'update')[0]!.payload).toMatchObject({ habilitado: false })
  })

  it('alta: inserta con el correo normalizado, quién lo creó y updated_at, y la empresa del ámbito', async () => {
    doble.lecturas.set(T, { data: [], error: null })
    const r = await habilitarGestor('  Ana@MPL.hn ', true)
    expect(r).toEqual({ ok: true })
    expect(m.usuario).toHaveBeenCalledWith('ana@mpl.hn')
    const [ins] = doble.de(T, 'insert')
    expect(ins.payload).toMatchObject({ email: 'ana@mpl.hn', habilitado: true, creado_por: 'admin@mpl.hn', empresa_id: MPL })
    expect((ins.payload as { updated_at: string }).updated_at).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(m.revalidar).toHaveBeenCalled()
  })

  it('un 23505 al insertar (otra petición se adelantó) devuelve un mensaje amable', async () => {
    doble.lecturas.set(T, { data: [], error: null })
    doble.escrituras.set(T, { data: null, error: { message: 'dup', code: '23505' } as never })
    const r = await habilitarGestor('ana@mpl.hn', true)
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toMatch(/inténtalo de nuevo/)
  })

  it('baja: actualiza la fila existente (aunque el correo esté guardado con mayúsculas) con updated_at', async () => {
    doble.lecturas.set(T, { data: [{ id: 'g1', email: 'Ana@Mpl.hn' }], error: null })
    const r = await habilitarGestor('ana@mpl.hn', false)
    expect(r).toEqual({ ok: true })
    expect(doble.de(T, 'insert')).toEqual([])
    const [up] = doble.de(T, 'update')
    expect(up.payload).toMatchObject({ habilitado: false })
    expect((up.payload as { updated_at: string }).updated_at).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(up.filtros).toContain('eq:id=g1')
    expect(m.revalidar).toHaveBeenCalled()
  })

  it('volver a habilitar a quien ya tiene fila la actualiza, no la duplica', async () => {
    doble.lecturas.set(T, { data: [{ id: 'g1', email: 'ana@mpl.hn' }], error: null })
    await habilitarGestor('ana@mpl.hn', true)
    expect(doble.de(T, 'insert')).toEqual([])
    expect(doble.de(T, 'update')[0].payload).toMatchObject({ habilitado: true })
  })

  it('deshabilitar a quien nunca tuvo fila no escribe y sale bien', async () => {
    doble.lecturas.set(T, { data: [], error: null })
    const r = await habilitarGestor('ana@mpl.hn', false)
    expect(r).toEqual({ ok: true })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un error al leer vuelve como { ok: false } y no escribe', async () => {
    doble.lecturas.set(T, { data: null, error: { message: 'boom' } })
    const r = await habilitarGestor('ana@mpl.hn', true)
    expect(r.ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('esGestorDePlantillas', () => {
  it('true si hay una fila habilitada para el correo (compara en minúsculas)', async () => {
    doble.lecturas.set(T, { data: [{ empresa_id: MPL, email: 'Ana@Mpl.hn', habilitado: true }], error: null })
    expect(await esGestorDePlantillas(ambitoUna(MPL), 'ANA@mpl.hn')).toBe(true)
    expect(doble.de(T, 'select')[0].filtros.join(' ')).toContain(`eq:empresa_id=${MPL}`)
  })

  it('false sin fila, con fila de otro correo o con fila deshabilitada', async () => {
    doble.lecturas.set(T, { data: [], error: null })
    expect(await esGestorDePlantillas(ambitoUna(MPL), 'ana@mpl.hn')).toBe(false)
    doble.lecturas.set(T, { data: [{ empresa_id: MPL, email: 'otra@mpl.hn', habilitado: true }], error: null })
    expect(await esGestorDePlantillas(ambitoUna(MPL), 'ana@mpl.hn')).toBe(false)
    doble.lecturas.set(T, { data: [{ empresa_id: MPL, email: 'ana@mpl.hn', habilitado: false }], error: null })
    expect(await esGestorDePlantillas(ambitoUna(MPL), 'ana@mpl.hn')).toBe(false)
  })

  it('false si la lectura falla (no se concede por error)', async () => {
    doble.lecturas.set(T, { data: null, error: { message: 'boom' } })
    expect(await esGestorDePlantillas(ambitoUna(MPL), 'ana@mpl.hn')).toBe(false)
  })

  describe('en el consolidado (A+B)', () => {
    const AB = ambitoVarias([MPL, AISA])
    const fila = (empresa_id: string, habilitado = true) => ({ empresa_id, email: 'ana@mpl.hn', habilitado })

    it('solo habilitado en A: false', async () => {
      doble.lecturas.set(T, { data: [fila(MPL)], error: null })
      expect(await esGestorDePlantillas(AB, 'ana@mpl.hn')).toBe(false)
    })

    it('habilitado en A y en B: true', async () => {
      doble.lecturas.set(T, { data: [fila(MPL), fila(AISA)], error: null })
      expect(await esGestorDePlantillas(AB, 'ana@mpl.hn')).toBe(true)
    })

    it('una fila deshabilitada en una de las empresas: false', async () => {
      doble.lecturas.set(T, { data: [fila(MPL), fila(AISA, false)], error: null })
      expect(await esGestorDePlantillas(AB, 'ana@mpl.hn')).toBe(false)
    })

    it('dos filas de la misma empresa no cubren a la otra', async () => {
      doble.lecturas.set(T, { data: [fila(MPL), fila(MPL)], error: null })
      expect(await esGestorDePlantillas(AB, 'ana@mpl.hn')).toBe(false)
    })

    it('exigirGestorPlantillas niega al gestor solo de A en el consolidado y deja pasar al de A y B', async () => {
      m.rol = 'analista_rrhh'
      m.email = 'ana@mpl.hn'
      m.consolidado = true
      doble.lecturas.set(T, { data: [fila(MPL)], error: null })
      expect(await exigirGestorPlantillas()).toEqual({ ok: false, error: SIN_PERMISO })
      doble.lecturas.set(T, { data: [fila(MPL), fila(AISA)], error: null })
      expect((await exigirGestorPlantillas()).ok).toBe(true)
    })

    it('admin_rrhh sigue pasando en el consolidado', async () => {
      m.consolidado = true
      expect((await exigirGestorPlantillas()).ok).toBe(true)
    })
  })
})

describe('getGestores', () => {
  it('lista a los analistas y jefaturas de RRHH (no admin_rrhh), con su estado', async () => {
    m.usuarios.mockResolvedValue([
      usuario('admin@mpl.hn', { access: [acceso('admin_rrhh')] }),
      usuario('super@mpl.hn', { is_super_admin: true, access: [acceso('analista_rrhh')] }),
      usuario('ana@mpl.hn'),
      usuario('beto@mpl.hn', { access: [acceso('jefatura')] }),
      usuario('ti@mpl.hn', { access: [acceso('admin', 'it')] }),
    ])
    doble.lecturas.set(T, {
      data: [{ email: 'Ana@mpl.hn', habilitado: true }, { email: 'beto@mpl.hn', habilitado: false }],
      error: null,
    })
    const r = await getGestores(ambitoUna(MPL))
    expect(r).toEqual({
      ok: true,
      gestores: [
        { email: 'ana@mpl.hn', nombre: 'Nombre ana@mpl.hn', habilitado: true },
        { email: 'beto@mpl.hn', nombre: 'Nombre beto@mpl.hn', habilitado: false },
      ],
    })
  })

  it('no lista a colaboradores ni auditores', async () => {
    m.usuarios.mockResolvedValue([
      usuario('col@mpl.hn', { access: [acceso('colaborador')] }),
      usuario('aud@mpl.hn', { access: [acceso('auditor')] }),
      usuario('ana@mpl.hn'),
    ])
    doble.lecturas.set(T, { data: [], error: null })
    const r = await getGestores(ambitoUna(MPL))
    expect(r).toMatchObject({ ok: true, gestores: [{ email: 'ana@mpl.hn' }] })
    expect((r as { gestores: unknown[] }).gestores).toHaveLength(1)
  })

  it('sin fila, habilitado es false', async () => {
    m.usuarios.mockResolvedValue([usuario('ana@mpl.hn')])
    doble.lecturas.set(T, { data: [], error: null })
    const r = await getGestores(ambitoUna(MPL))
    expect(r).toMatchObject({ ok: true, gestores: [{ habilitado: false }] })
  })

  it('un fallo de lectura devuelve { ok: false, error } en español', async () => {
    m.usuarios.mockResolvedValue([usuario('ana@mpl.hn')])
    doble.lecturas.set(T, { data: null, error: { message: 'boom' } })
    const r = await getGestores(ambitoUna(MPL))
    expect(r.ok).toBe(false)
    m.usuarios.mockRejectedValue(new Error('x'))
    const r2 = await getGestores(ambitoUna(MPL))
    expect(r2).toMatchObject({ ok: false })
  })
})

describe('exigirGestorPlantillas', () => {
  it('admin_rrhh pasa sin leer la tabla de gestores', async () => {
    const r = await exigirGestorPlantillas()
    expect(r.ok).toBe(true)
    expect(doble.anotaciones).toEqual([])
  })

  it('un rol con fila habilitada pasa y recibe el contexto', async () => {
    m.rol = 'analista_rrhh'
    m.email = 'Ana@mpl.hn'
    doble.lecturas.set(T, { data: [{ empresa_id: MPL, email: 'ana@mpl.hn', habilitado: true }], error: null })
    const r = await exigirGestorPlantillas()
    expect(r.ok).toBe(true)
    expect(r.ok && r.ctx.email).toBe('Ana@mpl.hn')
  })

  it('sin fila o deshabilitado, la negativa en español', async () => {
    m.rol = 'jefatura'
    doble.lecturas.set(T, { data: [], error: null })
    expect(await exigirGestorPlantillas()).toEqual({ ok: false, error: SIN_PERMISO })
    doble.lecturas.set(T, { data: [{ empresa_id: MPL, email: m.email, habilitado: false }], error: null })
    expect(await exigirGestorPlantillas()).toEqual({ ok: false, error: SIN_PERMISO })
  })
})
