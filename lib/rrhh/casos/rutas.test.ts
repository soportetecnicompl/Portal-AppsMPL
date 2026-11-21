import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/**
 * Las páginas de casos (lee el fuente). Su puerta es `requireCasos`, nunca `requireRrhhPerms` a secas
 * ni `alcanceVe(…, 'casos')` (que es true para todos): quién ve un caso lo decide la relación con el
 * caso, no el rol. Se quitan los comentarios antes de mirar y se parte por /\r?\n/ (CRLF en Windows).
 */

const RAIZ = 'app/portales/rrhh/casos'

function sinComentarios(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/)
    .map(l => l.replace(/(^|[^:'"`])\/\/.*$/, '$1'))
    .join('\n')
}

const leer = (f: string) => sinComentarios(readFileSync(f, 'utf8'))

function paginas(dir: string): string[] {
  const salida: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    // Ver lib/copias-de-conflicto.ts: un `page-NEFI-PC.tsx` no es una ruta de Next.
    if (esCopiaDeConflicto(e.name)) continue
    const ruta = join(dir, e.name)
    if (e.isDirectory()) salida.push(...paginas(ruta))
    else if (e.name === 'page.tsx') salida.push(relative('.', ruta).split(sep).join('/'))
  }
  return salida
}

describe('las páginas de casos', () => {
  it('la página de Mis casos da notFound cuando getMiCaso es null', () => {
    const s = leer('app/portales/rrhh/casos/mis/[id]/page.tsx')
    expect(s).toMatch(/if\s*\(\s*!caso\s*\)\s*notFound\(\)/)
  })

  it('la página de Mis casos valida el id con esUuid antes de leer el caso', () => {
    const s = leer('app/portales/rrhh/casos/mis/[id]/page.tsx')
    const valida = s.search(/if\s*\(\s*!esUuid\(\s*id\s*\)\s*\)\s*notFound\(\)/)
    expect(valida).toBeGreaterThan(-1)
    expect(s.search(/getMiCaso\(/)).toBeGreaterThan(valida)
  })

  it('las páginas de casos llaman a requireCasos y no a requireRrhhPerms', () => {
    const todas = paginas(RAIZ)
    expect(todas).toEqual(expect.arrayContaining([
      `${RAIZ}/page.tsx`, `${RAIZ}/mis/[id]/page.tsx`, `${RAIZ}/reportar/page.tsx`, `${RAIZ}/seguimiento/page.tsx`,
      `${RAIZ}/atender/[id]/page.tsx`,
    ]))
    for (const f of todas) {
      const s = leer(f)
      expect(s, f).toMatch(/await\s+requireCasos\(\)/)
      expect(s, f).not.toMatch(/requireRrhhPerms/)
      expect(s, f).not.toMatch(/alcanceVe/)
    }
  })

  it('la puerta va antes de cualquier lectura de casos', () => {
    for (const f of paginas(RAIZ)) {
      const s = leer(f)
      const puerta = s.search(/await\s+requireCasos\(\)/)
      for (const lectura of [/getMisCasos\(/, /getMiCaso\(/, /opcionesDeReporte\(/, /relacionConCaso\(/, /yaDeclaro\(/, /getVistaAtencion\(/]) {
        const i = s.search(lectura)
        if (i > -1) expect(i, `${f} ${lectura}`).toBeGreaterThan(puerta)
      }
    }
  })
})

describe('la atención del caso', () => {
  const PAGINA = `${RAIZ}/atender/[id]/page.tsx`

  it('atender da notFound a quien no es designado antes de leer el caso', () => {
    const s = leer(PAGINA)
    const guard = s.search(/relacion\s*!==\s*'designado'[^\n]*notFound\(\)/)
    expect(guard).toBeGreaterThan(-1)
    expect(s.search(/getVistaAtencion\(/)).toBeGreaterThan(guard)
    // Anclado: la condición entera, sin nada que la debilite (un `&&` o un `false ||`).
    expect(s).toMatch(/if\s*\(\s*!resuelta\s*\|\|\s*resuelta\.relacion\s*!==\s*'designado'\s*\)\s*notFound\(\)/)
  })

  it('el "hoy" de los días lo calcula el servidor y llega a la vista', () => {
    expect(leer(PAGINA)).toMatch(/<AtencionCaso\s+hoy=\{\s*fechaEnHonduras\(\)\s*\}/)
    expect(leer('components/rrhh/casos/atencion-caso.tsx')).not.toMatch(/fechaEnHonduras|new Date\(/)
  })

  it('valida el id con esUuid y resuelve la relación con el ctx de requireCasos', () => {
    const s = leer(PAGINA)
    const valida = s.search(/if\s*\(\s*!esUuid\(\s*id\s*\)\s*\)\s*notFound\(\)/)
    expect(valida).toBeGreaterThan(-1)
    expect(s.search(/relacionConCaso\(/)).toBeGreaterThan(valida)
    expect(s).toMatch(/const\s+ctx\s*=\s*await\s+requireCasos\(\)/)
    expect(s).toMatch(/relacionConCaso\(\s*ctx\s*,\s*id\s*\)/)
    expect(s).toMatch(/getVistaAtencion\(\s*ctx\s*,\s*id\s*\)/)
    expect(s).toMatch(/if\s*\(\s*!vista\s*\)\s*notFound\(\)/)
  })

  it('getVistaAtencion se llama una sola vez y después de comprobar la declaración', () => {
    const s = leer(PAGINA)
    expect(s.match(/getVistaAtencion\(/g)).toHaveLength(1)
    const declaro = s.search(/yaDeclaro\(/)
    expect(declaro).toBeGreaterThan(-1)
    expect(s.search(/getVistaAtencion\(/)).toBeGreaterThan(declaro)
  })

  it('a la vista llega la proyección paraAtender, nunca la fila del caso', () => {
    const s = leer(PAGINA)
    expect(s).toMatch(/<AtencionCaso\s+hoy=\{[^}]*\}\s+vista=\{\s*paraAtender\(\s*vista\s*\)\s*\}/)
    expect(s).not.toMatch(/resuelta\.caso\s*\}|caso=\{/)
  })

  it('la pantalla no importa el lado servidor de casos', () => {
    expect(leer('components/rrhh/casos/atencion-caso.tsx')).not.toMatch(/casos-server|guard-casos/)
  })
})

describe('los receptores en Catálogos', () => {
  const PAGINA = 'app/portales/rrhh/catalogos/page.tsx'
  const VISTA = 'components/rrhh/casos/receptores-casos-view.tsx'

  it('Catálogos lee los receptores solo después de esSuperAdminActivo', () => {
    const s = leer(PAGINA)
    const g = s.search(/esSuperAdminActivo\(/)
    expect(g).toBeGreaterThan(-1)
    for (const l of [/getReceptores\(/, /getCandidatosReceptor\(/]) expect(s.search(l)).toBeGreaterThan(g)
  })

  it('la lectura y la sección dependen del resultado de esSuperAdminActivo, comprobado dentro del try', () => {
    const s = leer(PAGINA)
    expect(s).toMatch(/let\s+superAdmin\s*=\s*false/)
    expect(s).toMatch(/try\s*\{\s*superAdmin\s*=\s*await\s+esSuperAdminActivo\(\s*email\s*\)\s*if\s*\(\s*superAdmin\s*\)\s*\{[^}]*getReceptores\(\s*ambito\s*\)[^}]*getCandidatosReceptor\(\s*ambito\s*,\s*email\s*\)/)
    // La sección se monta solo para el super admin.
    expect(s).toMatch(/\{\s*superAdmin\s*&&\s*\(\s*falloReceptores\s*\?/)
  })

  it('un fallo al leer los receptores no tumba Catálogos: se atrapa y queda un aviso fijo', () => {
    const s = leer(PAGINA)
    expect(s).toMatch(/getCandidatosReceptor\([^)]*\)[^}]*\}\s*\}\s*catch\s*\{/)
    expect(s).toMatch(/AVISO_RECEPTORES\s*=\s*'[^']+'/)
  })

  it('la vista no importa el lado servidor de casos (solo tipos y acciones)', () => {
    expect(leer(VISTA)).not.toMatch(/-server['"]|guard-casos/)
  })
})

describe('el seguimiento por código', () => {
  const PAGINA = `${RAIZ}/seguimiento/page.tsx`
  const VISTA = 'components/rrhh/casos/seguimiento-por-codigo.tsx'

  it('el código nunca va en la URL: la página no lee searchParams y el formulario no es GET', () => {
    expect(leer(PAGINA)).not.toMatch(/searchParams/)
    expect(leer(VISTA)).not.toMatch(/method=["']get["']|router\.push|\?codigo/i)
  })

  it('la página es dinámica a la fuerza: nunca se sirve desde una caché', () => {
    expect(leer(PAGINA)).toMatch(/^export\s+const\s+dynamic\s*=\s*['"]force-dynamic['"]/m)
  })

  it('el código no va a storage, cookie, historial ni consola', () => {
    const s = leer(VISTA)
    expect(s).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|history\.|location\.|console\./)
    expect(s).not.toMatch(/useSearchParams|useRouter/)
  })

  it('la vista no importa el lado servidor de casos (solo las acciones)', () => {
    for (const f of [VISTA, 'components/rrhh/casos/conversacion-caso.tsx']) {
      expect(leer(f), f).not.toMatch(/casos-server|guard-casos/)
    }
  })
})
