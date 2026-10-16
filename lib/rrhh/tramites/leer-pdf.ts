/**
 * Lee de vuelta el texto de un PDF hecho con `generarConstanciaPdf`. SOLO lo importan tests
 * (un test de constancia-pdf.test.ts lo vigila con un grep sobre el código de producción).
 *
 * pdf-lib 1.17.1 escribe cada línea como `<hex> Tj` dentro de un flujo de contenido FlateDecode, con
 * la fuente estándar en WinAnsi (que coincide con latin1 en las letras del español).
 * Cubre solo ese formato: no es un lector de PDF general.
 */
import { inflateSync } from 'node:zlib'
import { PDFArray, PDFDocument, PDFName, PDFRawStream, type PDFObject } from 'pdf-lib'

export async function textoDelPdf(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes)
  const lineas: string[] = []
  for (const pagina of doc.getPages()) {
    const contenido = pagina.node.Contents()
    const flujos: (PDFObject | undefined)[] = contenido instanceof PDFArray
      ? contenido.asArray().map(r => doc.context.lookup(r))
      : [contenido]
    for (const f of flujos) {
      if (!(f instanceof PDFRawStream)) continue
      const crudo = Buffer.from(f.getContents())
      const plano = f.dict.get(PDFName.of('Filter')) ? inflateSync(crudo) : crudo
      for (const m of plano.toString('latin1').matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g)) {
        lineas.push(Buffer.from(m[1]!, 'hex').toString('latin1'))
      }
    }
  }
  return lineas.join('\n')
}
