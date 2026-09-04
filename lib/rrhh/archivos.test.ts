import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  ETIQUETA_VISIBILIDAD, PREFIJO_EMPRESA, VISIBILIDADES, armarCarpetas, formaValidaDePathEmpresa,
  puedeVerCarpeta, rutaArchivoEmpresa, tamanoLegible,
  type Archivo, type Carpeta,
} from './archivos'
import { formaValidaDePath, rutaDocumento } from './documentos'
import type { TipoAlcance } from './alcance'

const UUID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const OTRO = '11111111-2222-4333-8444-555555555555'
const ALCANCES: TipoAlcance[] = ['todos', 'equipo', 'propio']

const carpeta = (id: string, extra: Partial<Carpeta> = {}): Carpeta => ({
  id, nombre: `Carpeta ${id}`, descripcion: '', visible_para: 'todos', orden: 0, activo: true,
  ...extra,
})

const archivo = (id: string, carpeta_id: string, created_at = '2026-09-01T00:00:00Z'): Archivo => ({
  id, carpeta_id, storage_path: `empresa/${UUID}-${id}.pdf`, nombre_original: `${id}.pdf`,
  tipo_mime: 'application/pdf', tamano_bytes: 1000, descripcion: '', subido_por_email: 'x@mpl.hn',
  created_at,
})

// ── Visibilidad ────────────────────────────────────────────────────────────────

describe('puedeVerCarpeta', () => {
  it('"todos" la ve cualquiera que entre al portal', () => {
    for (const a of ALCANCES) expect(puedeVerCarpeta('todos', a)).toBe(true)
  })

  it('"jefaturas" la ven equipo y todos, NO propio', () => {
    expect(puedeVerCarpeta('jefaturas', 'equipo')).toBe(true)
    expect(puedeVerCarpeta('jefaturas', 'todos')).toBe(true)
    expect(puedeVerCarpeta('jefaturas', 'propio')).toBe(false)
  })

  it('"rrhh" sólo la ve el alcance de toda la empresa', () => {
    expect(puedeVerCarpeta('rrhh', 'todos')).toBe(true)
    expect(puedeVerCarpeta('rrhh', 'equipo')).toBe(false)
    expect(puedeVerCarpeta('rrhh', 'propio')).toBe(false)
  })

  it('una visibilidad desconocida NO se ve: falla cerrado', () => {
    // Si alguien agrega un nivel al CHECK y no a este archivo, la carpeta desaparece hasta que
    // alguien lo reporte. Al revés —verse por descarte— publicaría lo que no debía.
    for (const a of ALCANCES) expect(puedeVerCarpeta('gerentes', a)).toBe(false)
  })

  it('los tres niveles declarados tienen etiqueta', () => {
    for (const v of VISIBILIDADES) expect(ETIQUETA_VISIBILIDAD[v]).toBeTruthy()
  })

  it('cada nivel es más restrictivo que el anterior', () => {
    // Propiedad, no casos: si "jefaturas" dejara pasar a alguien que "todos" no deja, la escala
    // dejaría de ser una escala.
    for (const a of ALCANCES) {
      if (puedeVerCarpeta('rrhh', a)) expect(puedeVerCarpeta('jefaturas', a)).toBe(true)
      if (puedeVerCarpeta('jefaturas', a)) expect(puedeVerCarpeta('todos', a)).toBe(true)
    }
  })
})

// ── La ruta en el bucket ───────────────────────────────────────────────────────

