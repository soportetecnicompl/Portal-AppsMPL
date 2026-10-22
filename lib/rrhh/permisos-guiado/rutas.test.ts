import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'

/** El fuente sin comentarios y sin importar si el archivo está en CRLF. */
function fuente(ruta: string): string {
  return readFileSync(join(process.cwd(), ruta), 'utf8')
    .split(/\r?\n/)
    .filter(l => !/^\s*(\/\/|\/?\*)/.test(l))
    .join('\n')
}

const PAGINA = 'app/portales/rrhh/mis-vacaciones/nueva/page.tsx'

describe('/mis-vacaciones/nueva', () => {
  it('la página llama a requireRrhhPerms y a opcionesGuiadas', () => {
    const f = fuente(PAGINA)
    expect(f).toMatch(/await requireRrhhPerms\(\)/)
    expect(f).toMatch(/await opcionesGuiadas\(\)/)
    expect(f).toContain('<Migaja />')
    expect(f).toContain('p-4 sm:p-6')
  })

  it('no usa alcanceVe como guard ni pide el nombre de la persona', () => {
    const f = fuente(PAGINA)
    expect(f).not.toContain('alcanceVe')
    expect(f).not.toMatch(/getColaborador|first_name|last_name/)
  })

  it('sin ficha en el padrón da el mensaje claro y con error muestra role="alert"', () => {
    const f = fuente(PAGINA)
    expect(f).toContain('miColaboradorId(')
    expect(f).toContain('no está vinculado a un colaborador del padrón')
    expect(f).toMatch(/role="alert"/)
  })
})
