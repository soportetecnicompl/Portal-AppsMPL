/**
 * Validación y cálculo de vencimientos de los documentos del expediente.
 *
 * Módulo PURO: no toca Supabase ni Storage. Es lo que permite probar entero lo que más se puede
 * equivocar —la aritmética de fechas y la validación de rutas— sin levantar nada.
 *
 * Copia el patrón de lib/reclamos/adjuntos.ts, que ya está probado en producción, incluidas sus
 * dos defensas contra un cliente manipulado (ver abajo).
 */

export const MAX_BYTES = 10 * 1024 * 1024 // 10 MB, igual que el bucket de la migración

/** Lo que tiene sentido guardar en un expediente: PDF e imágenes de documentos escaneados. */
export const TIPOS_PERMITIDOS = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
]

/**
 * Espejo del CHECK de `rrhh_documentos.tipo` en la migración. Si cambia uno, cambia el otro.
 *
 * El orden importa y no es alfabético: 'otro' va último porque es el cajón de sastre, y en el
 * `select` de la pantalla tiene que quedar al final.
 *
 * Que este espejo esté al día ya no depende de que alguien lea este comentario: hay una prueba
 * estructural que lee la última definición del CHECK en las migraciones y la compara con esta
 * lista. Ver documentos.test.ts.
 */
export const TIPOS_DOCUMENTO = [
  { valor: 'contrato', label: 'Contrato laboral' },
  { valor: 'identidad', label: 'Documento de identidad' },
  { valor: 'rtn', label: 'RTN' },
  { valor: 'antecedentes', label: 'Antecedentes penales' },
  { valor: 'titulo', label: 'Título académico' },
  { valor: 'certificado', label: 'Certificado' },
  { valor: 'examen_medico', label: 'Examen médico' },
  { valor: 'carnet_ihss', label: 'Carné del IHSS' },
  { valor: 'licencia_conducir', label: 'Licencia de conducir' },
  { valor: 'constancia', label: 'Constancia' },
  { valor: 'boleta_incapacidad', label: 'Boleta de incapacidad' },
  { valor: 'amonestacion', label: 'Amonestación' },
  { valor: 'evaluacion', label: 'Evaluación de desempeño' },
  { valor: 'descargo_firmado', label: 'Documento firmado' },
  { valor: 'otro', label: 'Otro' },
] as const

/**
 * Tipo que SOLO crea el flujo de firma electrónica (inserta la fila directo, con el PDF sellado). No
 * se ofrece en el selector de subida manual ni lo acepta `registrarDocumento`: un documento subido a
 * mano no puede hacerse pasar por un documento firmado. Sigue en `TIPOS_DOCUMENTO` porque esa lista
 * es espejo del CHECK de la base y sirve para ETIQUETAR.
 */
export const TIPO_SOLO_FIRMA = 'descargo_firmado'

/** Los tipos que una persona puede elegir al subir un documento a mano. */
export const TIPOS_DOCUMENTO_MANUAL = TIPOS_DOCUMENTO.filter(t => t.valor !== TIPO_SOLO_FIRMA)

type Resultado = { ok: true } | { ok: false; error: string }

