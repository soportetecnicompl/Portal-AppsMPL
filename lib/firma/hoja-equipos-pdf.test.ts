import { describe, it, expect } from 'vitest'
import { PDFDocument, PDFName, PDFArray, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { renderizarHoja } from './hoja-equipos-pdf'
import type { BloqueHoja, DatosHoja, EquipoHoja } from './hoja-equipos'

function equipo(over: Partial<EquipoHoja> = {}): EquipoHoja {
  return {
    tipo: 'laptop', marca: 'Lenovo', modelo: 'V15 G4', serie: 'PF9XB5A31278', etiquetaIt: 'IT-0042',
    condicion: 'nueva', asignadoEl: '2026-12-04', accesorios: [], ...over,
  }
}

function datos(equipos: EquipoHoja[]): DatosHoja {
  return {
    fecha: '4 de diciembre de 2026', personaNombre: 'Silvia Pineda', empresaNombre: 'MPL Asesores',
    encargadoNombre: 'Soporte Tecnico', emitidoPor: 'soportetecnico@mpl.hn', emitidoEl: '04/12/2026 09:15', equipos,
  }
}

function bloques(): BloqueHoja[] {
  return [
    { tipo: 'parrafo', segmentos: [{ texto: 'Yo, ', negrita: false }, { texto: 'Silvia Pineda', negrita: true }, { texto: ' recibo el equipo descrito. '.repeat(12), negrita: false }] },
    { tipo: 'equipos' },
    { tipo: 'parrafo', segmentos: [{ texto: 'Fin del texto.', negrita: false }] },
  ]
}

// Texto dibujado en una página: pdf-lib escribe cada Tj como cadena hexadecimal WinAnsi.
function textoPagina(doc: PDFDocument, i: number): string {
  const c = doc.getPage(i).node.lookup(PDFName.of('Contents'))
  const flujos = c instanceof PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c]
  const crudo = flujos.map((f) => Buffer.from(decodePDFRawStream(f as PDFRawStream).decode()).toString('latin1')).join('\n')
  return [...crudo.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)]
    .map((m) => Buffer.from(m[1], 'hex').toString('latin1').replace(/\x97/g, '—'))
    .join('\n')
}

async function textoTodo(bytes: Uint8Array): Promise<{ doc: PDFDocument; paginas: string[] }> {
  const doc = await PDFDocument.load(bytes)
  return { doc, paginas: doc.getPages().map((_, i) => textoPagina(doc, i)) }
}

async function render(equipos: EquipoHoja[]) {
  return renderizarHoja({ titulo: 'Hoja de Responsabilidad', bloques: bloques(), datos: datos(equipos) })
}

