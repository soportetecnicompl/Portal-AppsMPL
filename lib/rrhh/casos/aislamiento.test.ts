import { describe, it, expect, vi } from 'vitest'
import { readdir, readFile } from 'node:fs/promises'
import { join, posix, relative, sep } from 'node:path'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/**
 * El guardián de aislamiento de los casos (Review Focus 5).
 *
 * Un caso de RRHH no sale de su carpeta: ni al buscador, ni a los contadores, ni a la analítica, ni a
 * las exportaciones, ni a los registros (`logActivity`, `activity_log`, `rrhh_movimientos`,
 * `console`). Este archivo es esa regla, verificada sobre el fuente de `lib/`, `app/` y `components/`.
 *
 * Se lee el fuente SIN comentarios (un comentario que explica "aquí no va logActivity" no es una
 * violación) con un lector que respeta cadenas, plantillas y regex: así un `'https://…'` o un
 * `'**' + '/*.ts'` dentro de una cadena no se confunden con un comentario. Nada se parte por líneas
 * en blanco: en Windows el fuente llega con CRLF y eso ya dejó tests verdes sin mirar nada.
 *
 * LÍMITE CONOCIDO (el lector no es un parser de JSX): en el texto de un .tsx, un apóstrofo
 * (`<p>Don't</p>`) abre una "cadena" que el lector cierra en el fin de línea. Con `quitarCadenas`
 * (reglas de `console` y `notificar`) el resto de ESA línea se vacía y una violación escrita ahí
 * después del apóstrofo no se vería. Nunca afecta a otras líneas ni a las reglas que leen el fuente
 * con las cadenas intactas (tablas, imports, bitácora).
 */

// Todo el archivo recorre el repo (también "el recorrido lee archivos de verdad", que lee en frío):
// con la suite completa en paralelo, los 5 s por defecto no siempre alcanzan.
vi.setConfig({ testTimeout: 30_000 })

const RAICES = ['lib', 'app', 'components']

/** Las carpetas de casos. Las de app y components todavía no existen (llegan en el PR 2). */
const PERMITIDOS = ['lib/rrhh/casos/', 'app/portales/rrhh/casos/', 'components/rrhh/casos/']

/** Únicos archivos fuera de las carpetas que pueden nombrar las tablas, y por qué. */
const SUELTOS = [
  // La lista de tablas de tenant: el guardián de empresas exige que estén.
  'lib/empresas/tablas.ts',
  // Lee la migración de casos para comprobar el CHECK de `caso_novedad` en las notificaciones.
  'lib/rrhh/migracion-notificaciones.test.ts',
]

/** Quién puede importar los módulos de servidor de casos: el módulo y sus páginas, nadie más. */
const IMPORTAN_SERVIDOR_DE_CASOS = ['lib/rrhh/casos/', 'app/portales/rrhh/casos/']

/**
 * Las únicas excepciones, por ARCHIVO exacto y por módulo: la corrida diaria del cron toma los avisos
 * pendientes (Ruling 4) y no puede vivir en la carpeta de casos (es la ruta de Vercel Cron). Solo
 * `avisos-casos-server`, que devuelve dos números: nunca un caso. Y Catálogos, donde el super admin
 * edita la lista de receptores: solo `receptores-server` (personas y empresas, sin un dato de casos).
 */
const EXCEPCIONES_DE_IMPORTACION: Readonly<Record<string, readonly string[]>> = {
  'app/api/rrhh/avisos-diarios/route.ts': ['lib/rrhh/casos/avisos-casos-server'],
  // La sección "Receptores de casos" de Catálogos (solo el super admin): personas y empresas, nunca un caso.
  'app/portales/rrhh/catalogos/page.tsx': ['lib/rrhh/casos/receptores-server'],
}

