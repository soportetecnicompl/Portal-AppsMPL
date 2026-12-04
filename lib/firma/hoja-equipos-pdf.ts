// PDF de la hoja de responsabilidad de equipos. Módulo puro: recibe bloques y datos, devuelve bytes.
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib'
import { textoSeguro } from './sellar'
import {
  etiquetaCondicion, lineaMarca,
  type BloqueHoja, type DatosHoja, type EquipoHoja, type Segmento,
} from './hoja-equipos'

const A4: [number, number] = [595.28, 841.89]
const MARGEN = 64
const TAM = 10.5
const INTERLINEA = 14.5
const TINTA = rgb(0.1, 0.1, 0.1)
const GRIS = rgb(0.4, 0.4, 0.4)
const VACIO = '—'
const ALTO_FIRMA = 120

interface Palabra { texto: string; fuente: PDFFont; ancho: number }

export async function renderizarHoja(args: {
  titulo: string
  bloques: BloqueHoja[]
  datos: DatosHoja
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const normal = await doc.embedFont(StandardFonts.Helvetica)
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold)
  const anchoUtil = A4[0] - MARGEN * 2
  const seguro = (t: string) => textoSeguro(t, normal)

  let pagina!: PDFPage
  let y = 0
  const nuevaPagina = () => {
    pagina = doc.addPage(A4)
    y = A4[1] - MARGEN
  }
  const asegurar = (alto: number) => {
    if (y - alto < MARGEN) nuevaPagina()
  }
  nuevaPagina()

  // Título centrado.
  const titulo = seguro(args.titulo)
  const tamTitulo = 15
  const anchoTitulo = negrita.widthOfTextAtSize(titulo, tamTitulo)
  pagina.drawText(titulo, {
    x: Math.max(MARGEN, (A4[0] - anchoTitulo) / 2), y: y - tamTitulo, size: tamTitulo, font: negrita, color: TINTA,
  })
  y -= tamTitulo + 24

  function parrafo(segmentos: Segmento[]) {
    // Palabras con su fuente; los espacios se reparten al justificar.
    const palabras: Palabra[] = []
    for (const s of segmentos) {
      const fuente = s.negrita ? negrita : normal
      for (const texto of seguro(s.texto).split(/\s+/).filter(Boolean)) {
        palabras.push({ texto, fuente, ancho: fuente.widthOfTextAtSize(texto, TAM) })
      }
    }
    const espacio = normal.widthOfTextAtSize(' ', TAM)
    const lineas: Palabra[][] = []
    let actual: Palabra[] = []
    let usado = 0
    for (const p of palabras) {
      const nuevo = actual.length ? usado + espacio + p.ancho : p.ancho
      if (actual.length && nuevo > anchoUtil) {
        lineas.push(actual)
        actual = [p]
        usado = p.ancho
      } else {
        actual.push(p)
        usado = nuevo
      }
    }
    if (actual.length) lineas.push(actual)
    lineas.forEach((linea, i) => {
      asegurar(INTERLINEA)
      const ultima = i === lineas.length - 1
      const suma = linea.reduce((a, p) => a + p.ancho, 0)
      const hueco = linea.length > 1 && !ultima ? (anchoUtil - suma) / (linea.length - 1) : espacio
      let x = MARGEN
      for (const p of linea) {
        pagina.drawText(p.texto, { x, y: y - TAM, size: TAM, font: p.fuente, color: TINTA })
        x += p.ancho + hueco
      }
      y -= INTERLINEA
    })
    y -= 8
  }

  function linea(texto: string, opts: { x?: number; font?: PDFFont; size?: number; color?: ReturnType<typeof rgb> } = {}) {
    const font = opts.font ?? normal
    const size = opts.size ?? TAM
    const x = opts.x ?? MARGEN
    let t = seguro(texto)
    // Nunca se sale del ancho útil: recorta con puntos suspensivos.
    while (t.length > 4 && font.widthOfTextAtSize(t, size) > A4[0] - MARGEN - x) t = t.slice(0, -4) + '...'
    asegurar(INTERLINEA)
    pagina.drawText(t, { x, y: y - size, size, font, color: opts.color ?? TINTA })
    y -= INTERLINEA
  }

  function equipos(lista: EquipoHoja[]) {
    lista.forEach((e, i) => {
      const accesorios = e.accesorios.length ? e.accesorios.join(', ') : 'Ninguno'
      const filas: [string, string][] = [
        ['Marca', lineaMarca(e)],
        ['Modelo', e.modelo.trim() || VACIO],
        ['Serie', e.serie.trim() || VACIO],
        ['Accesorios', accesorios],
        ['Estado', etiquetaCondicion(e.condicion)],
      ]
      const asignado = e.asignadoEl && /^\d{4}-\d{2}-\d{2}$/.test(e.asignadoEl)
        ? ` · Asignado el ${e.asignadoEl.split('-').reverse().join('/')}` : ''
      const gris = `Etiqueta IT ${e.etiquetaIt.trim() || VACIO}${asignado}`
      // Todo el equipo en la misma página.
      asegurar(INTERLINEA * (filas.length + 1) + 8)
      const sangria = MARGEN + 18
      filas.forEach(([rotulo, valor], j) => {
        if (j === 0) {
          pagina.drawText(`${i + 1}.`, { x: MARGEN, y: y - TAM, size: TAM, font: negrita, color: TINTA })
        }
        const etiqueta = seguro(`${rotulo}: `)
        const ancho = negrita.widthOfTextAtSize(etiqueta, TAM)
        pagina.drawText(etiqueta, { x: sangria, y: y - TAM, size: TAM, font: negrita, color: TINTA })
        let t = seguro(valor)
        while (t.length > 4 && normal.widthOfTextAtSize(t, TAM) > A4[0] - MARGEN - sangria - ancho) t = t.slice(0, -4) + '...'
        pagina.drawText(t, { x: sangria + ancho, y: y - TAM, size: TAM, font: normal, color: TINTA })
        y -= INTERLINEA
      })
      linea(gris, { x: sangria, size: 9, color: GRIS })
      y -= 6
    })
    y -= 4
  }

  for (const b of args.bloques) {
    if (b.tipo === 'parrafo') parrafo(b.segmentos)
    else equipos(args.datos.equipos)
  }

  // Bloque de firmas: dos columnas, en página nueva si no caben.
  asegurar(ALTO_FIRMA)
  y -= 36
  const colAncho = (anchoUtil - 40) / 2
  const columnas: { x: number; rotulo: string; nombre: string; nota: string }[] = [
    { x: MARGEN, rotulo: 'Firma del Empleado', nombre: args.datos.personaNombre, nota: 'Firma electrónica en la hoja final' },
    {
      x: MARGEN + colAncho + 40, rotulo: 'Firma de Encargado', nombre: args.datos.encargadoNombre,
      nota: `Emitido por ${args.datos.emitidoPor} el ${args.datos.emitidoEl}`,
    },
  ]
  for (const c of columnas) {
    pagina.drawLine({ start: { x: c.x, y }, end: { x: c.x + colAncho, y }, thickness: 0.7, color: GRIS })
    const fila = (texto: string, dy: number, font: PDFFont, size: number, color: ReturnType<typeof rgb>) => {
      let t = seguro(texto)
      while (t.length > 4 && font.widthOfTextAtSize(t, size) > colAncho) t = t.slice(0, -4) + '...'
      pagina.drawText(t, { x: c.x, y: y - dy, size, font, color })
    }
    fila(c.rotulo, 14, normal, 10, TINTA)
    fila(c.nombre, 28, negrita, 10.5, TINTA)
    fila(c.nota, 42, normal, 8.5, GRIS)
  }

  return doc.save()
}
