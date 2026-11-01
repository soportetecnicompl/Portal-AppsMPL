import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  DOMINIOS_POR_DEFECTO, decidirIngreso, dominioDe, dominiosPermitidos, normalizarCorreo,
} from './acceso'

const PROPIOS = ['mpl.hn']

describe('dominiosPermitidos', () => {
  it('sin variable de entorno, sólo el dominio del grupo', () => {
    expect(dominiosPermitidos(undefined)).toEqual([...DOMINIOS_POR_DEFECTO])
    expect(dominiosPermitidos('')).toEqual([...DOMINIOS_POR_DEFECTO])
    expect(dominiosPermitidos('   ')).toEqual([...DOMINIOS_POR_DEFECTO])
  })

  it('separa por coma y normaliza espacios, mayúsculas y la arroba', () => {
    expect(dominiosPermitidos(' MPL.HN , @otraempresa.hn ')).toEqual(['mpl.hn', 'otraempresa.hn'])
  })

  it('no repite un dominio escrito dos veces', () => {
    expect(dominiosPermitidos('mpl.hn,MPL.HN')).toEqual(['mpl.hn'])
  })

  /**
   * Una variable con basura —comas sueltas— NO debe dejar la lista vacía: una lista vacía haría
   * que nadie entrara por dominio y, peor, que un error de configuración se vea como "el portal
   * dejó de funcionar" en vez de como lo que es.
   */
  it('una variable con sólo comas cae al dominio por defecto', () => {
    expect(dominiosPermitidos(',,,')).toEqual([...DOMINIOS_POR_DEFECTO])
  })
})

describe('dominioDe', () => {
  it('devuelve el dominio en minúsculas', () => {
    expect(dominioDe(' Ana.Cruz@MPL.HN ')).toBe('mpl.hn')
  })

  /**
   * Se toma lo que sigue a la ÚLTIMA arroba. Con la primera, 'atacante@evil.com@mpl.hn' se leería
   * como del dominio propio y entraría sin invitación.
   */
  it('con dos arrobas gana la última, no la primera', () => {
    expect(dominioDe('atacante@evil.com@mpl.hn')).toBe('mpl.hn')
    expect(dominioDe('ana@mpl.hn@evil.com')).toBe('evil.com')
  })

  it('lo que no tiene forma de correo devuelve cadena vacía', () => {
    for (const v of [null, undefined, '', 'sinarroba', '@sinlocal.hn', 'ana@', '   ']) {
      expect(dominioDe(v), String(v)).toBe('')
    }
  })
})

describe('normalizarCorreo', () => {
  it('recorta y baja a minúsculas', () => {
    expect(normalizarCorreo('  Ana.Cruz@MPL.HN ')).toBe('ana.cruz@mpl.hn')
  })

  it('nulo e indefinido dan cadena vacía', () => {
    expect(normalizarCorreo(null)).toBe('')
    expect(normalizarCorreo(undefined)).toBe('')
  })
})

