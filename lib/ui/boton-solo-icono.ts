/**
 * Encuentra los `<Button>` que no tienen nombre accesible: su único contenido es un icono (o no
 * tienen hijos) y no llevan `aria-label`. Un lector de pantalla solo anunciaría "botón".
 *
 * Devuelve las líneas (base 1) donde empieza cada uno. Las líneas se cuentan por `\n`, así que da lo
 * mismo con CRLF.
 *
 * La apertura se recorre respetando llaves y comillas: un `/>` dentro de `icono={<Check />}` NO
 * cierra el botón, y un `=>` de una función flecha tampoco.
 */
function finDeApertura(s: string, ini: number): number {
  let llaves = 0
  let comilla: string | null = null
  for (let i = ini; i < s.length; i++) {
    const c = s[i]
    if (comilla) { if (c === comilla && s[i - 1] !== '\\') comilla = null; continue }
    if (llaves === 0 && (c === '"' || c === "'")) { comilla = c; continue }
    if (c === '{') llaves++
    else if (c === '}') llaves--
    else if (c === '>' && llaves === 0 && s[i - 1] !== '=') return i
  }
  return -1
}

const UN_SOLO_ELEMENTO = /^<[A-Z][A-Za-z0-9]*\b[^<]*\/>$/

export function botonesSoloIconoSinNombre(contenido: string): number[] {
  const lineas: number[] = []
  const re = /<Button(?=[\s>/])/g
  let m: RegExpExecArray | null
  while ((m = re.exec(contenido))) {
    const fin = finDeApertura(contenido, m.index)
    if (fin === -1) continue
    const apertura = contenido.slice(m.index, fin + 1)
    if (/aria-label/.test(apertura)) continue
    const autocerrado = contenido[fin - 1] === '/'
    let sinNombre = autocerrado
    if (!autocerrado) {
      const cierre = contenido.indexOf('</Button>', fin)
      if (cierre === -1) continue
      const hijos = contenido.slice(fin + 1, cierre).trim()
      sinNombre = hijos === '' || UN_SOLO_ELEMENTO.test(hijos)
    }
    if (sinNombre) lineas.push(contenido.slice(0, m.index).split('\n').length)
  }
  return lineas
}
