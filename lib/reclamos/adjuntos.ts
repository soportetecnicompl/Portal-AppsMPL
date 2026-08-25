export const MAX_ARCHIVOS = 10
export const MAX_BYTES = 10 * 1024 * 1024 // 10 MB

/** Lo que la aseguradora acepta: facturas, recetas y exámenes. */
export const TIPOS_PERMITIDOS = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
]

type Resultado = { ok: true } | { ok: false; error: string }

export function validarArchivo(nombre: string, tipoMime: string, bytes: number): Resultado {
  if (!nombre.trim()) return { ok: false, error: 'El archivo no tiene nombre' }
  if (bytes <= 0) return { ok: false, error: `El archivo ${nombre} está vacío` }
  if (bytes > MAX_BYTES) {
    return { ok: false, error: `${nombre} pesa más de 10 MB. Reduce el archivo e intenta de nuevo.` }
  }
  if (!TIPOS_PERMITIDOS.includes(tipoMime)) {
    return { ok: false, error: `El tipo de ${nombre} no está permitido. Solo PDF e imágenes.` }
  }
  return { ok: true }
}

export function validarLote(cantidadActual: number, nuevos: number): Resultado {
  if (cantidadActual + nuevos > MAX_ARCHIVOS) {
    return {
      ok: false,
      error: `Máximo ${MAX_ARCHIVOS} archivos por reclamo. Ya hay ${cantidadActual}.`,
    }
  }
  return { ok: true }
}

/**
 * Ruta dentro del bucket: agrupada por reclamo y prefijada con un uuid, para
 * que dos archivos con el mismo nombre no se sobreescriban. El uuid se recibe
 * como parámetro para que la función sea pura y comprobable.
 */
export function rutaAdjunto(reclamoId: string, nombre: string, uuid: string): string {
  const punto = nombre.lastIndexOf('.')
  const cola = punto > 0 ? nombre.slice(punto) : ''

  // La cola solo se acepta como extensión si PARECE una extensión. No es un
  // detalle: en '../../etc/passwd' el último punto está en la posición 4, así
  // que tomar todo lo que sigue como extensión dejaba './etc/passwd' sin sanear
  // y metía barras en la clave del objeto. Con eso la clave dejaba de tener dos
  // segmentos, y `formaValidaDePath` —que el borrado exige— la rechazaba: el
  // archivo se subía, se registraba y ya no se podía borrar. Con este filtro
  // esa cola no califica y el nombre entero pasa por el saneado.
  // Es la misma corrección que `rutaDocumento` en lib/rrhh/documentos.ts.
  const esExtension = /^\.[a-zA-Z0-9]{1,10}$/.test(cola)
  const ext = esExtension ? cola.toLowerCase() : ''
  const base = (esExtension ? nombre.slice(0, punto) : nombre)
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .slice(0, 60)
  return `${reclamoId}/${uuid}-${base}${ext}`
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * True si el path del bucket pertenece a este reclamo (vive bajo su carpeta).
 * Sin esta comprobación, un cliente manipulado podría registrar bajo su
 * reclamo el objeto de OTRO reclamo, y `eliminarAdjuntoAction` borraría luego
 * el archivo ajeno.
 */
export function perteneceAlReclamo(path: string, reclamoId: string): boolean {
  return path.startsWith(`${reclamoId}/`)
}

/**
 * True si el path tiene exactamente la forma que produce `rutaAdjunto`:
 * `<uuid del reclamo>/<uuid>-<nombre>`. Se usa antes de tocar storage con un
 * path arbitrario que un cliente pudo mandar con cualquier forma.
 */
export function formaValidaDePath(path: string): boolean {
  const partes = path.split('/')
  if (partes.length !== 2) return false
  const [carpeta, archivo] = partes
  if (!UUID_RE.test(carpeta)) return false
  return archivo.length > 37 && archivo[36] === '-' && UUID_RE.test(archivo.slice(0, 36))
}

export type AccionQuitar = 'cancelar_subida' | 'eliminar_registrado' | 'eliminar_no_registrado' | 'quitar_local'

/**
 * Decide qué hacer al pulsar "quitar" sobre una fila de `AdjuntosDrop`, según
 * su estado. Se aísla del componente para poder probarla sin un entorno de
 * React:
 * - 'subiendo': la subida sigue en curso; hay que cancelarla para que, al
 *   resolver, no se registre en BD ni quede huérfana en el bucket.
 * - ya registrada en `reclamo_adjuntos` (tiene `id`): borrar en BD y bucket.
 * - subida al bucket pero sin registrar todavía (modo diferido del wizard,
 *   tiene `path` pero no `id`): borrar solo del bucket.
 * - cualquier otro caso (fila en error, nada persistido): solo se quita de
 *   la vista.
 */
export function decidirAccionAlQuitar(fila: { estado: string; id?: string; path?: string }): AccionQuitar {
  if (fila.estado === 'subiendo') return 'cancelar_subida'
  if (fila.id) return 'eliminar_registrado'
  if (fila.path) return 'eliminar_no_registrado'
  return 'quitar_local'
}

/**
 * True si alguna fila de `AdjuntosDrop` todavía se está subiendo. El wizard
 * lo usa para bloquear "Continuar" en el paso 2: el snapshot de adjuntos
 * pendientes que se manda a `crearReclamoGM` solo incluye filas en estado
 * `listo` (ver `avisar` en el componente), así que si se avanza con una
 * subida en vuelo, ese archivo terminaría subido al bucket pero nunca
 * registrado en `reclamo_adjuntos` — se perdería en silencio. Las filas en
 * `error` no cuentan: el usuario ya ve el error y puede quitarlas o no, pero
 * no bloquean el avance.
 */
export function haySubidaEnCurso(filas: { estado: string }[]): boolean {
  return filas.some(f => f.estado === 'subiendo')
}

/** Lo que reportó el navegador al terminar la subida. */
export interface MetadatoReportado {
  tamano_bytes: number
  tipo_mime: string
}

/** Lo que devuelve el bucket para ese objeto (ver `verificarObjetoSubido`). */
export interface ObjetoEncontrado {
  size: number
  mimetype?: string | null
}

/**
 * Compara el metadato que reportó el navegador contra el objeto real del
 * bucket. El navegador puede desincronizarse (o mentir): lo que importa para
 * lo que se manda a Salesforce es el tamaño y el tipo reales del archivo ya
 * subido, no lo que vino en la llamada de registro.
 */
export function coincideObjetoSubido(reportado: MetadatoReportado, objeto: ObjetoEncontrado | null): Resultado {
  if (!objeto) return { ok: false, error: 'El archivo no existe en el bucket' }
  if (objeto.size !== reportado.tamano_bytes) {
    return { ok: false, error: 'El tamaño del archivo no coincide con el objeto subido' }
  }
  if (objeto.mimetype && objeto.mimetype !== reportado.tipo_mime) {
    return { ok: false, error: 'El tipo del archivo no coincide con el objeto subido' }
  }
  return { ok: true }
}