describe('renderizarHoja', () => {
  it('genera un PDF válido de una página con un equipo', async () => {
    const bytes = await render([equipo()])
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-')
    const doc = await PDFDocument.load(bytes)
    expect(doc.getPageCount()).toBe(1)
  })

  it('pasa a más páginas con 40 equipos con accesorios', async () => {
    const equipos = Array.from({ length: 40 }, (_, i) =>
      equipo({ serie: `S${i}`, accesorios: ['Cargador Lenovo 65W', 'Mouse Logitech M185'] }))
    const doc = await PDFDocument.load(await render(equipos))
    expect(doc.getPageCount()).toBeGreaterThan(1)
  })

  it('no lanza con emoji en la marca (ñ se conserva)', async () => {
    await expect(render([equipo({ marca: 'Dell 💻 ñandú' })])).resolves.toBeInstanceOf(Uint8Array)
  })

  it('no lanza con modelo, serie y etiqueta vacíos ni sin fecha', async () => {
    await expect(render([equipo({ modelo: '', serie: '', etiquetaIt: '', asignadoEl: null, condicion: null })]))
      .resolves.toBeInstanceOf(Uint8Array)
  })

  it('la coma pegada a un texto en negrita no deja espacio antes de ella', async () => {
    const bytes = await renderizarHoja({
      titulo: 'Hoja de Responsabilidad',
      bloques: [{
        tipo: 'parrafo',
        segmentos: [
          { texto: 'Yo, empleado de ', negrita: false },
          { texto: 'MPL Asesores', negrita: true },
          { texto: ', reconozco.', negrita: false },
        ],
      }],
      datos: datos([equipo()]),
    })
    const doc = await PDFDocument.load(bytes)
    const c = doc.getPage(0).node.lookup(PDFName.of('Contents'))
    const flujos = c instanceof PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c]
    const crudo = flujos.map((f) => Buffer.from(decodePDFRawStream(f as PDFRawStream).decode()).toString('latin1')).join('\n')
    const ops = [...crudo.matchAll(/1 0 0 1 ([\d.-]+) [\d.-]+ Tm\s*<([0-9A-Fa-f]+)>\s*Tj/g)]
      .map((m) => ({ x: parseFloat(m[1]), t: Buffer.from(m[2], 'hex').toString('latin1') }))
    const asesores = ops.find((o) => o.t === 'Asesores')
    const coma = ops.find((o) => o.t === ',')
    expect(asesores).toBeDefined()
    expect(coma).toBeDefined()
    const medida = await PDFDocument.create()
    const bold = await medida.embedFont('Helvetica-Bold')
    expect(coma!.x).toBeCloseTo(asesores!.x + bold.widthOfTextAtSize('Asesores', 10.5), 1)
  })

  it('la firma no cabe en la página actual: pasa a una nueva sin romper', async () => {
    for (let n = 1; n <= 12; n++) {
      const doc = await PDFDocument.load(await render(Array.from({ length: n }, () => equipo())))
      expect(doc.getPageCount()).toBeGreaterThanOrEqual(1)
    }
  })

  it('envuelve los accesorios largos sin recortar ningún nombre', async () => {
    const nombres = Array.from({ length: 8 }, (_, i) => `Accesorio${i}X`)
    const largos = nombres.map((n) => `${n} Logitech Inalambrico Ergonomico Modelo Especial`)
    const { paginas } = await textoTodo(await render([equipo({ accesorios: largos })]))
    const todo = paginas.join('\n').replace(/\n/g, ' ')
    for (const n of nombres) expect(todo).toContain(n)
    expect(todo).toContain('Especial')
    expect(todo).not.toContain('...')
  })

  it('corta por caracteres una palabra más ancha que la página', async () => {
    const serie = 'X'.repeat(200)
    const { paginas } = await textoTodo(await render([equipo({ serie })]))
    expect(paginas.join('').replace(/\n/g, '').match(/X/g)?.length).toBe(200)
  })

  it('la firma pasa sola a una página nueva cuando no cabe', async () => {
    let hallado = false
    for (let n = 1; n <= 12 && !hallado; n++) {
      const { doc, paginas } = await textoTodo(await render(Array.from({ length: n }, () => equipo())))
      if (doc.getPageCount() === 2 && paginas[1].includes('Firma del Empleado')) {
        hallado = true
        expect(paginas[0]).not.toContain('Firma del Empleado')
        expect(paginas[1]).toContain('Firma de Encargado')
      }
    }
    expect(hallado).toBe(true)
  })

  it('dibuja — para vacíos y ? para el emoji, conservando la ñ', async () => {
    const { paginas } = await textoTodo(await render([
      equipo({ marca: 'Dell 💻 ñandú', modelo: '', serie: '', etiquetaIt: '' }),
    ]))
    const t = paginas.join('\n')
    expect(t).toContain('Modelo: ')
    expect(t).toContain('—')
    expect(t).toContain('Dell ? ñandú')
    expect(t).toContain('Etiqueta IT —')
  })

  it('el bloque de firmas envuelve nombres largos y el correo del encargado, sin puntos suspensivos', async () => {
    const emisor = `${'encargado.con.un.nombre.muy.largo'.repeat(3)}@empresa-con-dominio-largo.example.com`
    const d = {
      ...datos([equipo()]),
      personaNombre: 'María de los Ángeles Fernández de la Cruz y Montenegro Villalobos',
      encargadoNombre: emisor, emitidoPor: emisor,
    }
    const bytes = await renderizarHoja({ titulo: 'Hoja', bloques: bloques(), datos: d })
    const { paginas } = await textoTodo(bytes)
    const todo = paginas.join(String.fromCharCode(10)).replace(/\n/g, '')
    expect(todo).not.toContain('...')
    expect(todo).toContain('Villalobos')
    expect(todo.split(emisor).length - 1).toBe(2) // como nombre y en «Emitido por»
  })

  it('la línea «Emitido por» larga conserva fecha y hora', async () => {
    const d = { ...datos([equipo()]), emitidoPor: `${'a'.repeat(90)}@mpl.hn`, emitidoEl: '04/12/2026 09:15' }
    const { paginas } = await textoTodo(await renderizarHoja({ titulo: 'Hoja', bloques: bloques(), datos: d }))
    expect(paginas.join(String.fromCharCode(10)).replace(/\n/g, '')).toContain('el 04/12/2026 09:15')
  })

  it('el bloque de firmas con textos largos nunca se sale de la página', async () => {
    const largo = 'Nombre '.repeat(40).trim()
    for (let n = 1; n <= 12; n++) {
      const d = { ...datos(Array.from({ length: n }, () => equipo())), personaNombre: largo, encargadoNombre: largo }
      const { doc, paginas } = await textoTodo(await renderizarHoja({ titulo: 'Hoja', bloques: bloques(), datos: d }))
      const ultima = paginas[doc.getPageCount() - 1]
      expect(ultima).toContain('Firma de Encargado')
      // Ninguna línea se dibuja bajo el margen inferior.
      const c = doc.getPage(doc.getPageCount() - 1).node.lookup(PDFName.of('Contents'))
      const flujos = c instanceof PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c]
      const crudo = flujos.map((f) => Buffer.from(decodePDFRawStream(f as PDFRawStream).decode()).toString('latin1')).join(String.fromCharCode(10))
      const ys = [...crudo.matchAll(/1 0 0 1 [\d.]+ ([\d.]+) Tm/g)].map((m) => Number(m[1]))
      expect(ys.length).toBeGreaterThan(0)
      for (const y of ys) expect(y).toBeGreaterThanOrEqual(64 - 1)
    }
  })

  it('una palabra más ancha que la línea en un párrafo se parte sin perder caracteres', async () => {
    const b: BloqueHoja[] = [
      { tipo: 'parrafo', segmentos: [{ texto: `inicio ${'Z'.repeat(150)} fin`, negrita: false }] },
      { tipo: 'equipos' },
    ]
    const { paginas } = await textoTodo(await renderizarHoja({ titulo: 'Hoja', bloques: b, datos: datos([equipo()]) }))
    expect(paginas.join('').replace(/\n/g, '').match(/Z/g)?.length).toBe(150)
  })
})
