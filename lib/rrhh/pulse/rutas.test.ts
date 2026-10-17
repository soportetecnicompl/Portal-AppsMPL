import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { rutaAMigaja } from '@/lib/navegacion'

/**
 * Las pantallas del Pulse, como propiedades del fuente: quién resuelve a la persona y dónde
 * aparece el pendiente. Los comentarios se quitan antes de buscar (un comentario que AFIRMA algo no
 * cuenta), y nada se recorta por línea en blanco (con CRLF no coincide).
 */
const sinComentarios = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const leer = (ruta: string) => sinComentarios(readFileSync(ruta, 'utf8'))

describe('los resultados de una ronda', () => {
  const RESULTADOS = 'app/portales/rrhh/pulse/[id]/page.tsx'

  it('el guard va antes de cualquier lectura y la ronda inexistente es 404', () => {
    const s = leer(RESULTADOS)
    const lineas = s.split(/\r?\n/)
    const idx = (t: string) => lineas.findIndex(l => l.includes(t))
    expect(idx('await requireRrhhPerms()')).toBeGreaterThan(-1)
    expect(idx('puedeVerResultadosPulse(perms.role)')).toBeGreaterThan(idx('await requireRrhhPerms()'))
    expect(idx('redirect(destinoDePortada(perms.role, alcance.tipo))')).toBeGreaterThan(-1)
    for (const lectura of ['await params', 'await miColaboradorId', 'getResultadosRonda(']) {
      expect(idx(lectura)).toBeGreaterThan(idx('puedeVerResultadosPulse(perms.role)'))
    }
    expect(s).toMatch(/if \(!vista\) notFound\(\)/)
  })

  it('la persona sale de la sesión y el id de la ruta se valida como uuid', () => {
    const s = leer(RESULTADOS)
    expect(s).toMatch(/miEmployeeId: await miColaboradorId\(email\)/)
    expect(s).toMatch(/hoy: fechaEnHonduras\(\)/)
    expect(s).toMatch(/UUID\.test\(id\)|esUuid\(id\)/)
    expect(s).not.toMatch(/searchParams/)
  })
})

