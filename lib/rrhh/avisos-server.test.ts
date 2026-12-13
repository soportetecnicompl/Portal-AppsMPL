import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { doble } from './pulse/doble-supabase'
import { clave, umbralPara } from './avisos'

/**
 * Los dos procesos de aviso (vencimiento de vacaciones y firma de evaluaciones), con el cron y el botón.
 *
 * Desde el Incremento 3 el cron deja de ser una excepción del guardián: arma un ámbito con las empresas
 * ACTIVAS y lee y escribe `rrhh_avisos_enviados` por `clienteConAmbito`. Lo que se prueba acá es lo que
 * esa decisión puede romper: la empresa de cada fila reservada (la de la PERSONA avisada, no una
 * «activa» que en el cron no existe) y que sin empresas activas la corrida falle en voz alta.
 *
 * El doble de Supabase ignora los filtros y los anota: lo que se afirma es lo que se PIDIÓ.
 */

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})

const m = vi.hoisted(() => ({
  getEmpresas: vi.fn(),
  enviarCorreo: vi.fn(),
  saldos: vi.fn(),
}))
vi.mock('@/lib/empresas/queries', () => ({ getEmpresas: m.getEmpresas }))
vi.mock('@/lib/correo', () => ({ enviarCorreo: m.enviarCorreo }))
vi.mock('./saldo-server', () => ({ getSaldosDelPadron: m.saldos }))
// Un vencimiento a 10 días para todos: cae en el umbral de 15 y hay aviso. El motor del saldo se prueba aparte.
vi.mock('./saldo', async importOriginal => ({
  ...(await importOriginal<typeof import('./saldo')>()),
  proximoVencimiento: () => ({ numero: 1, dias: 12, fecha: '2026-09-20' }),
}))

const { correrAvisosDeVencimiento, correrRecordatoriosDeFirma } = await import('./avisos-server')

const HOY = '2026-09-10'
const EMP_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const EMP_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const ANA = '11111111-1111-4111-8111-111111111111'
const BETO = '22222222-2222-4222-8222-222222222222'

const persona = (id: string, nombre: string, empresa: string | null) => ({
  id, first_name: nombre, last_name: 'Pérez', email: `${nombre.toLowerCase()}@mpl.hn`, empresa_id: empresa,
})
const carga = (tabla: string, data: unknown[]) => doble.lecturas.set(tabla, { data, error: null })
const filtros = (tabla: string, op: 'select' | 'insert' | 'update' | 'delete') =>
  doble.de(tabla, op).flatMap(a => a.filtros)
const inserts = () => doble.de('rrhh_avisos_enviados', 'insert').map(a => a.payload as Record<string, unknown>)

let consola: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  doble.reiniciar()
  m.getEmpresas.mockReset().mockResolvedValue([{ id: EMP_A }, { id: EMP_B }])
  m.enviarCorreo.mockReset().mockResolvedValue({ success: true })
  m.saldos.mockReset().mockResolvedValue(new Map())
  consola = vi.spyOn(console, 'error').mockImplementation(() => {})
  carga('employees', [persona(ANA, 'Ana', EMP_A), persona(BETO, 'Beto', EMP_B)])
})
afterEach(() => consola.mockRestore())