const importacionPermitida = (desde: string, spec: string): boolean => {
  if (IMPORTAN_SERVIDOR_DE_CASOS.some((p) => desde.startsWith(p))) return true
  const ruta = resolver(desde, spec)
  return ruta !== null && (Object.hasOwn(EXCEPCIONES_DE_IMPORTACION, desde) ? EXCEPCIONES_DE_IMPORTACION[desde] : []).includes(ruta)
}

/** Buscador, contadores, avisos, analítica, exportaciones y bitácora: no importan nada de casos. */
const AJENOS_A_CASOS = [
  'lib/rrhh/buscador',
  'lib/rrhh/pendientes',
  'lib/rrhh/notificaciones',
  'lib/rrhh/analitica/',
  'app/portales/rrhh/analitica/',
  'app/portales/rrhh/pendientes/',
  'app/portales/rrhh/inicio/',
  'components/rrhh/analitica/',
  'components/rrhh/buscador',
  'components/rrhh/notificaciones',
  'components/rrhh/pendientes-',
  'components/rrhh/avisos-pendientes',
  'components/rrhh/tablero-view',
  'lib/csv.ts',
  'lib/it-manager/activity',
  'app/api/it-manager/activity/',
]

const REGISTRO = 'lib/rrhh/casos/registro.ts'

// ── Lectura del fuente ──────────────────────────────────────────────────────────────────────────

async function recorrer(dir: string): Promise<string[]> {
  const entradas = await readdir(dir, { withFileTypes: true })
  const salida: string[] = []
  for (const e of entradas) {
    // Ver lib/copias-de-conflicto.ts: una copia de OneDrive con un `logActivity` sobre un
    // caso —de antes de que esta regla existiera— se denunciaría como código vivo.
    if (esCopiaDeConflicto(e.name)) continue
    const ruta = join(dir, e.name)
    if (e.isDirectory()) salida.push(...(await recorrer(ruta)))
    else if (e.name.endsWith('.ts') || e.name.endsWith('.tsx')) salida.push(relative('.', ruta).split(sep).join('/'))
  }
  return salida
}

let cache: Promise<string[]> | null = null
/** Todos los .ts/.tsx (tests incluidos) de lib, app y components, con rutas `a/b/c.ts`. */
function todos(): Promise<string[]> {
  cache ??= Promise.all(RAICES.map(recorrer)).then((l) => l.flat().sort())
  return cache
}

async function de(prefijos: readonly string[]): Promise<string[]> {
  return (await todos()).filter((f) => prefijos.some((p) => f.startsWith(p)))
}

const fuentes = new Map<string, string>()
async function leer(f: string): Promise<string> {
  if (!fuentes.has(f)) fuentes.set(f, await readFile(f, 'utf8'))
  return fuentes.get(f)!
}

const ANTES_DE_REGEX = new Set('(,=:[!&|?{};+-*%<>~^'.split(''))
const PALABRAS_ANTES_DE_REGEX = /\b(?:return|typeof|case|do|else|in|of|void|yield|await|delete|throw|new)$/

/**
 * Devuelve el fuente sin comentarios. Con `quitarCadenas`, además deja vacías las cadenas y las
 * partes de texto de las plantillas (el código dentro de `${…}` se conserva). Respeta las regex
 * literales. Ver el LÍMITE CONOCIDO del apóstrofo en texto JSX, arriba.
 */