export function validarDocumento(nombre: string, tipoMime: string, bytes: number): Resultado {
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

// ── Rutas dentro del bucket ─────────────────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Ruta del objeto: agrupada por colaborador y prefijada con un uuid, para que dos archivos con
 * el mismo nombre no se sobreescriban. El uuid entra por parámetro para que la función sea pura
 * y comprobable — quien llama usa `randomUUID()`.
 */
export function rutaDocumento(employeeId: string, nombre: string, uuid: string): string {
  return `${employeeId}/${uuid}-${saneadoDeNombre(nombre)}`
}

/**
 * El nombre de archivo, saneado para usar como último tramo de un path de Storage.
 *
 * Se exporta porque lo usan DOS convenciones de ruta: la de los documentos de una persona
 * (`rutaDocumento`) y la de los archivos de la empresa (`rutaArchivoEmpresa` en lib/rrhh/
 * archivos.ts). Reimplementarlo en el segundo lugar sería reimplementar la defensa contra el
 * path traversal, que es exactamente el código que no se debe escribir dos veces.
 *
 * La cola sólo se acepta como extensión si PARECE una extensión. No es un detalle: en
 * '../../etc/passwd' el último punto está en la posición 4, así que tomar todo lo que sigue como
 * extensión dejaría './etc/passwd' sin sanear y produciría un path con barras de más. Con este
 * filtro esa cola no califica, y el nombre entero pasa por el saneado.
 */
export function saneadoDeNombre(nombre: string): string {
  const punto = nombre.lastIndexOf('.')
  const cola = punto > 0 ? nombre.slice(punto) : ''

  const esExtension = /^\.[a-zA-Z0-9]{1,10}$/.test(cola)
  const ext = esExtension ? cola.toLowerCase() : ''
  const base = (esExtension ? nombre.slice(0, punto) : nombre)
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .slice(0, 60)
  return `${base}${ext}`
}

/**
 * PRIMERA DEFENSA: el path pertenece a este colaborador.
 *
 * Sin esta comprobación, un cliente manipulado podría registrar bajo un colaborador el documento
 * de OTRO, y el borrado se llevaría después el archivo ajeno. Es el mismo agujero que
 * `perteneceAlReclamo` cierra en reclamos.
 *
 * Compara la carpeta completa y no un `startsWith` del id: `startsWith` aceptaría
 * `<id>-malicioso/...`, que es otra carpeta.
 */
export function perteneceAlColaborador(path: string, employeeId: string): boolean {
  const barra = path.indexOf('/')
  if (barra === -1) return false
  return path.slice(0, barra) === employeeId
}

/**
 * SEGUNDA DEFENSA (parte pura): el path tiene exactamente la forma que produce `rutaDocumento`.
 * Se comprueba antes de tocar Storage con un path que un cliente pudo mandar con cualquier forma.
 */
export function formaValidaDePath(path: string): boolean {
  const partes = path.split('/')
  if (partes.length !== 2) return false
  const [carpeta, archivo] = partes
  if (!UUID_RE.test(carpeta)) return false
  return archivo.length > 37 && archivo[36] === '-' && UUID_RE.test(archivo.slice(0, 36))
}

// ── Vencimientos ────────────────────────────────────────────────────────────────

export type EstadoVencimiento =
  | 'vencido'
  | 'por_vencer_30'
  | 'por_vencer_60'
  | 'por_vencer_90'
  | 'vigente'
  | 'no_vence'

/**
 * Días entre dos fechas ISO ('YYYY-MM-DD'). Positivo si `fecha` es futura.
 *
 * Se parsean como UTC a propósito: `new Date('2026-08-21')` es medianoche UTC, y hacer la
 * aritmética en UTC evita que un cambio de horario de verano corra el resultado un día. La fecha
 * de referencia entra por parámetro —nunca `new Date()` acá dentro— para que la función sea pura.
 */
export function diasHasta(fecha: string, hoy: string): number {
  const MS_DIA = 86_400_000
  const a = Date.parse(`${fecha}T00:00:00Z`)
  const b = Date.parse(`${hoy}T00:00:00Z`)
  return Math.round((a - b) / MS_DIA)
}

/**
 * En qué estado está un documento respecto de su vencimiento.
 *
 * Un documento que vence HOY **no está vencido**: todavía sirve hoy. Tratarlo como vencido haría
 * que RRHH persiga a alguien por un carné que aún es válido, y haría que el tablero mienta
 * justo el día en que importa.
 */
export function estadoVencimiento(
  fechaVencimiento: string | null | undefined,
  hoy: string,
): EstadoVencimiento {
  if (!fechaVencimiento) return 'no_vence'
  const dias = diasHasta(fechaVencimiento, hoy)
  if (dias < 0) return 'vencido'
  if (dias <= 30) return 'por_vencer_30'
  if (dias <= 60) return 'por_vencer_60'
  if (dias <= 90) return 'por_vencer_90'
  return 'vigente'
}

export interface ConVencimiento {
  fecha_vencimiento: string | null
}

/**
 * Reparte los documentos en los grupos del tablero, con los urgentes ordenados por fecha.
 *
 * `requierenAtencion` cuenta lo vencido más lo que vence en 30 días: es el número que va en la
 * tarjeta de resumen, y el único que justifica interrumpir a alguien.
 */
export function agruparPorVencimiento<T extends ConVencimiento>(documentos: readonly T[], hoy: string) {
  const grupos = {
    vencidos: [] as T[],
    porVencer30: [] as T[],
    porVencer60: [] as T[],
    porVencer90: [] as T[],
    vigentes: [] as T[],
  }

  for (const d of documentos) {
    switch (estadoVencimiento(d.fecha_vencimiento, hoy)) {
      case 'vencido': grupos.vencidos.push(d); break
      case 'por_vencer_30': grupos.porVencer30.push(d); break
      case 'por_vencer_60': grupos.porVencer60.push(d); break
      case 'por_vencer_90': grupos.porVencer90.push(d); break
      default: grupos.vigentes.push(d)
    }
  }

  // Lo que vence antes, antes. Los que no vencen van al final de su grupo.
  const porFecha = (a: T, b: T) =>
    (a.fecha_vencimiento ?? '9999-12-31').localeCompare(b.fecha_vencimiento ?? '9999-12-31')
  grupos.vencidos.sort(porFecha)
  grupos.porVencer30.sort(porFecha)
  grupos.porVencer60.sort(porFecha)
  grupos.porVencer90.sort(porFecha)
  grupos.vigentes.sort(porFecha)

  return {
    ...grupos,
    requierenAtencion: grupos.vencidos.length + grupos.porVencer30.length,
  }
}

/** Texto para la interfaz: "vence en 12 días", "vencido hace 5 días". */
export function textoVencimiento(fechaVencimiento: string | null, hoy: string): string {
  if (!fechaVencimiento) return 'No vence'
  const dias = diasHasta(fechaVencimiento, hoy)
  if (dias === 0) return 'Vence hoy'
  if (dias < 0) {
    const d = Math.abs(dias)
    return `Vencido hace ${d} ${d === 1 ? 'día' : 'días'}`
  }
  return `Vence en ${dias} ${dias === 1 ? 'día' : 'días'}`
}

/**
 * Por qué no se puede subir un documento, o null si se puede. Pura, para que la pantalla no
 * tenga que adivinar: antes el botón simplemente no aparecía y nadie sabía por qué.
 * El permiso gana sobre la vista consolidada: sin permiso, cambiar de empresa no arregla nada.
 */
export function motivoSubidaBloqueada(p: { puedeEditar: boolean; consolidado: boolean }): string | null {
  if (!p.puedeEditar) {
    return 'No tienes permiso para subir documentos al expediente. Pídele a RRHH que te lo habilite.'
  }
  if (p.consolidado) {
    return 'Estás viendo todas las empresas a la vez. Elige una sola empresa en el selector para subir documentos.'
  }
  return null
}
