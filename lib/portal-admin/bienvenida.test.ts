import { describe, it, expect } from 'vitest'
import { modulosAsignados, construirBienvenida, razonParaNoEnviar, resolverUrlBase } from './bienvenida'
import type { PortalUser, PortalRoleDB } from './types'
import type { Portal } from '@/lib/portales'

const BASE = 'https://portal.mpl.hn'

const CATALOGO: Portal[] = [
  { id: 'rrhh',       nombre: 'Recursos Humanos', descripcion: 'Expediente del personal', url: '/portales/rrhh',             icon: 'Users',          categoria: 'Administración' },
  { id: 'nomina',     nombre: 'Nómina',           descripcion: 'Recibos de pago',         url: '#',                          icon: 'Wallet',         categoria: 'Finanzas' },
  { id: 'it-manager', nombre: 'IT Manager',       descripcion: 'Equipos y licencias',     url: '/portales/it-manager',       icon: 'Laptop',         categoria: 'IT' },
  { id: 'reclamos',   nombre: 'Reclamos',         descripcion: 'Gestión de reclamos',     url: '/portales/seguros/reclamos', icon: 'ClipboardList',  categoria: 'Operaciones', grupo: 'seguros' },
]

function rol(portal_id: string, key: string, label: string): PortalRoleDB {
  return {
    id: `${portal_id}-${key}`, portal_id, key, label,
    description: '', color: 'gray',
    can_create: false, can_edit: false, can_delete: false, can_ticket: false,
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  }
}

const ROLES: PortalRoleDB[] = [
  rol('it-manager', 'tecnico', 'Técnico IT'),
  rol('it-manager', 'admin', 'Administrador'),
  rol('reclamos', 'viewer', 'Solo lectura'),
]

function usuario(over: Partial<PortalUser> = {}): PortalUser {
  return {
    id: 'u1',
    email: 'juan.perez@mpl.hn',
    full_name: 'Juan Pérez',
    is_super_admin: false,
    puede_ver_consolidado: false,
    active: true,
    welcome_sent_at: null,
    created_at: '2026-08-22T00:00:00Z',
    updated_at: '2026-08-22T00:00:00Z',
    access: [],
    ...over,
  }
}

function acceso(portal_id: string, role: string) {
  return { id: `a-${portal_id}`, user_id: 'u1', portal_id, role, created_at: '2026-08-22T00:00:00Z' }
}

describe('modulosAsignados', () => {
  it('resuelve el nombre del módulo, el label del rol y el link absoluto', () => {
    const user = usuario({ access: [acceso('it-manager', 'tecnico')] })

    expect(modulosAsignados(user, CATALOGO, ROLES, BASE)).toEqual([
      {
        nombre: 'IT Manager',
        descripcion: 'Equipos y licencias',
        rol: 'Técnico IT',
        url: 'https://portal.mpl.hn/portales/it-manager',
      },
    ])
  })

  it('los lista en el orden del catálogo, no en el orden en que se otorgaron', () => {
    const user = usuario({
      access: [acceso('reclamos', 'viewer'), acceso('rrhh', 'admin'), acceso('it-manager', 'admin')],
    })

    expect(modulosAsignados(user, CATALOGO, ROLES, BASE).map(m => m.nombre))
      .toEqual(['Recursos Humanos', 'IT Manager', 'Reclamos'])
  })

  it('omite los módulos que todavía no existen, para no mandar un link muerto', () => {
    const user = usuario({ access: [acceso('nomina', 'viewer')] })

    expect(modulosAsignados(user, CATALOGO, ROLES, BASE)).toEqual([])
  })

  it('omite un acceso a un id que ya no está en el catálogo', () => {
    const user = usuario({ access: [acceso('modulo-retirado', 'admin')] })

    expect(modulosAsignados(user, CATALOGO, ROLES, BASE)).toEqual([])
  })

  it('cae al catálogo por defecto cuando el rol no está configurado en la base', () => {
    const user = usuario({ access: [acceso('rrhh', 'admin')] })

    expect(modulosAsignados(user, CATALOGO, ROLES, BASE)[0].rol).toBe('Administrador')
  })

  it('muestra el key crudo cuando el rol no existe en ninguna parte', () => {
    const user = usuario({ access: [acceso('rrhh', 'rol_inventado')] })

    expect(modulosAsignados(user, CATALOGO, ROLES, BASE)[0].rol).toBe('rol_inventado')
  })

  it('al super admin le da todos los módulos reales aunque no tenga filas de acceso', () => {
    const user = usuario({ is_super_admin: true, access: [] })

    const modulos = modulosAsignados(user, CATALOGO, ROLES, BASE)
    expect(modulos.map(m => m.nombre)).toEqual(['Recursos Humanos', 'IT Manager', 'Reclamos'])
    expect(modulos.every(m => m.rol === 'Super administrador')).toBe(true)
  })
})

