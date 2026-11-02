import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { alcanceEquipo, alcancePropio, alcanceTodos, type Alcance } from './alcance'
import type { Perms } from './permissions'
import { doble } from './tramites/doble-supabase'
import { MAX_FILAS_DOBLE } from './pulse/doble-supabase'
import { ANA, BETO, EMP, EMP_AISA, T1, T2, fila } from './tramites/fixtures'

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./tramites/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
const getDirectorio = vi.fn()
vi.mock('./directorio-server', () => ({ getDirectorio: (...a: unknown[]) => getDirectorio(...a) }))

const { buscarEnRrhh } = await import('./buscador-server')
const { leerPadronVisible } = await import('./padron-visible-server')

const AMBITO = ambitoUna(EMP)
const ctx = (alcance: Alcance, role: Perms['role'] = 'admin_rrhh') => ({
  email: 'x@mpl.hn', perms: { role } as Perms, alcance, ambito: AMBITO,
})
const emp = (id: string, nombre: string, apellido: string, empresa = EMP) =>
  ({ id, first_name: nombre, last_name: apellido, empresa_id: empresa, status: 'active' })
const sol = (id: string, employee_id: string, tipo = 'vacaciones', created_at = '2026-10-01T15:00:00Z') =>
  ({ id, employee_id, tipo, estado: 'pendiente', desde: '2026-11-02', hasta: '2026-11-06', created_at })
const inc = (id: string, employee_id: string, created_at = '2026-10-01T15:00:00Z') =>
  ({ id, employee_id, estado: 'registrada', desde: '2026-11-02', hasta: '2026-11-06', created_at })
const tram = (extra: Parameters<typeof fila>[0]) => {
  const f = fila(extra)
  return { id: f.id, empresa_id: f.empresa_id, employee_id: f.employee_id, tipo: f.tipo, estado: f.estado, numero: f.numero, created_at: f.created_at }
}
const carga = (tabla: string, data: unknown[]) => doble.lecturas.set(tabla, { data, error: null })

let consola: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  doble.reiniciar()
  getDirectorio.mockReset()
  consola = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => consola.mockRestore())

