import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Sin comentarios: el de arriba explica justamente por qué no se redirige a esa ruta.
const fuente = readFileSync(join(process.cwd(), 'app/portales/rrhh/mi-expediente/page.tsx'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('Mi expediente', () => {
  // /colaboradores/[id] solo existe en el menú de Administrar: redirigir allí sacaba a la jefatura y
  // a RRHH de Mi espacio al abrir sus propios datos.
  it('dibuja la ficha en su ruta y no redirige a la de Administrar', () => {
    expect(fuente).not.toMatch(/redirect\(/)
    expect(fuente).not.toContain('/colaboradores/')
    expect(fuente).toContain('<FichaDePersona id={employeeId} />')
  })
})
