import { normalizarEmail } from './alcance'
import type { EstadoLaboral, Sede } from './types'

/**
 * El alta de un colaborador: validación pura.
 *
 * ── Por qué esta pieza existe ──
 * Hasta el Incremento 3, RRHH no podía crear a nadie: `lib/rrhh/` no tenía un solo `insert` sobre
 * `employees`, y las dos únicas vías de alta eran de IT Manager. O sea que el alta la hacía el
 * portal que NO tiene la fecha de ingreso — que es exactamente por lo que IT se enteraba del
 * ingreso por WhatsApp. MPL decidió invertirlo: el padrón se escribe en RRHH e IT lo consume.
 *
 * ── Módulo PURO ──
 * Sin Supabase y sin `new Date()`. La fecha de referencia entra por parámetro, igual que en
 * habiles.ts y saldo.ts, así que el mismo alta se valida igual en Tegucigalpa que en un test.
 */

/** Lo que la pantalla captura. `estado_laboral` y `status` NO son parte de la entrada: ver abajo. */
export interface DatosAlta {
  first_name: string
  last_name: string
  email: string
  sede: Sede
  /** Requerida, aunque la columna sea nulable. Es la razón de que el alta viva en RRHH. */
  start_date: string
  empresa_id: string | null
  departamento_id: string | null
  puesto_id: string | null
  jefe_id: string | null
  tipo_contrato: string
  id_usuario: string
  notes: string
}

/** La fila lista para el `insert`. */
export interface FilaAlta extends DatosAlta {
  email: string
  status: 'active'
  estado_laboral: typeof ESTADO_DE_ALTA
  end_date: null
}

export type ResultadoAlta = { ok: true; fila: FilaAlta } | { ok: false; error: string }

const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/

const SEDES: readonly Sede[] = ['TGU', 'SPS', 'OS', 'CHL', '']

// El alta es siempre 'activo': ver el comentario de `altaDeColaborador`. `satisfies` en vez de
// `: EstadoLaboral` a propósito — conserva el tipo literal, que es lo que hace que `FilaAlta`
// documente en el tipo que el estado del alta es fijo, y a la vez el compilador exige que sea uno
// de los cinco. El día que RRHH renombre el estado inicial, esta línea deja de compilar.
const ESTADO_DE_ALTA = 'activo' satisfies EstadoLaboral

/**
 * Cuántos días hacia adelante se acepta una fecha de ingreso.
 *
 * No es una política de contratación: es un filtro de dedo. Contratar a alguien para dentro de
 * tres meses es normal; para dentro de once años es un `2036` escrito donde iba `2026`. Y ese
 * error no se ve: la persona queda en el padrón sin antigüedad, sin períodos de vacaciones y sin
 * que nada avise, porque `periodosDe` devuelve una lista vacía y eso es indistinguible de un
 * ingreso reciente.
 */
const DIAS_FUTURO_MAX = 400

/** Antes de esto, una fecha de ingreso es un error de captura y no un dato histórico. */
const ANIO_MINIMO = 1970

const MS_DIA = 86_400_000