describe('buscarEnRrhh', () => {
  it('nunca pide columnas sensibles', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    carga('rrhh_solicitudes', [sol('s1', ANA)])
    carga('rrhh_incapacidades', [inc('i1', ANA)])
    carga('rrhh_tramites', [tram({})])
    await buscarEnRrhh(ctx(alcanceTodos()), ANA, 'ana')
    expect(doble.anotaciones.length).toBeGreaterThanOrEqual(4)
    for (const a of doble.anotaciones) {
      expect(a.columnas).not.toMatch(/salar|sueldo|compens|diagnost|medico|notas|motivo|resolucion|asunto|descripcion|datos|texto|cuerpo/)
    }
  })

  it('pide exactamente las columnas acordadas', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    await buscarEnRrhh(ctx(alcanceTodos()), ANA, 'ana')
    const col = (t: string) => doble.de(t, 'select')[0]!.columnas
    expect(col('employees')).toBe('id,first_name,last_name,empresa_id,status')
    expect(col('rrhh_solicitudes')).toBe('id,employee_id,tipo,estado,desde,hasta,created_at')
    expect(col('rrhh_incapacidades')).toBe('id,employee_id,estado,desde,hasta,created_at')
    expect(col('rrhh_tramites')).toBe('id,empresa_id,employee_id,tipo,estado,numero,created_at')
  })

  it('created_at es lo único nuevo en solicitudes e incapacidades', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    await buscarEnRrhh(ctx(alcanceTodos()), ANA, 'ana')
    const nuevas = (t: string, antes: string) => {
      const previas = antes.split(',')
      return doble.de(t, 'select')[0]!.columnas.split(',').filter(c => !previas.includes(c))
    }
    expect(nuevas('rrhh_solicitudes', 'id,employee_id,tipo,estado,desde,hasta')).toEqual(['created_at'])
    expect(nuevas('rrhh_incapacidades', 'id,employee_id,estado,desde,hasta')).toEqual(['created_at'])
  })

  it('no cruza empresas aunque la base devuelva una fila ajena', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez'), emp(BETO, 'Beto', 'Pérez', EMP_AISA)])
    carga('rrhh_solicitudes', [sol('s1', ANA), sol('s2', BETO)])
    carga('rrhh_tramites', [tram({ id: T1 }), tram({ id: T2, employee_id: BETO, empresa_id: EMP_AISA })])
    const r = await buscarEnRrhh(ctx(alcanceTodos()), null, 'pérez')
    expect(r.personas.map(p => p.clave)).toEqual([ANA])
    expect(r.solicitudes.map(s => s.titulo).join('|')).not.toContain('Beto')
    expect(r.solicitudes.some(s => s.clave.includes(T2))).toBe(false)
  })

  it('el buscador no encuentra solicitudes ni incapacidades de otra empresa', async () => {
    // Beto es de AISA: no está en el padrón del ámbito, y sus filas no salen aunque la base las devuelva.
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    carga('rrhh_solicitudes', [sol('s2', BETO)])
    carga('rrhh_incapacidades', [inc('i2', BETO)])
    const r = await buscarEnRrhh(ctx(alcanceTodos()), null, 'beto')
    expect(r.personas).toEqual([])
    expect(r.solicitudes).toEqual([])
  })

  it('una jefatura no ve personas ni solicitudes fuera de su equipo', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez'), emp(BETO, 'Beto', 'Pérez')])
    carga('rrhh_solicitudes', [sol('s1', ANA), sol('s2', BETO)])
    carga('rrhh_incapacidades', [inc('i1', ANA), inc('i2', BETO)])
    const r = await buscarEnRrhh(ctx(alcanceEquipo([ANA]), 'jefatura'), null, 'pérez')
    expect(r.personas.map(p => p.clave)).toEqual([ANA])
    expect(r.solicitudes).toHaveLength(2)
    expect(r.solicitudes.every(s => s.titulo.startsWith('Ana'))).toBe(true)
  })

  it('quien no resuelve trámites no ve los ajenos', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez'), emp(BETO, 'Beto', 'Pérez')])
    carga('rrhh_tramites', [tram({ id: T1 }), tram({ id: T2, employee_id: BETO })])
    const r = await buscarEnRrhh(ctx(alcanceTodos(), 'colaborador'), ANA, 'solicitud')
    expect(r.solicitudes).toHaveLength(1)
    expect(r.solicitudes[0]!.titulo).toBe('Ana Pérez · Solicitud a RRHH')
    expect(r.solicitudes[0]!.href).toBe('/portales/rrhh/mis-tramites')
  })

  it('RRHH ve los trámites ajenos, busca por número y va a la bandeja', async () => {
    carga('employees', [emp(BETO, 'Beto', 'Pérez')])
    carga('rrhh_tramites', [tram({ id: T2, employee_id: BETO, numero: '2026-0007' })])
    const r = await buscarEnRrhh(ctx(alcanceTodos()), ANA, '2026-0007')
    expect(r.solicitudes).toHaveLength(1)
    expect(r.solicitudes[0]!.href).toBe('/portales/rrhh/tramites')
    expect(r.solicitudes[0]!.detalle).toBe('Pendiente · 2026-0007 · pedido el 2026-10-10')
  })

  it('la incapacidad sale sin tipo', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    carga('rrhh_incapacidades', [inc('i1', ANA)])
    const r = await buscarEnRrhh(ctx(alcanceTodos()), null, 'incapacidad')
    expect(r.solicitudes).toHaveLength(1)
    expect(r.solicitudes[0]!.titulo).toBe('Ana Pérez · Incapacidad')
    expect(r.solicitudes[0]!.detalle).toBe('registrada · 2026-11-02 al 2026-11-06')
    expect(r.solicitudes[0]!.href).toBe('/portales/rrhh/incapacidades')
  })

  it('el alcance propio busca personas en el Directorio', async () => {
    getDirectorio.mockResolvedValue([
      { id: ANA, nombre: 'Ana Pérez', puesto: 'x', departamento: '', sede: '', email: 'a@mpl.hn', telefono: '', extension: '', soyYo: true },
      { id: BETO, nombre: 'Beto Pérez', puesto: 'y', departamento: '', sede: '', email: 'b@mpl.hn', telefono: '', extension: '', soyYo: false },
    ])
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    const r = await buscarEnRrhh(ctx(alcancePropio(ANA), 'colaborador'), ANA, 'pérez')
    expect(getDirectorio).toHaveBeenCalledWith(AMBITO, 'x@mpl.hn')
    expect(r.personas.map(p => p.href)).toEqual(['/portales/rrhh/directorio', '/portales/rrhh/directorio'])
    expect(r.personas.every(p => p.detalle === '')).toBe(true)
  })

  it('con otro alcance las personas llevan a su expediente', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    const r = await buscarEnRrhh(ctx(alcanceTodos()), null, 'ana')
    expect(r.personas[0]!.href).toBe(`/portales/rrhh/colaboradores/${ANA}`)
    expect(getDirectorio).not.toHaveBeenCalled()
  })

  it('topa cada grupo en 8', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    carga('rrhh_solicitudes', Array.from({ length: 12 }, (_, i) => sol(`s${i}`, ANA)))
    const r = await buscarEnRrhh(ctx(alcanceTodos()), null, 'vacaciones')
    expect(r.solicitudes).toHaveLength(8)
  })

  it('un grupo que falla no tumba a los demás', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    doble.lecturas.set('rrhh_tramites', { data: null, error: { message: 'caído' } })
    carga('rrhh_solicitudes', [sol('s1', ANA)])
    const r = await buscarEnRrhh(ctx(alcanceTodos()), null, 'ana')
    expect(r.personas).toHaveLength(1)
    expect(r.solicitudes).toHaveLength(1)
    expect(consola).toHaveBeenCalled()
  })
})

