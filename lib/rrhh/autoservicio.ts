/**
 * Qué puede escribir cada quien en un expediente.
 *
 * ── El hueco que cierra ──
 * `guardarDatosPersonales` existía, exigía `canEdit`, y NINGUNA pantalla la llamaba. O sea que el
 * expediente era de sólo lectura para todo el mundo: ni el colaborador podía corregir su
 * dirección, ni RRHH tampoco desde el portal. En la reunión del 3 de septiembre se mostró como si
 * funcionara.
 *
 * ── La línea: no es "campos personales" contra "campos de empresa" ──
 * Es otra, y conviene decirla porque el corte obvio está mal. La identidad, el RTN, el IHSS y el
 * RAP son datos personalísimos y aun así NO los edita la persona: son los identificadores con los
 * que se le paga y se le cotiza, y un dígito cambiado sin que RRHH se entere manda una planilla al
 * lugar equivocado. La fecha de nacimiento es la misma historia — de ella salen la antigüedad y el
 * derecho a vacaciones.
 *
 * La línea real es: **lo que sólo la persona sabe y no cambia ningún hecho legal ni de planilla**.
 * Su teléfono, su dirección y a quién llamar en una emergencia. Nadie más los sabe, cambian sin
 * avisar, y una dirección vieja no rompe nada más que un envío.
 *
 * Todo lo demás sigue siendo de RRHH. Agregar un campo a `CAMPOS_PROPIOS` es una línea, y tiene
 * que ser una decisión: por eso la lista está escrita entera y no derivada de una negación.
 *
 * ── Por qué la lista se aplica en el SERVIDOR ──
 * `soloCamposPropios` no es una comodidad de la interfaz: es la defensa. Una server action es un
 * endpoint HTTP real, así que el objeto que llega puede traer `identidad` aunque la pantalla no lo
 * muestre. Filtrar por lista blanca —quedarse con lo permitido en vez de quitar lo prohibido—
 * significa que un campo nuevo en la tabla nace cerrado, no abierto.
 *
 * Módulo PURO: sin Supabase, sin sesión, sin `new Date()`.
 */

/** Lo que una persona puede escribir sobre SÍ MISMA. */
export const CAMPOS_PROPIOS = [
  'telefono_personal',
  'direccion',
  'contacto_emergencia_nombre',
  'contacto_emergencia_telefono',
  'contacto_emergencia_parentesco',
] as const

export type CampoPropio = (typeof CAMPOS_PROPIOS)[number]

/**
 * Lo que sólo escribe RRHH. Está escrito para que se lea al lado de la lista de arriba: las dos
 * juntas son la decisión, y una sola de las dos sería media explicación.
 */
export const CAMPOS_SOLO_RRHH = [
  'identidad', 'rtn', 'num_ihss', 'num_rap', 'fecha_nacimiento', 'genero', 'estado_civil',
] as const

export type CampoSoloRrhh = (typeof CAMPOS_SOLO_RRHH)[number]

/**
 * Tope de largo de cada campo de contacto.
 *
 * Las columnas son `text` sin límite, así que sin esto una dirección de cinco megas entra sin que
 * Postgres diga nada. No es una validación de formato: no se valida que un teléfono "parezca"
 * hondureño, porque hay extensiones, números de otro país y gente que escribe el de su vecino.
 * Inventar un formato acá sólo lograría que alguien no pueda guardar el número correcto.
 */
export const LIMITE_CONTACTO = 200
export const LIMITE_DIRECCION = 500

/** Quién está escribiendo, contado por el servidor: nunca por lo que diga el navegador. */
export interface QuienEdita {
  /** True si el expediente es el de la propia persona que tiene la sesión abierta. */
  esPropio: boolean
  canEdit: boolean
}

/**
 * Qué parte del expediente puede tocar.
 *
 * 'propios' es el caso nuevo y el que importa: el colaborador escribe su contacto y nada más.
 * Nótese que una JEFATURA cae en 'nada' sobre su equipo — tiene alcance de equipo y no tiene
 * `canEdit`, así que ve la dirección de su gente y no la cambia. Es lo correcto: esos datos son
 * de la persona, y quien los corrige es ella o RRHH.
 */