function limpiar(src: string, quitarCadenas = false): string {
  let out = ''
  let i = 0
  // Pila de llaves: 'codigo' para `{` normal, 'plantilla' para el `${` de una plantilla.
  const llaves: Array<'codigo' | 'plantilla'> = []
  const n = src.length

  // Lo último que no es espacio, mirando solo la cola (recortar `out` entero en cada `/` es cuadrático).
  const anteriorSignificativo = (): string => {
    let j = out.length
    while (j > 0 && /\s/.test(out[j - 1])) j--
    return out.slice(Math.max(0, j - 12), j)
  }

  const leerPlantilla = () => {
    // Estamos justo después de un acento grave (o de la `}` que cierra un `${`).
    while (i < n) {
      const c = src[i]
      if (c === '\\') {
        if (!quitarCadenas) out += src.slice(i, i + 2)
        i += 2
      } else if (c === '`') {
        out += '`'
        i++
        return
      } else if (c === '$' && src[i + 1] === '{') {
        out += '${'
        i += 2
        llaves.push('plantilla')
        return
      } else {
        if (!quitarCadenas || c === '\n') out += c
        i++
      }
    }
  }

  while (i < n) {
    const c = src[i]
    const d = src[i + 1]
    if (c === '/' && d === '/') {
      while (i < n && src[i] !== '\n' && src[i] !== '\r') i++
    } else if (c === '/' && d === '*') {
      const fin = src.indexOf('*/', i + 2)
      const bloque = src.slice(i, fin === -1 ? n : fin + 2)
      out += bloque.replace(/[^\r\n]/g, '') || ' '
      i = fin === -1 ? n : fin + 2
    } else if (c === "'" || c === '"') {
      out += c
      i++
      while (i < n && src[i] !== c && src[i] !== '\n' && src[i] !== '\r') {
        if (src[i] === '\\') {
          if (!quitarCadenas) out += src.slice(i, i + 2)
          i += 2
        } else {
          if (!quitarCadenas) out += src[i]
          i++
        }
      }
      if (src[i] === c) {
        out += c
        i++
      }
    } else if (c === '`') {
      out += '`'
      i++
      leerPlantilla()
    } else if (c === '{') {
      llaves.push('codigo')
      out += c
      i++
    } else if (c === '}') {
      const tope = llaves.pop()
      out += c
      i++
      if (tope === 'plantilla') leerPlantilla()
    } else if (c === '/') {
      const previo = anteriorSignificativo()
      const ultimo = previo.at(-1) ?? ''
      if (previo === '' || ANTES_DE_REGEX.has(ultimo) || PALABRAS_ANTES_DE_REGEX.test(previo)) {
        // Regex literal: hasta la `/` de cierre que no esté escapada ni dentro de una clase.
        let enClase = false
        out += c
        i++
        while (i < n && src[i] !== '\n' && src[i] !== '\r') {
          const r = src[i]
          if (r === '\\') {
            out += src.slice(i, i + 2)
            i += 2
            continue
          }
          out += r
          i++
          if (r === '[') enClase = true
          else if (r === ']') enClase = false
          else if (r === '/' && !enClase) break
        }
      } else {
        out += c
        i++
      }
    } else {
      out += c
      i++
    }
  }
  return out
}

const sinComentarios = (src: string) => limpiar(src)
const soloCodigo = (src: string) => limpiar(src, true)

