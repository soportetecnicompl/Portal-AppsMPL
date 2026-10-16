import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/** Lo visible del PR 3 como propiedades del fuente. Sin comentarios; partido por /\r?\n/ (CRLF). */
const sinComentarios = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const leer = (ruta: string) => sinComentarios(readFileSync(ruta, 'utf8'))
const posicion = (s: string) => {
  const lineas = s.split(/\r?\n/)
  return (t: string) => lineas.findIndex(l => l.includes(t))
}

describe('Mis trámites ofrece los permisos que RRHH cargó', () => {
  const s = leer('app/portales/rrhh/mis-tramites/page.tsx')

  it('lee los tipos de las políticas y una falla no tumba la página', () => {
    expect(s).toMatch(/getTiposPermisoEspecial\(\)\.catch\(/)
    expect(s).toMatch(/permisos=\{permisos\}/)
    expect(s).not.toMatch(/permisos=\{\[\]\}/)
  })

  it('los lee DESPUÉS del guard, del rol y de la persona de la sesión', () => {
    const idx = posicion(s)
    const rol = idx('if (!puedePedirTramites(perms.role)) redirect(destinoDePortada(perms.role, alcance.tipo))')
    const persona = idx('await miColaboradorId(email)')
    const permisos = idx('getTiposPermisoEspecial()')
    expect(rol).toBeGreaterThan(idx('await requireRrhhPerms()'))
    expect(permisos).toBeGreaterThan(rol)
    expect(permisos).toBeGreaterThan(persona)
    // Y después de la salida temprana de quien no está en el padrón.
    expect(permisos).toBeGreaterThan(idx('if (employeeId === null)'))
  })

  it('la consola no recibe más que el mensaje del error', () => {
    expect(s).toMatch(/e instanceof Error \? e\.message : 'error desconocido'/)
  })
})

describe('el formulario del permiso', () => {
  const f = leer('components/rrhh/tramites/nuevo-tramite-form.tsx')

  it('la ventana del inicio sale del hoy de Honduras con aritmética pura, nunca de new Date()', () => {
    expect(f).not.toMatch(/new Date\(\)/)
    expect(f).not.toMatch(/toISOString\(\)\.slice/)
    expect(f).toMatch(/sumarDias\(hoy, -MAX_RETROACTIVO_PERMISO\)/)
    expect(f).toMatch(/sumarDias\(hoy, MAX_ANTICIPACION_PERMISO\)/)
    expect(f).not.toMatch(/min=\{hoy\}/)
  })

  it('nunca manda hasta ni días: el rango lo calcula el servidor', () => {
    expect(f).toMatch(/\{ tipo, permiso, desde, descripcion \}/)
    expect(f).not.toMatch(/hasta:|dias:/)
  })
})

describe('la vista previa en la bandeja', () => {
  const v = leer('components/rrhh/tramites/bandeja-tramites-view.tsx')

  it('la pide a la acción y la pinta como TEXTO en un <pre>', () => {
    expect(v).toMatch(/import \{ aprobarTramite, rechazarTramite, vistaPreviaConstancia \} from '@\/lib\/rrhh\/tramites\/admin-actions'/)
    expect(v).toMatch(/<pre [^>]*whitespace-pre-wrap/)
    expect(v).not.toMatch(/dangerouslySetInnerHTML|innerHTML/)
  })

  it('lo aprobable sigue saliendo de estados.ts: sin copias', () => {
    expect(v).toMatch(/import \{ TIPOS_APROBABLES, TODAVIA_NO \} from '@\/lib\/rrhh\/tramites\/estados'/)
    expect(v).not.toMatch(/new Set<TipoTramite>|EN_PANTALLA|TIPOS_APROBABLES = /)
    for (const ruta of ['lib/rrhh/tramites/admin-server.ts', 'lib/rrhh/tramites/admin-actions.ts']) {
      expect(leer(ruta), ruta).not.toMatch(/TIPOS_APROBABLES[^\n]*= new Set|TODAVIA_NO = /)
    }
  })

  it('la vista no inventa un sueldo: no hay montos ni monedas en el fuente', () => {
    expect(v).not.toMatch(/HNL|Lps|L\.\s?\d|\d{1,3}(,\d{3})+/)
  })
})