describe('construirBienvenida', () => {
  const user = usuario({ access: [acceso('it-manager', 'tecnico'), acceso('reclamos', 'viewer')] })

  it('saluda por el nombre y enlaza la portada del portal', () => {
    const correo = construirBienvenida(user, CATALOGO, ROLES, BASE)

    expect(correo.asunto).toBe('Tus accesos al Portal MPL')
    expect(correo.html).toContain('Juan Pérez')
    expect(correo.html).toContain('https://portal.mpl.hn/portales')
    expect(correo.texto).toContain('https://portal.mpl.hn/portales')
  })

  it('lista cada módulo con su rol, tanto en el html como en el texto plano', () => {
    const correo = construirBienvenida(user, CATALOGO, ROLES, BASE)

    for (const cuerpo of [correo.html, correo.texto]) {
      expect(cuerpo).toContain('IT Manager')
      expect(cuerpo).toContain('Técnico IT')
      expect(cuerpo).toContain('Reclamos')
      expect(cuerpo).toContain('Solo lectura')
    }
  })

  it('dice con qué cuenta se entra, que no es el dominio del remitente', () => {
    const correo = construirBienvenida(user, CATALOGO, ROLES, BASE)

    expect(correo.html).toContain('juan.perez@mpl.hn')
    expect(correo.texto).toContain('juan.perez@mpl.hn')
  })

  it('avisa al super admin que su acceso no se limita a la lista', () => {
    const correo = construirBienvenida(usuario({ is_super_admin: true }), CATALOGO, ROLES, BASE)

    expect(correo.html).toContain('super administrador')
  })

  it('escapa el html del nombre en vez de inyectarlo crudo', () => {
    const correo = construirBienvenida(
      usuario({ full_name: 'Juan <script>alert(1)</script>', access: [acceso('it-manager', 'tecnico')] }),
      CATALOGO, ROLES, BASE,
    )

    expect(correo.html).not.toContain('<script>')
    expect(correo.html).toContain('&lt;script&gt;')
  })

  it('tolera una base con slash final sin duplicarlo en los links', () => {
    const correo = construirBienvenida(user, CATALOGO, ROLES, 'https://portal.mpl.hn/')

    expect(correo.html).not.toContain('//portales')
    expect(correo.html).toContain('https://portal.mpl.hn/portales/it-manager')
  })
})

describe('razonParaNoEnviar', () => {
  const conModulo = usuario({ access: [acceso('it-manager', 'tecnico')] })
  const modulos = modulosAsignados(conModulo, CATALOGO, ROLES, BASE)

  it('deja pasar a un usuario activo con al menos un módulo', () => {
    expect(razonParaNoEnviar(conModulo, modulos)).toBeNull()
  })

  it('frena a un usuario desactivado, que no podría entrar de todas formas', () => {
    const res = razonParaNoEnviar(usuario({ active: false, access: [acceso('it-manager', 'tecnico')] }), modulos)

    expect(res).toContain('desactivado')
  })

  it('frena el envío cuando todavía no tiene ningún módulo asignado', () => {
    expect(razonParaNoEnviar(usuario(), [])).toContain('módulo')
  })

  it('deja pasar al super admin sin filas de acceso, porque entra a todo', () => {
    const admin = usuario({ is_super_admin: true })

    expect(razonParaNoEnviar(admin, modulosAsignados(admin, CATALOGO, ROLES, BASE))).toBeNull()
  })
})

describe('resolverUrlBase', () => {
  const EN_VERCEL = { VERCEL_PROJECT_PRODUCTION_URL: 'portal-apps-mpl.vercel.app' }

  it('cae a la URL de produccion de Vercel cuando no hay NEXTAUTH_URL', () => {
    expect(resolverUrlBase(EN_VERCEL)).toBe('https://portal-apps-mpl.vercel.app')
  })

  it('prefiere NEXTAUTH_URL, que es como se apunta a un dominio propio', () => {
    expect(resolverUrlBase({ ...EN_VERCEL, NEXTAUTH_URL: 'https://portal.mpl.hn' }))
      .toBe('https://portal.mpl.hn')
  })

  it('quita el slash final para no armar links con doble barra', () => {
    expect(resolverUrlBase({ NEXTAUTH_URL: 'https://portal.mpl.hn/' })).toBe('https://portal.mpl.hn')
  })

  it('no duplica el protocolo si Vercel llegara a incluirlo', () => {
    expect(resolverUrlBase({ VERCEL_PROJECT_PRODUCTION_URL: 'https://portal-apps-mpl.vercel.app' }))
      .toBe('https://portal-apps-mpl.vercel.app')
  })

  it('trata una variable en blanco como ausente', () => {
    expect(resolverUrlBase({ NEXTAUTH_URL: '  ', ...EN_VERCEL })).toBe('https://portal-apps-mpl.vercel.app')
  })

  it('devuelve null cuando no hay ninguna de las dos', () => {
    expect(resolverUrlBase({})).toBeNull()
  })
})
