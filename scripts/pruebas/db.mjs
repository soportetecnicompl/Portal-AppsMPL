// npm run pruebas:db — levanta la base LOCAL de pruebas y genera `.env.pruebas.local`.
//
//   node scripts/pruebas/db.mjs            levanta (o reutiliza) la pila y aplica el seed
//   node scripts/pruebas/db.mjs --reiniciar borra la base local y la reconstruye desde cero
//   node scripts/pruebas/db.mjs --parar     detiene la pila y borra sus volúmenes
//
// ── Por qué una carpeta aparte (.pruebas/) y no `supabase/` directamente ──
// Las migraciones del repo NO se pueden aplicar tal cual con la CLI: varias comparten la misma
// versión (`20260821000000_*` son tres, `20260822000000_*` y `20260823000000_*` dos cada una) y la
// CLI guarda la versión como clave primaria de `supabase_migrations.schema_migrations`, así que la
// segunda revienta con "duplicate key". En producción se corrieron a mano y eso nunca importó.
//
// En vez de renombrar migraciones existentes (que es historia y no se toca), este script copia
// cada una a `.pruebas/supabase/migrations/` con un prefijo secuencial que conserva el orden
// lexicográfico original (`0001_20240101000000_init.sql`, ...). Los archivos de verificación que
// viven en la misma carpeta (`verificar-*.sql`, `contar-*.sql`) no tienen versión y se omiten,
// igual que los omitiría la CLI.
//
// También se genera un `config.toml` propio a partir del del repo, con otro `project_id` y otros
// puertos (553xx en vez de 543xx) para no chocar con otra pila local, y SIN seed automático: el
// seed de pruebas se aplica siempre explícitamente al final (es idempotente).

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  ARCHIVO_ENV,
  CONTENEDOR_DB,
  EXCLUIDOS,
  PROYECTO_LOCAL,
  PUERTO_APP,
  RAIZ,
  TRABAJO,
  esUrlLocal,
  exigirDocker,
  fallar,
  info,
  supabase,
} from './comun.mjs'

const ORIGEN = path.join(RAIZ, 'supabase')
const DESTINO = path.join(TRABAJO, 'supabase')
const SEED = path.join(ORIGEN, 'seed-pruebas.sql')

const modo = process.argv.includes('--parar')
  ? 'parar'
  : process.argv.includes('--reiniciar')
    ? 'reiniciar'
    : 'levantar'

/** Versión = dígitos antes del primer guion bajo. Lo mismo que exige la CLI. */
const CON_VERSION = /^(\d+)_.+\.sql$/

/**
 * @param {string[]} archivos nombres de `supabase/migrations/`
 * @returns {{ origen: string, destino: string }[]}
 */
export function planDeMigraciones(archivos) {
  return archivos
    .filter(a => CON_VERSION.test(a))
    .sort()
    .map((a, i) => ({ origen: a, destino: `${String(i + 1).padStart(4, '0')}_${a}` }))
}