describe('responder el Pulse', () => {
  it('la pantalla de respuesta resuelve a la persona por la sesión, no por la URL', () => {
    const s = leer('app/portales/rrhh/pulse/responder/page.tsx')
    expect(s).toMatch(/await requireRrhhPerms\(\)/)
    expect(s).toMatch(/await miColaboradorId\(email\)/)
    expect(s).toMatch(/getRondasPendientes\(ambito, employeeId, fechaEnHonduras\(\)\)/)
    expect(s).toMatch(/pendientes\.map\(paraResponder\)/)
    expect(s).not.toMatch(/searchParams|params/)
  })

  it('el Inicio muestra el pendiente del Pulse, por la lectura compartida de pendientes', () => {
    const inicio = leer('app/portales/rrhh/inicio/page.tsx')
    expect(inicio).toMatch(/getMisPendientes\(\s*\{\s*ambito,\s*alcance\s*\}\s*,\s*employeeId\s*,\s*hoy\s*\)/)
    const s = leer('lib/rrhh/pendientes-server.ts')
    expect(s).toMatch(/getRondasPendientes\(ambito, employeeId, hoy\)/)
    expect(s).toMatch(/pulse: pulse\.map\(/)
  })

  it('una falla del Pulse no tumba el Inicio, y la fecha se formatea con el helper del repo', () => {
    const s = leer('lib/rrhh/pendientes-server.ts')
    const lineas = s.split(/\r?\n/)
    const i = lineas.findIndex(l => l.includes('getRondasPendientes(ambito, employeeId, hoy)'))
    expect(lineas.slice(i, i + 6).join(' ')).toMatch(/\.catch\(/)
    expect(s).toMatch(/console\.error\([^)]*\.message/)
    expect(s).toMatch(/fechaCorta\(/)
  })

  it('la migaja nombra la pantalla de respuesta', () => {
    expect(rutaAMigaja('/portales/rrhh/pulse/responder').at(-1)?.label).toBe('Responder encuesta')
  })
})

describe('Catálogos > Preguntas de Pulse', () => {
  it('la sección y su lectura solo existen para quien administra el Pulse', () => {
    const s = leer('app/portales/rrhh/catalogos/page.tsx')
    expect(s).toMatch(/const administraPulse = puedeAdministrarPulse\(perms\.role\)/)
    expect(s).toMatch(/administraPulse \? getPreguntasCatalogo\(\) : Promise\.resolve\(\[\]\)/)
    expect(s).toMatch(/\{administraPulse && <PreguntasPulseView preguntas=\{preguntasPulse\} \/>\}/)
  })

  it('la lectura del catálogo no se hace fuera de esa condición', () => {
    const s = leer('app/portales/rrhh/catalogos/page.tsx')
    expect(s.match(/getPreguntasCatalogo\(/g)).toHaveLength(1)
  })
})

describe('la página del Pulse', () => {
  const PAGINA = 'app/portales/rrhh/pulse/page.tsx'

  it('redirige a quien no ve resultados (colaborador y auditor), con la misma fuente que el menú', () => {
    const s = leer(PAGINA)
    expect(s).toMatch(/if \(!puedeVerResultadosPulse\(perms\.role\)\) redirect\(destinoDePortada\(perms\.role, alcance\.tipo\)\)/)
    expect(leer('app/portales/rrhh/layout.tsx')).toMatch(/puedePulse=\{puedeVerResultadosPulse\(perms\.role\)\}/)
  })

  it('la bandeja de contactos, el catálogo y la gestión de rondas son solo de quien administra', () => {
    const s = leer(PAGINA)
    expect(s).toMatch(/const administrar = puedeAdministrarPulse\(perms\.role\)/)
    expect(s).toMatch(/administrar \? getContactos\(\{ ambito, role: perms\.role \}\) : Promise\.resolve\(\[\]\)/)
    expect(s).toMatch(/administrar \? getPreguntasCatalogo\(\) : Promise\.resolve\(\[\]\)/)
    expect(s.match(/getContactos\(/g)).toHaveLength(1)
    expect(s.match(/getPreguntasCatalogo\(/g)).toHaveLength(1)
    expect(s).toMatch(/\{administrar && <ContactosView contactos=\{contactos\} \/>\}/)
    expect(s).toMatch(/paraLista\(r, nombresDepartamento, administrar\)/)
  })

  it('la jefatura nunca recibe borradores: el filtro va antes de paraLista', () => {
    const s = leer(PAGINA)
    expect(s).toMatch(/\.filter\(r => administrar \|\| r\.estado !== 'borrador'\)/)
    const lineas = s.split(/\r?\n/)
    const filtro = lineas.findIndex(l => l.includes("administrar || r.estado !== 'borrador'"))
    const mapa = lineas.findIndex(l => l.includes('paraLista(r, nombresDepartamento, administrar)'))
    expect(filtro).toBeGreaterThan(-1)
    expect(mapa).toBeGreaterThan(filtro)
  })

  it('quien administra mezcla las rondas terminadas ANTES de leer la lista; la jefatura no', () => {
    const s = leer(PAGINA)
    expect(s).toMatch(/if \(administrar\) await mezclarTerminadasDelAmbito\(ambito, hoy\)/)
    expect(s.match(/mezclarTerminadasDelAmbito\(/g)).toHaveLength(1)
    const guard = s.search(/if \(!puedeVerResultadosPulse/)
    const mezcla = s.search(/await mezclarTerminadasDelAmbito\(/)
    const lista = s.search(/getRondas\(ambito\)/)
    expect(guard).toBeGreaterThan(-1)
    expect(mezcla).toBeGreaterThan(guard)
    expect(lista).toBeGreaterThan(mezcla)
  })

  it('en el consolidado la vista sabe que no se crea ni se duplica', () => {
    expect(leer(PAGINA)).toMatch(/consolidado=\{esConsolidado\(ambito\)\}/)
  })

  it('el aviso de encuesta pendiente sale de la sesión, con hoy de Honduras, y su falla no tumba la página', () => {
    const s = leer(PAGINA)
    expect(s).not.toMatch(/searchParams|params/)
    expect(s).toMatch(/const hoy = fechaEnHonduras\(\)/)
    expect(s).toMatch(/await miColaboradorId\(email\)/)
    const lineas = s.split(/\r?\n/)
    const i = lineas.findIndex(l => l.includes('getRondasPendientes(ambito, employeeId, hoy)'))
    expect(i).toBeGreaterThan(-1)
    expect(lineas.slice(i, i + 6).join(' ')).toMatch(/\.catch\(/)
    expect(s).toMatch(/console\.error\([^)]*\.message/)
    expect(s).toContain('Tienes una encuesta Pulse abierta')
    expect(s).toContain('/portales/rrhh/pulse/responder')
  })

  it('la migaja nombra el Pulse', () => {
    expect(rutaAMigaja('/portales/rrhh/pulse').at(-1)?.label).toBe('Pulse')
  })
})
