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

/** Parte el texto en líneas que caben en `max`; una palabra más ancha se corta por caracteres. */
function envolver(texto: string, font: PDFFont, size: number, max: number): string[] {
  const lineas: string[] = []
  let actual = ''
  const ancho = (t: string) => font.widthOfTextAtSize(t, size)
  for (const palabra of texto.split(/\s+/).filter(Boolean)) {
    const prueba = actual ? `${actual} ${palabra}` : palabra
    if (ancho(prueba) <= max) { actual = prueba; continue }
    if (actual) { lineas.push(actual); actual = '' }
    let resto = palabra
    while (ancho(resto) > max) {
      let n = resto.length - 1
      while (n > 1 && ancho(resto.slice(0, n)) > max) n--
      lineas.push(resto.slice(0, n))
      resto = resto.slice(n)
    }
    actual = resto
  }
  if (actual || !lineas.length) lineas.push(actual)
  return lineas
}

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

  function equipos(lista: EquipoHoja[]) {
    const sangria = MARGEN + 18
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
      // Se envuelve todo antes de dibujar para reservar el alto real del bloque.
      const armadas = filas.map(([rotulo, valor]) => {
        const etiqueta = seguro(`${rotulo}: `)
        const ancho = negrita.widthOfTextAtSize(etiqueta, TAM)
        return { etiqueta, ancho, lineas: envolver(seguro(valor), normal, TAM, A4[0] - MARGEN - sangria - ancho) }
      })
      const lineasGris = envolver(seguro(gris), normal, 9, A4[0] - MARGEN - sangria)
      const total = armadas.reduce((a, f) => a + f.lineas.length, 0) + lineasGris.length
      const alto = INTERLINEA * total + 6
      // El bloque no se parte salvo que solo él exceda una página; entonces sigue en la siguiente.
      if (alto <= A4[1] - MARGEN * 2) asegurar(alto)
      armadas.forEach((f, j) => {
        f.lineas.forEach((texto, k) => {
          asegurar(INTERLINEA)
          if (j === 0 && k === 0) {
            pagina.drawText(`${i + 1}.`, { x: MARGEN, y: y - TAM, size: TAM, font: negrita, color: TINTA })
          }
          if (k === 0) pagina.drawText(f.etiqueta, { x: sangria, y: y - TAM, size: TAM, font: negrita, color: TINTA })
          pagina.drawText(texto, { x: sangria + f.ancho, y: y - TAM, size: TAM, font: normal, color: TINTA })
          y -= INTERLINEA
        })
      })
      for (const texto of lineasGris) {
        asegurar(INTERLINEA)
        pagina.drawText(texto, { x: sangria, y: y - 9, size: 9, font: normal, color: GRIS })
        y -= INTERLINEA
      }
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
