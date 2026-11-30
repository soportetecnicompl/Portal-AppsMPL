import { describe, it, expect, vi, beforeEach } from 'vitest'
import { alcanceEquipo, alcanceTodos, type Alcance } from '@/lib/rrhh/alcance'
import { ambitoUna } from '@/lib/empresas/ambito'
import { almacen, doble } from './doble-supabase'
import { ANA, DOC, EMP, T1 } from './fixtures'

/**
 * Los documentos nacidos de un trámite (el adjunto de una solicitud libre, la constancia emitida) no
 * salen por las rutas del expediente: ni se listan en la ficha, ni se firman, ni se borran. La
 * constancia con sueldo no puede llegarle así a una jefatura, y borrarlos rompería el registro del
 * trámite. Se gestionan desde Trámites.
 */

const m = vi.hoisted(() => ({
  revalidatePath: vi.fn(),
  role: 'admin_rrhh',
  canEdit: true,
  canDelete: true,
  alcance: null as unknown,
}))

/** El ámbito es el de una empresa: lo que se prueba acá es el corte por TRÁMITE, no el de empresa. */
const AMBITO = ambitoUna(EMP)
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/lib/rrhh/guard', () => ({
  requireRrhhPerms: async () => ({
    email: 'jefa@mpl.hn',
    perms: { role: m.role, canEdit: m.canEdit, canDelete: m.canDelete },
    alcance: m.alcance,
    // Desde el PR 2A las acciones de documentos sacan el ámbito del guard: sin él,
    // `clienteConAmbito(undefined)` revienta y caen todos los casos de este archivo de golpe.
    ambito: AMBITO,
  }),
}))
vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }))

const { getDocumentos, getVencimientos } = await import('@/lib/rrhh/documentos-server')
const acciones = await import('@/lib/rrhh/documentos-actions')

const DE_TRAMITE = { storage_path: `${ANA}/x.pdf`, employee_id: ANA, tramite_id: T1 }

beforeEach(() => {
  doble.reiniciar()
  almacen.reiniciar()
  m.role = 'admin_rrhh'
  m.canEdit = true
  m.canDelete = true
  m.alcance = alcanceTodos()
  m.revalidatePath.mockClear()
  doble.lecturas.set('rrhh_documentos', { data: [DE_TRAMITE], error: null })
  // `exigir` resuelve la empresa de la persona con `empresaDelColaborador` antes de tocar nada.
  doble.lecturas.set('employees', { data: [{ empresa_id: EMP }], error: null })
})

describe('los documentos de un trámite no salen por el expediente', () => {
  it('getDocumentos excluye los documentos de trámites en la consulta', async () => {
    await getDocumentos(AMBITO, alcanceTodos(), ANA)
    expect(doble.de('rrhh_documentos', 'select')[0]!.filtros).toContain('is:tramite_id=null')
  })

  it('el tablero de vencimientos tampoco los trae', async () => {
    await getVencimientos(AMBITO, alcanceTodos())
    expect(doble.de('rrhh_documentos', 'select')[0]!.filtros).toContain('is:tramite_id=null')
  })

  it('obtenerUrlDescarga no firma un documento de trámite', async () => {
    expect(await acciones.obtenerUrlDescarga(ANA, DOC)).toEqual({ ok: false, error: 'El documento no existe' })
    expect(almacen.firmadas).toEqual([])
  })

  it('eliminarDocumento no borra un documento de trámite', async () => {
    expect(await acciones.eliminarDocumento(ANA, DOC))
      .toEqual({ ok: false, error: 'Ese documento es de un trámite: se gestiona desde Trámites' })
    expect(doble.de('rrhh_documentos', 'delete')).toEqual([])
    expect(almacen.borrados).toEqual([])
  })

  it('y no lo confunde con la constancia de una amonestación aunque la base dijera 23503', async () => {
    doble.escrituras.set('rrhh_documentos', {
      data: null, error: { message: 'fk', code: '23503' } as { message: string },
    })
    const r = await acciones.eliminarDocumento(ANA, DOC)
    expect(r).toEqual({ ok: false, error: 'Ese documento es de un trámite: se gestiona desde Trámites' })
    expect(doble.de('rrhh_documentos', 'delete')).toEqual([])
  })
})

describe('una jefatura con la persona en su equipo', () => {
  beforeEach(() => {
    m.role = 'jefatura'
    m.alcance = alcanceEquipo([ANA]) as Alcance
  })

  it('no ve el documento del trámite en la lista de la ficha', async () => {
    await getDocumentos(AMBITO, m.alcance as Alcance, ANA)
    const select = doble.de('rrhh_documentos', 'select')
    expect(select).toHaveLength(1)
    expect(select[0]!.filtros).toContain('is:tramite_id=null')
  })

  it('no lo baja por la ruta del expediente', async () => {
    expect(await acciones.obtenerUrlDescarga(ANA, DOC)).toEqual({ ok: false, error: 'El documento no existe' })
    expect(almacen.firmadas).toEqual([])
  })

  it('no lo borra, ni con permiso de borrar', async () => {
    expect(await acciones.eliminarDocumento(ANA, DOC))
      .toEqual({ ok: false, error: 'Ese documento es de un trámite: se gestiona desde Trámites' })
    expect(doble.escriturasHechas()).toEqual([])
    expect(almacen.borrados).toEqual([])
  })
})

describe('un documento del expediente (sin trámite) sigue como siempre', () => {
  beforeEach(() => {
    doble.lecturas.set('rrhh_documentos', { data: [{ ...DE_TRAMITE, tramite_id: null }], error: null })
  })

  it('se firma', async () => {
    expect(await acciones.obtenerUrlDescarga(ANA, DOC)).toEqual({ ok: true, url: `https://firmada.test/${ANA}/x.pdf` })
  })

  it('se borra: la fila y después el objeto', async () => {
    expect(await acciones.eliminarDocumento(ANA, DOC)).toEqual({ ok: true })
    expect(doble.de('rrhh_documentos', 'delete')).toHaveLength(1)
    expect(almacen.borrados).toEqual([`${ANA}/x.pdf`])
  })
})
