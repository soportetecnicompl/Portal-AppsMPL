import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'
import { VARIABLES, DE_PERSONA, RECLAMABLES, SIN_LECTOR_EN_EL_CODIGO } from './variables'

/**
 * El catálogo de variables no se atrasa, y `.env.example` no se separa de él.
 *
 * Una variable que el código lee y el catálogo no conoce es una variable que nadie va a poner al
 * montar el entorno, y que va a fallar en silencio — que es como fallan todas acá. Y un catálogo
 * que nombra una variable que `.env.example` no documenta deja a la persona que monta el entorno
 * sin saber que existe.
 *
 * ── Una sola regla, porque el plan se contradecía ──
 *
 * El plan decía a la vez que `NODE_ENV`, `VERCEL` y `VERCEL_ENV` «las pone la plataforma y nunca se
 * reportan como faltantes», y que entraban en el mismo `.env.example` que documenta «las que pone
 * una persona». No puede ser las dos cosas. La regla que quedó:
 *
 *   El catálogo lleva TODAS (las que el código lee, más las dos que lee NextAuth), cada una con su
 *   `origen`. `.env.example` documenta solo las de origen `persona`. Las de `plataforma` se nombran
 *   ahí como comentario, para que se sepa que existen, pero sin línea `NOMBRE=`.
 *
 * ── Y una sola lista de directorios ──
 *
 * El plan hacía que el test mirara `app, lib, components, auth.ts, proxy.ts, next.config.ts` y que
 * el comando de verificación mirara eso MÁS `scripts` y `apps`. Hoy no cambiaría nada, pero el
 * primer día que una variable se lea solo desde `scripts/`, el comando diría una cosa y el test
 * seguiría en verde. Acá hay una sola lista, `DIRS`, y es la ancha.
 */

const RAIZ = process.cwd()
const DIRS = ['app', 'lib', 'components', 'scripts', 'apps']
/**
 * El propio catálogo queda fuera del barrido.
 *
 * `variables.ts` lee las 21 con su nombre literal para poder reportar cuáles faltan. Si contara
 * como lector, toda variable del catálogo tendría lector por definición y la comprobación de
 * «variables fantasma» pasaría siempre, sin comprobar nada. Lo descubrió este mismo test, que se
 * puso rojo diciendo que AUTH_GOOGLE_ID ya tenía lector.
 */
const NO_CUENTAN_COMO_LECTOR = ['lib/operacion/variables.ts']
const SUELTOS = ['auth.ts', 'proxy.ts', 'next.config.ts', 'middleware.ts']
const EJEMPLO = join(RAIZ, '.env.example')

/** Sin comentarios: una variable nombrada en un comentario no la lee nadie. */
function soloCodigo(codigo: string): string {
  return codigo.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/[^\n]*$/gm, '')
}

function archivos(dir: string): string[] {
  const salida: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue
    if (esCopiaDeConflicto(e.name)) continue
    const ruta = join(dir, e.name)
    if (e.isDirectory()) salida.push(...archivos(ruta))
    // Los tests quedan fuera: nombran variables para probar que su ausencia se maneja bien.
    else if (/\.(ts|tsx|mjs|js)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
      const relativa = ruta.slice(RAIZ.length + 1).split(/[\\/]/).join('/')
      if (!NO_CUENTAN_COMO_LECTOR.includes(relativa)) salida.push(ruta)
    }
  }
  return salida
}

/** Las variables que el código de verdad lee. */
function leidasPorElCodigo(): Map<string, string[]> {
  const hallazgos = new Map<string, string[]>()
  const todos = [
    ...DIRS.filter(d => existsSync(join(RAIZ, d))).flatMap(d => archivos(join(RAIZ, d))),
    ...SUELTOS.map(f => join(RAIZ, f)).filter(existsSync),
  ]
  for (const ruta of todos) {
    for (const m of soloCodigo(readFileSync(ruta, 'utf8')).matchAll(/process\.env\.([A-Z0-9_]+)/g)) {
      const nombre = m[1]!
      hallazgos.set(nombre, [...(hallazgos.get(nombre) ?? []), ruta])
    }
  }
  return hallazgos
}

const leidas = leidasPorElCodigo()
const ejemplo = readFileSync(EJEMPLO, 'utf8')
/** Las que `.env.example` declara con una línea `NOMBRE=`, no las que solo menciona. */
const declaradasEnEjemplo = new Set((ejemplo.match(/^([A-Z0-9_]+)=/gm) ?? []).map(l => l.slice(0, -1)))

