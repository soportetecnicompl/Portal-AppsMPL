// Verificación de punta a punta del acceso de pruebas, contra un servidor que ya está corriendo.
//
//   node scripts/pruebas/verificar.mjs --modo activo  [--base http://localhost:3100]
//   node scripts/pruebas/verificar.mjs --modo apagado [--base http://localhost:3101]
//
// "activo": la pantalla ofrece los ocho usuarios, cada uno abre sesión por el endpoint de
// credenciales de NextAuth y ve lo que su rol debe ver (y no lo que no). Los correos ajenos a la
// lista cerrada no entran.
// "apagado": la pantalla no dice nada del acceso de pruebas, /api/auth/providers es solo Google y
// el endpoint de credenciales no abre sesión para nadie.
//
// Solo habla con la URL de --base, que tiene que ser de esta máquina.

import { esUrlLocal } from './comun.mjs'

const args = process.argv.slice(2)
const valor = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d)
const MODO = valor('--modo', 'activo')
const BASE = valor('--base', 'http://localhost:3100')
if (!esUrlLocal(BASE)) {
  console.error(`--base tiene que ser local: ${BASE}`)
  process.exit(2)
}

let fallos = 0
let pasos = 0
function comprobar(ok, mensaje) {
  pasos++
  if (ok) console.log(`  OK   ${mensaje}`)
  else {
    fallos++
    console.log(`  FALLA ${mensaje}`)
  }
}

/** Un frasco de cookies mínimo: nombre → valor, sin dominio ni ruta (todo es la misma base). */
class Frasco {
  cookies = new Map()
  guardar(res) {
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [par] = c.split(';')
      const i = par.indexOf('=')
      const nombre = par.slice(0, i).trim()
      const v = par.slice(i + 1).trim()
      if (/max-age=0|expires=thu, 01 jan 1970/i.test(c) || v === '') this.cookies.delete(nombre)
      else this.cookies.set(nombre, v)
    }
  }
  cabecera() {
    return [...this.cookies].map(([n, v]) => `${n}=${v}`).join('; ')
  }
  tieneSesion() {
    return [...this.cookies.keys()].some(n => /session-token/.test(n))
  }
}

async function pedir(frasco, ruta, init = {}) {
  const res = await fetch(new URL(ruta, BASE), {
    ...init,
    redirect: 'manual',
    headers: { ...(init.headers ?? {}), cookie: frasco.cabecera() },
  })
  frasco.guardar(res)
  return res
}

/** GET siguiendo redirecciones a mano (para no perder cookies). Devuelve la ruta final y el HTML. */
async function abrir(frasco, ruta) {
  let actual = ruta
  for (let i = 0; i < 8; i++) {
    const res = await pedir(frasco, actual)
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      const destino = new URL(res.headers.get('location'), BASE)
      if (!esUrlLocal(destino.href)) return { ruta: destino.href, status: res.status, html: '' }
      actual = destino.pathname + destino.search
      continue
    }
    const html = await res.text()
    // Un redirect() de un server component que ya empezó a transmitir no llega como 307: llega
    // dentro del HTML (`NEXT_REDIRECT;replace;/ruta;307;`) y lo ejecuta el navegador. Se sigue igual.
    const enHtml = /NEXT_REDIRECT;(?:replace|push);([^;"]+);30[78];/.exec(html)
    if (res.status === 200 && enHtml) {
      actual = enHtml[1]
      continue
    }
    return { ruta: new URL(actual, BASE).pathname, status: res.status, html }
  }
  return { ruta: actual, status: 0, html: '' }
}

async function iniciarSesion(email) {
  const frasco = new Frasco()
  const csrf = await (await pedir(frasco, '/api/auth/csrf')).json()
  const cuerpo = new URLSearchParams({ csrfToken: csrf.csrfToken, email, callbackUrl: `${BASE}/portales` })
  const res = await pedir(frasco, '/api/auth/callback/credentials', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: cuerpo.toString(),
  })
  const sesion = await (await pedir(frasco, '/api/auth/session')).json().catch(() => null)
  return { frasco, status: res.status, location: res.headers.get('location') ?? '', sesion }
}