export function alcanceDeEdicion(quien: QuienEdita): 'todo' | 'propios' | 'nada' {
  if (quien.canEdit) return 'todo'
  if (quien.esPropio) return 'propios'
  return 'nada'
}

export type Saneado<C extends string> = { ok: true; datos: Record<C, string> } | { error: string }

/**
 * Se queda con los campos de contacto permitidos, recortados, y rechaza los que se pasan de largo.
 *
 * Lista BLANCA: lo que no está en `CAMPOS_PROPIOS` se descarta en silencio, venga de donde venga.
 * Los campos ausentes no se tocan —el upsert sólo escribe lo que se le pasa— así que enviar la
 * mitad del formulario no borra la otra mitad.
 */
export function sanearContacto(datos: Record<string, unknown>): Saneado<CampoPropio> {
  const limpio = {} as Record<CampoPropio, string>

  for (const campo of CAMPOS_PROPIOS) {
    const valor = datos[campo]
    if (valor === undefined || valor === null) continue
    if (typeof valor !== 'string') return { error: `El campo ${campo} tiene que ser texto` }

    const texto = valor.trim()
    const tope = campo === 'direccion' ? LIMITE_DIRECCION : LIMITE_CONTACTO
    if (texto.length > tope) {
      return { error: `${etiqueta(campo)} no puede pasar de ${tope} caracteres` }
    }
    limpio[campo] = texto
  }

  return { ok: true, datos: limpio }
}

/**
 * Lo mismo para los campos que sólo escribe RRHH.
 *
 * Los nullables se guardan como `null` cuando llegan vacíos y no como cadena vacía: `identidad`
 * es UNIQUE, y dos expedientes con identidad `''` colisionarían entre sí. En Postgres varios NULL
 * no colisionan, que es justo lo que hace falta mientras la mayoría del padrón no la tenga
 * cargada.
 */
export function sanearIdentidad(
  datos: Record<string, unknown>,
): { ok: true; datos: Record<string, string | null> } | { error: string } {
  const limpio: Record<string, string | null> = {}

  for (const campo of CAMPOS_SOLO_RRHH) {
    const valor = datos[campo]
    if (valor === undefined || valor === null) continue
    if (typeof valor !== 'string') return { error: `El campo ${campo} tiene que ser texto` }

    const texto = valor.trim()
    if (texto.length > LIMITE_CONTACTO) {
      return { error: `${etiqueta(campo)} no puede pasar de ${LIMITE_CONTACTO} caracteres` }
    }
    limpio[campo] = ANULABLES.has(campo) ? (texto === '' ? null : texto) : texto
  }

  return { ok: true, datos: limpio }
}

/**
 * Los campos que aceptan NULL en la tabla. `genero` y `estado_civil` NO están: son
 * `not null default ''` con un CHECK que incluye la cadena vacía, así que su forma de estar en
 * blanco es `''` y mandarles `null` los rechazaría la base.
 */
const ANULABLES = new Set<string>(['identidad', 'rtn', 'num_ihss', 'num_rap', 'fecha_nacimiento'])

const ETIQUETAS: Record<string, string> = {
  telefono_personal: 'El teléfono',
  direccion: 'La dirección',
  contacto_emergencia_nombre: 'El nombre del contacto de emergencia',
  contacto_emergencia_telefono: 'El teléfono de emergencia',
  contacto_emergencia_parentesco: 'El parentesco',
  identidad: 'La identidad',
  rtn: 'El RTN',
  num_ihss: 'El número de IHSS',
  num_rap: 'El número de RAP',
  fecha_nacimiento: 'La fecha de nacimiento',
  genero: 'El género',
  estado_civil: 'El estado civil',
}

function etiqueta(campo: string): string {
  return ETIQUETAS[campo] ?? `El campo ${campo}`
}
