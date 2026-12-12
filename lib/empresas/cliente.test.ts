import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ambitoUna, ambitoVarias } from './ambito'
import type { TablaConEmpresa } from './tablas'
import { COLUMNAS_DE_DERIVACION, type ClienteConAmbito } from './cliente'

// El cliente hace IO, así que el módulo de Supabase se reemplaza por un doble que registra lo que
// se le pidió. No se prueba que PostgREST funcione —eso es de Supabase—: se prueba que el cliente
// NUNCA deje pasar una consulta sin filtro, que inyecte la empresa al insertar, y que una
// escritura que no tocó filas no se reporte como éxito.

// `assets` y `tickets` todavía no están en TABLAS_CON_EMPRESA —las agrega la Task 3—, así que se
// castean acá. Este test verifica el COMPORTAMIENTO genérico del cliente (que filtra, que inyecta
// la empresa, que cero filas no es éxito), no que estas dos tablas en particular ya sean de
// tenant: esa lista y su guardián son responsabilidad de lib/empresas/tablas.test.ts.
const ASSETS = 'assets' as TablaConEmpresa
const TICKETS = 'tickets' as TablaConEmpresa

/**
 * Doble del builder de PostgREST. Registra la cadena de llamadas y devuelve lo que se le diga.
 *
 * `order`, `limit` y `maybeSingle` (Task 2 del Incremento 2) se agregan acá con el mismo patrón
 * que los seis métodos originales de la Task 1: registrar en `llamadas` y devolver `this` para
 * seguir encadenando. `maybeSingle` es la excepción: no devuelve `this`, devuelve una FILA (el
 * primer elemento de `respuesta.data`, o `null`), igual que hace PostgREST de verdad — por eso el
 * cliente real distingue `RespuestaFila` de `RespuestaLista` (ver cliente.ts).
 */
class BuilderFalso {
  llamadas: string[] = []
  constructor(
    private respuesta: { data: unknown[] | null; error: { message: string } | null; count?: number | null },
  ) {}
  select(columnas: string, opciones?: { count?: 'exact'; head?: boolean }) {
    this.llamadas.push(opciones ? `select(${columnas},${JSON.stringify(opciones)})` : `select(${columnas})`)
    return this
  }
  insert(fila: unknown) { this.llamadas.push(`insert(${JSON.stringify(fila)})`); return this }
  upsert(filas: unknown, opciones?: unknown) {
    this.llamadas.push(`upsert(${JSON.stringify(filas)},${JSON.stringify(opciones)})`)
    return this
  }
  update(cambios: unknown) { this.llamadas.push(`update(${JSON.stringify(cambios)})`); return this }
  delete() { this.llamadas.push('delete()'); return this }
  eq(c: string, v: string | number) { this.llamadas.push(`eq(${c},${v})`); return this }
  gte(c: string, v: string) { this.llamadas.push(`gte(${c},${v})`); return this }
  neq(c: string, v: string) { this.llamadas.push(`neq(${c},${v})`); return this }
  is(c: string, v: null) { this.llamadas.push(`is(${c},${v})`); return this }
  not(c: string, op: string, v: unknown) { this.llamadas.push(`not(${c},${op},${v})`); return this }
  in(c: string, v: string[]) { this.llamadas.push(`in(${c},[${v.join('|')}])`); return this }
  order(columna: string, opciones?: { ascending?: boolean }) {
    this.llamadas.push(opciones ? `order(${columna},${JSON.stringify(opciones)})` : `order(${columna})`)
    return this
  }
  limit(n: number) { this.llamadas.push(`limit(${n})`); return this }
  maybeSingle() {
    this.llamadas.push('maybeSingle()')
    const lista = (this.respuesta.data ?? []) as unknown[]
    return Promise.resolve({ data: lista[0] ?? null, error: this.respuesta.error })
  }
  then(resolver: (r: unknown) => unknown) { return Promise.resolve(this.respuesta).then(resolver) }
}

let builder: BuilderFalso
let tablaPedida: string

vi.mock('@/lib/supabase/server', () => ({
  getSupabase: () => ({
    from: (t: string) => { tablaPedida = t; return builder },
  }),
}))

const { clienteConAmbito } = await import('./cliente')

beforeEach(() => {
  builder = new BuilderFalso({ data: [{ id: 'x' }], error: null })
  tablaPedida = ''
})

describe('db.tabla — lectura', () => {
  it('filtra por empresa_id con eq cuando el ambito es una empresa', () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    db.tabla(ASSETS)
    expect(tablaPedida).toBe('assets')
    expect(builder.llamadas).toEqual(['select(*)', 'eq(empresa_id,e-1)'])
  })

  it('filtra con in cuando el ambito es consolidado', () => {
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    db.tabla(ASSETS)
    expect(builder.llamadas).toEqual(['select(*)', 'in(empresa_id,[e-1|e-2])'])
  })

  it('respeta las columnas pedidas, incluidos los joins embebidos', () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    db.tabla(ASSETS, '*, employee:employees(first_name)')
    expect(builder.llamadas).toEqual([
      'select(*, employee:employees(first_name))',
      'eq(empresa_id,e-1)',
    ])
  })

  it('el filtro va SIEMPRE: no hay camino que devuelva el builder sin filtrar', () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    db.tabla(TICKETS)
    expect(builder.llamadas.some(l => l.startsWith('eq(empresa_id') || l.startsWith('in(empresa_id'))).toBe(true)
  })
})

