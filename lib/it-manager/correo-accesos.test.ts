import { describe, it, expect, afterEach } from 'vitest'
import { armarCorreoAccesos, enlacePortalAccesos, enmascararCorreo } from './correo-accesos'

const BASE = {
  nombre: 'Ana Paz',
  correoGoogle: 'ana.paz@mpl.hn',
  contrasena: 'Tmp-Secreta-9#x',
}

describe('armarCorreoAccesos', () => {
  it('lleva el usuario y la contraseña temporal, en html y en texto', () => {
    const c = armarCorreoAccesos({ ...BASE, enlacePortal: null })
    for (const parte of [c.html, c.text]) {
      expect(parte).toContain('ana.paz@mpl.hn')
      expect(parte).toContain('Tmp-Secreta-9#x')
    }
  })

  it('avisa que la contraseña se cambia al primer ingreso', () => {
    const c = armarCorreoAccesos({ ...BASE, enlacePortal: null })
    expect(c.text.toLowerCase()).toContain('primer ingreso')
    expect(c.html.toLowerCase()).toContain('primer ingreso')
  })

  it('NO lleva enlace cuando enlacePortal es null', () => {
    const c = armarCorreoAccesos({ ...BASE, enlacePortal: null })
    expect(c.html).not.toMatch(/https?:\/\//)
    expect(c.html).not.toContain('<a ')
    expect(c.text).not.toMatch(/https?:\/\//)
  })

  it('con enlacePortal lo incluye', () => {
    const c = armarCorreoAccesos({ ...BASE, enlacePortal: 'https://portal.mpl.hn' })
    expect(c.html).toContain('https://portal.mpl.hn')
    expect(c.text).toContain('https://portal.mpl.hn')
  })

  it('la contraseña NO va en el asunto', () => {
    const c = armarCorreoAccesos({ ...BASE, enlacePortal: null })
    expect(c.subject).not.toContain('Tmp-Secreta-9#x')
    expect(c.subject).not.toContain('ana.paz@mpl.hn')
  })

  it('escapa el html de todo lo que viene de datos', () => {
    const c = armarCorreoAccesos({
      nombre: '<b>Ana</b>', correoGoogle: 'a"b@mpl.hn', contrasena: '<script>x</script>&', enlacePortal: null,
    })
    expect(c.html).not.toContain('<script>')
    expect(c.html).not.toContain('<b>Ana</b>')
    expect(c.html).toContain('&lt;script&gt;x&lt;/script&gt;&amp;')
    expect(c.html).toContain('a&quot;b@mpl.hn')
    expect(c.html).not.toContain('a"b@mpl.hn')
    // El texto plano va tal cual: ahí no hay html que inyectar.
    expect(c.text).toContain('<script>x</script>&')
  })
})

describe('enlacePortalAccesos', () => {
  const previo = { interruptor: process.env.ACCESOS_INCLUIR_ENLACE_PORTAL, base: process.env.FIRMA_URL_BASE }
  afterEach(() => {
    if (previo.interruptor === undefined) delete process.env.ACCESOS_INCLUIR_ENLACE_PORTAL
    else process.env.ACCESOS_INCLUIR_ENLACE_PORTAL = previo.interruptor
    if (previo.base === undefined) delete process.env.FIRMA_URL_BASE
    else process.env.FIRMA_URL_BASE = previo.base
  })

  it('con el interruptor apagado (sin definir) es null, aunque haya base', () => {
    delete process.env.ACCESOS_INCLUIR_ENLACE_PORTAL
    process.env.FIRMA_URL_BASE = 'https://portal.mpl.hn'
    expect(enlacePortalAccesos()).toBeNull()
  })

  it.each(['false', 'TRUE', '1', 'yes', ''])('el valor %j NO lo enciende', valor => {
    process.env.ACCESOS_INCLUIR_ENLACE_PORTAL = valor
    process.env.FIRMA_URL_BASE = 'https://portal.mpl.hn'
    expect(enlacePortalAccesos()).toBeNull()
  })

  it('encendido y con base válida devuelve la raíz del portal', () => {
    process.env.ACCESOS_INCLUIR_ENLACE_PORTAL = 'true'
    process.env.FIRMA_URL_BASE = 'https://portal.mpl.hn/'
    expect(enlacePortalAccesos()).toBe('https://portal.mpl.hn')
  })

  it('encendido pero sin base, o con base inválida, es null (no tumba el alta)', () => {
    process.env.ACCESOS_INCLUIR_ENLACE_PORTAL = 'true'
    delete process.env.FIRMA_URL_BASE
    expect(enlacePortalAccesos()).toBeNull()
    process.env.FIRMA_URL_BASE = 'ftp://portal.mpl.hn'
    expect(enlacePortalAccesos()).toBeNull()
  })
})

describe('enmascararCorreo', () => {
  it('deja la primera letra y el dominio', () => {
    expect(enmascararCorreo('juan.perez@gmail.com')).toBe('j***@gmail.com')
  })
  it('con plus-addressing solo deja la primera letra', () => {
    expect(enmascararCorreo('juan+tag@gmail.com')).toBe('j***@gmail.com')
  })
  it('un primer carácter astral no se corta a la mitad', () => {
    expect(enmascararCorreo('😀ana@gmail.com')).toBe('😀***@gmail.com')
  })
  it('conserva una primera letra con tilde', () => {
    expect(enmascararCorreo('ñandú@gmail.com')).toBe('ñ***@gmail.com')
  })
  it('un local de un solo carácter se enmascara igual', () => {
    expect(enmascararCorreo('a@gmail.com')).toBe('a***@gmail.com')
  })
  it('no revela nada si no tiene forma de correo', () => {
    expect(enmascararCorreo('sin-arroba')).toBe('***')
  })
})