describe('los filtros viajan en la CONSULTA, no solo en memoria', () => {
  const filtros = (t: string) => doble.de(t, 'select').flatMap(a => a.filtros)

  it('solicitudes e incapacidades se acotan por employee_id con alcance equipo', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    await buscarEnRrhh(ctx(alcanceEquipo([ANA]), 'jefatura'), null, 'ana')
    for (const t of ['rrhh_solicitudes', 'rrhh_incapacidades']) {
      expect(filtros(t)).toContain(`in:employee_id=[${ANA}]`)
    }
  })

  it('solicitudes e incapacidades se acotan por employee_id con alcance propio', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    getDirectorio.mockResolvedValue([])
    await buscarEnRrhh(ctx(alcancePropio(ANA), 'colaborador'), ANA, 'ana')
    for (const t of ['rrhh_solicitudes', 'rrhh_incapacidades']) {
      expect(filtros(t)).toContain(`eq:employee_id=${ANA}`)
    }
  })

  it('solicitudes e incapacidades llevan el filtro de empresa EN la consulta, con cualquier alcance', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    await buscarEnRrhh(ctx(alcanceTodos()), null, 'ana')
    for (const t of ['rrhh_solicitudes', 'rrhh_incapacidades']) {
      expect(filtros(t)).toContain(`eq:empresa_id=${EMP}`)
    }
  })

  it('en el consolidado se acotan a la lista de empresas, no a «todas»', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    const consolidado = { ...ctx(alcanceTodos()), ambito: ambitoVarias([EMP, EMP_AISA]) }
    await buscarEnRrhh(consolidado, null, 'ana')
    for (const t of ['rrhh_solicitudes', 'rrhh_incapacidades']) {
      expect(filtros(t)).toContain(`in:empresa_id=[${EMP}|${EMP_AISA}]`)
    }
  })

  it('employees y rrhh_tramites llevan el filtro de empresa', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    await buscarEnRrhh(ctx(alcanceTodos()), null, 'ana')
    expect(filtros('employees')).toContain(`eq:empresa_id=${EMP}`)
    expect(filtros('rrhh_tramites')).toContain(`eq:empresa_id=${EMP}`)
  })

  it('quien no resuelve trámites los pide solo con su employee_id', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    await buscarEnRrhh(ctx(alcanceTodos(), 'colaborador'), ANA, 'ana')
    expect(filtros('rrhh_tramites')).toContain(`eq:employee_id=${ANA}`)
  })

  it('quien no resuelve trámites y no está en el padrón no lee trámites', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    await buscarEnRrhh(ctx(alcanceTodos(), 'colaborador'), null, 'ana')
    expect(doble.de('rrhh_tramites', 'select')).toHaveLength(0)
  })

  it('buscar un TIPO pide por lotes de todo el padrón, con el tipo en la consulta y sin perder a nadie', async () => {
    const todos = Array.from({ length: 450 }, (_, i) => emp(`id-${i}`, 'N', `A${i}`))
    carga('employees', todos)
    await buscarEnRrhh(ctx(alcanceTodos()), null, 'vacaciones')
    const lecturas = doble.de('rrhh_solicitudes', 'select')
    expect(lecturas).toHaveLength(3)
    expect(lecturas.every(a => a.filtros.includes('in:tipo=[vacaciones]'))).toBe(true)
    const ids = lecturas.flatMap(a => a.filtros.find(f => f.startsWith('in:employee_id='))!
      .replace('in:employee_id=[', '').replace(']', '').split('|'))
    expect(new Set(ids).size).toBe(450)
  })

  it('buscar un NOMBRE lee las satélites solo con los ids que coinciden', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez'), emp(BETO, 'Beto', 'Pérez')])
    await buscarEnRrhh(ctx(alcanceTodos()), null, 'ana')
    for (const t of ['rrhh_solicitudes', 'rrhh_incapacidades', 'rrhh_tramites']) {
      const f = filtros(t)
      expect(f).toContain(`in:employee_id=[${ANA}]`)
      expect(f.some(x => x.startsWith('in:tipo='))).toBe(false)
    }
  })

  it('nombre y tipo juntos ("ana vacaciones") piden los ids de Ana y el tipo', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez'), emp(BETO, 'Beto', 'Pérez')])
    carga('rrhh_solicitudes', [sol('s1', ANA), sol('s2', ANA, 'home_office')])
    const r = await buscarEnRrhh(ctx(alcanceTodos()), null, 'ana vacaciones')
    expect(doble.de('rrhh_solicitudes', 'select')).toHaveLength(1)
    expect(filtros('rrhh_solicitudes')).toEqual(expect.arrayContaining([`in:employee_id=[${ANA}]`, 'in:tipo=[vacaciones]']))
    expect(r.solicitudes.map(s => s.clave)).toEqual(['solicitud-s1'])
  })

  it('un número de trámite se pide con eq en la consulta', async () => {
    carga('employees', [emp(BETO, 'Beto', 'Pérez')])
    await buscarEnRrhh(ctx(alcanceTodos()), null, '2026-0007')
    expect(filtros('rrhh_tramites')).toContain('eq:numero=2026-0007')
    expect(doble.de('rrhh_solicitudes', 'select')).toHaveLength(0)
    expect(doble.de('rrhh_incapacidades', 'select')).toHaveLength(0)
  })

  it('cada lectura trae como mucho lo que cabe en el grupo', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    carga('rrhh_solicitudes', Array.from({ length: 1200 }, (_, i) => sol(`s${i}`, ANA)))
    const r = await buscarEnRrhh(ctx(alcanceTodos()), null, 'vacaciones')
    expect(doble.de('rrhh_solicitudes', 'select')).toHaveLength(1)
    expect(filtros('rrhh_solicitudes')).toContain('range:0-7')
    expect(r.solicitudes).toHaveLength(8)
  })

  it('si falla el segundo lote el grupo queda vacío: nada de datos a medias', async () => {
    carga('employees', Array.from({ length: 450 }, (_, i) => emp(i === 0 ? ANA : `id-${i}`, 'N', `A${i}`)))
    doble.colas.set('rrhh_solicitudes', [
      { data: [sol('s1', ANA)], error: null },
      { data: null, error: { message: 'caído' } },
    ])
    const r = await buscarEnRrhh(ctx(alcanceTodos()), null, 'vacaciones')
    expect(r.solicitudes).toEqual([])
    expect(consola).toHaveBeenCalled()
  })
})