// La superficie que agregó la Task 2 migrando `employees`: `order`, `limit`, `maybeSingle` y la
// opción `{ count, head }`. Ninguna de las cuatro tenía un test — la garantía descansaba en que
// `tsc` compilara. Y la Task 3 va a reutilizar exactamente esta superficie para seis tablas más,
// así que un agujero acá se multiplica por seis antes de que nadie lo note.
describe('db.tabla — encadenar order/limit/maybeSingle no pierde el filtro', () => {
  it('order() se encadena DESPUÉS del filtro, que sigue presente', () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    db.tabla(ASSETS).order('created_at', { ascending: false })
    expect(builder.llamadas).toEqual([
      'select(*)',
      'eq(empresa_id,e-1)',
      'order(created_at,{"ascending":false})',
    ])
  })

  it('neq() se encadena DESPUÉS del filtro, que sigue presente (Task 4: assets retirados)', () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    db.tabla(ASSETS).eq('assigned_to_id', 'emp-1').neq('status', 'retired')
    expect(builder.llamadas).toEqual([
      'select(*)',
      'eq(empresa_id,e-1)',
      'eq(assigned_to_id,emp-1)',
      'neq(status,retired)',
    ])
  })

  it('limit() no pierde el filtro, también en consolidado (in, no eq)', () => {
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    db.tabla(ASSETS).limit(10)
    expect(builder.llamadas).toEqual(['select(*)', 'in(empresa_id,[e-1|e-2])', 'limit(10)'])
  })

  it('maybeSingle() se encadena después del filtro y devuelve UNA FILA, no un array', async () => {
    builder = new BuilderFalso({ data: [{ id: 'a-1', brand: 'Dell' }], error: null })
    const db = clienteConAmbito(ambitoUna('e-1'))
    const resultado = await db.tabla(ASSETS).eq('estado', 'activo').maybeSingle()
    expect(builder.llamadas).toEqual([
      'select(*)',
      'eq(empresa_id,e-1)',
      'eq(estado,activo)',
      'maybeSingle()',
    ])
    expect(resultado.data).toEqual({ id: 'a-1', brand: 'Dell' })
    expect(Array.isArray(resultado.data)).toBe(false)
  })

  it('maybeSingle() sin filas (id de otra empresa) devuelve null, no la primera fila de otra', async () => {
    builder = new BuilderFalso({ data: [], error: null })
    const db = clienteConAmbito(ambitoUna('e-1'))
    const resultado = await db.tabla(ASSETS).eq('id', 'a-ajeno').maybeSingle()
    expect(resultado.data).toBeNull()
    expect(builder.llamadas.some(l => l.startsWith('eq(empresa_id')))
      .toBe(true)
  })

  it('la opción { count, head } también queda filtrada: un conteo ajeno es una fuga igual', async () => {
    builder = new BuilderFalso({ data: null, error: null, count: 3 })
    const db = clienteConAmbito(ambitoUna('e-1'))
    const resultado = await db.tabla(ASSETS, 'id', { count: 'exact', head: true })
    expect(builder.llamadas).toEqual(['select(id,{"count":"exact","head":true})', 'eq(empresa_id,e-1)'])
    expect(resultado.count).toBe(3)
  })

  it('{ count, head } en consolidado usa in(), no queda sin acotar a esas empresas', async () => {
    builder = new BuilderFalso({ data: null, error: null, count: 7 })
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    await db.tabla(ASSETS, 'id', { count: 'exact', head: true })
    expect(builder.llamadas).toEqual([
      'select(id,{"count":"exact","head":true})',
      'in(empresa_id,[e-1|e-2])',
    ])
  })

  it('esperar db.tabla(...) directamente (PromiseLike, sin encadenar nada más) también está filtrado', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    const resultado = await db.tabla(ASSETS)
    expect(builder.llamadas).toEqual(['select(*)', 'eq(empresa_id,e-1)'])
    expect(resultado.data).toEqual([{ id: 'x' }])
  })

  // El mismo chequeo genérico de "el filtro va SIEMPRE" de arriba, pero cubriendo cada método
  // nuevo y varios órdenes de encadenamiento entre ellos — que es justo lo que PromiseLike podría
  // abrir como atajo si algún camino devolviera el builder crudo antes de aplicar el ámbito.
  const encadenamientos: Array<[string, (db: ClienteConAmbito) => PromiseLike<unknown>]> = [
    ['order()', db => db.tabla(TICKETS).order('created_at')],
    ['limit()', db => db.tabla(TICKETS).limit(5)],
    ['order().limit()', db => db.tabla(TICKETS).order('created_at').limit(5)],
    ['limit().order()', db => db.tabla(TICKETS).limit(5).order('created_at')],
    ['maybeSingle()', db => db.tabla(TICKETS).maybeSingle()],
    ['order().maybeSingle()', db => db.tabla(TICKETS).order('created_at').maybeSingle()],
    ['eq().order().limit()', db => db.tabla(TICKETS).eq('estado', 'activo').order('created_at').limit(5)],
    ['{count,head}', db => db.tabla(TICKETS, 'id', { count: 'exact', head: true })],
  ]

  it.each(encadenamientos)(
    'el filtro de empresa sigue presente encadenando %s',
    async (_nombre, encadenar) => {
      const db = clienteConAmbito(ambitoUna('e-1'))
      await encadenar(db)
      expect(builder.llamadas.some(l => l.startsWith('eq(empresa_id') || l.startsWith('in(empresa_id'))).toBe(
        true,
      )
    },
  )
})

