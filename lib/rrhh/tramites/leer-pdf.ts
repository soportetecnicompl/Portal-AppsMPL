/**
 * Lee de vuelta el texto de un PDF hecho con `generarConstanciaPdf`. SOLO lo importan tests
 * (constancia-pdf.test.ts lo vigila con un grep sobre el código de producción).
 *
 * pdf-lib 1.17.1 escribe cada línea como `1 0 0 1 <x> <y> Tm <hex> Tj` dentro de un flujo de contenido
 * FlateDecode, con la fuente estándar en WinAnsi (cp1252). Los bytes 0x20-0x7E y 0xA0-0xFF coinciden
 * con latin1; el bloque 0x80-0x9F (euro, comillas tipográficas, rayas, viñeta...) se decodifica con
 * la tabla de cp1252 de abajo. Cubre solo ese formato: no es un lector de PDF general.
 */
import { inflateSync } from 'node:zlib'
import { PDFArray, PDFDocument, PDFName, PDFRawStream, type PDFObject } from 'pdf-lib'

const CP1252_ALTO = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ'

function decodificar(bytes: Buffer): string {
  let s = ''
  for (const b of bytes) s += b >= 0x80 && b <= 0x9f ? CP1252_ALTO[b - 0x80]! : String.fromCharCode(b)
  return s
}

export interface LineaLeida {
  pagina: number
  x: number
  y: number
  texto: string
}

export async function lineasDelPdf(bytes: Uint8Array): Promise<LineaLeida[]> {
  const doc = await PDFDocument.load(bytes)
  const lineas: LineaLeida[] = []
  doc.getPages().forEach((pagina, indice) => {
    const contenido = pagina.node.Contents()
    const flujos: (PDFObject | undefined)[] = contenido instanceof PDFArray
      ? contenido.asArray().map(r => doc.context.lookup(r))
      : [contenido]
    for (const f of flujos) {
      if (!(f instanceof PDFRawStream)) continue
      const crudo = Buffer.from(f.getContents())
      const plano = f.dict.get(PDFName.of('Filter')) ? inflateSync(crudo) : crudo
      const re = /1 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm\s*<([0-9A-Fa-f]*)>\s*Tj/g
      for (const m of plano.toString('latin1').matchAll(re)) {
        lineas.push({ pagina: indice + 1, x: Number(m[1]), y: Number(m[2]), texto: decodificar(Buffer.from(m[3]!, 'hex')) })
      }
    }
  })
  return lineas
}

export async function textoDelPdf(bytes: Uint8Array): Promise<string> {
  return (await lineasDelPdf(bytes)).map(l => l.texto).join('\n')
}