describe('rendimiento: cada pulsación lee poco', () => {
  const filtros = (t: string) => doble.de(t, 'select').flatMap(a => a.filtros)
  const padronGrande = () => Array.from({ length: 1000 }, (_, i) =>
    i < 3 ? emp(`zoila-${i}`, 'Zoila', `Rivera${i}`) : emp(`id-${i}`, 'Nombre', `Apellido${i}`))

  it('con 1000 empleados, un nombre que coincide con 3 hace ≤ 6 consultas', async () => {
    carga('employees', padronGrande())
    const r = await buscarEnRrhh(ctx(alcanceTodos()), null, 'zoila')
    expect(r.personas).toHaveLength(3)
    expect(doble.anotaciones.length).toBeLessThanOrEqual(6)
    for (const t of ['rrhh_solicitudes', 'rrhh_incapacidades', 'rrhh_tramites']) {
      expect(doble.de(t, 'select')).toHaveLength(1)
      expect(filtros(t).find(f => f.startsWith('in:employee_id='))).toBe('in:employee_id=[zoila-0|zoila-1|zoila-2]')
    }
  })

  it('si ni un nombre ni un tipo coinciden no lee ninguna satélite', async () => {
    carga('employees', padronGrande())
    await buscarEnRrhh(ctx(alcanceTodos()), ANA, 'xqzw')
    for (const t of ['rrhh_solicitudes', 'rrhh_incapacidades', 'rrhh_tramites']) {
      expect(doble.de(t, 'select')).toHaveLength(0)
    }
  })
})