function diasEntre(desde: string, hasta: string): number {
  return (Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / MS_DIA
}

function limpio(valor: string | null | undefined): string {
  return (valor ?? '').trim().replace(/\s+/g, ' ')
}

/**
 * Valida el alta y devuelve la fila lista para insertar, o el motivo por el que no.
 *
 * Devuelve UN error y no una lista: el formulario es corto y mostrar el primer problema con su
 * explicación es más útil que cinco mensajes a la vez. El orden de las comprobaciones va de lo
 * más común a lo más raro.
 *
 * ── Lo que esta función NO deja decidir ──
 * `status` es `'active'` y `estado_laboral` es `'activo'`, fijos. Dar de alta a alguien inactivo
 * no significa nada, y cuál de los cinco `estado_laboral` corresponde —¿período de prueba?— es
 * política de MPL que el sistema no debe inventar: se cambia después, en la ficha.
 *
 * ── Lo que esta función NO escribe a propósito: `dept` ──
 * La columna de texto libre que IT Manager consume la mantiene el trigger
 * `b_rrhh_sincronizar_dept` a partir de `departamento_id`. Escribirla acá sería un segundo autor
 * sobre la misma columna, y el trigger la sobreescribiría igual: dos escritores sobre un dato es
 * como empieza a discrepar.
 */
export function validarAlta(entrada: Partial<DatosAlta>, hoy: string): ResultadoAlta {
  const first_name = limpio(entrada.first_name)
  const last_name = limpio(entrada.last_name)
  if (!first_name) return { ok: false, error: 'El nombre es obligatorio' }
  if (!last_name) return { ok: false, error: 'El apellido es obligatorio' }

  // El correo se normaliza con la MISMA función que usa el guard para resolver el vínculo con
  // `portal_users`. Si el alta guardara 'Juan.Perez@MPL.HN' y el guard buscara en minúsculas, esa
  // persona nunca podría entrar al portal y nada explicaría por qué.
  const email = normalizarEmail(entrada.email ?? '')
  if (!email) return { ok: false, error: 'El correo es obligatorio' }
  if (!RE_EMAIL.test(email)) return { ok: false, error: `"${email}" no parece un correo válido` }

  const start_date = limpio(entrada.start_date)
  if (!start_date) {
    return {
      ok: false,
      error: 'La fecha de ingreso es obligatoria: de ella dependen la antigüedad y el derecho a ' +
        'vacaciones del artículo 346.',
    }
  }
  if (!RE_FECHA.test(start_date) || !Number.isFinite(Date.parse(`${start_date}T00:00:00Z`))) {
    return { ok: false, error: `"${start_date}" no es una fecha válida (se espera AAAA-MM-DD)` }
  }
  if (Number(start_date.slice(0, 4)) < ANIO_MINIMO) {
    return { ok: false, error: `La fecha de ingreso ${start_date} es anterior a ${ANIO_MINIMO}: revisá el año` }
  }
  const adelanto = diasEntre(hoy, start_date)
  if (adelanto > DIAS_FUTURO_MAX) {
    return {
      ok: false,
      error: `La fecha de ingreso ${start_date} está a más de un año: revisá el año antes de guardar.`,
    }
  }

  const sede = (entrada.sede ?? '') as Sede
  if (!SEDES.includes(sede)) return { ok: false, error: `"${sede}" no es una sede válida` }

  // La jefatura no puede ser la propia persona, pero acá todavía no hay id que comparar: el ciclo
  // se comprueba al asignar jefatura (ver `crearíaCiclo` en organigrama.ts). Lo que sí se puede
  // es rechazar la cadena vacía disfrazada de id.
  return {
    ok: true,
    fila: {
      first_name,
      last_name,
      email,
      sede,
      start_date,
      // Vacío se manda como null, no como '': la columna es uuid y '' rompería el insert con un
      // error de tipo en vez de dejar el campo sin asignar.
      empresa_id: vacioANull(entrada.empresa_id),
      departamento_id: vacioANull(entrada.departamento_id),
      puesto_id: vacioANull(entrada.puesto_id),
      jefe_id: vacioANull(entrada.jefe_id),
      tipo_contrato: limpio(entrada.tipo_contrato),
      id_usuario: limpio(entrada.id_usuario),
      notes: limpio(entrada.notes),
      status: 'active',
      estado_laboral: ESTADO_DE_ALTA,
      end_date: null,
    },
  }
}

function vacioANull(valor: string | null | undefined): string | null {
  const v = limpio(valor)
  return v === '' ? null : v
}

/**
 * ¿El alta debería ofrecer iniciar el onboarding, marcado por defecto?
 *
 * Sí cuando la fecha de ingreso es hoy o futura. Un ingreso con fecha PASADA normalmente es RRHH
 * poniendo al día el padrón —las 45 personas que ya trabajan acá— y arrancarle un onboarding a
 * alguien que entró en 2019 llenaría la pantalla de procesos que nadie va a cerrar, hasta que
 * nadie mire esa pantalla.
 *
 * Es un DEFECTO, no una regla: la casilla queda a la vista y se puede marcar igual.
 */
export function debeIniciarOnboarding(startDate: string, hoy: string): boolean {
  if (!RE_FECHA.test(startDate)) return false
  return startDate >= hoy
}