describe('el cron de avisos de vencimiento (ámbito null)', () => {
  it('el aviso queda registrado en la empresa de la PERSONA avisada, no en una activa', async () => {
    const r = await correrAvisosDeVencimiento(HOY, null)

    expect(r.enviados).toBe(2)
    const filas = inserts()
    expect(filas).toHaveLength(2)
    // Con ámbito de grupo no hay empresa activa: `insertar` habría lanzado. Cada fila lleva la de su persona.
    expect(filas.find(f => f.employee_id === ANA)).toMatchObject({ empresa_id: EMP_A })
    expect(filas.find(f => f.employee_id === BETO)).toMatchObject({ empresa_id: EMP_B })
  })

  it('arma su ámbito con las empresas ACTIVAS, no con todas', async () => {
    await correrAvisosDeVencimiento(HOY, null)

    // `getEmpresas()` sin `incluirInactivas`: una empresa desactivada no entra en la lista.
    expect(m.getEmpresas).toHaveBeenCalledWith()
    const esperado = `in:empresa_id=[${EMP_A}|${EMP_B}]`
    expect(filtros('employees', 'select')).toContain(esperado)
    expect(filtros('rrhh_avisos_enviados', 'select')).toContain(esperado)
    expect(m.saldos).toHaveBeenCalledWith(HOY, ambitoVarias([EMP_A, EMP_B]))
  })

  it('con una sola empresa activa el ámbito es esa empresa, y el aviso sigue llevándola', async () => {
    m.getEmpresas.mockResolvedValue([{ id: EMP_A }])
    carga('employees', [persona(ANA, 'Ana', EMP_A)])

    await correrAvisosDeVencimiento(HOY, null)

    expect(filtros('employees', 'select')).toContain(`eq:empresa_id=${EMP_A}`)
    expect(inserts()).toEqual([expect.objectContaining({ employee_id: ANA, empresa_id: EMP_A })])
  })

  it('sin empresas activas el cron falla fuerte, no se queda mudo', async () => {
    m.getEmpresas.mockResolvedValue([])

    await expect(correrAvisosDeVencimiento(HOY, null)).rejects.toThrow(/configuración/)
    await expect(correrRecordatoriosDeFirma(HOY, null, false)).rejects.toThrow(/configuración/)

    // No se leyó a nadie, no se mandó nada y no se registró nada: el error sale entero hacia el cron.
    expect(m.enviarCorreo).not.toHaveBeenCalled()
    expect(doble.anotaciones).toEqual([])
  })

  it('si no se pueden leer las empresas, tampoco se traga el error', async () => {
    m.getEmpresas.mockRejectedValue(new Error('No se pudieron leer las empresas: caído'))

    await expect(correrAvisosDeVencimiento(HOY, null)).rejects.toThrow('No se pudieron leer las empresas')
    expect(m.enviarCorreo).not.toHaveBeenCalled()
  })

  it('si falla el cálculo de saldos, la corrida falla: un aviso con un saldo inflado sería un aviso falso', async () => {
    m.saldos.mockRejectedValue(new Error('No se pudieron leer las ausencias: caído'))

    await expect(correrAvisosDeVencimiento(HOY, null)).rejects.toThrow('No se pudieron leer las ausencias')
    expect(m.enviarCorreo).not.toHaveBeenCalled()
  })

  it('una persona sin empresa en el padrón no recibe correo: no hay a quién atribuirle la reserva', async () => {
    carga('employees', [persona(ANA, 'Ana', EMP_A), persona(BETO, 'Beto', null)])

    const r = await correrAvisosDeVencimiento(HOY, null)

    expect(r.enviados).toBe(1)
    expect(r.fallidos).toEqual([expect.objectContaining({ nombre: 'Beto Pérez' })])
    expect(inserts().map(f => f.employee_id)).toEqual([ANA])
    expect(m.enviarCorreo).toHaveBeenCalledTimes(1)
  })

  it('reserva con `clave` como identidad: lo pide al insertar, y confirma y libera por clave', async () => {
    await correrAvisosDeVencimiento(HOY, null)
    // La tabla no tiene `id`: pedirlo al insertar o filtrar por él rompería la reserva siempre.
    expect(doble.de('rrhh_avisos_enviados', 'insert').every(a => a.columnas === 'clave')).toBe(true)
    const confirmaciones = doble.de('rrhh_avisos_enviados', 'update')
    expect(confirmaciones).toHaveLength(2)
    for (const c of confirmaciones) {
      expect(c.columnas).toBe('clave')
      expect(c.filtros.some(f => f.startsWith('eq:clave='))).toBe(true)
      expect(c.filtros).toContain(`in:empresa_id=[${EMP_A}|${EMP_B}]`)
    }

    doble.reiniciar()
    carga('employees', [persona(ANA, 'Ana', EMP_A)])
    m.enviarCorreo.mockResolvedValue({ error: 'Resend caído' })
    const r = await correrAvisosDeVencimiento(HOY, null)
    expect(r.fallidos).toHaveLength(1)
    const borrados = doble.de('rrhh_avisos_enviados', 'delete')
    expect(borrados).toHaveLength(1)
    expect(borrados[0]!.filtros.some(f => f.startsWith('eq:clave='))).toBe(true)
  })

  // Solo la violación de clave única (23505) es «ya avisado». Cualquier otro error del insert no
  // significa que el aviso salió: no se manda (no duplicar) pero se ve, en el resultado y en el registro.
  const fallaElInsert = (error: { message: string; code?: string }) =>
    doble.escrituras.set('rrhh_avisos_enviados', { data: null, error })

  it('clave duplicada (23505) = ya avisado: no se manda y va a los omitidos, no a los fallidos', async () => {
    fallaElInsert({ message: 'duplicate key value violates unique constraint "rrhh_avisos_enviados_pkey"', code: '23505' })

    const r = await correrAvisosDeVencimiento(HOY, null)

    expect(m.enviarCorreo).not.toHaveBeenCalled()
    expect(r.enviados).toBe(0)
    expect(r.fallidos).toEqual([])
    expect(r.omitidos.filter(o => o.motivo === 'ya_avisado').map(o => o.employeeId).sort()).toEqual([ANA, BETO])
    expect(consola).not.toHaveBeenCalled()
  })

  it('cualquier otro error al reservar: no se manda, aparece en los fallidos y se registra', async () => {
    fallaElInsert({ message: 'column rrhh_avisos_enviados.id does not exist', code: '42703' })

    const r = await correrAvisosDeVencimiento(HOY, null)

    expect(m.enviarCorreo).not.toHaveBeenCalled()
    expect(r.enviados).toBe(0)
    expect(r.omitidos.filter(o => o.motivo === 'ya_avisado')).toEqual([])
    expect(r.fallidos).toHaveLength(2)
    expect(r.fallidos[0]!.error).toMatch(/no se mandó el correo/)
    // El registro lleva la etapa y nada más: ni el correo de la persona, ni el código ni el
    // mensaje de la base. Un mensaje de Postgres puede traer la fila entera («Failing row
    // contains (...)»), así que tampoco el código, que venía con él. Ver lib/rrhh/registro-avisos.ts.
    const texto = JSON.stringify(consola.mock.calls)
    expect(texto).toContain('[avisos] falló: reserva')
    expect(texto).not.toContain('42703')
    expect(texto).not.toContain('does not exist')
    expect(texto).not.toContain('ana@mpl.hn')
  })

  it('un error sin código tampoco se confunde con «ya avisado»', async () => {
    fallaElInsert({ message: 'fetch failed' })

    const r = await correrAvisosDeVencimiento(HOY, null)

    expect(m.enviarCorreo).not.toHaveBeenCalled()
    expect(r.fallidos).toHaveLength(2)
  })

  it('el recordatorio de firma distingue igual las dos ramas', async () => {
    const evaluacion = (employee_id: string, id: string) => ({
      id, employee_id, periodo: '2026-S1', enviada_el: '2026-08-01T10:00:00Z',
      colaborador: { first_name: 'X', last_name: 'Y', email: `${id}@mpl.hn` },
    })
    carga('rrhh_evaluaciones', [evaluacion(ANA, 'ev-a')])

    fallaElInsert({ message: 'duplicate key', code: '23505' })
    const duplicada = await correrRecordatoriosDeFirma(HOY, null, false)
    expect(duplicada.omitidos).toEqual([expect.objectContaining({ motivo: 'ya_avisado' })])
    expect(duplicada.fallidos).toEqual([])

    fallaElInsert({ message: 'permission denied', code: '42501' })
    const fallo = await correrRecordatoriosDeFirma(HOY, null, false)
    expect(fallo.omitidos.filter(o => o.motivo === 'ya_avisado')).toEqual([])
    expect(fallo.fallidos).toHaveLength(1)
    expect(m.enviarCorreo).not.toHaveBeenCalled()
  })

  it('si no se puede liberar una reserva, lo registra sin datos de nadie', async () => {
    m.enviarCorreo.mockResolvedValue({ error: 'Resend caído' })
    carga('employees', [persona(ANA, 'Ana', EMP_A)])
    doble.escrituras.set('rrhh_avisos_enviados', { data: [], error: null })

    await correrAvisosDeVencimiento(HOY, null)

    // El doble devuelve cero filas tocadas: `borrar` lo cuenta como fallo.
    const texto = JSON.stringify(consola.mock.calls)
    expect(texto).toContain('[avisos] falló: liberar-reserva')
    expect(texto).not.toContain('ana@mpl.hn')
  })
})

