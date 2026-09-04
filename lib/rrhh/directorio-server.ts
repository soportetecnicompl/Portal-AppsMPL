import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { normalizarEmail } from './alcance'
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
 */
const COLUMNAS =
  'id,first_name,last_name,email,sede,dept,telefono_trabajo,extension,' +
  'puesto:rrhh_puestos(nombre),departamento:rrhh_departamentos(nombre)'

/**
 * Techo de filas, con el mismo criterio del resto del módulo: fallar fuerte antes que truncar en
 * silencio. Un directorio recortado se lee igual que uno completo, y la persona que falta parece
 * no trabajar acá.
 */
const LIMITE = 2000

export async function getDirectorio(miEmail: string): Promise<DirectorioPersona[]> {
  const { data, error } = await getSupabase()
    .from('employees')
    .select(COLUMNAS)
    .eq('status', 'active')
    .order('first_name')
    .limit(LIMITE + 1)

  if (error) throw new Error(`No se pudo leer el directorio: ${error.message}`)

  const filas = (data ?? []) as unknown as Fila[]
  if (filas.length > LIMITE) {
    throw new Error(`El directorio supera las ${LIMITE} personas y quedaría incompleto sin decirlo.`)
  }

  const mio = normalizarEmail(miEmail)

  return filas.map(f => ({
    id: f.id,
    nombre: `${f.first_name} ${f.last_name}`.trim(),
    // El puesto del catálogo gana sobre `dept`, que es el texto libre que quedó de IT Manager.
    puesto: f.puesto?.nombre ?? '',
    departamento: f.departamento?.nombre ?? f.dept ?? '',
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
  puesto: { nombre: string } | null
  departamento: { nombre: string } | null
}
