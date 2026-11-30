import { readFileSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { alcanceEquipo, alcanceTodos } from './alcance'

/**
 * El documento del expediente no sale por URL desde otra empresa.
 *
 * ── La fuga, que es H2 otra vez y sobre un PDF ──
 *
 * Hasta el PR 2A, `obtenerUrlDescarga(employeeId, documentoId)` comprobaba `alcanzaA(alcance,
 * employeeId)` y, sobre la fila leída, que el `employee_id` coincidiera. Nada más. Pero `alcanzaA`
 * con alcance `'todos'` —el de `admin_rrhh`, `analista_rrhh` y `auditor`— devuelve true para
 * CUALQUIER id: recorta de qué PERSONAS, no de qué EMPRESAS. Así que alguien de AISA que conociera
 * el par (employeeId de MPL, documentoId de un documento suyo) recibía una URL FIRMADA del PDF.
 *
 * Lo mismo `getDocumentos` y `eliminarDocumento`, por el mismo camino.
 *
 * ── Un doble que SÍ filtra, y por qué no sirve el compartido ──
 *
 * El doble del repo ignora los filtros a propósito: es el instrumento correcto para afirmar sobre
 * la CONSULTA («el insert llevaba este empresa_id»), y es inútil para afirmar que una fila NO sale,
 * porque con él no sale ninguna por el filtro — el test pasaría con el arreglo desactivado.
 *
 * Acá se arma el híbrido que hace falta: las TABLAS las sirve una clase que filtra de verdad, y el
 * STORAGE sale del doble de Trámites, cuyo `almacen.firmadas` es lo que permite decir «no se firmó
 * ninguna URL» en vez de «la función devolvió null».
 */

type Fila = Record<string, unknown>
const e = vi.hoisted(() => ({
  tablas: {} as Record<string, Fila[]>,
  /** Lo que Postgres contesta a un `delete`. Con un error, NO se borra nada: así es un `restrict`. */
  errorDeBorrado: null as { message: string; code?: string } | null,
}))

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./tramites/doble-supabase')
  class Consulta {
    private filtros: ((f: Fila) => boolean)[] = []
    private borrando = false
    constructor(private readonly tabla: string) {}
    select() { return this }
    /** El delete SÍ borra de la tabla: `borrarConCodigo` cuenta las filas tocadas. */
    delete() { this.borrando = true; return this }
    eq(c: string, v: unknown) { this.filtros.push(f => f[c] === v); return this }
    neq(c: string, v: unknown) { this.filtros.push(f => f[c] !== v); return this }
    in(c: string, v: unknown[]) { this.filtros.push(f => v.includes(f[c])); return this }
    is(c: string, v: null) { this.filtros.push(f => (f[c] ?? null) === v); return this }
    not(c: string, _op: string, v: unknown) { this.filtros.push(f => (f[c] ?? null) !== v); return this }
    order() { return this }
    limit() { return this }
    range() { return this }
    private filas() {
      const todas = e.tablas[this.tabla] ?? []
      const tocadas = todas.filter(f => this.filtros.every(p => p(f)))
      if (this.borrando) e.tablas[this.tabla] = todas.filter(f => !tocadas.includes(f))
      return tocadas
    }
    /** El error solo puede venir de un delete, y si viene no se llama a `filas()`: la fila queda. */
    private respuesta() {
      const error = this.borrando ? e.errorDeBorrado : null
      return error ? { data: null, error } : { data: this.filas(), error: null }
    }
    maybeSingle() {
      const r = this.respuesta()
      return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error })
    }
    then(ok?: (r: unknown) => unknown, ko?: (x: unknown) => unknown) {
      return Promise.resolve(this.respuesta()).then(ok, ko)
    }
  }
  return {
    getSupabase: () => ({ from: (t: string) => new Consulta(t), storage: supabaseFalso.storage }),
  }
})

const m = vi.hoisted(() => ({ ambito: null as unknown, alcance: null as unknown }))
vi.mock('./guard', async () => {
  const { buildPerms } = await import('./permissions')
  return {
    requireRrhhPerms: async () => ({
      email: 'rrhh@mpl.hn', perms: buildPerms('admin_rrhh'),
      alcance: m.alcance, ambito: m.ambito,
    }),
    miColaboradorId: async () => null,
  }
})
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))

const { almacen } = await import('./tramites/doble-supabase')
const { getDocumentos, getVencimientos } = await import('./documentos-server')
const { obtenerUrlDescarga, eliminarDocumento } = await import('./documentos-actions')

const A = 'empresa-a'
const B = 'empresa-b'
const ANA = 'ana-de-a'
const BETO = 'beto-de-b'
const DOC_DE_A = 'documento-de-ana'
const DOC_DE_B = 'documento-de-beto'