describe('decidirIngreso', () => {
  it('un correo del dominio propio entra sin estar invitado', () => {
    // Es el empleado nuevo que todavía no tiene fila en portal_users: entra y ve
    // "no tenés acceso a ningún portal", que es un mensaje que se entiende.
    expect(decidirIngreso('nuevo@mpl.hn', PROPIOS, null)).toEqual({ ok: true, via: 'dominio' })
  })

  it('y entra aunque su invitación esté desactivada', () => {
    // El dominio propio es el camino rápido y NO consulta la base. Se deja explícito acá para que
    // nadie asuma que `active` apaga a alguien del dominio: a esa persona la frena el guard del
    // portal, que es donde se decide qué puede ver.
    expect(decidirIngreso('ana@mpl.hn', PROPIOS, { active: false })).toEqual({ ok: true, via: 'dominio' })
  })

  it('un correo de otro dominio SIN invitación no entra', () => {
    expect(decidirIngreso('juan@otraempresa.hn', PROPIOS, null))
      .toEqual({ ok: false, motivo: 'dominio_ajeno_sin_invitacion' })
  })

  it('un correo de otro dominio CON invitación activa entra', () => {
    expect(decidirIngreso('juan@otraempresa.hn', PROPIOS, { active: true }))
      .toEqual({ ok: true, via: 'invitacion' })
  })

  /**
   * El interruptor. Para alguien de fuera del dominio, la invitación es lo ÚNICO que lo deja
   * entrar, así que desactivarla tiene que bastar para cerrarle la puerta.
   */
  it('una invitación DESACTIVADA no entra', () => {
    expect(decidirIngreso('juan@otraempresa.hn', PROPIOS, { active: false }))
      .toEqual({ ok: false, motivo: 'invitacion_desactivada' })
  })

  it('sin correo no entra', () => {
    for (const v of [null, undefined, '', 'sinarroba']) {
      expect(decidirIngreso(v, PROPIOS, { active: true }), String(v))
        .toEqual({ ok: false, motivo: 'sin_correo' })
    }
  })

  it('con varios dominios propios, cualquiera de ellos alcanza', () => {
    const varios = ['mpl.hn', 'otraempresa.hn']
    expect(decidirIngreso('juan@otraempresa.hn', varios, null)).toEqual({ ok: true, via: 'dominio' })
    expect(decidirIngreso('x@tercera.hn', varios, null))
      .toEqual({ ok: false, motivo: 'dominio_ajeno_sin_invitacion' })
  })

  /**
   * La propiedad que importa por encima de todas: NINGUNA entrada produce `ok: true` sin que el
   * correo esté en un dominio propio o tenga invitación activa. Es la puerta del sistema entero.
   */
  it('no hay forma de entrar sin dominio propio o invitación activa', () => {
    const correos = ['x@evil.com', 'x@mpl.hn.evil.com', 'x@sub.mpl.hn', '', 'x@', '@mpl.hn']
    const usuarios = [null, { active: false }]

    for (const correo of correos) {
      for (const usuario of usuarios) {
        const d = decidirIngreso(correo, PROPIOS, usuario)
        expect(d.ok, `${correo} con usuario ${JSON.stringify(usuario)}`).toBe(false)
      }
    }
  })

  it('un subdominio del dominio propio NO cuenta como propio', () => {
    // 'x@sub.mpl.hn' y 'x@mpl.hn.evil.com' son dominios distintos de 'mpl.hn'. La comparación es
    // por igualdad exacta, no por sufijo — con sufijo, 'evil-mpl.hn' entraría.
    expect(decidirIngreso('x@sub.mpl.hn', PROPIOS, null).ok).toBe(false)
    expect(decidirIngreso('x@evilmpl.hn', PROPIOS, null).ok).toBe(false)
  })
})

/**
 * Propiedades ESTRUCTURALES de la puerta de entrada.
 *
 * Lo que se comprueba acá se puede desarmar sin que nada deje de "funcionar" — el portal seguiría
 * dejando entrar a la gente, sólo que a más gente de la que debe.
 */