describe('db.tabla — gte y eq numérico se encadenan después del filtro', () => {
  it('el barrido de solicitudes recientes: eq con número y gte por fecha', () => {
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    db.tabla(ASSETS, 'id').eq('flujo', 2).gte('updated_at', '2026-10-07T15:00:00.000Z')
    expect(builder.llamadas).toEqual([
      'select(id)',
      'in(empresa_id,[e-1|e-2])',
      'eq(flujo,2)',
      'gte(updated_at,2026-10-07T15:00:00.000Z)',
    ])
  })
})

// `rrhh_avisos_enviados` no tiene `id`: su llave primaria es `clave`. Pedir `id` al insertar o filtrar
// por él hacía fallar la reserva del aviso siempre (PostgREST: la columna no existe).
describe('tablas cuya identidad no es `id` (rrhh_avisos_enviados)', () => {
  const AVISOS = 'rrhh_avisos_enviados' as TablaConEmpresa

  it('insertarEnEmpresa pide `clave` de vuelta, no `id`', async () => {
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    await db.insertarEnEmpresa(AVISOS, 'e-2', { clave: 'k' })
    expect(builder.llamadas).toEqual(['insert({"clave":"k","empresa_id":"e-2"})', 'select(clave)'])
  })

  it('escribir y borrar acotan por `clave` y por ámbito, y cuentan filas por `clave`', async () => {
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    expect(await db.escribir(AVISOS, 'k', { enviado_el: 'x' }, 'El aviso')).toBeNull()
    expect(builder.llamadas).toEqual([
      'update({"enviado_el":"x"})', 'eq(clave,k)', 'in(empresa_id,[e-1|e-2])', 'select(clave)',
    ])
    builder = new BuilderFalso({ data: [{ clave: 'k' }], error: null })
    expect(await db.borrar(AVISOS, 'k', 'El aviso')).toBeNull()
    expect(builder.llamadas).toEqual(['delete()', 'eq(clave,k)', 'in(empresa_id,[e-1|e-2])', 'select(clave)'])
  })

  it('cero filas por `clave` sigue siendo error, no éxito silencioso', async () => {
    builder = new BuilderFalso({ data: [], error: null })
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.borrar(AVISOS, 'k-ajena', 'El aviso')).not.toBeNull()
  })

  it('insertarEnEmpresa devuelve el código SQLSTATE de la base, para distinguir «ya estaba» de otro fallo', async () => {
    const respuesta = { data: null, error: { message: 'duplicate key', code: '23505' } }
    builder = new BuilderFalso(respuesta)
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    expect(await db.insertarEnEmpresa(AVISOS, 'e-1', { clave: 'k' })).toMatchObject({ error: 'duplicate key', codigo: '23505' })
    // Un rechazo del propio envoltorio no tiene código.
    expect(await db.insertarEnEmpresa(AVISOS, 'e-OTRA', { clave: 'k' })).toMatchObject({ codigo: null })
    builder = new BuilderFalso({ data: [{ clave: 'k' }], error: null })
    expect((await db.insertarEnEmpresa(AVISOS, 'e-1', { clave: 'k' })).codigo).toBeNull()
  })

  it('las tablas sin `id` (vista, PK compuesta, PK empresa_id) RECHAZAN los verbos de escritura por identidad, pero se leen', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    for (const t of ['license_assignment_counts', 'rrhh_tramite_numeracion', 'google_calendarios'] as TablaConEmpresa[]) {
      await expect(db.insertar(t, { x: 1 }), t).rejects.toThrow(/no se puede escribir por identidad/)
      await expect(db.insertarEnEmpresa(t, 'e-1', { x: 1 }), t).rejects.toThrow(/no se puede escribir por identidad/)
      await expect(db.escribir(t, 'k', { x: 1 }, 'Eso'), t).rejects.toThrow(/no se puede escribir por identidad/)
      await expect(db.borrar(t, 'k', 'Eso'), t).rejects.toThrow(/no se puede escribir por identidad/)
      builder.llamadas.length = 0
      db.tabla(t)
      expect(builder.llamadas, t).toEqual(['select(*)', 'eq(empresa_id,e-1)'])
    }
  })

  it('el resto de las tablas sigue con `id`', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    await db.insertarEnEmpresa(ASSETS, 'e-1', { brand: 'Dell' })
    expect(builder.llamadas[1]).toBe('select(id)')
  })
})