beforeEach(() => {
  almacen.reiniciar()
  e.errorDeBorrado = null
  m.ambito = ambitoUna(A)
  m.alcance = alcanceTodos()
  e.tablas = {
    employees: [
      { id: ANA, empresa_id: A },
      { id: BETO, empresa_id: B },
    ],
    // Desde el PR 2A la tabla lleva `empresa_id`, así que el doble también.
    rrhh_documentos: [
      {
        id: DOC_DE_A, employee_id: ANA, empresa_id: A, tramite_id: null,
        storage_path: `${ANA}/uno.pdf`, nombre_original: 'uno.pdf', fecha_vencimiento: '2027-01-01',
      },
      {
        id: DOC_DE_B, employee_id: BETO, empresa_id: B, tramite_id: null,
        storage_path: `${BETO}/dos.pdf`, nombre_original: 'dos.pdf', fecha_vencimiento: '2027-01-01',
      },
    ],
  }
})

describe('obtenerUrlDescarga', () => {
  it('con el ámbito de una empresa, el documento de OTRA no se firma', async () => {
    // El caso de la fuga: alcance 'todos' pasa `alcanzaA` con el id de Beto. Lo único que lo corta
    // es el ámbito, y tiene que cortarlo ANTES de que el path llegue a Storage.
    const r = await obtenerUrlDescarga(BETO, DOC_DE_B)
    expect(r).toEqual({ ok: false, error: 'El documento no existe' })
    expect(almacen.firmadas, 'se firmó una URL de un documento de otra empresa').toEqual([])
  })

  it('el documento de la propia empresa sí se firma', async () => {
    // Sin esto, el de arriba pasaría con una función que devuelve el error siempre.
    const r = await obtenerUrlDescarga(ANA, DOC_DE_A)
    expect(r).toEqual({ ok: true, url: `https://firmada.test/${ANA}/uno.pdf` })
    expect(almacen.firmadas).toHaveLength(1)
  })

  it('en consolidado se firma el de las dos: el consolidado ES una lista de empresas propias', async () => {
    m.ambito = ambitoVarias([A, B])
    expect((await obtenerUrlDescarga(ANA, DOC_DE_A)).ok).toBe(true)
    expect((await obtenerUrlDescarga(BETO, DOC_DE_B)).ok).toBe(true)
  })

  it('el alcance sigue cortando ADEMÁS del ámbito, no en vez', async () => {
    // El documento es de MI empresa y Ana está fuera de mi equipo: si alguien hubiera quitado el
    // `alcanzaA` al bajar el corte de empresa a la consulta, esto saldría.
    m.alcance = alcanceEquipo([BETO])
    const r = await obtenerUrlDescarga(ANA, DOC_DE_A)
    expect(r).toEqual({ ok: false, error: 'Ese colaborador está fuera de tu alcance' })
    expect(almacen.firmadas).toEqual([])
  })
})

describe('eliminarDocumento', () => {
  /**
   * Acá hay TRES cortes en fila y conviene no confundirlos, porque cada test mata uno distinto:
   *
   *   1. `exigir` → la persona no es de mi ámbito. Corta antes de leer nada.
   *   2. la relectura con `db.tabla` → el documento no es de mi ámbito.
   *   3. el `borrarConCodigo` acotado → aunque los dos de arriba fallaran, el delete no toca filas.
   *
   * Un solo test no distingue cuál actuó: los tres devuelven `ok: false`. Por eso cada uno compara
   * el MENSAJE EXACTO, que es distinto en los tres caminos.
   */
  it('una persona de otra empresa no llega ni a la lectura', async () => {
    const r = await eliminarDocumento(BETO, DOC_DE_B)
    expect(r).toEqual({ ok: false, error: 'Ese colaborador está fuera de tu alcance' })
    expect(almacen.borrados, 'se borró del bucket un objeto de otra empresa').toEqual([])
  })

  it('un documento mal atribuido tampoco: la relectura lleva el ámbito', async () => {
    // La fila que el chequeo 4 del verificador existe para que no exista: `employee_id` de Ana (de
    // mi ámbito, así que `exigir` pasa) y `empresa_id` de la otra empresa. Si la relectura no
    // llevara ámbito, la fila saldría, el `employee_id` coincidiría y el borrado seguiría adelante.
    e.tablas.rrhh_documentos = [
      { id: 'torcido', employee_id: ANA, empresa_id: B, tramite_id: null, storage_path: `${ANA}/tres.pdf` },
    ]
    const r = await eliminarDocumento(ANA, 'torcido')
    expect(r).toEqual({ ok: false, error: 'El documento ya no existe' })
    expect(almacen.borrados).toEqual([])
  })

  it('el de la propia empresa sí se borra, y el objeto después', async () => {
    expect(await eliminarDocumento(ANA, DOC_DE_A)).toEqual({ ok: true })
    expect(almacen.borrados).toEqual([`${ANA}/uno.pdf`])
  })

  /**
   * ── El cuarto corte, que no es de ámbito sino de integridad ──
   *
   * Es la razón de ser de `borrarConCodigo`: la constancia de una amonestación escrita se
   * referencia con `on delete restrict` (20260824000001), así que Postgres niega el borrado con un
   * 23503 que hay que traducir. `borrar` colapsa el SQLSTATE a un mensaje y la traducción muere.
   *
   * Los dos tests van juntos: el primero sin el segundo pasaría con una acción que contesta lo
   * mismo ante CUALQUIER error de la base.
   */
  it('la constancia de una amonestación no se borra, y el mensaje dice por qué', async () => {
    e.errorDeBorrado = {
      message: 'update or delete on table "rrhh_documentos" violates foreign key constraint ' +
        '"rrhh_amonestaciones_documento_id_fkey" on table "rrhh_amonestaciones"',
      code: '23503',
    }
    expect(await eliminarDocumento(ANA, DOC_DE_A)).toEqual({
      ok: false,
      error: 'Ese documento es la constancia de una amonestación y no se puede borrar. Si la ' +
        'amonestación se registró por error, hay que corregirla primero.',
    })
    // Y el PDF se conserva: la fila sigue en la base, el objeto tiene que seguir en el bucket.
    expect(almacen.borrados, 'se borró el PDF de un documento que la base NO borró').toEqual([])
    expect(e.tablas.rrhh_documentos.map(f => f.id)).toContain(DOC_DE_A)
  })

  it('cualquier otro error de la base se muestra tal cual: solo el 23503 se traduce', async () => {
    e.errorDeBorrado = { message: 'deadlock detected', code: '40P01' }
    expect(await eliminarDocumento(ANA, DOC_DE_A)).toEqual({ ok: false, error: 'deadlock detected' })
    expect(almacen.borrados).toEqual([])
  })
})