describe('la puerta de entrada, sobre el fuente', () => {
  const authTs = readFileSync('auth.ts', 'utf8')

  it('el callback de signIn decide con el módulo puro, no con un endsWith suelto', () => {
    // Antes era `user.email?.endsWith('@mpl.hn')` escrito en línea. Un `endsWith` sobre el dominio
    // es además un error clásico: 'x@evilmpl.hn' termina en 'mpl.hn'.
    expect(authTs).toContain('decidirIngreso')
    expect(authTs).not.toMatch(/endsWith\(`?@/)
  })

  /**
   * Si la consulta a la base falla, NO se entra. Un fallo de red en la puerta de autenticación no
   * puede convertirse en "pasá" — es la única forma de fallar que importa acá.
   */
  it('falla cerrado: el catch devuelve false', () => {
    const i = authTs.indexOf('} catch {')
    expect(i, 'no hay catch alrededor de la consulta').toBeGreaterThan(-1)
    const bloque = authTs.slice(i, authTs.indexOf('}', authTs.indexOf('return', i)))
    expect(bloque).toContain('return false')
    expect(bloque).not.toContain('return true')
  })

  it('el cliente de Supabase entra por import dinámico, no estático', () => {
    // proxy.ts importa auth.ts y corre en CADA petición; un import estático metería el cliente en
    // ese bundle para siempre, cuando sólo hace falta durante el callback de OAuth.
    expect(authTs).toContain('await import(')
    expect(authTs).not.toMatch(/^import .*portal-admin\/queries/m)
  })
})

/**
 * `active` tiene que REVOCAR en todos los guards. Hasta este cambio la columna sólo servía para no
 * quedarse sin super admin: desactivar a alguien no le quitaba nada.
 *
 * Reclamos entró tarde a esta lista: su guard se escribió con el molde de antes y quedó fuera del
 * recorrido, así que desactivar a alguien no le cerraba el módulo que maneja identidad nacional y
 * diagnósticos médicos. Cualquier guard nuevo va acá el día que se escribe.
 */
describe('el interruptor de active, sobre los guards', () => {
  const GUARDS = [
    ['lib/rrhh/guard.ts', 'requireRrhhPerms'],
    ['lib/it-manager/guard.ts', 'requireITManagerPerms'],
    ['lib/portal-admin/guard.ts', 'requireSuperAdmin'],
    ['lib/reclamos/guard.ts', 'requireReclamosPerms'],
  ] as const

  it('todos los guards comprueban active', () => {
    for (const [archivo] of GUARDS) {
      expect(readFileSync(archivo, 'utf8'), archivo).toMatch(/!portalUser\.active|!portalUser\?\.active/)
    }
  })

  /**
   * El orden importa: al revés, un super admin desactivado resolvería sus permisos primero y el
   * chequeo llegaría tarde o se olvidaría en alguna rama.
   *
   * Se mide sobre el CÓDIGO, sin comentarios: la primera versión de esta prueba comparaba contra
   * `s.indexOf('is_super_admin')` sobre el archivo entero y encontraba una mención en el comentario
   * del encabezado, no la del código. Falló por estar mal medida, no porque el orden estuviera mal.
   */
  it('active se comprueba ANTES de resolver el rol', () => {
    for (const archivo of ['lib/rrhh/guard.ts', 'lib/it-manager/guard.ts', 'lib/reclamos/guard.ts']) {
      const codigo = readFileSync(archivo, 'utf8')
        .split('\n')
        .filter(l => {
          const t = l.trimStart()
          return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
        })
        .join('\n')

      const activo = codigo.indexOf('!portalUser.active')
      const rol = codigo.indexOf('is_super_admin')
      expect(activo, `${archivo}: no comprueba active`).toBeGreaterThan(-1)
      expect(rol, `${archivo}: no resuelve el rol`).toBeGreaterThan(-1)
      expect(activo, `${archivo}: resuelve el rol antes de comprobar active`).toBeLessThan(rol)
    }
  })

  /**
   * Los layouts de /portales/seguros NO delegan en un guard: repiten a mano la resolución de
   * acceso para pintar el banner del rol. Pólizas y Órdenes de Trabajo además no tienen guard
   * ninguno —no tienen server actions—, así que su layout es la ÚNICA puerta del módulo. Si el
   * chequeo se cae de ahí, no queda en ningún otro lado: ni RLS (el cliente de Supabase usa la
   * service role key y se salta las policies) ni proxy.ts (sólo mira que haya sesión) ni el
   * callback de signIn (que para el dominio propio ni consulta la base) lo cubren.
   */
  it('los layouts de seguros comprueban active', () => {
    for (const modulo of ['reclamos', 'polizas', 'ordenes-trabajo']) {
      const archivo = `app/portales/seguros/${modulo}/layout.tsx`
      expect(readFileSync(archivo, 'utf8'), archivo).toContain('!portalUser.active')
    }
  })

  it('el alta de usuarios ya no exige @mpl.hn', () => {
    const s = readFileSync('lib/portal-admin/actions.ts', 'utf8')
    expect(s).not.toContain("endsWith('@mpl.hn')")
    expect(s).toContain('dominioDe(correo)')
  })
})