describe('rutaArchivoEmpresa', () => {
  it('arma la ruta con el prefijo de empresa', () => {
    expect(rutaArchivoEmpresa('Reglamento.pdf', UUID)).toBe(`empresa/${UUID}-Reglamento.pdf`)
  })

  it('sanea el nombre igual que los documentos personales', () => {
    // Usa `saneadoDeNombre`, la MISMA función: reimplementarla sería reimplementar la defensa
    // contra el path traversal.
    //
    // Lo que hay que comprobar son las BARRAS, no los puntos. El saneado deja '..' en el nombre
    // —el punto es un carácter legal— y eso es inofensivo: sin una barra que lo siga, '..' es
    // texto. La primera versión de este test afirmaba "no contiene .." y fallaba con el código
    // correcto, midiendo lo que no era. Es la misma salida que fija el test de `rutaDocumento`.
    expect(rutaArchivoEmpresa('../../etc/passwd', UUID))
      .toBe(`empresa/${UUID}-.._.._etc_passwd`)
    expect(rutaArchivoEmpresa('../../etc/passwd', UUID).split('/')).toHaveLength(2)
  })

  it('respeta espacios y acentos sin romper la ruta', () => {
    const r = rutaArchivoEmpresa('Política de Vacaciones.pdf', UUID)
    expect(r.split('/')).toHaveLength(2)
    expect(r.endsWith('.pdf')).toBe(true)
  })

  it('lo que produce, su propio validador lo acepta', () => {
    for (const n of ['a.pdf', 'Sin extensión', 'raro *&^.PDF', '../../x']) {
      expect(formaValidaDePathEmpresa(rutaArchivoEmpresa(n, UUID))).toBe(true)
    }
  })
})

describe('los dos espacios de nombres son disjuntos', () => {
  // Es la barrera, no una convención de orden: un archivo de empresa no puede registrarse como
  // documento de una persona, ni al revés.
  it('el validador de empresa RECHAZA una ruta de documento personal', () => {
    expect(formaValidaDePathEmpresa(rutaDocumento(OTRO, 'x.pdf', UUID))).toBe(false)
  })

  it('el validador de documento personal RECHAZA una ruta de empresa', () => {
    expect(formaValidaDePath(rutaArchivoEmpresa('x.pdf', UUID))).toBe(false)
  })

  it('el prefijo de empresa no es un uuid, que es lo que los separa', () => {
    expect(PREFIJO_EMPRESA).toBe('empresa')
    expect(formaValidaDePath(`${PREFIJO_EMPRESA}/${UUID}-x.pdf`)).toBe(false)
  })
})

describe('formaValidaDePathEmpresa', () => {
  it('rechaza otro prefijo', () => {
    expect(formaValidaDePathEmpresa(`otra/${UUID}-x.pdf`)).toBe(false)
  })

  it('rechaza rutas con más o menos tramos', () => {
    expect(formaValidaDePathEmpresa(`${UUID}-x.pdf`)).toBe(false)
    expect(formaValidaDePathEmpresa(`empresa/sub/${UUID}-x.pdf`)).toBe(false)
  })

  it('rechaza un archivo sin el uuid delante', () => {
    expect(formaValidaDePathEmpresa('empresa/reglamento.pdf')).toBe(false)
    expect(formaValidaDePathEmpresa(`empresa/${UUID}x.pdf`)).toBe(false)
  })

  it('rechaza la cadena vacía', () => {
    expect(formaValidaDePathEmpresa('')).toBe(false)
  })
})

// ── El armado de la pantalla ───────────────────────────────────────────────────