describe('el botón de RRHH (ámbito de la persona)', () => {
  it('con una empresa acota todo a ella y no consulta las empresas', async () => {
    carga('employees', [persona(BETO, 'Beto', EMP_B)])

    await correrAvisosDeVencimiento(HOY, ambitoUna(EMP_B))

    expect(m.getEmpresas).not.toHaveBeenCalled()
    expect(filtros('employees', 'select')).toContain(`eq:empresa_id=${EMP_B}`)
    expect(filtros('rrhh_avisos_enviados', 'select')).toContain(`eq:empresa_id=${EMP_B}`)
    expect(inserts()).toEqual([expect.objectContaining({ employee_id: BETO, empresa_id: EMP_B })])
  })

  it('en el consolidado reserva igual, en la empresa de cada persona (no lanza como `insertar`)', async () => {
    const r = await correrAvisosDeVencimiento(HOY, ambitoVarias([EMP_A, EMP_B]))

    expect(r.enviados).toBe(2)
    expect(inserts().map(f => f.empresa_id).sort()).toEqual([EMP_A, EMP_B].sort())
  })
})

describe('el recordatorio de firma', () => {
  const evaluacion = (employee_id: string, id: string) => ({
    id, employee_id, periodo: '2026-S1', enviada_el: '2026-08-01T10:00:00Z',
    colaborador: { first_name: 'X', last_name: 'Y', email: `${id}@mpl.hn` },
  })

  it('en el cron reserva en la empresa de la persona y acota las evaluaciones al padrón del grupo', async () => {
    carga('rrhh_evaluaciones', [evaluacion(ANA, 'ev-a'), evaluacion(BETO, 'ev-b')])

    const r = await correrRecordatoriosDeFirma(HOY, null, false)

    expect(r.enviados).toBe(2)
    expect(inserts().find(f => f.employee_id === ANA)).toMatchObject({ empresa_id: EMP_A })
    expect(inserts().find(f => f.employee_id === BETO)).toMatchObject({ empresa_id: EMP_B })
    expect(filtros('employees', 'select')).toContain(`in:empresa_id=[${EMP_A}|${EMP_B}]`)
    expect(filtros('rrhh_evaluaciones', 'select')).toContain(`in:employee_id=[${ANA}|${BETO}]`)
  })

  it('una evaluación de alguien que no está en el padrón del ámbito no se recuerda', async () => {
    carga('employees', [persona(ANA, 'Ana', EMP_A)])
    carga('rrhh_evaluaciones', [evaluacion(ANA, 'ev-a'), evaluacion(BETO, 'ev-b')])

    // El doble ignora el `in('employee_id')`: la fila de Beto llega, y sin empresa conocida no se reserva.
    const r = await correrRecordatoriosDeFirma(HOY, ambitoUna(EMP_A), false)

    expect(inserts().map(f => f.employee_id)).toEqual([ANA])
    expect(r.fallidos.map(f => f.nombre)).toEqual(['X Y'])
  })
})