const USUARIOS = ['admin', 'analista', 'jefatura', 'colab1', 'colab2', 'auditor', 'superadmin', 'receptor'].map(
  u => `${u}@prueba.local`,
)

/** Qué tiene que ver cada rol. `ve`: textos que DEBEN estar; `noVe`: que NO; `fuera`: rutas que lo sacan. */
const ESPERADO = {
  'admin@prueba.local': {
    paginas: {
      '/portales/rrhh/colaboradores': { ve: ['Colaborador Uno', 'Colaborador Dos', 'Analista'] },
      '/portales/rrhh/tramites': { ve: ['Constancia de trabajo con sueldo', 'matrimonio'] },
      '/portales/rrhh/analitica': {},
    },
  },
  // MPL + AISA sin consolidado: el ámbito por defecto es la primera por nombre (AISA Asistencias).
  'analista@prueba.local': {
    paginas: {
      '/portales/rrhh/colaboradores': { ve: ['Prueba AISA'], noVe: ['Colaborador Uno'] },
      '/portales/rrhh/tramites': { ve: ['Constancia de trabajo con sueldo'] },
      '/portales/rrhh/analitica': {},
    },
  },
  'jefatura@prueba.local': {
    paginas: {
      '/portales/rrhh/colaboradores': { ve: ['Colaborador Uno', 'Colaborador Dos'], noVe: ['Analista Prueba'] },
    },
    fuera: ['/portales/rrhh/tramites', '/portales/rrhh/analitica'],
  },
  'colab1@prueba.local': {
    paginas: {
      // Mi expediente lleva a la ficha propia.
      '/portales/rrhh/mi-expediente': {
        destino: '/portales/rrhh/colaboradores/e0000000-0000-4000-8000-000000000004',
        ve: ['Colaborador Uno', '0000-1996-00004', 'HNL'],
      },
      '/portales/rrhh/mis-tramites': { ve: ['Actualizar mi cuenta bancaria'], noVe: ['Me caso'] },
      // La ruta no está en su menú pero existe: el alcance 'propio' la deja con una sola fila.
      '/portales/rrhh/colaboradores': { ve: ['Colaborador Uno'], noVe: ['Colaborador Dos', 'Prueba RRHH'] },
    },
    fuera: ['/portales/rrhh/tramites', '/portales/rrhh/analitica'],
  },
  'colab2@prueba.local': {
    paginas: {
      '/portales/rrhh/mis-tramites': { ve: ['matrimonio'], noVe: ['Actualizar mi cuenta bancaria'] },
    },
    fuera: ['/portales/rrhh/tramites', '/portales/rrhh/analitica'],
  },
  'auditor@prueba.local': {
    paginas: {
      '/portales/rrhh/colaboradores': { ve: ['Colaborador Uno', 'Analista'] },
    },
    fuera: ['/portales/rrhh/tramites', '/portales/rrhh/mis-tramites'],
  },
  // Sin ficha ni fila en user_portal_access: entra a RRHH solo por is_super_admin (rol admin_rrhh).
  'superadmin@prueba.local': {
    paginas: {
      '/portales/rrhh/colaboradores': { ve: ['Colaborador Uno', 'Receptor'] },
    },
  },
  'receptor@prueba.local': {
    paginas: {
      '/portales/rrhh/mi-expediente': {
        destino: '/portales/rrhh/colaboradores/e0000000-0000-4000-8000-000000000008',
        ve: ['Receptor', '0000-1991-00008'],
      },
    },
    fuera: ['/portales/rrhh/tramites', '/portales/rrhh/analitica'],
  },
}

