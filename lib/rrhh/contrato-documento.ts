import { normalizarNombre } from './normalizar'

/**
 * El contrato como documento: resolver una plantilla contra los datos de la persona.
 *
 * ── Por qué el texto NO está acá ──
 * Un contrato de trabajo tiene consecuencias legales en cada cláusula. Redactarlo en este archivo
 * —aunque saliera plausible— sería escribir derecho laboral hondureño y ponerlo en producción sin
 * que ningún abogado lo lea. MPL pega el texto que ya tiene aprobado y marca los datos variables
 * con `{{marcadores}}`. Este módulo sólo sabe RESOLVER esos marcadores.
 *
 * ── Un marcador sin dato nunca sale en blanco ──
 * Es la regla que sostiene todo lo demás. Si un `{{identidad}}` sin cargar se resolviera a cadena
 * vacía, el contrato diría "con identidad número " y alguien lo firmaría — y nadie lo notaría hasta
 * que hiciera falta. Acá un marcador sin dato deja una marca VISIBLE y además se reporta, y la
 * acción que envía el contrato se niega a enviarlo mientras falte alguno.
 *
 * Lo mismo con un marcador que el sistema no conoce: un `{{colaboradr}}` mal tecleado no se deja
 * pasar como literal. Un contrato firmado con `{{colaboradr}}` impreso en el medio es peor que uno
 * que no se dejó generar.
 *
 * Módulo PURO: sin Supabase y sin `new Date()`.
 */

/** El patrón de un marcador. Sin espacios adentro: `{{ colaborador }}` también se acepta. */
const MARCADOR = /\{\{\s*([a-z_][a-z0-9_]*)\s*\}\}/gi

/**
 * Lo que el sistema sabe resolver, con lo que significa cada uno.
 *
 * La lista se muestra en la pantalla de plantillas: quien redacta tiene que poder ver qué puede
 * usar sin abrir el código ni preguntar.
 */
export const MARCADORES: readonly { clave: string; descripcion: string }[] = [
  { clave: 'colaborador', descripcion: 'Nombre completo del colaborador' },
  { clave: 'identidad', descripcion: 'Número de identidad del colaborador' },
  { clave: 'direccion', descripcion: 'Dirección del colaborador' },
  { clave: 'empresa', descripcion: 'Nombre de la empresa' },
  { clave: 'razon_social', descripcion: 'Razón social de la empresa' },
  { clave: 'rtn_empresa', descripcion: 'RTN de la empresa' },
  { clave: 'puesto', descripcion: 'Puesto que ocupa' },
  { clave: 'departamento', descripcion: 'Departamento al que pertenece' },
  { clave: 'sede', descripcion: 'Sede o lugar de trabajo' },
  { clave: 'tipo_contrato', descripcion: 'Tipo de contrato (indefinido, temporal…)' },
  { clave: 'jornada', descripcion: 'Jornada pactada' },
  { clave: 'salario', descripcion: 'Salario base, con separador de miles' },
  { clave: 'moneda', descripcion: 'Moneda del salario (HNL, USD…)' },
  { clave: 'fecha_inicio', descripcion: 'Fecha de inicio del contrato' },
  { clave: 'fecha_fin', descripcion: 'Fecha de fin, si el contrato tiene plazo' },
  { clave: 'fecha_emision', descripcion: 'Fecha en que se genera el documento' },
]

const CLAVES = new Set(MARCADORES.map(m => m.clave))

/** Los datos con los que se resuelve. Un valor vacío o nulo cuenta como FALTANTE, no como blanco. */
export type DatosContrato = Partial<Record<string, string | null>>

export interface Resolucion {
  /** El texto con los marcadores reemplazados. Los que faltaron llevan una marca visible. */
  cuerpo: string
  /** Marcadores conocidos que la plantilla usa y para los que no había dato. */
  faltantes: string[]
  /** Marcadores que la plantilla usa y el sistema no conoce. Casi siempre, un error de tecleo. */
  desconocidos: string[]
  /** Marcadores conocidos que se resolvieron bien. Sirve para la vista previa. */
  usados: string[]
}

/** Lo que queda en el texto cuando falta un dato. Se ve, y por eso no pasa inadvertido. */
export function marcaDeFaltante(clave: string): string {
  return `«FALTA: ${clave}»`
}