describe('el recordatorio de firma y el retiro del flujo anterior', () => {
  const evaluacion = {
    id: 'ev-a', employee_id: ANA, periodo: '2026-S1', enviada_el: '2026-08-01T10:00:00Z',
    colaborador: { first_name: 'X', last_name: 'Y', email: 'ev-a@mpl.hn' },
  }

  it('correrRecordatoriosDeFirma con el flujo anterior en solo lectura no lee la base ni envía correos y devuelve ceros', async () => {
    carga('rrhh_evaluaciones', [evaluacion])

    // Sin tercer argumento rige la constante real (`true`); con `true` explícito es lo mismo.
    expect(await correrRecordatoriosDeFirma(HOY, null)).toEqual({ enviados: 0, fallidos: [], omitidos: [], evaluados: 0 })
    expect(await correrRecordatoriosDeFirma(HOY, ambitoUna(EMP_A), true)).toEqual({ enviados: 0, fallidos: [], omitidos: [], evaluados: 0 })

    expect(m.getEmpresas).not.toHaveBeenCalled()
    expect(m.enviarCorreo).not.toHaveBeenCalled()
    expect(doble.anotaciones).toEqual([])
  })

  it('correrRecordatoriosDeFirma con el flujo anterior activo (constante en false) sigue enviando como antes', async () => {
    carga('rrhh_evaluaciones', [evaluacion])

    const r = await correrRecordatoriosDeFirma(HOY, null, false)

    expect(r.enviados).toBe(1)
    expect(m.enviarCorreo).toHaveBeenCalledTimes(1)
  })
})

