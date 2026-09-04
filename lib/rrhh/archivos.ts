// Los archivos de la EMPRESA: el reglamento, las políticas, los formularios.
//
// Módulo PURO. La ruta en Storage, la visibilidad de cada carpeta y el armado de la pantalla se
// deciden acá; el IO vive en archivos-server.ts y archivos-actions.ts.
//
// ── Qué los distingue de `rrhh_documentos` ──
// Aquéllos pertenecen a UNA persona y su alcance decide quién los ve. Éstos no son de nadie: son
// de la empresa, y quién los ve lo decide la CARPETA. Son dos cosas distintas con dos tablas
// distintas, y las rutas en el bucket son disjuntas a propósito (ver `rutaArchivoEmpresa`).

import { saneadoDeNombre } from './documentos'
import type { TipoAlcance } from './alcance'

/** Los tres niveles del CHECK de `rrhh_carpetas_archivo.visible_para`. */
export const VISIBILIDADES = ['todos', 'jefaturas', 'rrhh'] as const

export type Visibilidad = (typeof VISIBILIDADES)[number]

export const ETIQUETA_VISIBILIDAD: Record<Visibilidad, string> = {
  todos: 'Toda la empresa',
  jefaturas: 'Jefaturas y RRHH',
  rrhh: 'Sólo Recursos Humanos',
}

/**
 * ¿Esta carpeta se le muestra a quien tiene este alcance?
 *
 * Se apoya en el ALCANCE que el módulo ya tiene y no en un permiso nuevo, porque el alcance ya
 * dice exactamente lo que hace falta saber: quién habla de sí mismo, quién de un equipo y quién de
 * toda la empresa. Un permiso aparte sería una segunda escala que puede contradecir a la primera.
 *
 * Un valor desconocido en la base —una visibilidad que alguien agregue al CHECK antes que a este
 * archivo— se trata como la MÁS restrictiva. Falla cerrado: una carpeta que no se ve es un
 * problema que alguien reporta; una que se ve de más, no.
 */
export function puedeVerCarpeta(visiblePara: string, alcance: TipoAlcance): boolean {
  switch (visiblePara) {
    case 'todos':
      return true
    case 'jefaturas':
      return alcance === 'equipo' || alcance === 'todos'
    case 'rrhh':
      return alcance === 'todos'
    default:
      return false
  }
}

/**
 * La ruta de un archivo de empresa en el bucket: `empresa/<uuid>-<nombre saneado>`.
 *
 * ── Por qué el prefijo literal ──
 * La ruta de un documento personal es `<uuid del colaborador>/<uuid>-<nombre>`, y
 * `formaValidaDePath` exige que el primer tramo sea un uuid. `empresa` no lo es, así que los dos
 * espacios de nombres son DISJUNTOS por construcción: un archivo de empresa no puede registrarse
 * como documento de una persona, ni al revés. No es una convención de orden, es la barrera.
 *
 * La carpeta NO va en la ruta. Si fuera parte del path, mover un archivo de carpeta obligaría a
 * moverlo también en el bucket — dos operaciones que pueden quedar a medias. La carpeta es una
 * columna.
 */
export const PREFIJO_EMPRESA = 'empresa'

export function rutaArchivoEmpresa(nombre: string, uuid: string): string {
  return `${PREFIJO_EMPRESA}/${uuid}-${saneadoDeNombre(nombre)}`
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * ¿El path tiene la forma que produce `rutaArchivoEmpresa`?
 *
 * Misma defensa que `formaValidaDePath` para los documentos personales: el navegador manda el path
 * al registrar, así que el servidor tiene que comprobar que sea uno que él mismo podría haber
 * producido — y no, por ejemplo, la ruta del expediente de otra persona.
 */
export function formaValidaDePathEmpresa(path: string): boolean {
  const partes = path.split('/')
  if (partes.length !== 2) return false
  const [prefijo, archivo] = partes
  if (prefijo !== PREFIJO_EMPRESA) return false
  return archivo.length > 37 && archivo[36] === '-' && UUID_RE.test(archivo.slice(0, 36))
}

// ── El armado de la pantalla ────────────────────────────────────────────────────

export interface Carpeta {
  id: string
  nombre: string
  descripcion: string
  visible_para: string
  orden: number
  activo: boolean
}

export interface Archivo {
  id: string
  carpeta_id: string
  storage_path: string
  nombre_original: string
  tipo_mime: string
  tamano_bytes: number
  descripcion: string
  subido_por_email: string
  created_at: string
}

export interface CarpetaConArchivos {
  carpeta: Carpeta
  archivos: Archivo[]
}

/**
 * Las carpetas que este alcance puede ver, cada una con sus archivos.
 *
 * ── Las carpetas vacías SE MUESTRAN ──
 * Y es deliberado. Una carpeta "Formularios" vacía le dice a RRHH que falta subir los formularios;
 * esconderla haría que el hueco sea invisible justo para quien tiene que llenarlo. Lo que no se
 * muestra es la carpeta que el alcance no puede ver.
 *
 * ── El orden ──
 * Por `orden` y a igual orden por nombre, para que la pantalla no se reacomode entre recargas
 * según cómo Postgres haya devuelto las filas.
 */
export function armarCarpetas(
  carpetas: readonly Carpeta[],
  archivos: readonly Archivo[],
  alcance: TipoAlcance,
  opciones: { incluirInactivas?: boolean } = {},
): CarpetaConArchivos[] {
  const visibles = carpetas
    .filter(c => (opciones.incluirInactivas ? true : c.activo))
    .filter(c => puedeVerCarpeta(c.visible_para, alcance))
    .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre))

  const porCarpeta = new Map<string, Archivo[]>()
  for (const a of archivos) {
    const lista = porCarpeta.get(a.carpeta_id)
    if (lista) lista.push(a)
    else porCarpeta.set(a.carpeta_id, [a])
  }

  return visibles.map(carpeta => ({
    carpeta,
    // Los más nuevos primero: en una carpeta de políticas, la última que se subió es la que se
    // busca.
    archivos: (porCarpeta.get(carpeta.id) ?? [])
      .slice()
      .sort((a, b) => b.created_at.localeCompare(a.created_at)),
  }))
}

/** El tamaño en algo que una persona pueda leer. */
export function tamanoLegible(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${Math.round(kb)} KB`
  return `${(kb / 1024).toFixed(1)} MB`
}