export function configDePruebas(original) {
  let toml = original.replace(/^project_id\s*=.*$/m, `project_id = "${PROYECTO_LOCAL}"`)
  // 543xx → 553xx: toda la pila se corre de rango de una vez.
  toml = toml.replace(/\b543(\d\d)\b/g, '553$1')
  toml = toml.replace(/^site_url\s*=.*$/m, `site_url = "http://localhost:${PUERTO_APP}"`)
  toml = toml.replace(/^additional_redirect_urls\s*=.*$/m, 'additional_redirect_urls = []')
  // Sin seed automático: se aplica explícitamente (y siempre) al final.
  toml = toml.replace(/\n\[db\.seed\][\s\S]*?(?=\n\[|$)/, '')
  toml = toml.replace(/(\n\[db\.pooler\])/, '\n[db.seed]\nenabled = false\n$1')
  return (
    '# GENERADO por scripts/pruebas/db.mjs a partir de supabase/config.toml. No editar: se\n' +
    '# sobrescribe en cada corrida. SOLO para la base local de pruebas.\n' +
    toml
  )
}

function prepararCarpeta() {
  fs.mkdirSync(path.join(DESTINO, 'migrations'), { recursive: true })

  const config = fs.readFileSync(path.join(ORIGEN, 'config.toml'), 'utf8')
  fs.writeFileSync(path.join(DESTINO, 'config.toml'), configDePruebas(config))

  // Se rehace la carpeta entera: una migración borrada del repo no puede quedar viva acá.
  const carpeta = path.join(DESTINO, 'migrations')
  for (const a of fs.readdirSync(carpeta)) fs.rmSync(path.join(carpeta, a))
  const plan = planDeMigraciones(fs.readdirSync(path.join(ORIGEN, 'migrations')))
  for (const { origen, destino } of plan) {
    fs.copyFileSync(path.join(ORIGEN, 'migrations', origen), path.join(carpeta, destino))
  }
  info(`${plan.length} migraciones copiadas a .pruebas/supabase/migrations`)
}

function estaCorriendo() {
  const r = spawnSync('docker', ['ps', '--filter', `name=^${CONTENEDOR_DB}$`, '--format', '{{.Names}}'], {
    encoding: 'utf8',
  })
  return r.status === 0 && r.stdout.trim() === CONTENEDOR_DB
}

function aplicarSeed() {
  if (!fs.existsSync(SEED)) fallar(`No existe ${path.relative(RAIZ, SEED)}`)
  info('Aplicando supabase/seed-pruebas.sql ...')
  const r = spawnSync(
    'docker',
    ['exec', '-i', CONTENEDOR_DB, 'psql', '-v', 'ON_ERROR_STOP=1', '-q', '-U', 'postgres', '-d', 'postgres'],
    { input: fs.readFileSync(SEED), stdio: ['pipe', 'inherit', 'inherit'] },
  )
  if (r.status !== 0) fallar('El seed de pruebas falló (ver el error de psql arriba).')
}

/** Lee `supabase status -o env`. Son claves LOCALES de la pila de Docker, no de producción. */
function leerEstado() {
  const r = supabase(['status', '-o', 'env'], { capturar: true })
  if (r.status !== 0) fallar(`supabase status falló:\n${r.stderr}`)
  const vars = {}
  for (const linea of r.stdout.split(/\r?\n/)) {
    const m = /^([A-Z_]+)="?(.*?)"?$/.exec(linea.trim())
    if (m) vars[m[1]] = m[2]
  }
  return vars
}

function escribirEnv(estado) {
  const url = estado.API_URL
  const anon = estado.ANON_KEY ?? estado.PUBLISHABLE_KEY
  const servicio = estado.SERVICE_ROLE_KEY ?? estado.SECRET_KEY
  if (!esUrlLocal(url)) fallar(`La URL de la API no es local (${url}): no se genera nada.`)
  if (!anon || !servicio) fallar('supabase status no devolvió ANON_KEY / SERVICE_ROLE_KEY.')

  // AUTH_SECRET propio de esta máquina: se conserva entre corridas para no cerrar las sesiones.
  let secreto = crypto.randomBytes(32).toString('base64url')
  if (fs.existsSync(ARCHIVO_ENV)) {
    const previo = /^AUTH_SECRET=(.+)$/m.exec(fs.readFileSync(ARCHIVO_ENV, 'utf8'))
    if (previo) secreto = previo[1].trim()
  }

  const contenido = [
    '# GENERADO por `npm run pruebas:db`. SOLO LOCAL: claves de la pila de Docker de esta máquina.',
    '# Git-ignorado. No copiar a Vercel ni a ningún otro lado. Ver docs/pruebas-local.md.',
    `NEXT_PUBLIC_SUPABASE_URL=${url}`,
    `NEXT_PUBLIC_SUPABASE_ANON_KEY=${anon}`,
    `SUPABASE_SERVICE_ROLE_KEY=${servicio}`,
    'ACCESO_PRUEBAS=1',
    `AUTH_SECRET=${secreto}`,
    `AUTH_URL=http://localhost:${PUERTO_APP}`,
    'AUTH_TRUST_HOST=true',
    '# Google no se usa en local, pero el provider exige valores para construirse.',
    'AUTH_GOOGLE_ID=pruebas-local-sin-google',
    'AUTH_GOOGLE_SECRET=pruebas-local-sin-google',
    '',
  ].join('\n')
  fs.writeFileSync(ARCHIVO_ENV, contenido)
  info(`Escrito ${path.basename(ARCHIVO_ENV)} (API ${url})`)
}

/**
 * El aviso que se imprime SIEMPRE al terminar. Va en un recuadro para que no se pierda en el log:
 * la CLI publica los puertos en todas las interfaces y la clave de Postgres es la de siempre.
 */
export function avisoDeRed() {
  const lineas = [
    'ATENCIÓN: LA BASE DE PRUEBAS QUEDA ABIERTA A LA RED LOCAL',
    '',
    'Supabase local publica sus puertos en TODAS las interfaces de esta máquina:',
    '  55321  API          55322  Postgres (usuario/clave: postgres/postgres)',
    '  55323  Studio       (y el resto de 55320-55329)',
    'Cualquier equipo de la red local puede conectarse con esa clave conocida.',
    'Es SOLO para datos falsos: nunca cargues aquí datos reales.',
    '',
    'Al terminar de probar:      npm run pruebas:db:parar',
    'Para bloquearlos mientras:  npm run pruebas:db:cerrar-red',
    '  (PowerShell COMO ADMINISTRADOR; se quita con npm run pruebas:db:abrir-red)',
  ]
  const ancho = Math.max(...lineas.map(l => l.length)) + 2
  const borde = '#'.repeat(ancho + 4)
  return ['', borde, ...lineas.map(l => `# ${l.padEnd(ancho)} #`), borde, ''].join('\n')
}

function main() {
  exigirDocker()

  if (modo === 'parar') {
    if (!fs.existsSync(path.join(DESTINO, 'config.toml'))) {
      info('No hay carpeta .pruebas: no hay nada que parar.')
      return
    }
    const r = supabase(['stop', '--no-backup'])
    process.exit(r.status ?? 1)
  }

  prepararCarpeta()

  if (modo === 'reiniciar' && estaCorriendo()) {
    info('Reconstruyendo la base local desde las migraciones (supabase db reset --local) ...')
    let r = supabase(['db', 'reset', '--local', '--no-seed'])
    if (r.status !== 0) {
      // Visto en la verificación: el primer reset a veces falla en "Initialising schema" con
      // "error running container: exit 1" y el segundo, idéntico, pasa. Un reintento, no más.
      info('supabase db reset falló; se reintenta una vez ...')
      r = supabase(['db', 'reset', '--local', '--no-seed'])
    }
    if (r.status !== 0) fallar('supabase db reset falló dos veces (ver arriba). Probá pruebas:db:parar y pruebas:db.')
  } else if (!estaCorriendo()) {
    info('Levantando la pila local de Supabase (la primera vez descarga imágenes: puede tardar) ...')
    const r = supabase(['start', '-x', EXCLUIDOS.join(',')])
    if (r.status !== 0) {
      fallar(
        'supabase start falló (ver arriba). Si fue una migración, corré `npm run pruebas:db -- --parar` ' +
          'y volvé a intentar; si el puerto está ocupado, revisá `docker ps`.',
      )
    }
  } else {
    info('La pila ya estaba corriendo: se reutiliza (para empezar de cero: --reiniciar).')
  }

  aplicarSeed()
  escribirEnv(leerEstado())
  info(`Listo. Ahora: npm run pruebas:dev  →  http://localhost:${PUERTO_APP}`)
  console.warn(avisoDeRed())
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
