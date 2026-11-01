// Piezas compartidas de los scripts del acceso de pruebas SOLO LOCAL.
//
// Estos scripts NUNCA leen ni imprimen secretos de producción: no abren `.env.local` (salvo para
// conocer los NOMBRES de sus variables y neutralizarlos, ver dev.mjs) y no hablan con ningún
// proyecto remoto de Supabase. La CLI siempre corre con `--workdir .pruebas`, una carpeta generada
// y git-ignorada que no está enlazada a ningún proyecto (`supabase link` nunca se ejecutó ahí), y
// los comandos de base van siempre con `--local`.

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

/** Carpeta de trabajo de la CLI: generada, git-ignorada, descartable. */
export const TRABAJO = path.join(RAIZ, '.pruebas')

/** El archivo de variables que generan los scripts. Git-ignorado por la regla `.env*`. */
export const ARCHIVO_ENV = path.join(RAIZ, '.env.pruebas.local')

/** Versión EXACTA de la CLI: que una versión nueva no cambie el comportamiento sin avisar. */
export const CLI_SUPABASE = 'supabase@2.121.0'

/** Nombre del proyecto local. Distinto del de `supabase/config.toml` para no pisar otra pila. */
export const PROYECTO_LOCAL = 'portal-pruebas-local'

/** Puerto de `next dev`. Fuera de los rangos que Windows reserva (50000-50059, 51221-51820, ...). */
export const PUERTO_APP = 3100

/** Contenedores que no hacen falta para probar el portal: menos imágenes, menos RAM. */
export const EXCLUIDOS = ['edge-runtime', 'logflare', 'vector', 'imgproxy', 'supavisor', 'mailpit']

/**
 * Mismo criterio que `esUrlLocal` de `lib/auth/acceso-pruebas.ts`. Está duplicado a propósito: los
 * scripts corren con Node puro y no pueden importar TypeScript con los alias del proyecto. Si se
 * cambia uno, se cambia el otro (los dos tienen tests: este en `scripts-pruebas.test.ts`).
 */
export function esUrlLocal(crudo) {
  if (typeof crudo !== 'string' || crudo.trim() === '') return false
  let url
  try {
    url = new URL(crudo)
  } catch {
    return false
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (url.username !== '' || url.password !== '') return false
  return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
}

export function fallar(mensaje) {
  console.error(`\n[pruebas] ERROR: ${mensaje}\n`)
  process.exit(1)
}

export function info(mensaje) {
  console.log(`[pruebas] ${mensaje}`)
}

/** Corta con un mensaje claro si Docker no responde. Es el fallo más común y el menos explícito. */
export function exigirDocker() {
  const r = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8', shell: false })
  if (r.error || r.status !== 0) {
    fallar(
      'Docker no está corriendo (o no está instalado). Abrí Docker Desktop, esperá a que diga ' +
        '"Engine running" y volvé a correr el comando.',
    )
  }
  return r.stdout.trim()
}

/**
 * Corre la CLI de Supabase SIEMPRE contra la carpeta de pruebas. Va por la shell porque en Windows
 * `npx` es un `.cmd`; la línea se arma acá con argumentos constantes de estos scripts (nunca con
 * entrada de nadie) y la ruta de trabajo entre comillas por si tiene espacios.
 */
export function supabase(args, { capturar = false } = {}) {
  const linea = ['npx', '--yes', CLI_SUPABASE, ...args, '--workdir', `"${TRABAJO}"`].join(' ')
  return spawnSync(linea, {
    cwd: RAIZ,
    encoding: 'utf8',
    stdio: capturar ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    shell: true,
  })
}

/** Nombre del contenedor de Postgres que crea la CLI para este proyecto. */
export const CONTENEDOR_DB = `supabase_db_${PROYECTO_LOCAL}`