/**
 * Resuelve la plantilla, reportando lo que no pudo resolver.
 *
 * No lanza ni corta: devuelve el texto Y las listas. Quien llama decide — la vista previa lo
 * muestra con las marcas para que RRHH vea qué le falta cargar, y la acción de enviar se niega.
 * Si esto lanzara, la pantalla no podría mostrar el "casi contrato" que es justo lo que hace
 * evidente qué falta.
 */
export function resolverPlantilla(plantilla: string, datos: DatosContrato): Resolucion {
  const faltantes = new Set<string>()
  const desconocidos = new Set<string>()
  const usados = new Set<string>()

  const cuerpo = plantilla.replace(MARCADOR, (_, bruta: string) => {
    const clave = bruta.toLowerCase()

    if (!CLAVES.has(clave)) {
      desconocidos.add(clave)
      return `«DESCONOCIDO: ${clave}»`
    }

    const valor = (datos[clave] ?? '').trim()
    if (valor === '') {
      faltantes.add(clave)
      return marcaDeFaltante(clave)
    }

    usados.add(clave)
    return valor
  })

  return {
    cuerpo,
    faltantes: [...faltantes].sort(),
    desconocidos: [...desconocidos].sort(),
    usados: [...usados].sort(),
  }
}

/** ¿Se puede enviar a firmar? Sólo con la plantilla cargada y sin nada sin resolver. */
export function listoParaEnviar(r: Resolucion): boolean {
  return r.cuerpo.trim() !== '' && r.faltantes.length === 0 && r.desconocidos.length === 0
}

/**
 * El salario con separador de miles, para el texto del contrato.
 *
 * NO se escribe en letras. Convertir un número a palabras en español es determinista pero tiene
 * muchos casos de borde —veintiuno, quinientos, los centavos— y una cifra mal escrita en letras
 * en un contrato es un problema legal, no un detalle de formato. Si MPL necesita la cifra en
 * letras, es una decisión suya escribirla en la plantilla o pedir que se agregue con pruebas
 * propias.
 */
export function montoDeContrato(salario: number | null | undefined): string {
  if (salario === null || salario === undefined || !Number.isFinite(salario)) return ''
  return salario.toLocaleString('es-HN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export type MotivoNoFirmable =
  | 'no_es_el_titular'
  | 'ya_firmado'
  | 'nombre_no_coincide'
  | 'sin_nombre'

export const EXPLICACION_NO_FIRMABLE: Record<MotivoNoFirmable, string> = {
  no_es_el_titular: 'Sólo la persona del contrato puede firmarlo',
  ya_firmado: 'Este contrato ya está firmado',
  sin_nombre: 'Escribí tu nombre completo para firmar',
  nombre_no_coincide:
    'El nombre que escribiste no coincide con el del contrato. Escribilo como aparece arriba.',
}

/**
 * ¿Puede esta persona firmar este documento, con lo que tecleó?
 *
 * ── Qué prueba el nombre tecleado, y qué no ──
 * Quién firmó lo prueba la SESIÓN autenticada: `esElTitular` sale de comparar el correo de la
 * sesión con el del contrato en el servidor. El nombre tecleado no agrega prueba — agrega
 * INTENCIÓN: es la diferencia entre un clic distraído y el gesto de firmar. Por eso se compara con
 * tolerancia (`normalizarNombre` ignora mayúsculas, tildes y espacios de más) en vez de exigir el
 * literal: rechazar "jose perez" por no llevar tilde convertiría el gesto en un trámite.
 *
 * Módulo puro, así que la pantalla y el servidor aplican la MISMA regla. Si la pantalla tuviera la
 * suya, sería la que la gente ve y la otra la que decide.
 */
export function puedeFirmar(entrada: {
  estado: 'enviado' | 'firmado'
  esElTitular: boolean
  nombreDelContrato: string
  nombreTecleado: string
}): { ok: true } | { ok: false; motivo: MotivoNoFirmable; explicacion: string } {
  const no = (motivo: MotivoNoFirmable) =>
    ({ ok: false as const, motivo, explicacion: EXPLICACION_NO_FIRMABLE[motivo] })

  if (!entrada.esElTitular) return no('no_es_el_titular')
  if (entrada.estado === 'firmado') return no('ya_firmado')

  const tecleado = normalizarNombre(entrada.nombreTecleado)
  if (tecleado === '') return no('sin_nombre')
  if (tecleado !== normalizarNombre(entrada.nombreDelContrato)) return no('nombre_no_coincide')

  return { ok: true }
}