/** Los especificadores de `import … from`, `export … from`, `import '…'`, `import('…')` y `require('…')`. */
function importados(src: string): string[] {
  const codigo = sinComentarios(src)
  const re = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)(['"])([^'"\r\n]+)\1/g
  return [...codigo.matchAll(re)].map((m) => m[2])
}

const esDeCasos = (spec: string) => /(?:^|\/)casos(?:\/|$)/.test(spec)
/** Los módulos de servidor de casos. Se comparan por ruta resuelta: `lib/reclamos/adjuntos-server` no es de casos. */
const MODULOS_SERVIDOR_DE_CASOS = ['casos-server', 'guard-casos', 'adjuntos-server', 'avisos-casos-server', 'receptores-server']

/** Resuelve `@/…` y rutas relativas a `a/b/c` (sin extensión); un paquete externo da null. */
function resolver(desde: string, spec: string): string | null {
  let ruta: string
  if (spec.startsWith('@/')) ruta = spec.slice(2)
  else if (spec.startsWith('.')) ruta = posix.normalize(posix.join(posix.dirname(desde), spec))
  else return null
  return ruta.replace(/\.(?:tsx?|jsx?)$/, '').replace(/\/index$/, '')
}

const esServidorDeCasos = (desde: string, spec: string) => {
  const ruta = resolver(desde, spec)
  return ruta !== null && MODULOS_SERVIDOR_DE_CASOS.some((m) => ruta === `lib/rrhh/casos/${m}`)
}
const esModuloDeBitacora = (spec: string) => /(?:^|\/)it-manager\/activity(?:\.tsx?)?$/.test(spec)

// ── El lector ───────────────────────────────────────────────────────────────────────────────────

describe('el lector del guardián', () => {
  it('quita comentarios de línea, de bloque y al final de línea, también con CRLF', () => {
    const src = "// logActivity\r\nconst a = 1 // console.log(x)\r\n/* rrhh_casos\r\n */\r\nconst b = 2\r\n"
    const limpio = sinComentarios(src)
    expect(limpio).not.toMatch(/logActivity|console|rrhh_casos/)
    expect(limpio).toContain('const a = 1')
    expect(limpio).toContain('const b = 2')
    expect(limpio.split(/\r?\n/).length).toBe(src.split(/\r?\n/).length)
  })

  it('no confunde con comentarios lo que va dentro de cadenas, plantillas y regex', () => {
    const src = [
      "const u = 'https://x.hn' ; logActivity()",
      "const g = '**/*.ts' ; console.log(1)",
      'const t = `a // b ${"rrhh_casos"} c /* d */` ; activity_log',
      "const r = /['\"/]/g ; rrhh_movimientos",
      'const s = x / 2 / y // fin',
    ].join('\r\n')
    const limpio = sinComentarios(src)
    for (const marca of ['https://x.hn', '**/*.ts', 'logActivity()', 'console.log(1)', 'rrhh_casos', 'activity_log', 'rrhh_movimientos', 'x / 2 / y'])
      expect(limpio).toContain(marca)
    expect(limpio).not.toContain('fin')
  })

  it('con quitarCadenas vacía el texto pero conserva el código de las plantillas', () => {
    const limpio = soloCodigo("const m = 'notificar a RRHH' + `y ${notificar(x)} luego`")
    expect(limpio).not.toContain('notificar a RRHH')
    expect(limpio).toContain('${notificar(x)}')
  })

  it('encuentra todos los tipos de import', () => {
    const src = [
      "import { a } from '@/lib/rrhh/casos/casos-server'",
      "import type { B } from './guard-casos'",
      "export * from '../casos/tipos'",
      "import 'side-effect'",
      "const m = await import('@/lib/x')",
      "const r = require(\"y\")",
      "// import { z } from 'comentado'",
    ].join('\r\n')
    expect(importados(src)).toEqual(['@/lib/rrhh/casos/casos-server', './guard-casos', '../casos/tipos', 'side-effect', '@/lib/x', 'y'])
  })

  it('reconoce los módulos de servidor de casos por ruta resuelta, no por nombre', () => {
    expect(esServidorDeCasos('app/x/page.tsx', '@/lib/rrhh/casos/adjuntos-server')).toBe(true)
    expect(esServidorDeCasos('lib/rrhh/buscador.ts', './casos/guard-casos')).toBe(true)
    expect(esServidorDeCasos('lib/rrhh/analitica/libro.ts', '../casos/casos-server.ts')).toBe(true)
    expect(esServidorDeCasos('app/x/page.tsx', '@/lib/reclamos/adjuntos-server')).toBe(false)
    expect(esServidorDeCasos('lib/reclamos/actions.ts', './adjuntos-server')).toBe(false)
    expect(esServidorDeCasos('app/x/page.tsx', '@/lib/rrhh/casos/tipos')).toBe(false)
    expect(esServidorDeCasos('app/x/page.tsx', '@/lib/rrhh/casos/avisos-casos-server')).toBe(true)
  })

  it('la excepción del cron es solo ese archivo y solo avisos-casos-server', () => {
    const CRON = 'app/api/rrhh/avisos-diarios/route.ts'
    expect(importacionPermitida(CRON, '@/lib/rrhh/casos/avisos-casos-server')).toBe(true)
    expect(importacionPermitida(CRON, '@/lib/rrhh/casos/casos-server')).toBe(false)
    expect(importacionPermitida(CRON, '@/lib/rrhh/casos/guard-casos')).toBe(false)
    expect(importacionPermitida('app/api/rrhh/otra/route.ts', '@/lib/rrhh/casos/avisos-casos-server')).toBe(false)
    expect(importacionPermitida('app/api/rrhh/avisos-diarios/otro.ts', '@/lib/rrhh/casos/avisos-casos-server')).toBe(false)
    expect(importacionPermitida('lib/rrhh/notificaciones-server.ts', '@/lib/rrhh/casos/avisos-casos-server')).toBe(false)
    expect(importacionPermitida('app/portales/rrhh/casos/page.tsx', '@/lib/rrhh/casos/casos-server')).toBe(true)
  })

  it('receptores-server es módulo de servidor de casos', () => {
    expect(esServidorDeCasos('app/x/page.tsx', '@/lib/rrhh/casos/receptores-server')).toBe(true)
    expect(esServidorDeCasos('lib/rrhh/x.ts', './casos/receptores-server')).toBe(true)
  })

  it('la excepción de Catálogos es solo esa página y solo receptores-server', () => {
    const CATALOGOS = 'app/portales/rrhh/catalogos/page.tsx'
    expect(importacionPermitida(CATALOGOS, '@/lib/rrhh/casos/receptores-server')).toBe(true)
    expect(importacionPermitida(CATALOGOS, '@/lib/rrhh/casos/casos-server')).toBe(false)
    expect(importacionPermitida(CATALOGOS, '@/lib/rrhh/casos/guard-casos')).toBe(false)
    expect(importacionPermitida('app/portales/rrhh/catalogos/otro.tsx', '@/lib/rrhh/casos/receptores-server')).toBe(false)
    expect(importacionPermitida('components/rrhh/casos/receptores-casos-view.tsx', '@/lib/rrhh/casos/receptores-server')).toBe(false)
    expect(importacionPermitida('app/portales/rrhh/colaboradores/page.tsx', '@/lib/rrhh/casos/receptores-server')).toBe(false)
    expect(importacionPermitida('lib/rrhh/casos/receptores-actions.ts', './receptores-server')).toBe(true)
  })
})

// ── El recorrido ────────────────────────────────────────────────────────────────────────────────

describe('el recorrido lee archivos de verdad', () => {
  // Sin esto el guardián aprueba sin leer nada: si un prefijo está mal escrito, su lista sale vacía
  // y los bucles de abajo no iteran.
  it('cada raíz, la carpeta de casos y cada pieza ajena aportan archivos', async () => {
    for (const raiz of RAICES) expect((await de([raiz + '/'])).length, raiz).toBeGreaterThan(0)
    expect((await de(['lib/rrhh/casos/'])).length).toBeGreaterThan(10)
    for (const p of AJENOS_A_CASOS) expect((await de([p])).length, p).toBeGreaterThan(0)
    expect(await todos()).toContain(REGISTRO)
    for (const f of SUELTOS) expect(await todos(), f).toContain(f)
  })
})

// ── Las reglas ──────────────────────────────────────────────────────────────────────────────────

describe('los casos no salen de su carpeta', () => {
  it('rrhh_caso solo vive en las carpetas de casos', async () => {
    const fuera: string[] = []
    for (const f of await todos()) {
      if (PERMITIDOS.some((p) => f.startsWith(p)) || SUELTOS.includes(f)) continue
      // Primero el texto crudo (barato): limpiar solo quita, así que si el crudo no lo tiene, no está.
      const fuente = await leer(f)
      if (fuente.includes('rrhh_caso') && /rrhh_caso/.test(sinComentarios(fuente))) fuera.push(f)
    }
    expect(fuera).toEqual([])
  })

  it('buscador, contadores, avisos, analítica, exportaciones y bitácora no importan nada de casos', async () => {
    const malos: string[] = []
    for (const f of await de(AJENOS_A_CASOS))
      for (const spec of importados(await leer(f))) if (esDeCasos(spec)) malos.push(`${f} → ${spec}`)
    expect(malos).toEqual([])
  })

  it('los módulos de servidor de casos solo se importan desde lib/rrhh/casos, las páginas de casos y las excepciones (cron y Catálogos)', async () => {
    const malos: string[] = []
    for (const f of await todos()) {
      if (IMPORTAN_SERVIDOR_DE_CASOS.some((p) => f.startsWith(p))) continue
      const fuente = await leer(f)
      if (!MODULOS_SERVIDOR_DE_CASOS.some((m) => fuente.includes(m))) continue
      for (const spec of importados(fuente)) {
        if (esServidorDeCasos(f, spec) && !importacionPermitida(f, spec)) malos.push(`${f} → ${spec}`)
      }
    }
    expect(malos).toEqual([])
  })

  it('cada excepción se usa de verdad (si su archivo deja de importarlo, se borra la excepción)', async () => {
    for (const [archivo, modulos] of Object.entries(EXCEPCIONES_DE_IMPORTACION)) {
      expect(await todos(), archivo).toContain(archivo)
      const usados = importados(await leer(archivo)).map((s) => resolver(archivo, s))
      for (const m of modulos) expect(usados, `${archivo} → ${m}`).toContain(m)
    }
  })
})

describe('los casos no van a los registros', () => {
  it('casos no usa logActivity, activity_log ni rrhh_movimientos', async () => {
    const malos: string[] = []
    // Los tests quedan fuera: nombran estas cosas para comprobar que NO se usan.
    for (const f of await de(PERMITIDOS)) {
      if (/\.test\.tsx?$/.test(f)) continue
      const fuente = await leer(f)
      if (/logActivity|activity_log|rrhh_movimientos/.test(sinComentarios(fuente))) malos.push(f)
      if (importados(fuente).some(esModuloDeBitacora)) malos.push(`${f} → it-manager/activity`)
    }
    expect(malos).toEqual([])
  })

  it('el único console de casos es el de registrarFallo en registro.ts', async () => {
    const malos: string[] = []
    for (const f of await de(PERMITIDOS)) {
      if (f === REGISTRO || /\.test\.tsx?$/.test(f)) continue
      if (/\bconsole\b/.test(soloCodigo(await leer(f)))) malos.push(f)
    }
    expect(malos).toEqual([])
  })

  it('registro.ts tiene un solo console, y solo imprime la etapa', async () => {
    const codigo = sinComentarios(await leer(REGISTRO))
    // Se cuentan ocurrencias, no líneas: dos `console` en una misma línea también fallan.
    expect(codigo.match(/\bconsole\b/g) ?? []).toHaveLength(1)
    const linea = codigo.split(/\r?\n/).find((l) => /\bconsole\b/.test(l))
    // Anclada: la línea es SOLO esta llamada (nada antes, nada después).
    expect(linea).toMatch(/^\s*console\.error\(`\[casos\] falló: \$\{ETAPAS\.has\(etapa\) \? etapa : 'desconocida'\}`\)\s*;?\s*$/)
  })

  it('ningún archivo de casos llama a notificar() de notificaciones-server', async () => {
    const malos: string[] = []
    for (const f of await de(PERMITIDOS)) {
      if (/\.test\.tsx?$/.test(f)) continue
      if (/\bnotificar\b/.test(soloCodigo(await leer(f)))) malos.push(f)
    }
    expect(malos).toEqual([])
  })
})
