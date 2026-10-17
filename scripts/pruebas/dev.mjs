// npm run pruebas:dev — arranca `next dev` en el puerto 3100 contra la base LOCAL de pruebas.
//
// Lee `.env.pruebas.local` (lo genera `npm run pruebas:db`) y se lo pasa a Next como variables del
// proceso, que en Next GANAN sobre los archivos `.env*`.
//
// ── Por qué se neutralizan los `.env*` del directorio ──
// Next carga solo `.env`, `.env.local`, `.env.development` y `.env.development.local`. En el repo
// principal `.env.local` tiene las claves de PRODUCCIÓN (Resend, n8n, la cuenta de servicio de
// Google...). Si no se hiciera nada, un `next dev` de pruebas mandaría correos reales o llamaría a
// webhooks reales. Por eso este script averigua los NOMBRES de las variables de esos archivos (los
// valores ni se guardan ni se imprimen) y se las pasa a Next VACÍAS: una variable ya definida en
// el proceso, aunque sea vacía, no la pisa el archivo. Las de Supabase se reemplazan por las locales.
//
// Si alguno de esos archivos —o el shell— define VERCEL o VERCEL_ENV (`vercel env pull` las escribe), el acceso de
// pruebas quedaría apagado por diseño: el script lo dice y no arranca. Usá un worktree sin `.env.local`.

import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { ARCHIVO_ENV, CONTENEDOR_DB, PUERTO_APP, RAIZ, esUrlLocal, fallar, info } from './comun.mjs'

/** Los archivos que `next dev` carga solo. `.env.pruebas.local` NO es uno de ellos. */
export const ARCHIVOS_QUE_CARGA_NEXT = ['.env', '.env.local', '.env.development', '.env.development.local']

/** Variables con efecto fuera de la máquina: se vacían SIEMPRE, estén o no en algún archivo. */
export const SIEMPRE_VACIAS = [
  'RESEND_API_KEY',
  'CORREO_REMITENTE',
  'GOOGLE_SA_EMAIL',
  'GOOGLE_SA_PRIVATE_KEY',
  'N8N_WEBHOOK_SECRET',
  'IT_MANAGER_WEBHOOK_URL',
  'IT_MANAGER_WEBHOOK_TOKEN',
  'RECLAMO_GM_WEBHOOK_URL',
  'CONSULTAR_POLIZAS_URL',
  'CRON_SECRET',
  'NEXTAUTH_URL',
  'VERCEL_PROJECT_PRODUCTION_URL',
  'NEXT_PUBLIC_SALESFORCE_LIGHTNING_URL',
]

/**
 * Solo la interfaz de loopback. `next dev` escucha por defecto en TODAS las interfaces, y un login
 * sin contraseña no puede quedar a la vista de la red de la oficina.
 */
export const HOST_APP = '127.0.0.1'

/** Solo los NOMBRES de un archivo .env. El valor no se captura. */
export function nombresDeEnv(texto) {
  const nombres = new Set()
  for (const linea of texto.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(linea)
    if (m) nombres.add(m[1])
  }
  return nombres
}

