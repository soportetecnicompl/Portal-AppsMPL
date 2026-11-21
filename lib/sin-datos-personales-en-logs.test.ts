import { describe, it, expect } from 'vitest'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { esCopiaDeConflicto } from './copias-de-conflicto'

/**
 * Lo que se imprime a la consola sale del servidor.
 *
 * En Vercel, un `console.error` queda en los logs de la plataforma, con la retención y el acceso
 * que esos logs tengan, y fuera de todo control de acceso del portal. Así que un nombre, un correo
 * o un diagnóstico impreso ahí es una copia de ese dato en un lugar que el módulo ya no gobierna.
 *
 * Este guardián es la regla, verificada. Por módulo declarado:
 *
 *  1. El ÚNICO archivo con `console` es su registro, más las excepciones declaradas con su motivo.
 *  2. Ni ahí se nombra un identificador que lleve datos de una persona.
 *
 * El modelo es `lib/rrhh/casos/registro.ts`, que fue el primero que tomó este compromiso, y la
 * forma de este test está calcada de `lib/rrhh/casos/aislamiento.test.ts`.
 *
 * ── Cómo crece ──
 * `MODULOS` arranca con `lib/reclamos` (tarea A7 del plan maestro). La tarea A1 agrega el camino
 * del cron de avisos de RRHH. Agregar un módulo acá es declarar que su consola está bajo esta
 * regla; no agregarlo no lo exime, solo significa que nadie lo revisó todavía.
 */

interface Modulo {
  nombre: string
  /** Un directorio entero, o una lista de archivos cuando el camino cruza varios módulos. */
  dir?: string
  archivos?: string[]
  registro: string
  /** Cuántas consolas tiene su registro. Declarado para que no se agregue una cuarta sin que se note. */
  consolasDelRegistro: number
  excepciones: Record<string, string>
}

const MODULOS: Modulo[] = [
  {
    nombre: 'reclamos',
    dir: 'lib/reclamos',
    registro: 'lib/reclamos/registro.ts',
    consolasDelRegistro: 1,
    excepciones: {
      'lib/reclamos/copiar-datos.ts':
        'avisa que falta NEXT_PUBLIC_SALESFORCE_LIGHTNING_URL. Es un aviso de configuración: ' +
        'no nombra ni un dato de nadie, y sin él nadie entiende por qué no sale el enlace al Case.',
    },
  },
  {
    // El camino del cron diario cruza tres archivos de dos módulos, así que va por lista y no por
    // directorio: `lib/rrhh` entero tiene 72 consolas y no todas están bajo esta regla todavía.
    nombre: 'el cron diario de avisos',
    archivos: [
      'app/api/rrhh/avisos-diarios/route.ts',
      'lib/rrhh/avisos-server.ts',
      'lib/rrhh/notificaciones-server.ts',
    ],
    registro: 'lib/rrhh/registro-avisos.ts',
    // registrarFallo, registrarConteo y registrarEnviosFallidos.
    consolasDelRegistro: 3,
    excepciones: {
      'lib/rrhh/notificaciones-server.ts':
        'avisa que el correo quedó deshabilitado por configuración faltante (RESEND_API_KEY o ' +
        'CORREO_REMITENTE). Es texto fijo sobre variables de entorno: no nombra a nadie, y sin ' +
        'él una corrida que no manda ni un correo se ve igual que una que los mandó todos.',
    },
  },
]

/**
 * Identificadores que, impresos, llevan datos de una persona.
 *
 * `nombre` entra por el caso que originó esto: hasta el 2026-11-20, dos `console.error` de
 * `lib/reclamos/actions.ts` imprimían el NOMBRE ORIGINAL del adjunto médico. Nadie sube
 * «documento.pdf».
 *
 * `.message` entra porque un error de PostgREST puede traer la fila entera: el texto
 * «Failing row contains (...)» incluye los valores que se intentaron escribir.
 */
const PROHIBIDOS = [
  { patron: /\.message\b/, porque: 'un error de PostgREST puede traer la fila entera' },
  { patron: /\bnombre\b/, porque: 'el nombre de una persona, o el de un archivo que la nombra' },
  { patron: /\bemail\b|\bcorreo\b/, porque: 'una dirección de correo' },
  { patron: /\bdestinatario\b/, porque: 'a quién se le mandó' },
  { patron: /\bfallidos\b|\bomitidos\b/, porque: 'listas que traen nombre y correo adentro' },
  { patron: /\bidentidad\b/, porque: 'el número de identidad' },
  { patron: /\bdiagnostico\b|\bdiagnóstico\b/i, porque: 'información de salud' },
]

/** Quita comentarios: lo que dice un comentario no se imprime. */
function soloCodigo(codigo: string): string {
  return codigo.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/[^\n]*$/gm, '')
}

/**
 * Lo que una línea de consola de verdad IMPRIME, sin la prosa del mensaje.
 *
 * La regla mira variables, no palabras. Sin esto, `console.warn('correo deshabilitado')` cae por
 * la palabra «correo» y `console.error('envíos fallidos: …')` por «fallidos», que son dos falsos
 * positivos reales que aparecieron al escribir esto. Lo que importa es si se interpola o se pasa
 * un identificador que lleva datos de alguien.
 *
 * Deja: lo de adentro de cada `${...}`, y los argumentos después del primero.
 * Saca: el contenido de las comillas simples y dobles, y la parte literal de las plantillas.
 */
