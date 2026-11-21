import 'server-only'
import { normalizarEmail } from './alcance'
import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import type { DirectorioPersona } from './directorio'

/**
 * El directorio de la empresa.
 *
 * ── Esta función NO recibe un Alcance, y es la decisión que hay que entender ──
 * Todo el resto del módulo filtra filas por alcance. Acá no, a propósito: el alcance responde
 * "¿de quién puedo ver el expediente?" y para un colaborador la respuesta correcta es "sólo de
 * mí". El directorio hace otra pregunta —"¿cómo llamo a alguien de otra sede?"— y filtrarlo por
 * alcance lo dejaría con un directorio de una persona.
 *
 * SÍ recibe un `Ambito`, y es la distinción que el multiempresa agrega: "otra sede" de la MISMA
 * empresa está bien —es justo el caso que esta función existe para resolver—, pero "otra empresa
 * del grupo" no. Sin el ámbito, alguien de AISA vería el directorio completo de MPL Asesores.
 *
 * ── Lo que hace segura esa excepción son las COLUMNAS, no un permiso ──
 * `COLUMNAS` de abajo es la lista completa de lo que sale de la base. No hay `select *` ni un join
 * con `rrhh_expediente`, donde viven la identidad, el RTN, la cuenta bancaria y el teléfono
 * personal. Un campo nuevo en esa tabla no puede aparecer acá por accidente: tendría que
 * agregarse a esta cadena a mano.
 *
 * Es el mismo criterio que `getAusenciasDelDepartamento`: cuando una lectura sale del alcance, lo
 * que la acota es una lista explícita y corta, escrita en un solo lugar.
 *
 * ── Sólo gente activa ──
 * Un directorio con quien ya no trabaja acá manda correos a direcciones muertas. Los inactivos
 * siguen en el padrón y en el organigrama, que son otra cosa.
 *
 * ── Los catálogos se leen aparte, y NO es una preferencia de estilo ──
 * La primera versión traía el puesto y el departamento con recursos embebidos
 * (`departamento:rrhh_departamentos(nombre)`). Esa consulta fallaba SIEMPRE: entre `employees` y
 * `rrhh_departamentos` hay DOS llaves foráneas —`employees.departamento_id` va hacia el
 * departamento y `rrhh_departamentos.jefe_id` vuelve hacia la persona— así que PostgREST no puede
 * decidir por cuál embeber y rechaza la consulta entera con PGRST201. El directorio nunca cargó.
 *
 * Se podría desambiguar nombrando la constraint (`rrhh_departamentos!employees_departamento_id_fkey`),
 * pero eso ata la consulta a un nombre que Postgres generó solo y que ninguna migración escribe.
 * Dos lecturas de catálogo —una decena de filas cada una— y el cruce en memoria no dependen de
 * nada de eso. `rrhh_puestos` hoy no es ambiguo y se lee igual, para que las dos ramas del mismo
 * problema no tengan dos formas distintas.
 */
const COLUMNAS =
  'id,first_name,last_name,email,sede,dept,telefono_trabajo,extension,puesto_id,departamento_id'

/**
 * Techo de filas, con el mismo criterio del resto del módulo: fallar fuerte antes que truncar en
 * silencio. Un directorio recortado se lee igual que uno completo, y la persona que falta parece
 * no trabajar acá.
 */
const LIMITE = 2000

export async function getDirectorio(ambito: Ambito, miEmail: string): Promise<DirectorioPersona[]> {
  const db = clienteConAmbito(ambito)

  const qPersonas = db.tabla('employees', COLUMNAS)
    .eq('status', 'active')
    .order('first_name')
    .limit(LIMITE + 1)

  const [{ data, error }, { data: puestos }, { data: departamentos }] = await Promise.all([
    qPersonas,
    // Los catálogos de la EMPRESA, enteros: incluidos los inactivos, porque alguien puede seguir
    // apuntando a un puesto desactivado y el directorio tiene que poder nombrarlo en vez de dejar
    // el renglón en blanco. Hasta el 2026-11-21 estas dos iban por `getSupabase().from()` y traían los
    // catálogos de TODAS las empresas; ahora van por `db`, como las personas.
    //
    // Siguen siendo DOS lecturas sueltas con el cruce en memoria de más abajo, y eso no es un
    // descuido: ver la cabecera. Un embebido `puesto:rrhh_puestos(nombre)` falla SIEMPRE con
    // PGRST201 porque hay dos FKs entre `employees` y cada catálogo, y el directorio no cargaba.
    db.tabla('rrhh_puestos', 'id,nombre'),
    db.tabla('rrhh_departamentos', 'id,nombre'),
  ])

  if (error) throw new Error(`No se pudo leer el directorio: ${error.message}`)

  const filas = (data ?? []) as unknown as Fila[]
  if (filas.length > LIMITE) {
    throw new Error(`El directorio supera las ${LIMITE} personas y quedaría incompleto sin decirlo.`)
  }

  const nombreDe = (lista: unknown) =>
    new Map(((lista ?? []) as { id: string; nombre: string }[]).map(x => [x.id, x.nombre]))
  const puestoPorId = nombreDe(puestos)
  const deptoPorId = nombreDe(departamentos)

  const mio = normalizarEmail(miEmail)

  return filas.map(f => ({
    id: f.id,
    nombre: `${f.first_name} ${f.last_name}`.trim(),
    puesto: (f.puesto_id && puestoPorId.get(f.puesto_id)) || '',
    // El departamento del catálogo gana sobre `dept`, que es el texto libre que quedó de IT
    // Manager. Un id que ya no exista cae al texto libre en vez de dejar el renglón vacío.
    departamento: (f.departamento_id && deptoPorId.get(f.departamento_id)) || f.dept || '',
    sede: f.sede ?? '',
    email: f.email ?? '',
    telefono: f.telefono_trabajo ?? '',
    extension: f.extension ?? '',
    soyYo: normalizarEmail(f.email ?? '') === mio,
  }))
}

interface Fila {
  id: string
  first_name: string
  last_name: string
  email: string | null
  sede: string | null
  dept: string | null
  telefono_trabajo: string | null
  extension: string | null
  puesto_id: string | null
  departamento_id: string | null
}
