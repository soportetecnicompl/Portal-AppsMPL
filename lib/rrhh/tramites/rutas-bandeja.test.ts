import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { rutaAMigaja } from '@/lib/navegacion'

/** La bandeja de RRHH como propiedades del fuente. Sin comentarios; partido por /\r?\n/ (CRLF). */
const sinComentarios = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const s = sinComentarios(readFileSync('app/portales/rrhh/tramites/page.tsx', 'utf8'))
const lineas = s.split(/\r?\n/)
const idx = (t: string) => lineas.findIndex(l => l.includes(t))

describe('la bandeja de trámites (página)', () => {
  it('redirige a quien no resuelve ANTES de leer nada', () => {
    const guard = idx('await requireRrhhPerms()')
    const rol = idx('if (!puedeResolverTramites(perms.role)) redirect(destinoDePortada(perms.role, alcance.tipo))')
    expect(guard).toBeGreaterThan(-1)
    expect(rol).toBeGreaterThan(guard)
    for (const lectura of ['miColaboradorId(', 'getBandeja(', 'getHilosYAdjuntos(', 'fechaEnHonduras()']) {
      expect(idx(lectura), lectura).toBeGreaterThan(rol)
    }
    expect(idx('getHilosYAdjuntos(')).toBeGreaterThan(idx('getBandeja('))
  })

  it('quien actúa sale de la sesión, nunca de la URL', () => {
    expect(idx('await miColaboradorId(email)')).toBeGreaterThan(-1)
    expect(s).toContain('const actor = { email, employeeId, role: perms.role, canSeeCompensation: perms.canSeeCompensation }')
    expect(s).toContain('getBandeja(ambito, actor, hoy)')
    expect(s).toContain('const hoy = fechaEnHonduras()')
    expect(s).not.toMatch(/searchParams|params/)
  })

  it('a la vista no llega nada fuera de la bandeja: ni datos, ni sueldo, ni plantilla', () => {
    expect(s).not.toMatch(/\.datos\b|sueldo|plantilla_id/)
    expect(s).toMatch(/tramites=\{tramites\}/)
  })

  it('no importa los dobles ni los fixtures de las pruebas', () => {
    expect(s).not.toMatch(/doble-supabase|fixtures/)
  })

  it('mobile first: el contenedor usa p-4 sm:p-6', () => {
    expect(s).toContain('p-4 sm:p-6')
  })

  it('la migaja la nombra', () => {
    expect(rutaAMigaja('/portales/rrhh/tramites').at(-1)?.label).toBe('Trámites')
  })
})

describe('la bandeja de trámites (vista)', () => {
  const v = sinComentarios(readFileSync('components/rrhh/tramites/bandeja-tramites-view.tsx', 'utf8'))

  it('no usa fechaCorta: el día va en letras con fechaLarga', () => {
    expect(v).not.toMatch(/fechaCorta/)
    expect(v).toMatch(/fechaLarga\(/)
  })

  it('no importa nada de servidor ni de pruebas', () => {
    expect(v).not.toMatch(/admin-server|tramites-server|doble-supabase|fixtures/)
  })

  it('lo aprobable sale de UNA fuente: estados.ts, sin copias en la vista', () => {
    expect(v).toMatch(/TIPOS_APROBABLES/)
    expect(v).toMatch(/from '@\/lib\/rrhh\/tramites\/estados'/)
    expect(v).not.toMatch(/EN_PANTALLA|new Set<TipoTramite>/)
  })
})

describe('TIPOS_APROBABLES y TODAVIA_NO viven en el módulo puro', () => {
  it('estados.ts los define y admin-server.ts los toma de ahí sin redefinirlos', async () => {
    const e = await import('./estados')
    expect([...e.TIPOS_APROBABLES]).toEqual(['libre', 'constancia_sin_sueldo', 'constancia_con_sueldo', 'permiso_especial'])
    expect(e.TODAVIA_NO).toMatch(/todavía no se aprueba desde el portal/)
    const a = sinComentarios(readFileSync('lib/rrhh/tramites/admin-server.ts', 'utf8'))
    expect(a).not.toMatch(/new Set<TipoTramite>|TODAVIA_NO = /)
    expect(a).toMatch(/from '\.\/estados'/)
  })
})