describe('db.insertar', () => {
  it('inyecta empresa_id desde el ambito', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    await db.insertar(ASSETS, { brand: 'Dell' })
    expect(builder.llamadas[0]).toBe('insert({"brand":"Dell","empresa_id":"e-1"})')
  })

  it('IGNORA un empresa_id que venga en la fila: la empresa la decide el ambito', async () => {
    // Si el llamador pudiera elegirla, el formulario volveria a ser una via para escribir en otra
    // empresa — que es justo lo que el §8.1 del diseño saca del formulario de edicion.
    const db = clienteConAmbito(ambitoUna('e-1'))
    await db.insertar(ASSETS, { brand: 'Dell', empresa_id: 'e-OTRA' })
    expect(builder.llamadas[0]).toBe('insert({"brand":"Dell","empresa_id":"e-1"})')
  })

  it('en consolidado LANZA en vez de adivinar la empresa', async () => {
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    await expect(db.insertar(ASSETS, { brand: 'Dell' })).rejects.toThrow(/consolidado/i)
  })

  it('devuelve la empresa en la que escribió, para la bitácora del llamador', async () => {
    // `createAsset`/`createLicense` necesitan la empresa del equipo o la licencia que acaban de
    // crear para el renglón de `activity_log`: sale de acá y no de un segundo
    // `empresaParaEscribir`.
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect((await db.insertar(ASSETS, { brand: 'Dell' })).empresa).toBe('e-1')
  })
})

// La cuarta forma de alta, agregada en la ronda 2 de la Task 4 del Incremento 2. Es la de la fila
// cuya empresa NO es la activa sino la de la cosa que cambió: un renglón de `activity_log`
// pertenece a la empresa del equipo, la licencia o la persona que se tocó.
//
// El bug que la motivó: `logActivity` pasaba por `insertar`, que llama a `empresaParaEscribir`, que
// LANZA en consolidado. Y el consolidado es el ámbito por DEFECTO de quien puede verlo, así que
// toda mutación de IT Manager terminaba con la escritura aplicada y la acción rechazando después.
describe('db.insertarEnEmpresa', () => {
  it('inserta en la empresa indicada, también en CONSOLIDADO', async () => {
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    const r = await db.insertarEnEmpresa(ASSETS, 'e-2', { brand: 'Dell' })
    expect(r.error).toBeNull()
    expect(builder.llamadas[0]).toBe('insert({"brand":"Dell","empresa_id":"e-2"})')
  })

  it('la empresa indicada gana sobre un empresa_id que venga en la fila', async () => {
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    await db.insertarEnEmpresa(ASSETS, 'e-2', { brand: 'Dell', empresa_id: 'e-OTRA' })
    expect(builder.llamadas[0]).toBe('insert({"brand":"Dell","empresa_id":"e-2"})')
  })

  it('RECHAZA una empresa fuera del ámbito en vez de escribirla', async () => {
    // Es lo que impide que este verbo sea un agujero en la garantía de `insertar`: la empresa no la
    // elige el llamador a voluntad, sale de una fila que ya leyó con ámbito, y acá se comprueba.
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    const r = await db.insertarEnEmpresa(ASSETS, 'e-AJENA', { brand: 'Dell' })
    expect(r.error).toMatch(/fuera de tu ámbito/i)
    expect(builder.llamadas).toEqual([])
  })

  it('con ámbito de UNA empresa, rechaza cualquier otra', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect((await db.insertarEnEmpresa(ASSETS, 'e-2', { brand: 'Dell' })).error)
      .toMatch(/fuera de tu ámbito/i)
    expect(builder.llamadas).toEqual([])
  })

  it('sin empresa devuelve error en vez de insertar una fila que Postgres va a rechazar', async () => {
    // `activity_log.empresa_id` es NOT NULL desde la Task 3: un insert sin ella termina en 23502.
    const db = clienteConAmbito(ambitoUna('e-1'))
    for (const vacia of [null, undefined, '', '   ']) {
      builder = new BuilderFalso({ data: [{ id: 'x' }], error: null })
      expect((await db.insertarEnEmpresa(ASSETS, vacia, { brand: 'Dell' })).error)
        .toMatch(/falta la empresa/i)
      expect(builder.llamadas).toEqual([])
    }
  })

  it('devuelve el error como VALOR, nunca como excepción: la bitácora es best-effort', async () => {
    // Si lanzara, un fallo de la bitácora volvería a tumbar la mutación que ya ocurrió — el mismo
    // bug con otra forma.
    builder = new BuilderFalso({ data: null, error: { message: 'boom' } })
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    expect((await db.insertarEnEmpresa(ASSETS, 'e-1', { brand: 'Dell' })).error).toBe('boom')
  })
})