describe('orden y mezcla de "Solicitudes y trámites"', () => {
  it('12 solicitudes viejas y 1 trámite nuevo: el trámite aparece, primero', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    carga('rrhh_solicitudes', Array.from({ length: 12 }, (_, i) => sol(`s${i}`, ANA, 'vacaciones', '2025-01-01T10:00:00Z')))
    carga('rrhh_tramites', [tram({ id: T1, created_at: '2026-10-10T15:00:00Z' })])
    const r = await buscarEnRrhh(ctx(alcanceTodos()), null, 'ana')
    expect(r.solicitudes).toHaveLength(8)
    expect(r.solicitudes[0]!.clave).toBe(`tramite-${T1}`)
  })

  it('un trámite viejo no queda tapado por solicitudes nuevas', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    carga('rrhh_solicitudes', Array.from({ length: 12 }, (_, i) => sol(`s${i}`, ANA, 'vacaciones', '2026-10-15T10:00:00Z')))
    carga('rrhh_tramites', [tram({ id: T1, created_at: '2020-01-01T15:00:00Z' })])
    const r = await buscarEnRrhh(ctx(alcanceTodos()), null, 'ana')
    expect(r.solicitudes).toHaveLength(8)
    expect(r.solicitudes.at(-1)!.clave).toBe(`tramite-${T1}`)
  })

  it('el orden global es por fecha descendente entre las tres clases', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    carga('rrhh_solicitudes', [sol('s1', ANA, 'vacaciones', '2026-03-01T00:00:00Z')])
    carga('rrhh_incapacidades', [inc('i1', ANA, '2026-05-01T00:00:00Z')])
    carga('rrhh_tramites', [tram({ id: T1, created_at: '2026-04-01T00:00:00Z' })])
    const r = await buscarEnRrhh(ctx(alcanceTodos()), null, 'ana')
    expect(r.solicitudes.map(s => s.clave)).toEqual(['incapacidad-i1', `tramite-${T1}`, 'solicitud-s1'])
    expect(Object.keys(r.solicitudes[0]!).sort()).toEqual(['clave', 'detalle', 'grupo', 'href', 'titulo'])
  })
})

