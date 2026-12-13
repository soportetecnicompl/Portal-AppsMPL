import { describe, expect, it } from 'vitest'
import { armarCorreoFirma } from './correo'

const ENLACE = 'https://portal.mpl.hn/firmar/abc_DEF-123'
const CADUCA = new Date('2026-12-11T18:00:00Z')

describe('armarCorreoFirma', () => {
  it('lleva el enlace en el html y en el texto, y el destinatario que se le dé', () => {
    const c = armarCorreoFirma({ nombre: 'Ana', enlace: ENLACE, caduca: CADUCA, para: 'ana@gmail.com' })
    expect(c.to).toBe('ana@gmail.com')
    expect(c.html).toContain(`href="${ENLACE}"`)
    expect(c.text).toContain(ENLACE)
    expect(c.subject).toMatch(/firma/i)
  })

  it('dice hasta cuándo vale el enlace', () => {
    const c = armarCorreoFirma({ nombre: 'Ana', enlace: ENLACE, caduca: CADUCA })
    expect(c.text).toContain('2026')
    expect(c.text).toMatch(/diciembre/i)
  })

  it('escapa el nombre y el documento: son texto de usuario', () => {
    const c = armarCorreoFirma({
      nombre: '<script>alert(1)</script> & "Ana"',
      documento: '<img src=x onerror=alert(2)>',
      enlace: ENLACE,
      caduca: CADUCA,
    })
    expect(c.html).not.toContain('<script>')
    expect(c.html).not.toContain('<img src=x')
    expect(c.html).toContain('&lt;script&gt;')
    expect(c.html).toContain('&amp;')
  })

  it('escapa el enlace en el atributo: una comilla no lo rompe', () => {
    const c = armarCorreoFirma({ nombre: 'Ana', enlace: 'https://x.test/firmar/a"onmouseover="y', caduca: CADUCA })
    expect(c.html).not.toContain('"onmouseover="y')
  })

  it('tolera una fecha inválida sin lanzar', () => {
    expect(() => armarCorreoFirma({ nombre: 'Ana', enlace: ENLACE, caduca: new Date('x') })).not.toThrow()
  })

  it('dice quién pide la firma: el origen dado, o Recursos Humanos por defecto', () => {
    const it = armarCorreoFirma({ nombre: 'Ana', enlace: ENLACE, caduca: CADUCA, origen: 'Tecnología (IT)' })
    expect(it.text).toContain('Tecnología (IT) te pide firmar')
    expect(it.html).toContain('Tecnología (IT) te pide firmar')
    const rrhh = armarCorreoFirma({ nombre: 'Ana', enlace: ENLACE, caduca: CADUCA })
    expect(rrhh.text).toContain('Recursos Humanos te pide firmar')
    expect(rrhh.html).toContain('Recursos Humanos te pide firmar')
  })
})