describe('db.escribir', () => {
  it('acota por id y por empresa, y pide las filas afectadas', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    const error = await db.escribir(ASSETS, 'a-1', { brand: 'HP' }, 'Ese equipo')
    expect(error).toBeNull()
    expect(builder.llamadas).toEqual([
      'update({"brand":"HP"})',
      'eq(id,a-1)',
      'eq(empresa_id,e-1)',
      'select(id)',
    ])
  })

  it('cero filas afectadas NO es exito', async () => {
    builder = new BuilderFalso({ data: [], error: null })
    const db = clienteConAmbito(ambitoUna('e-1'))
    const error = await db.escribir(ASSETS, 'a-ajeno', { brand: 'HP' }, 'Ese equipo')
    expect(error).toBe('Ese equipo no existe o está fuera de tu ámbito')
  })

  it('propaga el error de la base cuando lo hay', async () => {
    builder = new BuilderFalso({ data: null, error: { message: 'boom' } })
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.escribir(ASSETS, 'a-1', { brand: 'HP' }, 'Ese equipo')).toBe('boom')
  })

  // `escribir` era el único verbo del envoltorio que dejaba MOVER una fila de empresa: `cambios`
  // iba tal cual al `.update()`. `insertar` ya se defendía (el spread va primero y `empresa_id`
  // se pisa después); esto es la mitad que faltaba. Hoy no es alcanzable —ningún esquema zod
  // declara `empresa_id` en edición— y ese es justamente el punto: el envoltorio existe para que
  // la garantía no dependa de que ningún esquema lo declare mañana.
  it('rechaza un cambio de empresa: eso es un traslado, no un update', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    await expect(
      db.escribir(ASSETS, 'a-1', { brand: 'HP', empresa_id: 'e-2' }, 'Ese equipo'),
    ).rejects.toThrow(/traslado/)
    // Y no llegó a tocar la base: ni un update que después "no afectó filas".
    expect(builder.llamadas).toEqual([])
  })

  it('tambien lo rechaza si empresa_id viene en null o undefined', async () => {
    // `'empresa_id' in cambios` y no `cambios.empresa_id != null`: un `{ empresa_id: null }`
    // sobre una columna NOT NULL es un error de la base, no un cambio válido, y un
    // `{ empresa_id: undefined }` lo serializa PostgREST como que la columna no viaja —que
    // parece inofensivo, pero significa que quien lo escribió creía estar cambiando la empresa.
    const db = clienteConAmbito(ambitoUna('e-1'))
    await expect(
      db.escribir(ASSETS, 'a-1', { empresa_id: null }, 'Ese equipo'),
    ).rejects.toThrow(/traslado/)
    await expect(
      db.escribir(ASSETS, 'a-1', { empresa_id: undefined }, 'Ese equipo'),
    ).rejects.toThrow(/traslado/)
  })
})

describe('db.borrar', () => {
  it('acota por id y por empresa', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.borrar(ASSETS, 'a-1', 'Ese equipo')).toBeNull()
    expect(builder.llamadas).toEqual(['delete()', 'eq(id,a-1)', 'eq(empresa_id,e-1)', 'select(id)'])
  })

  it('cero filas borradas NO es exito', async () => {
    builder = new BuilderFalso({ data: [], error: null })
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.borrar(ASSETS, 'a-ajeno', 'Ese equipo')).toBe('Ese equipo no existe o está fuera de tu ámbito')
  })

  /**
   * ── El verbo gemelo, y por qué su prueba es de COMPORTAMIENTO ──
   *
   * `borrarConCodigo` existe por una sola razón: devolver el SQLSTATE que `borrar` colapsa a un
   * mensaje. Un `rrhh_documentos` referenciado con `on delete restrict` desde la amonestación que
   * sostiene devuelve 23503, y sin el código la persona lee el nombre de un constraint.
   *
   * Durante un rato lo único que vigilaba eso fueron dos `toContain` sobre el fuente de la acción.
   * No alcanzaban: devolver `codigo: null` acá —o sea, volver este verbo indistinguible de
   * `borrar`— dejaba la suite ENTERA en verde. Un test que mira el texto del llamador prueba que
   * el llamador pide el código; no prueba que el código salga.
   */
  it('borrarConCodigo devuelve el SQLSTATE, con la misma consulta acotada que borrar', async () => {
    // El literal va en una variable: `BuilderFalso` declara el error sin `code` y el chequeo de
    // propiedades de más solo pega sobre un objeto literal pasado directo (igual que el de
    // `insertarEnEmpresa` más arriba).
    const respuesta = { data: null, error: { message: 'violates foreign key constraint "x_fkey"', code: '23503' } }
    builder = new BuilderFalso(respuesta)
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.borrarConCodigo(ASSETS, 'a-1', 'Ese equipo'))
      .toEqual({ error: 'violates foreign key constraint "x_fkey"', codigo: '23503' })
    expect(builder.llamadas).toEqual(['delete()', 'eq(id,a-1)', 'eq(empresa_id,e-1)', 'select(id)'])
  })

  it('borrarConCodigo: sin error de Postgres no hay código, tampoco cuando rechaza el envoltorio', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.borrarConCodigo(ASSETS, 'a-1', 'Ese equipo')).toEqual({ error: null, codigo: null })
    // Cero filas es un rechazo del envoltorio, no de Postgres: hay mensaje y no hay código.
    builder = new BuilderFalso({ data: [], error: null })
    expect(await db.borrarConCodigo(ASSETS, 'a-ajeno', 'Ese equipo'))
      .toEqual({ error: 'Ese equipo no existe o está fuera de tu ámbito', codigo: null })
  })
})

