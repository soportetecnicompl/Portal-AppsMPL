// El directorio: quién es quién y cómo se le llama.
//
// Módulo PURO. La búsqueda y el agrupado se deciden acá; el IO vive en directorio-server.ts.
//
// ── Por qué el directorio NO pasa por el alcance ──
// El alcance responde "¿de quién puedo ver el EXPEDIENTE?" y su respuesta correcta para un
// colaborador es "sólo de mí". El directorio hace otra pregunta: "¿cómo llamo a alguien de otra
// sede?". Filtrarlo por alcance dejaría al colaborador con un directorio de una persona — él
// mismo— que es exactamente el absurdo que ya arreglamos en la lista de colaboradores.
//
// Lo que hace seguro cruzar esa línea NO es un permiso: son las COLUMNAS. Un `DirectorioPersona`
// tiene nombre, puesto, departamento, sede, correo de trabajo y extensión. No tiene salario, ni
// identidad, ni teléfono personal, ni fecha de nacimiento, ni nada de `rrhh_expediente`. La lista
// de campos es la barrera, y por eso vive en un tipo y en un `select` explícitos y no en un
// `select *`.

/** Lo único que el directorio publica de una persona. Cada campo está acá por una razón. */
export interface DirectorioPersona {
  id: string
  nombre: string
  /** El puesto, no el salario ni la banda. */
  puesto: string
  departamento: string
  sede: string
  /** El correo de TRABAJO. El personal vive en rrhh_expediente y no sale de ahí. */
  email: string
  /** El teléfono de TRABAJO. Mismo criterio. */
  telefono: string
  extension: string
  /** `true` si es quien está mirando. La pantalla lo destaca. */
  soyYo: boolean
}

/**
 * Normaliza para buscar: sin acentos, sin mayúsculas, sin espacios de más.
 *
 * Buscar "nunez" tiene que encontrar a "Núñez", y buscar "  ANA " tiene que encontrar a "Ana". Es
 * el mismo criterio que `rrhh_normalizar_nombre` usa en la base para los catálogos; acá se hace en
 * memoria porque el directorio son decenas de filas y filtrar en el navegador responde al instante
 * mientras se escribe.
 */
export function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
}

/**
 * Filtra el directorio por un texto libre.
 *
 * Busca en nombre, puesto, departamento, sede y correo — todo lo que alguien podría recordar de
 * una persona cuando no recuerda su nombre exacto ("el de contabilidad de San Pedro").
 *
 * Cada palabra del texto tiene que aparecer en ALGÚN campo, no todas en el mismo: "ana ventas"
 * encuentra a Ana del departamento de Ventas. Con una sola cadena, esa búsqueda no daría nada.
 */
export function buscar(
  personas: readonly DirectorioPersona[],
  texto: string,
): DirectorioPersona[] {
  const palabras = normalizar(texto).split(/\s+/).filter(Boolean)
  if (palabras.length === 0) return [...personas]

  return personas.filter(p => {
    const campos = normalizar(
      `${p.nombre} ${p.puesto} ${p.departamento} ${p.sede} ${p.email} ${p.extension}`,
    )
    return palabras.every(palabra => campos.includes(palabra))
  })
}

export type Agrupador = 'departamento' | 'sede'

export interface GrupoDirectorio {
  nombre: string
  personas: DirectorioPersona[]
}

/**
 * Agrupa el directorio por departamento o por sede.
 *
 * Quien no tiene el dato cargado va a un grupo propio al FINAL, nombrado. No se esconde ni se
 * mezcla: es la misma tarea pendiente que la pantalla de catálogos reporta, y verla acá es lo que
 * la hace evidente.
 */
export function agrupar(
  personas: readonly DirectorioPersona[],
  por: Agrupador,
): GrupoDirectorio[] {
  const sinDato = por === 'departamento' ? 'Sin departamento' : 'Sin sede'
  const grupos = new Map<string, DirectorioPersona[]>()

  for (const p of personas) {
    const clave = (por === 'departamento' ? p.departamento : p.sede).trim() || sinDato
    const lista = grupos.get(clave)
    if (lista) lista.push(p)
    else grupos.set(clave, [p])
  }

  const conDato: GrupoDirectorio[] = []
  let huerfanos: GrupoDirectorio | null = null

  for (const [nombre, gente] of grupos) {
    const grupo = { nombre, personas: gente }
    if (nombre === sinDato) huerfanos = grupo
    else conDato.push(grupo)
  }

  conDato.sort((a, b) => a.nombre.localeCompare(b.nombre))
  return huerfanos ? [...conDato, huerfanos] : conDato
}

/**
 * Cómo se muestra una extensión junto al teléfono.
 *
 * Devuelve null cuando no hay nada que mostrar, en vez de una cadena vacía o un "ext. " colgado:
 * quien llama decide si pinta la línea o no.
 */
export function contacto(p: DirectorioPersona): string | null {
  const partes = [p.telefono.trim(), p.extension.trim() ? `ext. ${p.extension.trim()}` : '']
    .filter(Boolean)
  return partes.length > 0 ? partes.join(' · ') : null
}