describe('armarCarpetas', () => {
  const carpetas = [
    carpeta('a', { nombre: 'Formularios', orden: 2 }),
    carpeta('b', { nombre: 'Reglamentos', orden: 1 }),
    carpeta('c', { nombre: 'Interno', orden: 3, visible_para: 'rrhh' }),
  ]
  const archivos = [
    archivo('1', 'b', '2026-08-01T00:00:00Z'),
    archivo('2', 'b', '2026-09-01T00:00:00Z'),
    archivo('3', 'c'),
  ]

  it('ordena por orden y a igual orden por nombre', () => {
    const r = armarCarpetas(carpetas, archivos, 'todos')
    expect(r.map(x => x.carpeta.nombre)).toEqual(['Reglamentos', 'Formularios', 'Interno'])
  })

  it('esconde la carpeta que el alcance no puede ver', () => {
    const r = armarCarpetas(carpetas, archivos, 'propio')
    expect(r.map(x => x.carpeta.nombre)).toEqual(['Reglamentos', 'Formularios'])
  })

  it('y con ella sus archivos: no se filtran por otro lado', () => {
    const r = armarCarpetas(carpetas, archivos, 'propio')
    expect(r.flatMap(x => x.archivos).map(a => a.id)).not.toContain('3')
  })

  it('MUESTRA las carpetas vacías', () => {
    // Una carpeta "Formularios" vacía le dice a RRHH que falta subirlos; esconderla haría que el
    // hueco sea invisible justo para quien tiene que llenarlo.
    const r = armarCarpetas(carpetas, archivos, 'todos')
    expect(r.find(x => x.carpeta.nombre === 'Formularios')!.archivos).toEqual([])
  })

  it('dentro de cada carpeta, lo más nuevo primero', () => {
    const r = armarCarpetas(carpetas, archivos, 'todos')
    expect(r.find(x => x.carpeta.id === 'b')!.archivos.map(a => a.id)).toEqual(['2', '1'])
  })

  it('esconde las inactivas salvo que se pidan', () => {
    const conInactiva = [...carpetas, carpeta('d', { nombre: 'Vieja', activo: false, orden: 9 })]
    expect(armarCarpetas(conInactiva, [], 'todos').map(x => x.carpeta.id)).not.toContain('d')
    expect(armarCarpetas(conInactiva, [], 'todos', { incluirInactivas: true })
      .map(x => x.carpeta.id)).toContain('d')
  })

  it('no muta la lista de archivos que recibe', () => {
    const original = [...archivos]
    armarCarpetas(carpetas, archivos, 'todos')
    expect(archivos).toEqual(original)
  })

  it('un archivo de una carpeta que no existe no rompe ni aparece', () => {
    const r = armarCarpetas(carpetas, [...archivos, archivo('9', 'fantasma')], 'todos')
    expect(r.flatMap(x => x.archivos).map(a => a.id)).not.toContain('9')
  })

  it('con todo vacío devuelve vacío', () => {
    expect(armarCarpetas([], [], 'todos')).toEqual([])
  })
})

describe('tamanoLegible', () => {
  it('bytes, KB y MB', () => {
    expect(tamanoLegible(500)).toBe('500 B')
    expect(tamanoLegible(2048)).toBe('2 KB')
    expect(tamanoLegible(5 * 1024 * 1024)).toBe('5.0 MB')
  })

  it('cero no dice "0 KB"', () => {
    expect(tamanoLegible(0)).toBe('0 B')
  })
})

// ── El espejo con la migración ─────────────────────────────────────────────────

describe('la migración de archivos', () => {
  const sql = readFileSync('supabase/migrations/20260905000000_rrhh_archivos_empresa.sql', 'utf8')
  const soloSql = sql.replace(/^\s*--.*$/gm, '')

  it('los niveles del CHECK son exactamente los tres declarados', () => {
    const m = soloSql.match(/check \(visible_para in \(([^)]*)\)\)/)
    expect(m).not.toBeNull()
    const enSql = [...m![1]!.matchAll(/'([a-z]+)'/g)].map(x => x[1])
    expect(enSql.sort()).toEqual([...VISIBILIDADES].sort())
  })

  it('el nombre de la carpeta tiene índice único normalizado', () => {
    // Sin él, "Politicas" y "Políticas" son dos carpetas y nadie se entera hasta que falta la
    // mitad de los archivos. Es la lección del backfill de departamentos.
    expect(soloSql).toContain('rrhh_normalizar_nombre(nombre)')
    expect(soloSql).toMatch(/create unique index[^;]*rrhh_carpetas_archivo/)
  })

  it('borrar una carpeta con archivos está prohibido, no en cascada', () => {
    // Un cascade se llevaría el reglamento interno porque alguien quiso renombrar una carpeta.
    expect(soloSql).toMatch(/references rrhh_carpetas_archivo\(id\) on delete restrict/)
  })

  it('el storage_path es único: dos filas al mismo objeto se pisarían al borrar', () => {
    expect(soloSql).toMatch(/storage_path text not null unique/)
  })
})