// Las condiciones extra existen para las escrituras que dependen del ESTADO de la fila (el Pulse:
// borrar solo un borrador, cerrar solo una abierta). Comprobarlo en memoria antes de escribir deja
// una carrera entre la lectura y la escritura; en el WHERE no.
describe('condiciones extra en escribir y borrar', () => {
  it('escribir las agrega como eq, sin perder id ni empresa', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.escribir(ASSETS, 'a-1', { brand: 'HP' }, 'Ese equipo', { status: 'activo' })).toBeNull()
    expect(builder.llamadas).toEqual([
      'update({"brand":"HP"})', 'eq(id,a-1)', 'eq(status,activo)', 'eq(empresa_id,e-1)', 'select(id)',
    ])
  })

  it('borrar las agrega como eq, también en consolidado', async () => {
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    expect(await db.borrar(ASSETS, 'a-1', 'Ese equipo', { status: 'borrador' })).toBeNull()
    expect(builder.llamadas).toEqual([
      'delete()', 'eq(id,a-1)', 'eq(status,borrador)', 'in(empresa_id,[e-1|e-2])', 'select(id)',
    ])
  })

  it('un valor null se agrega como is(columna, null): la columna todavía vacía', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.escribir(ASSETS, 'a-1', { brand: 'HP' }, 'Ese equipo', { enviada_el: null })).toBeNull()
    expect(builder.llamadas).toEqual([
      'update({"brand":"HP"})', 'eq(id,a-1)', 'is(enviada_el,null)', 'eq(empresa_id,e-1)', 'select(id)',
    ])
  })

  it('una condición sobre empresa_id o id se rechaza: esas las pone el envoltorio', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    await expect(db.borrar(ASSETS, 'a-1', 'Ese equipo', { empresa_id: 'e-2' })).rejects.toThrow(/condición/)
    await expect(db.escribir(ASSETS, 'a-1', { brand: 'HP' }, 'Ese equipo', { id: 'a-2' })).rejects.toThrow(/condición/)
    expect(builder.llamadas).toEqual([])
  })
})