/**
 * El tope de 1000 filas de PostgREST en el camino del cron (H17).
 *
 * `rrhh_avisos_enviados` crece con cada aviso reservado y no se poda: una fila por persona, por
 * período y por umbral, todos los días que alguien cruza uno. El doble compartido simula el tope
 * (`MAX_FILAS_DOBLE` en pulse/doble-supabase.ts), así que estos tests fallan sobre el código sin
 * paginar.
 *
 * La consecuencia de leer de menos acá es leve —la reserva choca igual contra la llave primaria y
 * no sale un correo repetido— pero no es ninguna: el aviso se cuenta como «fallido» en el
 * resultado del cron en vez de como «ya avisado», y eso es ruido en el único lugar donde alguien
 * mira si el proceso anda bien.
 */
describe('el tope de 1000 filas en los avisos ya enviados', () => {
  /** La clave real de Ana para el vencimiento que el mock fija: 12 días → umbral 15. */
  const CLAVE_DE_ANA = clave(ANA, 1, umbralPara(12)!)

  const relleno = (cuantas: number) =>
    Array.from({ length: cuantas }, (_, i) => ({ clave: `vencimiento:relleno-${String(i).padStart(5, '0')}:1:15` }))

  it('una clave en la página 2 se ve: Ana queda omitida, no se le reserva de nuevo', async () => {
    // El relleno va PRIMERO y la clave de Ana al final: sin paginar, la lectura se queda con las
    // primeras 1000 y la de Ana nunca llega.
    carga('rrhh_avisos_enviados', [...relleno(1000), { clave: CLAVE_DE_ANA }])

    const r = await correrAvisosDeVencimiento(HOY, null)

    expect(r.omitidos.find(o => o.employeeId === ANA)?.motivo).toBe('ya_avisado')
    expect(inserts().map(f => f.employee_id)).toEqual([BETO])
  })

  it('pide las dos páginas, ordenadas por `clave` y no por `id`', async () => {
    // `rrhh_avisos_enviados` NO tiene columna `id`: su llave primaria es la clave misma. Un
    // `order=id` lo rechaza PostgREST, y el cron se caería entero por el arreglo de esta tarea.
    carga('rrhh_avisos_enviados', [...relleno(1000), { clave: CLAVE_DE_ANA }])

    await correrAvisosDeVencimiento(HOY, null)

    const paginas = doble.de('rrhh_avisos_enviados', 'select')
    expect(paginas.map(p => p.filtros.find(f => f.startsWith('range:')))).toEqual([
      'range:0-999', 'range:1000-1999',
    ])
    for (const p of paginas) expect(p.filtros).toContain('order:clave')
  })

  it('el padrón del recordatorio de firma también va paginado y ordenado', async () => {
    await correrRecordatoriosDeFirma(HOY, null, false)

    const paginas = doble.de('employees', 'select')
    expect(paginas.length).toBeGreaterThan(0)
    for (const p of paginas) {
      expect(p.filtros).toContain('order:id')
      expect(p.filtros.some(f => f.startsWith('range:'))).toBe(true)
    }
  })
})