/** `CLAVE=valor` por línea; sin comillas ni expansión: es un archivo que generamos nosotros. */
export function leerEnvPropio(texto) {
  const vars = {}
  for (const linea of texto.split(/\r?\n/)) {
    if (/^\s*#/.test(linea) || !linea.includes('=')) continue
    const i = linea.indexOf('=')
    vars[linea.slice(0, i).trim()] = linea.slice(i + 1).trim()
  }
  return vars
}

/**
 * El entorno del `next dev` de pruebas: el del proceso, con los nombres de los `.env*` del
 * directorio vaciados, las variables de efecto externo vaciadas y encima lo de `.env.pruebas.local`.
 */
export function entornoDePruebas(base, nombresAjenos, propio) {
  const env = { ...base }
  for (const n of [...nombresAjenos, ...SIEMPRE_VACIAS]) env[n] = ''
  // Una URL de Supabase vacía apagaría el guard (y rompería el cliente): va la local.
  env.SUPABASE_URL = propio.NEXT_PUBLIC_SUPABASE_URL
  // Fuera de lo propio, lo que no se puede vaciar: estas tienen que estar INDEFINIDAS.
  delete env.VERCEL
  delete env.VERCEL_ENV
  delete env.NODE_ENV
  return { ...env, ...propio }
}

/**
 * Por qué no se arranca, o null. VERCEL/VERCEL_ENV tienen que estar INDEFINIDAS para que el guard se
 * encienda: si vienen del shell o de un `.env*`, en vez de borrarlas en silencio se avisa, porque
 * quiere decir que este no es un entorno de pruebas local.
 */
export function motivoParaNoArrancar(envShell, nombresAjenos) {
  const enShell = ['VERCEL', 'VERCEL_ENV'].filter(n => envShell[n] !== undefined)
  if (enShell.length > 0) {
    return (
      `${enShell.join(' y ')} está definida en el shell. Con eso el acceso de pruebas queda apagado a ` +
      `propósito. Abrí una terminal nueva sin esa variable (o quitala: en PowerShell ` +
      `Remove-Item Env:${enShell[0]}; en Git Bash unset ${enShell[0]}) y volvé a correr pruebas:dev.`
    )
  }
  if (nombresAjenos.has('VERCEL') || nombresAjenos.has('VERCEL_ENV')) {
    return (
      'Un .env* de este directorio define VERCEL o VERCEL_ENV (lo escribe `vercel env pull`). Con eso ' +
      'el acceso de pruebas queda apagado a propósito. Corré pruebas:dev desde un worktree sin .env.local.'
    )
  }
  return null
}

function main() {
  if (!fs.existsSync(ARCHIVO_ENV)) fallar('No existe .env.pruebas.local. Corré primero: npm run pruebas:db')
  const propio = leerEnvPropio(fs.readFileSync(ARCHIVO_ENV, 'utf8'))

  if (propio.ACCESO_PRUEBAS !== '1') fallar('.env.pruebas.local no tiene ACCESO_PRUEBAS=1. Regeneralo con npm run pruebas:db')
  if (!esUrlLocal(propio.NEXT_PUBLIC_SUPABASE_URL)) {
    fallar('La URL de Supabase de .env.pruebas.local no es de esta máquina. Regeneralo con npm run pruebas:db')
  }

  const ps = spawnSync('docker', ['ps', '--filter', `name=^${CONTENEDOR_DB}$`, '--format', '{{.Names}}'], {
    encoding: 'utf8',
  })
  if (ps.error || ps.status !== 0) fallar('Docker no está corriendo. Abrí Docker Desktop y corré npm run pruebas:db')
  if (ps.stdout.trim() !== CONTENEDOR_DB) fallar('La base local de pruebas no está corriendo. Corré: npm run pruebas:db')

  const ajenos = new Set()
  for (const archivo of ARCHIVOS_QUE_CARGA_NEXT) {
    const ruta = path.join(RAIZ, archivo)
    if (!fs.existsSync(ruta)) continue
    for (const n of nombresDeEnv(fs.readFileSync(ruta, 'utf8'))) ajenos.add(n)
    info(`${archivo} existe: sus variables se pasan VACÍAS a Next (no se lee ni se muestra ningún valor).`)
  }
  const motivo = motivoParaNoArrancar(process.env, ajenos)
  if (motivo) fallar(motivo)
  // Las de Supabase las reemplaza lo propio; TZ no tiene efecto externo y vaciarla cambiaría la hora.
  for (const n of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'TZ']) ajenos.delete(n)

  const env = entornoDePruebas(process.env, ajenos, propio)
  info(`Arrancando next dev en http://localhost:${PUERTO_APP} (solo ${HOST_APP}) contra ${propio.NEXT_PUBLIC_SUPABASE_URL}`)
  const next = spawn(process.execPath, [path.join(RAIZ, 'node_modules', 'next', 'dist', 'bin', 'next'), 'dev', '-p', String(PUERTO_APP), '-H', HOST_APP], {
    cwd: RAIZ,
    env,
    stdio: 'inherit',
  })
  next.on('exit', code => process.exit(code ?? 0))
  for (const senal of ['SIGINT', 'SIGTERM']) process.on(senal, () => next.kill(senal))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