// Los dos verbos del Incremento 3 (Task 4): las ausencias se materializan con un upsert idempotente
// y se revierten borrando todas las de una solicitud. Ni `insertar` ni `borrar` lo expresan.
describe('db.upsertarEnEmpresa', () => {
  const OPC = { onConflict: 'employee_id,fecha,tipo,hora_desde', ignoreDuplicates: true } as const

  it('pone la empresa en CADA fila y pasa las opciones del upsert', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.upsertarEnEmpresa(ASSETS, 'e-1', [{ fecha: 'a' }, { fecha: 'b' }], OPC)).toBeNull()
    expect(builder.llamadas).toEqual([
      `upsert([{"fecha":"a","empresa_id":"e-1"},{"fecha":"b","empresa_id":"e-1"}],${JSON.stringify(OPC)})`,
    ])
  })

  it('PISA un empresa_id que venga en la fila', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    await db.upsertarEnEmpresa(ASSETS, 'e-1', [{ fecha: 'a', empresa_id: 'e-OTRA' }], OPC)
    expect(builder.llamadas[0]).toContain('"empresa_id":"e-1"')
    expect(builder.llamadas[0]).not.toContain('e-OTRA')
  })

  it('una empresa fuera del ámbito no escribe y lo dice', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.upsertarEnEmpresa(ASSETS, 'e-AJENA', [{ fecha: 'a' }], OPC)).toMatch(/fuera de tu ámbito/)
    expect(builder.llamadas).toEqual([])
  })

  it('en consolidado escribe en la empresa de la fila si está en el ámbito (no lanza)', async () => {
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    expect(await db.upsertarEnEmpresa(ASSETS, 'e-2', [{ fecha: 'a' }], OPC)).toBeNull()
    expect(builder.llamadas[0]).toContain('"empresa_id":"e-2"')
  })

  it.each([null, undefined, '', '  '])('sin empresa (%j) no escribe', async vacia => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.upsertarEnEmpresa(ASSETS, vacia, [{ fecha: 'a' }], OPC)).toMatch(/Falta la empresa/)
    expect(builder.llamadas).toEqual([])
  })

  it('una lista vacía no escribe y no es error', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.upsertarEnEmpresa(ASSETS, 'e-1', [], OPC)).toBeNull()
    expect(builder.llamadas).toEqual([])
  })

  // El DO UPDATE no tiene WHERE de ámbito: una fila de OTRA empresa con la misma clave (la de
  // conflicto no lleva empresa_id) se sobrescribiría y se le reescribiría el empresa_id. El doble
  // ignora los conflictos, así que lo que se fija es la FORMA de la llamada: DO NOTHING siempre.
  it('exige ignoreDuplicates: sin él lanza y no escribe (un DO UPDATE reescribiría filas ajenas)', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    const sin = { onConflict: 'employee_id,numero' } as unknown as typeof OPC
    const falso = { onConflict: 'employee_id,numero', ignoreDuplicates: false } as unknown as typeof OPC
    await expect(db.upsertarEnEmpresa(ASSETS, 'e-1', [{ numero: 1 }], sin)).rejects.toThrow(/ignoreDuplicates/)
    await expect(db.upsertarEnEmpresa(ASSETS, 'e-1', [{ numero: 1 }], falso)).rejects.toThrow(/ignoreDuplicates/)
    expect(builder.llamadas).toEqual([])
  })

  it('el upsert sale SIEMPRE como DO NOTHING con la clave que se pidió', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    await db.upsertarEnEmpresa(ASSETS, 'e-1', [{ fecha: 'a' }], OPC)
    expect(builder.llamadas[0]).toMatch(/"ignoreDuplicates":true/)
    expect(builder.llamadas[0]).toMatch(/"onConflict":"employee_id,fecha,tipo,hora_desde"/)
  })

  it('devuelve el error de PostgREST', async () => {
    builder = new BuilderFalso({ data: null, error: { message: 'boom' } })
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.upsertarEnEmpresa(ASSETS, 'e-1', [{ fecha: 'a' }], OPC)).toBe('boom')
  })

  it('cero filas insertadas (todo duplicado) NO es error: el reintento es idempotente', async () => {
    builder = new BuilderFalso({ data: [], error: null })
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.upsertarEnEmpresa(ASSETS, 'e-1', [{ fecha: 'a' }], OPC)).toBeNull()
  })
})

describe('db.borrarDonde', () => {
  it('acota por las condiciones Y por el ámbito', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.borrarDonde(ASSETS, { solicitud_id: 's-1' })).toBeNull()
    expect(builder.llamadas).toEqual(['delete()', 'eq(solicitud_id,s-1)', 'eq(empresa_id,e-1)'])
  })

  // Un borrado en bloque no puede apoyarse en que el llamador rechace el consolidado: sin esto
  // filtraría con `in` sobre TODAS las empresas del usuario y borraría en todas.
  it('en consolidado LANZA, como insertar, y no borra', async () => {
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    await expect(db.borrarDonde(ASSETS, { solicitud_id: 's-1' })).rejects.toThrow(/consolidado/i)
    expect(builder.llamadas).toEqual([])
  })

  it('solo acota por una columna de derivación: cualquier otra lanza y no borra', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    // El tipo ya lo impide; el cast es el atajo que este test cierra.
    await expect(db.borrarDonde(ASSETS, { tipo: 'vacaciones' } as never)).rejects.toThrow(/columna de derivación/)
    await expect(db.borrarDonde(ASSETS, { solicitud_id: 's-1', estado: 'x' } as never)).rejects.toThrow(/'estado'/)
    expect(builder.llamadas).toEqual([])
  })

  it('acepta cada columna de derivación', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    for (const c of COLUMNAS_DE_DERIVACION) {
      builder = new BuilderFalso({ data: [], error: null })
      expect(await db.borrarDonde(ASSETS, { [c]: 'p-1' })).toBeNull()
      expect(builder.llamadas).toEqual(['delete()', `eq(${c},p-1)`, 'eq(empresa_id,e-1)'])
    }
  })

  it('cero filas borradas es éxito: borrar lo de una solicitud sin nada es un no-op legítimo', async () => {
    builder = new BuilderFalso({ data: [], error: null })
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.borrarDonde(ASSETS, { solicitud_id: 's-1' })).toBeNull()
  })

  it('sin condiciones lanza: borraría todo el ámbito', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    await expect(db.borrarDonde(ASSETS, {})).rejects.toThrow(/sin condiciones/)
    expect(builder.llamadas).toEqual([])
  })

  it('una condición sobre empresa_id se rechaza: la pone el ámbito', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    await expect(db.borrarDonde(ASSETS, { empresa_id: 'e-2' } as never)).rejects.toThrow(/empresa_id/)
    expect(builder.llamadas).toEqual([])
  })

  it('devuelve el error de PostgREST', async () => {
    builder = new BuilderFalso({ data: null, error: { message: 'boom' } })
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.borrarDonde(ASSETS, { solicitud_id: 's-1' })).toBe('boom')
  })
})

