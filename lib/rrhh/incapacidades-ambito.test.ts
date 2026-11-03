import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ambitoUna, ambitoVarias, type Ambito } from '@/lib/empresas/ambito'
import { doble } from './pulse/doble-supabase'
import { ANA, EMP, EMP_AISA } from './tramites/fixtures'

/**
 * Las acciones de incapacidades llevan el ámbito: el caso y sus días son de UNA empresa, y una
 * incapacidad (o una persona) de otra no se lee, no se escribe y no se reporta como escrita.
 *
 * El doble de Supabase IGNORA los filtros y anota cada consulta, así que lo que se afirma son los
 * filtros que la acción pidió (`eq:empresa_id=…`) y los payloads. El fallo silencioso —un update
 * acotado que no toca filas contesta `error: null`— se simula devolviendo `data: []`.
 *
 * `getIncapacidad` se sustituye por un mock: su lectura con ámbito se prueba en
 * `incapacidades-lecturas.test.ts`, y acá lo que importa es qué hace la acción con lo que devuelve.
 */

const INC = '77777777-7777-4777-8777-777777777777'

const m = vi.hoisted(() => ({
  ambito: undefined as unknown as Ambito,
  getIncapacidad: vi.fn(),
  miColaborador: '11111111-1111-4111-8111-111111111111' as string | null,
}))

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('next/server', () => ({ after: () => undefined }))
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('@/lib/fechas', () => ({ fechaEnHonduras: () => '2026-10-17' }))
vi.mock('./notificaciones-server', () => ({ notificar: async () => undefined }))
vi.mock('./guard', async () => {
  const { buildPerms } = await import('./permissions')
  const { alcanceTodos } = await import('./alcance')
  return {
    requireRrhhPerms: async () => ({
      email: 'rrhh@mpl.hn', perms: buildPerms('admin_rrhh'), alcance: alcanceTodos(), ambito: m.ambito,
    }),
    miColaboradorId: async () => m.miColaborador,
  }
})
vi.mock('./incapacidades-server', () => ({
  getIncapacidad: (...a: unknown[]) => m.getIncapacidad(...a),
}))
vi.mock('./solicitudes', () => ({
  getFeriados: async () => ({ fechas: new Set<string>(), aniosConMoviles: new Set([2026]) }),
}))

const {
  registrarIncapacidad, repararDias, anularIncapacidad, reportarIncapacidad, confirmarIncapacidad,
  editarIncapacidad,
} = await import('./incapacidades-actions')

// 2026-03-02 es lunes: del lunes al miércoles son tres días hábiles.
const DATOS = {
  employeeId: ANA, tipo: 'enfermedad' as const, desde: '2026-03-02', hasta: '2026-03-04', diasBoleta: 3,
}

const caso = (extra: Record<string, unknown> = {}) => ({
  id: INC, empresa_id: EMP, employee_id: ANA, tipo: 'enfermedad', desde: '2026-03-02', hasta: '2026-03-04',
  dias_boleta: 3, estado: 'registrada', registrado_por_email: 'rrhh@mpl.hn', medico: '', centro_medico: '',
  notas: '', diasRegistrados: 3,
  ...extra,
})

const MENSAJE_CONSOLIDADO =
  'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar'

beforeEach(() => {
  m.ambito = ambitoUna(EMP)
  m.miColaborador = ANA
  m.getIncapacidad.mockReset().mockResolvedValue(caso())
  doble.reiniciar()
  doble.escrituras.set('rrhh_incapacidades', { data: [{ id: INC }], error: null })
  // La empresa de la persona, que las acciones leen POR el ámbito antes de escribir.
  doble.lecturas.set('employees', { data: [{ empresa_id: EMP }], error: null })
})