export function soloExpresiones(linea: string): string {
  const interpolado = [...linea.matchAll(/\$\{([^}]*)\}/g)].map(m => m[1]).join(' ')
  const sinPlantillas = linea.replace(/`[^`]*`/g, '``')
  const sinComillas = sinPlantillas.replace(/'[^']*'/g, "''").replace(/"[^"]*"/g, '""')
  return `${interpolado} ${sinComillas}`
}

/** Las líneas con un `console.` y lo que les sigue hasta cerrar el paréntesis de esa línea. */
function llamadasAConsola(codigo: string): string[] {
  return soloCodigo(codigo)
    .split(/\r?\n/)
    .filter(l => /\bconsole\s*\./.test(l))
}

async function archivosDe(mod: Modulo): Promise<string[]> {
  if (mod.archivos) return [...mod.archivos, mod.registro]
  return [...(await fuentes(mod.dir!)), mod.registro].filter((v, i, a) => a.indexOf(v) === i)
}

async function fuentes(dir: string): Promise<string[]> {
  const entradas = await readdir(dir, { withFileTypes: true })
  const salida: string[] = []
  for (const e of entradas) {
    if (esCopiaDeConflicto(e.name)) continue
    const ruta = join(dir, e.name)
    if (e.isDirectory()) salida.push(...(await fuentes(ruta)))
    // Los tests quedan fuera: nombran estas cosas justamente para comprobar que no se usan.
    else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name))
      salida.push(relative('.', ruta).split(sep).join('/'))
  }
  return salida
}

describe('el detector, con casos sintéticos', () => {
  it('encuentra una llamada a la consola', () => {
    expect(llamadasAConsola("console.error('x')")).toHaveLength(1)
    expect(llamadasAConsola('console.warn(a)\nconsole.info(b)')).toHaveLength(2)
  })

  it('no cuenta un comentario que nombra la consola', () => {
    expect(llamadasAConsola('// acá iría un console.error(e)')).toHaveLength(0)
    expect(llamadasAConsola('/* console.error(e) */')).toHaveLength(0)
  })

  it('los prohibidos cazan lo que tienen que cazar', () => {
    const cae = (l: string) => PROHIBIDOS.some(p => p.patron.test(soloExpresiones(l)))
    expect(cae("console.error('x', error.message)")).toBe(true)
    expect(cae('console.error(`adjunto ${a.nombre}`)')).toBe(true)
    expect(cae("console.error('[avisos] envíos fallidos', fallidos)")).toBe(true)
    expect(cae('console.error(`a ${destinatario}`)')).toBe(true)
  })

  /**
   * Los dos falsos positivos que aparecieron al escribir este guardián. La regla mira la VARIABLE
   * que se imprime, no las palabras del mensaje: si vuelve a mirar el texto, estos dos caen y el
   * guardián empieza a pedir que se reescriban mensajes que no tienen ningún dato de nadie.
   */
  it('no cae por una palabra del mensaje', () => {
    const cae = (l: string) => PROHIBIDOS.some(p => p.patron.test(soloExpresiones(l)))
    expect(cae('console.warn(`[notificaciones] correo deshabilitado: ${config.error}`)')).toBe(false)
    expect(cae('console.error(`[avisos] envíos fallidos: total=${total} ${desglose}`)')).toBe(false)
    expect(cae("console.error(`[casos] falló: ${etapa}`)")).toBe(false)
  })
})

describe.each(MODULOS)('la consola de $nombre no lleva datos personales', mod => {
  it('el único archivo con console es su registro', async () => {
    const malos: string[] = []
    for (const f of await archivosDe(mod)) {
      if (f === mod.registro || f in mod.excepciones) continue
      if (/\bconsole\s*\./.test(soloCodigo(await readFile(f, 'utf8')))) malos.push(f)
    }
    expect(
      malos,
      `estos archivos de ${mod.dir} imprimen a la consola sin pasar por ${mod.registro}:\n` +
        `${malos.join('\n')}\n\nLo que se imprime sale del servidor y queda fuera del control de ` +
        `acceso del módulo. Usá registrarFallo(), o declarálo como excepción con su motivo.`,
    ).toEqual([])
  })

  it('ninguna llamada a la consola nombra un identificador con datos de una persona', async () => {
    const malos: string[] = []
    for (const f of await archivosDe(mod)) {
      for (const linea of llamadasAConsola(await readFile(f, 'utf8'))) {
        const impreso = soloExpresiones(linea)
        for (const p of PROHIBIDOS) {
          if (p.patron.test(impreso)) malos.push(`${f}: ${p.porque}\n      ${linea.trim()}`)
        }
      }
    }
    expect(malos, `\n${malos.join('\n')}`).toEqual([])
  })

  it('el registro tiene exactamente las consolas que declara', async () => {
    const codigo = soloCodigo(await readFile(mod.registro, 'utf8'))
    // Se cuentan ocurrencias, no líneas: dos `console` en una misma línea también fallan.
    expect(
      codigo.match(/\bconsole\s*\./g) ?? [],
      `${mod.registro} declara ${mod.consolasDelRegistro} consola(s). Si agregaste una, decilo acá ` +
        `y explicá en el archivo qué imprime: el punto de tener un solo registro es que se pueda leer entero.`,
    ).toHaveLength(mod.consolasDelRegistro)
  })

  it('toda excepción nombra un archivo que existe y dice por qué', async () => {
    const todos = await archivosDe(mod)
    for (const [ruta, motivo] of Object.entries(mod.excepciones)) {
      expect(todos, `la excepción de ${ruta} apunta a un archivo que no existe`).toContain(ruta)
      expect(motivo.length, `la excepción de ${ruta} no explica por qué`).toBeGreaterThan(40)
    }
  })
})