describe('db.borrarDonde con excepciones', () => {
  const U1 = '11111111-1111-4111-8111-111111111111'
  const U2 = '22222222-2222-4222-8222-222222222222'

  it('conserva los ids pedidos con un not-in y sigue acotado por la derivación y el ámbito', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.borrarDonde(ASSETS, { asignacion_id: 'a-1' }, { columna: 'ciclo_pregunta_id', valores: [U1, U2] })).toBeNull()
    expect(builder.llamadas).toEqual([
      'delete()', 'eq(asignacion_id,a-1)', `not(ciclo_pregunta_id,in,(${U1},${U2}))`, 'eq(empresa_id,e-1)',
    ])
  })

  it('con la lista vacía no excluye nada', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    await db.borrarDonde(ASSETS, { asignacion_id: 'a-1' }, { columna: 'ciclo_pregunta_id', valores: [] })
    expect(builder.llamadas).toEqual(['delete()', 'eq(asignacion_id,a-1)', 'eq(empresa_id,e-1)'])
  })

  it('rechaza una columna de excepción ajena y valores que no son uuid, sin borrar', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    await expect(db.borrarDonde(ASSETS, { asignacion_id: 'a-1' }, { columna: 'estado', valores: [U1] } as never)).rejects.toThrow(/solo excluye/)
    await expect(db.borrarDonde(ASSETS, { asignacion_id: 'a-1' }, { columna: 'ciclo_pregunta_id', valores: ['x),(y'] })).rejects.toThrow(/uuid/)
    expect(builder.llamadas).toEqual([])
  })
})

describe('db.upsertarDeDerivacion', () => {
  const RESPUESTAS = 'rrhh_eval_respuestas' as const

  it('lanza con una tabla sin llave compuesta y no escribe', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    await expect(db.upsertarDeDerivacion(ASSETS as never, 'e-1', [{ asignacion_id: 'a' }], { onConflict: 'asignacion_id' })).rejects.toThrow(/llave foránea compuesta/)
    expect(builder.llamadas).toEqual([])
  })

  it('en consolidado LANZA y no escribe', async () => {
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    await expect(db.upsertarDeDerivacion(RESPUESTAS, 'e-1', [{ asignacion_id: 'a' }], { onConflict: 'asignacion_id' })).rejects.toThrow(/consolidado/i)
    expect(builder.llamadas).toEqual([])
  })

  it('hace un solo upsert DO UPDATE con la empresa pisada y el onConflict pedido', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    const e = await db.upsertarDeDerivacion(RESPUESTAS, 'e-1',
      [{ asignacion_id: 'a-1', ciclo_pregunta_id: 'q1', empresa_id: 'otra' }, { asignacion_id: 'a-1', ciclo_pregunta_id: 'q2' }],
      { onConflict: 'asignacion_id,ciclo_pregunta_id' })
    expect(e).toBeNull()
    expect(builder.llamadas).toHaveLength(1)
    expect(builder.llamadas[0]).toBe(`upsert(${JSON.stringify([
      { asignacion_id: 'a-1', ciclo_pregunta_id: 'q1', empresa_id: 'e-1' },
      { asignacion_id: 'a-1', ciclo_pregunta_id: 'q2', empresa_id: 'e-1' },
    ])},{"onConflict":"asignacion_id,ciclo_pregunta_id"})`)
  })

  it('lanza si el onConflict no empieza por una columna de derivación o si una fila no trae al padre, y no escribe', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    await expect(db.upsertarDeDerivacion(RESPUESTAS, 'e-1', [{ x: 1 }], { onConflict: 'id' } as never)).rejects.toThrow(/columna de derivación/)
    await expect(db.upsertarDeDerivacion(RESPUESTAS, 'e-1',
      [{ asignacion_id: 'a-1' }, { ciclo_pregunta_id: 'q' }], { onConflict: 'asignacion_id,ciclo_pregunta_id' })).rejects.toThrow(/asignacion_id/)
    expect(builder.llamadas).toEqual([])
  })

  it('rechaza una empresa fuera del ámbito y no escribe con la lista vacía', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.upsertarDeDerivacion(RESPUESTAS, 'e-2', [{ asignacion_id: 'a' }], { onConflict: 'asignacion_id' })).toMatch(/fuera de tu ámbito/)
    expect(await db.upsertarDeDerivacion(RESPUESTAS, 'e-1', [], { onConflict: 'asignacion_id' })).toBeNull()
    expect(builder.llamadas).toEqual([])
  })
})