describe('registrar', () => {
  it('crea el caso Y sus días en la misma empresa', async () => {
    const r = await registrarIncapacidad(DATOS)
    expect(r).toEqual({ ok: true, id: INC, dias: 3, diasCompletos: true })

    const [alta] = doble.de('rrhh_incapacidades', 'insert')
    expect((alta!.payload as { empresa_id: string }).empresa_id).toBe(EMP)

    const [dias] = doble.de('rrhh_ausencias', 'upsert')
    const filas = dias!.payload as { empresa_id: string; incapacidad_id: string; fecha: string; tipo: string }[]
    expect(filas.map(f => f.fecha)).toEqual(['2026-03-02', '2026-03-03', '2026-03-04'])
    // Una incapacidad que genera una ausencia de OTRA empresa es el cruce que esto impide.
    expect(new Set(filas.map(f => f.empresa_id))).toEqual(new Set([EMP]))
    expect(new Set(filas.map(f => f.incapacidad_id))).toEqual(new Set([INC]))
    expect(new Set(filas.map(f => f.tipo))).toEqual(new Set(['incapacidad']))
  })

  it('el alta de los días ignora duplicados: no puede reescribir la fila de otra empresa', async () => {
    await registrarIncapacidad(DATOS)
    const [dias] = doble.de('rrhh_ausencias', 'upsert')
    expect(dias!.filtros).toEqual(expect.arrayContaining([
      'onConflict:employee_id,fecha,tipo,hora_desde', 'ignoreDuplicates',
    ]))
  })

  it('la comprobación de solapamiento va acotada por empresa, estados vigentes y los dos bordes', async () => {
    await registrarIncapacidad(DATOS)
    const [choque] = doble.de('rrhh_incapacidades', 'select')
    expect(choque!.filtros).toEqual(expect.arrayContaining([
      `eq:empresa_id=${EMP}`,
      `eq:employee_id=${ANA}`,
      'in:estado=[reportada|registrada]',
      // `desde <= hasta` y `hasta >= desde`, inclusivos.
      'not:desde.gt=2026-03-04',
      'not:hasta.lt=2026-03-02',
    ]))
  })

  it('una persona de otra empresa (fuera del ámbito) no recibe incapacidad ni días', async () => {
    doble.lecturas.set('employees', { data: [], error: null })
    const r = await registrarIncapacidad(DATOS)
    expect(r).toEqual({ ok: false, error: 'Ese colaborador no existe o está fuera de tu ámbito' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('si el alta del caso no devuelve fila no escribe días', async () => {
    doble.escrituras.set('rrhh_incapacidades', { data: [], error: null })
    const r = await registrarIncapacidad(DATOS)
    expect(r.ok).toBe(false)
    expect(doble.de('rrhh_ausencias', 'upsert')).toEqual([])
  })
})

describe('reportar', () => {
  const REPORTE = { tipo: 'enfermedad' as const, desde: '2026-10-15', hasta: '2026-10-16', diasBoleta: 2 }

  it('el reporte queda en la empresa de la persona y no materializa días', async () => {
    const r = await reportarIncapacidad(REPORTE)
    expect(r).toEqual({ ok: true, id: INC })
    const [alta] = doble.de('rrhh_incapacidades', 'insert')
    expect(alta!.payload).toMatchObject({ empresa_id: EMP, employee_id: ANA, estado: 'reportada' })
    expect(doble.de('rrhh_ausencias')).toEqual([])
  })

  it('quien no es de la empresa activa no reporta', async () => {
    doble.lecturas.set('employees', { data: [], error: null })
    const r = await reportarIncapacidad(REPORTE)
    expect(r).toEqual({ ok: false, error: 'Ese colaborador no existe o está fuera de tu ámbito' })
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('confirmar', () => {
  beforeEach(() => m.getIncapacidad.mockResolvedValue(caso({ estado: 'reportada', diasRegistrados: 0 })))

  it('el cambio de estado va acotado por id, empresa Y estado reportada', async () => {
    const r = await confirmarIncapacidad(INC)
    expect(r).toEqual({ ok: true, dias: 3 })
    const [u] = doble.de('rrhh_incapacidades', 'update')
    expect(u!.filtros).toEqual(expect.arrayContaining([
      `eq:id=${INC}`, `eq:empresa_id=${EMP}`, 'eq:estado=reportada',
    ]))
  })

  it('una confirmación que no toca ninguna fila no reporta éxito ni materializa días', async () => {
    doble.escrituras.set('rrhh_incapacidades', { data: [], error: null })
    const r = await confirmarIncapacidad(INC)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toContain('no existe o está fuera de tu ámbito')
    expect(doble.de('rrhh_ausencias')).toEqual([])
  })

  it('los días llevan la empresa del CASO', async () => {
    await confirmarIncapacidad(INC)
    const [dias] = doble.de('rrhh_ausencias', 'upsert')
    const filas = dias!.payload as { empresa_id: string }[]
    expect(filas).toHaveLength(3)
    expect(new Set(filas.map(f => f.empresa_id))).toEqual(new Set([EMP]))
  })

  it('un caso de otra empresa que se cuela en memoria no materializa días', async () => {
    m.getIncapacidad.mockResolvedValue(caso({ estado: 'reportada', empresa_id: EMP_AISA }))
    const r = await confirmarIncapacidad(INC)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toContain('fuera de tu ámbito')
    expect(doble.de('rrhh_ausencias', 'upsert')).toEqual([])
  })
})

describe('anular', () => {
  it('borra SUS días acotados por incapacidad y empresa, y recién después marca el caso', async () => {
    const r = await anularIncapacidad(INC, 'Captura equivocada')
    expect(r).toEqual({ ok: true, diasRevertidos: 3 })

    const [borrado] = doble.de('rrhh_ausencias', 'delete')
    expect(borrado!.filtros).toEqual(expect.arrayContaining([`eq:incapacidad_id=${INC}`, `eq:empresa_id=${EMP}`]))

    const [u] = doble.de('rrhh_incapacidades', 'update')
    expect(u!.filtros).toEqual(expect.arrayContaining([`eq:id=${INC}`, `eq:empresa_id=${EMP}`]))
    expect(doble.anotaciones.indexOf(borrado!)).toBeLessThan(doble.anotaciones.indexOf(u!))
  })

  it('un caso que el ámbito no alcanza no se da por anulado', async () => {
    doble.escrituras.set('rrhh_incapacidades', { data: [], error: null })
    const r = await anularIncapacidad(INC, 'Captura equivocada')
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toContain('no existe o está fuera de tu ámbito')
  })

  it('una incapacidad de otra empresa (la lectura devuelve null) no toca nada', async () => {
    m.getIncapacidad.mockResolvedValue(null)
    const r = await anularIncapacidad(INC, 'Captura equivocada')
    expect(r).toEqual({ ok: false, error: 'Esa incapacidad no existe' })
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('editar', () => {
  const CAMBIOS = {
    tipo: 'enfermedad' as const, desde: '2026-03-02', hasta: '2026-03-03', diasBoleta: 2,
    justificacion: 'El médico corrigió la boleta',
  }

  it('modificar una incapacidad fuera del ámbito no reporta éxito', async () => {
    doble.escrituras.set('rrhh_incapacidades', { data: [], error: null })
    const r = await editarIncapacidad(INC, CAMBIOS)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toContain('no existe o está fuera de tu ámbito')
    expect(doble.de('rrhh_ausencias')).toEqual([])
  })

  it('una registrada revierte sus días y los vuelve a poner en la empresa del caso', async () => {
    const r = await editarIncapacidad(INC, CAMBIOS)
    expect(r).toEqual({ ok: true, dias: 2 })

    const [borrado] = doble.de('rrhh_ausencias', 'delete')
    expect(borrado!.filtros).toEqual(expect.arrayContaining([`eq:incapacidad_id=${INC}`, `eq:empresa_id=${EMP}`]))
    const [dias] = doble.de('rrhh_ausencias', 'upsert')
    const filas = dias!.payload as { empresa_id: string; fecha: string }[]
    expect(filas.map(f => f.fecha)).toEqual(['2026-03-02', '2026-03-03'])
    expect(new Set(filas.map(f => f.empresa_id))).toEqual(new Set([EMP]))
  })
})

describe('completar días (reparar y adoptar los sueltos)', () => {
  it('adopta SOLO los días sueltos: ni los de otro caso ni los que ya son de este', async () => {
    doble.lecturas.set('rrhh_ausencias', {
      data: [
        { id: 'suelto', fecha: '2026-03-02', incapacidad_id: null },
        { id: 'ajeno', fecha: '2026-03-03', incapacidad_id: 'otro-caso' },
        { id: 'propio', fecha: '2026-03-04', incapacidad_id: INC },
      ],
      error: null,
    })
    const r = await repararDias(INC)
    expect(r).toEqual({ ok: true, dias: 3 })

    const actualizados = doble.de('rrhh_ausencias', 'update')
    expect(actualizados).toHaveLength(1)
    expect(actualizados[0]!.payload).toEqual({ incapacidad_id: INC })
    expect(actualizados[0]!.filtros).toEqual(expect.arrayContaining(['eq:id=suelto', `eq:empresa_id=${EMP}`]))
  })

  it('la lectura de los sueltos va acotada por persona, tipo, rango y empresa', async () => {
    await repararDias(INC)
    const lectura = doble.de('rrhh_ausencias', 'select')[0]!
    expect(lectura.filtros).toEqual(expect.arrayContaining([
      `eq:employee_id=${ANA}`, 'eq:tipo=incapacidad', `eq:empresa_id=${EMP}`,
      'not:fecha.lt=2026-03-02', 'not:fecha.gt=2026-03-04',
    ]))
  })

  it('un día suelto que el update acotado no toca no se da por adoptado', async () => {
    doble.lecturas.set('rrhh_ausencias', {
      data: [{ id: 'suelto', fecha: '2026-03-02', incapacidad_id: null }], error: null,
    })
    doble.escrituras.set('rrhh_ausencias', { data: [], error: null })
    const r = await repararDias(INC)
    expect(r.ok).toBe(false)
  })
})

describe('en consolidado ninguna acción lee ni escribe, y explica por qué', () => {
  beforeEach(() => { m.ambito = ambitoVarias([EMP, EMP_AISA]) })

  const ACCIONES: [string, () => Promise<{ ok: boolean }>][] = [
    ['registrar', () => registrarIncapacidad(DATOS)],
    ['reparar', () => repararDias(INC)],
    ['anular', () => anularIncapacidad(INC, 'motivo')],
    ['reportar', () => reportarIncapacidad({ tipo: 'enfermedad', desde: '2026-10-15', hasta: '2026-10-16', diasBoleta: 2 })],
    ['confirmar', () => confirmarIncapacidad(INC)],
    ['editar', () => editarIncapacidad(INC, {
      tipo: 'enfermedad', desde: '2026-03-02', hasta: '2026-03-03', diasBoleta: 2, justificacion: 'motivo',
    })],
  ]

  it.each(ACCIONES)('%s', async (_nombre, accion) => {
    const r = await accion()
    expect(r).toEqual({ ok: false, error: MENSAJE_CONSOLIDADO })
    // Ni siquiera una lectura: el rechazo va antes de todo.
    expect(doble.peticiones).toEqual([])
    expect(m.getIncapacidad).not.toHaveBeenCalled()
  })
})