describe('el catálogo de variables de entorno', () => {
  it('el detector encuentra variables de verdad', () => {
    // Sin esto, todo lo de abajo pasaría por vacío si cambiara la forma de leer el entorno.
    expect(leidas.size).toBeGreaterThan(15)
  })

  it('toda variable que el código lee está en el catálogo', () => {
    const conocidas = new Set(VARIABLES.map(v => v.nombre))
    const huerfanas = [...leidas.keys()].filter(n => !conocidas.has(n)).sort()
    expect(
      huerfanas.map(n => `${n} (la lee ${leidas.get(n)![0]})`),
      `estas variables se leen y no están en lib/operacion/variables.ts. Una variable fuera del ` +
        `catálogo es una que nadie va a poner al montar el entorno, y todas acá fallan en silencio.`,
    ).toEqual([])
  })

  it('toda variable del catálogo la lee alguien, salvo las dos de NextAuth', () => {
    const excepciones = new Set<string>(SIN_LECTOR_EN_EL_CODIGO)
    const fantasmas = VARIABLES.filter(v => !leidas.has(v.nombre) && !excepciones.has(v.nombre))
    expect(
      fantasmas.map(v => v.nombre),
      `el catálogo nombra variables que ningún archivo lee. Si quedaron de algo que se borró, ` +
        `sacalas: documentar una variable muerta hace que la próxima persona la configure al pedo. ` +
        `(Eso le pasaba a N8N_API_KEY en .env.local.example.)`,
    ).toEqual([])
  })

  it('las dos de NextAuth siguen sin lector, que es por lo que están declaradas a mano', () => {
    // Si algún día el código las lee, la excepción sobra y hay que sacarla.
    for (const n of SIN_LECTOR_EN_EL_CODIGO) {
      expect(leidas.has(n), `${n} ya tiene lector: sacala de SIN_LECTOR_EN_EL_CODIGO`).toBe(false)
    }
  })

  it('.env.example declara todas las que pone una persona', () => {
    const faltan = DE_PERSONA.filter(v => !declaradasEnEjemplo.has(v.nombre)).map(v => v.nombre)
    expect(faltan, `.env.example no declara: ${faltan.join(', ')}`).toEqual([])
  })

  it('.env.example NO declara las que pone la plataforma', () => {
    const coladas = VARIABLES.filter(v => v.origen === 'plataforma' && declaradasEnEjemplo.has(v.nombre))
    expect(
      coladas.map(v => v.nombre),
      `las pone Vercel o Next. NODE_ENV en un archivo .env además hace que Next avise.`,
    ).toEqual([])
  })

  it('.env.example no trae ningún valor', () => {
    const conValor = (ejemplo.match(/^[A-Z0-9_]+=.+$/gm) ?? []).map(l => l.split('=')[0])
    expect(conValor, 'es un ejemplo: las líneas van vacías').toEqual([])
  })

  it('cada entrada dice quién la lee y qué se rompe', () => {
    for (const v of VARIABLES) {
      expect(v.lee.length, `${v.nombre}: falta decir quién la lee`).toBeGreaterThan(5)
      expect(v.rompe.length, `${v.nombre}: falta decir qué se rompe`).toBeGreaterThan(20)
    }
  })

  it('el archivo que dice leer cada variable existe', () => {
    for (const v of VARIABLES) {
      // El campo admite una nota entre paréntesis después de la ruta, y varias rutas separadas
      // por coma; se comprueba la primera, que es la que alguien va a abrir.
      const ruta = v.lee.split(',')[0]!.split(' ')[0]!.split(':')[0]!
      expect(existsSync(join(RAIZ, ruta)), `${v.nombre} dice que la lee ${ruta}, que no existe`).toBe(true)
    }
  })

  it('hay UN solo archivo de ejemplo', () => {
    // Antes había dos: `.env.example` (2 variables) y `.env.local.example` (16). El guardián solo
    // mira el primero, así que el segundo se pudrió sin que nadie lo notara: documentaba
    // `N8N_API_KEY`, que ningún archivo del repositorio lee. Dos fuentes de verdad y una vigilada
    // es cómo se llega a eso.
    const ejemplos = readdirSync(RAIZ).filter(f => /^\.env.*example$/.test(f))
    expect(ejemplos, 'el catálogo y .env.example son la fuente; un segundo ejemplo se desfasa solo').toEqual([
      '.env.example',
    ])
  })

  it('ninguna reclamable es opcional, y ninguna opcional es reclamable', () => {
    // ACCESO_PRUEBAS no debe estar en producción: pedirla sería pedir que enciendan el ingreso
    // con usuarios de prueba.
    expect(RECLAMABLES.every(v => v.siFalta !== 'opcional')).toBe(true)
    expect(RECLAMABLES.map(v => v.nombre)).not.toContain('ACCESO_PRUEBAS')
  })
})