describe('las lecturas de la ficha y del tablero', () => {
  it('getDocumentos con el ámbito de A no trae el documento de B', async () => {
    const deA = await getDocumentos(ambitoUna(A), alcanceTodos(), ANA)
    expect(deA.map(d => d.id)).toEqual([DOC_DE_A])
    // Y con el id de Beto, que `alcanzaA` acepta, no trae nada: el corte es de empresa.
    expect(await getDocumentos(ambitoUna(A), alcanceTodos(), BETO)).toEqual([])
  })

  it('getVencimientos con el ámbito de A no trae los de B', async () => {
    const filas = await getVencimientos(ambitoUna(A), alcanceTodos())
    expect(filas.map(f => f.id)).toEqual([DOC_DE_A])
  })

  it('getVencimientos no tiene llamador de producción, y conviene que quede escrito', async () => {
    // El plan lo dice y es la razón de que este test exista: si se migrara mal, NINGUNA pantalla lo
    // delataría. El día que aparezca un llamador, este test se cae y se reemplaza por uno de la
    // pantalla que la estrene — que es justo el momento en que hay que mirarla.
    const usos: string[] = []
    for (const dir of ['lib', 'app', 'components']) {
      for (const ruta of await archivosDe(dir)) {
        if (/\.test\.tsx?$/.test(ruta)) continue
        if ((await readFile(ruta, 'utf8')).includes('getVencimientos')) usos.push(ruta)
      }
    }
    expect(usos.length, 'el barrido no leyó nada').toBeGreaterThan(0)
    expect(usos, 'apareció un llamador: dale ámbito de verdad y escribí su test')
      .toEqual(['lib/rrhh/documentos-server.ts'])
  })
})

async function archivosDe(dir: string): Promise<string[]> {
  const entradas = await readdir(dir, { withFileTypes: true })
  const salida: string[] = []
  for (const e of entradas) {
    // Ver lib/copias-de-conflicto.ts: una copia de OneDrive de un archivo viejo todavía tiene las
    // llamadas de antes y aparecería acá como un llamador que no existe.
    if (esCopiaDeConflicto(e.name)) continue
    const ruta = `${dir}/${e.name}`
    if (e.isDirectory()) salida.push(...(await archivosDe(ruta)))
    else if (/\.tsx?$/.test(e.name)) salida.push(ruta)
  }
  return salida
}

describe('la ficha pasa el ámbito', () => {
  /** Sin comentarios: lo que un comentario nombre no se ejecuta. */
  const codigo = (ruta: string) =>
    readFileSync(ruta, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/[^\n]*$/gm, '')

  it('la ficha del colaborador llama a getDocumentos con ámbito', () => {
    const fuente = codigo('app/portales/rrhh/colaboradores/[id]/page.tsx')
    expect(fuente).toMatch(/getDocumentos\(\s*ambito\s*,/)
    expect(fuente, 'el ámbito tiene que venir del guard').toContain('await requireRrhhPerms()')
  })
})
