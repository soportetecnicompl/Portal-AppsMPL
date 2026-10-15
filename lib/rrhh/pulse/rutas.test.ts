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

describe('responder el Pulse', () => {
  it('la pantalla de respuesta resuelve a la persona por la sesión, no por la URL', () => {
    const s = leer('app/portales/rrhh/pulse/responder/page.tsx')
    expect(s).toMatch(/await requireRrhhPerms\(\)/)
    expect(s).toMatch(/await miColaboradorId\(email\)/)
    expect(s).toMatch(/getRondasPendientes\(ambito, employeeId, fechaEnHonduras\(\)\)/)
    expect(s).toMatch(/pendientes\.map\(paraResponder\)/)
    expect(s).not.toMatch(/searchParams|params/)
  })

  it('el Inicio muestra el pendiente del Pulse', () => {
    const s = leer('app/portales/rrhh/inicio/page.tsx')
    expect(s).toMatch(/getRondasPendientes\(ambito, employeeId, hoy\)/)
    expect(s).toMatch(/pulse: pulse\.map\(/)
  })

  it('una falla del Pulse no tumba el Inicio, y la fecha se formatea con el helper del repo', () => {
    const s = leer('app/portales/rrhh/inicio/page.tsx')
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