describe('casos de borde de seguridad', () => {
  it('si falla el padrón quedan vacíos los cuatro grupos y las pantallas siguen', async () => {
    doble.lecturas.set('employees', { data: null, error: { message: 'caído' } })
    carga('rrhh_solicitudes', [sol('s1', ANA)])
    carga('rrhh_incapacidades', [inc('i1', ANA)])
    carga('rrhh_tramites', [tram({})])
    const r = await buscarEnRrhh(ctx(alcanceTodos()), ANA, 'vacaciones')
    expect(r.personas).toEqual([])
    expect(r.solicitudes).toEqual([])
    expect(r.pantallas.length).toBeGreaterThan(0)
    expect(consola).toHaveBeenCalled()
  })

  it('una fila con employee_id null no aparece', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez')])
    carga('rrhh_solicitudes', [{ ...sol('s1', ANA), employee_id: null }])
    carga('rrhh_incapacidades', [{ ...inc('i1', ANA), employee_id: null }])
    const r = await buscarEnRrhh(ctx(alcanceTodos()), null, 'incapacidad vacaciones ana')
    expect(r.solicitudes).toEqual([])
  })

  it('una jefatura con trámites cargados solo ve los de su equipo (los propios)', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez'), emp(BETO, 'Beto', 'Pérez')])
    carga('rrhh_tramites', [tram({ id: T1 }), tram({ id: T2, employee_id: BETO })])
    const r = await buscarEnRrhh(ctx(alcanceEquipo([ANA]), 'jefatura'), ANA, 'solicitud')
    expect(r.solicitudes.map(s => s.titulo)).toEqual(['Ana Pérez · Solicitud a RRHH'])
  })
})

describe('leerPadronVisible', () => {
  it('se lee por páginas: nadie se pierde pasado el max_rows', async () => {
    const todos = Array.from({ length: 1500 }, (_, i) => emp(`id-${String(i).padStart(4, '0')}`, 'N', `A${i}`))
    carga('employees', todos)
    const mapa = await leerPadronVisible(AMBITO, alcanceTodos())
    expect(mapa.size).toBe(1500)
    expect(MAX_FILAS_DOBLE).toBe(1000)
    const paginas = doble.de('employees', 'select').filter(a => a.filtros.some(f => f.startsWith('range:')))
    expect(paginas.length).toBeGreaterThanOrEqual(2)
    expect(paginas.every(a => a.filtros.includes('order:id'))).toBe(true)
  })

  it('filtra en memoria por empresa y alcance', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez'), emp(BETO, 'Beto', 'Pérez'), emp('3', 'Cris', 'Paz', EMP_AISA)])
    const mapa = await leerPadronVisible(AMBITO, alcanceEquipo([ANA, '3']))
    expect([...mapa.keys()]).toEqual([ANA])
    expect(mapa.get(ANA)).toEqual({ nombre: 'Ana Pérez', empresaId: EMP, activo: true })
  })

  it('guarda si la persona está activa', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez'), { ...emp(BETO, 'Beto', 'Pérez'), status: 'inactive' }])
    const mapa = await leerPadronVisible(AMBITO, alcanceTodos())
    expect(mapa.get(ANA)!.activo).toBe(true)
    expect(mapa.get(BETO)!.activo).toBe(false)
  })
})

describe('inactivos', () => {
  it('el grupo Personas no muestra inactivos, pero sus solicitudes e incapacidades siguen saliendo', async () => {
    carga('employees', [emp(ANA, 'Ana', 'Pérez'), { ...emp(BETO, 'Beto', 'Pérez'), status: 'inactive' }])
    carga('rrhh_solicitudes', [sol('s2', BETO)])
    carga('rrhh_incapacidades', [inc('i2', BETO)])
    const r = await buscarEnRrhh(ctx(alcanceTodos()), null, 'beto')
    expect(r.personas).toEqual([])
    expect(r.solicitudes.map(s => s.clave).sort()).toEqual(['incapacidad-i2', 'solicitud-s2'])
  })
})