async function verificarActivo() {
  console.log(`\nModo ACTIVO contra ${BASE}`)
  const login = await abrir(new Frasco(), '/')
  comprobar(login.status === 200, `GET / responde 200 (${login.status})`)
  comprobar(login.html.includes('Acceso de pruebas (solo local)'), 'la pantalla de entrada muestra la sección de pruebas')
  for (const u of USUARIOS) comprobar(login.html.includes(u), `la pantalla ofrece ${u}`)

  const proveedores = await (await fetch(new URL('/api/auth/providers', BASE))).json()
  comprobar(Object.keys(proveedores).sort().join(',') === 'credentials,google', `providers = ${Object.keys(proveedores)}`)

  for (const email of USUARIOS) {
    console.log(`\n  · ${email}`)
    const s = await iniciarSesion(email)
    comprobar(s.frasco.tieneSesion() && s.sesion?.user?.email === email, `abre sesión (sesión: ${s.sesion?.user?.email ?? 'ninguna'})`)
    const portada = await abrir(s.frasco, '/portales/rrhh')
    comprobar(portada.status === 200 && portada.ruta.startsWith('/portales/rrhh'), `llega a /portales/rrhh → ${portada.ruta} (${portada.status})`)
    comprobar(
      !/Sin acceso al portal|no está vinculado a un colaborador|no tiene ninguna empresa asignada|está desactivado/.test(portada.html),
      'sin errores de acceso, vínculo ni empresa',
    )

    const esperado = ESPERADO[email]
    for (const [ruta, { ve = [], noVe = [], destino = ruta }] of Object.entries(esperado.paginas)) {
      const p = await abrir(s.frasco, ruta)
      comprobar(p.status === 200 && p.ruta === destino, `${ruta} → ${p.ruta} (${p.status})`)
      for (const t of ve) comprobar(p.html.includes(t), `${ruta} muestra "${t}"`)
      for (const t of noVe) comprobar(!p.html.includes(t), `${ruta} NO muestra "${t}"`)
    }
    for (const ruta of esperado.fuera ?? []) {
      const p = await abrir(s.frasco, ruta)
      comprobar(p.ruta !== ruta, `${ruta} lo saca (termina en ${p.ruta})`)
    }
  }

  console.log('\n  · correos fuera de la lista cerrada')
  for (const email of ['soportetecnico@mpl.hn', 'otro@prueba.local', 'admin@prueba.local.evil.com']) {
    const s = await iniciarSesion(email)
    comprobar(!s.frasco.tieneSesion() && !s.sesion?.user, `${email} NO abre sesión (${s.status} → ${s.location})`)
  }
}

async function verificarApagado() {
  console.log(`\nModo APAGADO contra ${BASE}`)
  const login = await abrir(new Frasco(), '/')
  comprobar(login.status === 200, `GET / responde 200 (${login.status})`)
  comprobar(!/acceso de pruebas/i.test(login.html), 'la pantalla NO menciona el acceso de pruebas')
  comprobar(!login.html.includes('prueba.local'), 'la pantalla NO contiene ningún correo @prueba.local')

  const proveedores = await (await fetch(new URL('/api/auth/providers', BASE))).json()
  comprobar(Object.keys(proveedores).join(',') === 'google', `providers = ${Object.keys(proveedores)}`)

  const signin = await fetch(new URL('/api/auth/signin/credentials', BASE), { redirect: 'manual' })
  console.log(`  ..   GET /api/auth/signin/credentials → ${signin.status} ${signin.headers.get('location') ?? ''}`)

  for (const email of USUARIOS) {
    const s = await iniciarSesion(email)
    comprobar(!s.frasco.tieneSesion() && !s.sesion?.user, `${email}: el endpoint de credenciales rechaza (${s.status} → ${s.location})`)
    const p = await abrir(s.frasco, '/portales/rrhh')
    comprobar(p.ruta === '/', `${email}: /portales/rrhh lo devuelve a / (termina en ${p.ruta})`)
  }
}

try {
  if (MODO === 'apagado') await verificarApagado()
  else await verificarActivo()
} catch (e) {
  fallos++
  console.log(`  FALLA excepción: ${e?.message ?? e}`)
}
console.log(`\n${pasos - fallos}/${pasos} comprobaciones OK${fallos ? ` — ${fallos} FALLAS` : ''}\n`)
process.exit(fallos ? 1 : 0)
