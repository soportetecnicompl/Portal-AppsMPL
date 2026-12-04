import 'server-only'
import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaA, aplicarAlcance, type Alcance } from '@/lib/rrhh/alcance'
import { estadoEfectivo, type EstadoSolicitud } from './solicitud'

// Lo que NO puede vivir en `actions.ts`: ese archivo es 'use server', y exportar una función de uno
// de esos archivos la vuelve un endpoint POST. `getBandejaFirmas` recibe el ámbito y el alcance
// COMO PARÁMETROS: expuesta como action, el cliente los elegiría (la fuga H2). Acá solo la importan
// server components y otras acciones, que los sacan del guard.

/** Bucket privado de plantillas, imágenes de firma y PDF firmados. */
export const BUCKET_FIRMAS = 'rrhh-firmas'

/**
 * La URL pública del portal para armar el enlace del correo, sin la barra final. Falla —con el
 * NOMBRE de la variable— si falta o no es una URL http(s): el mensaje termina en pantalla de RRHH y
 * se evalúa ANTES de crear nada, para no dejar solicitudes sin enlace posible.
 *
 * No hay suplente (`NEXTAUTH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`): el enlace es una credencial y
 * se manda a un buzón externo; apuntarlo a un despliegue de preview por descuido sería un error
 * silencioso. La variable se pone a propósito.
 */
export function urlBaseFirma(): { ok: true; base: string } | { ok: false; error: string } {
  const falta = 'Falta configurar FIRMA_URL_BASE en el entorno (la URL del portal, por ejemplo https://portal.mpl.hn)'
  // La lectura lleva el nombre literal: Next solo inlinea las variables que ve escritas así.
  const crudo = process.env.FIRMA_URL_BASE?.trim()
  if (!crudo) return { ok: false, error: falta }
  let url: URL
  try {
    url = new URL(crudo)
  } catch {
    return { ok: false, error: 'FIRMA_URL_BASE no es una URL válida: debe empezar con http:// o https://' }
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || url.search || url.hash) {
    return {
      ok: false,
      error: 'FIRMA_URL_BASE debe ser una URL http(s) sin usuario, parámetros ni fragmento',
    }
  }
  // El enlace es una credencial: por http viajaría en claro. En producción solo https; fuera de ella,
  // http únicamente hacia la propia máquina (desarrollo).
  if (url.protocol === 'http:') {
    const enProduccion = process.env.NODE_ENV === 'production'
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if (enProduccion || !local) {
      return {
        ok: false,
        error: enProduccion
          ? 'FIRMA_URL_BASE debe ser https:// en producción: el enlace de firma es una credencial'
          : 'FIRMA_URL_BASE solo puede ser http:// si apunta a localhost o 127.0.0.1; en cualquier otro caso usa https://',
      }
    }
  }
  return { ok: true, base: crudo.replace(/\/+$/, '') }
}

/** El enlace del correo. El token va en el PATH (no en la query) y es lo único que lo hace utilizable. */
export function enlaceDeFirma(base: string, token: string): string {
  return `${base}/firmar/${token}`
}

export interface FilaBandeja {
  id: string
  employeeId: string
  empleado: string
  documento: string
  version: number
  /** El estado EFECTIVO: una `pendiente` pasada de fecha se ve `vencida`. */
  estado: EstadoSolicitud
  caducaEl: string
  creadaEl: string
  creadaPor: string
  procesoTareaId: string | null
}

const LIMITE_BANDEJA = 500

/** La solicitud más reciente de una tarea del proceso, con su estado EFECTIVO. */
export interface UltimaSolicitud {
  id: string
  estado: EstadoSolicitud
  caducaEl: string
  creadaEl: string
  /** Cuándo firmó (solo si `estado` es `firmada`). */
  firmadoEl: string | null
}

/**
 * La solicitud MÁS RECIENTE de cada tarea de firma de una persona (clave: id de la tarea).
 *
 * Un reenvío crea una fila NUEVA y deja la vieja `anulada` o `vencida`: la tarea tiene que seguir a la
 * última por `created_at`, no a «alguna firmada». Lee por el ámbito, acotada a la persona y a las
 * solicitudes que cuelgan de una tarea. LANZA si la base falla: devolver «sin firmas» por un error de
 * red dejaría las tareas pendientes por un fallo que nadie ve (y, al revés, la ficha no puede
 * inventar una firma). Sin `canEdit` ni alcance propios: quien la llama (el proceso) ya los aplicó.
 */
export async function getUltimasSolicitudesPorTarea(
  ambito: Ambito,
  employeeId: string,
  ahora: Date = new Date(),
): Promise<Record<string, UltimaSolicitud>> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla(
      'rrhh_solicitudes_firma',
      'id,proceso_tarea_id,estado,caduca_el,created_at,firma:rrhh_firmas(firmado_el)',
    )
    .eq('employee_id', employeeId)
    .not('proceso_tarea_id', 'is', null)
    .order('created_at', { ascending: false })
  if (error) throw new Error(`No se pudieron leer las solicitudes de firma: ${error.message}`)

  type Firma = { firmado_el: string }
  type Fila = {
    id: string; proceso_tarea_id: string; estado: EstadoSolicitud; caduca_el: string; created_at: string
    firma: Firma | Firma[] | null
  }
  // El orden se repite en memoria: no se depende de que la consulta lo haya respetado.
  const filas = [...((data ?? []) as unknown as Fila[])]
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
  const ultimas: Record<string, UltimaSolicitud> = {}
  for (const f of filas) {
    if (Object.hasOwn(ultimas, f.proceso_tarea_id)) continue
    const firma = Array.isArray(f.firma) ? f.firma[0] : f.firma
    ultimas[f.proceso_tarea_id] = {
      id: f.id,
      estado: estadoEfectivo({ estado: f.estado, caduca_el: f.caduca_el }, ahora),
      caducaEl: f.caduca_el,
      creadaEl: f.created_at,
      firmadoEl: firma?.firmado_el ?? null,
    }
  }
  return ultimas
}

export interface PlantillaActiva {
  id: string
  nombre: string
  version: number
  creadaEl: string
}

/** Las plantillas ACTIVAS de la empresa del ámbito (una versión por nombre), por nombre. */
export async function getPlantillasActivas(
  ambito: Ambito,
): Promise<{ ok: true; plantillas: PlantillaActiva[] } | { ok: false; error: string }> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_plantillas_firma', 'id,nombre,version,created_at')
    .eq('activa', true)
    .order('nombre')
  if (error) return { ok: false, error: `No se pudieron leer las plantillas: ${error.message}` }
  type Fila = { id: string; nombre: string; version: number; created_at: string }
  return {
    ok: true,
    plantillas: ((data ?? []) as unknown as Fila[]).map(f => (
      { id: f.id, nombre: f.nombre, version: f.version, creadaEl: f.created_at }
    )),
  }
}

/**
 * Las solicitudes de firma del ámbito y el alcance, de la más nueva a la más vieja. Solo lee.
 *
 * No exige `canEdit`: ese permiso lo comprueba la pantalla (y las acciones que escriben); acá el
 * recorte es el de datos —empresa por el ámbito, personas por el alcance—, que van en la consulta
 * y otra vez en memoria (doble cerrojo, como `documentos-server`).
 */
export async function getBandejaFirmas(
  ambito: Ambito,
  alcance: Alcance,
  ahora: Date = new Date(),
): Promise<{ ok: true; filas: FilaBandeja[] } | { ok: false; error: string }> {
  const q = clienteConAmbito(ambito)
    .tabla(
      'rrhh_solicitudes_firma',
      'id,employee_id,plantilla_nombre,plantilla_version,estado,caduca_el,created_at,creada_por_email,' +
        'proceso_tarea_id,empleado:employees(first_name,last_name)',
    )
    .order('created_at', { ascending: false })
    .limit(LIMITE_BANDEJA)
  const { data, error } = await aplicarAlcance(q, alcance, 'employee_id')
  if (error) return { ok: false, error: `No se pudo leer la bandeja de firmas: ${error.message}` }

  type Nombre = { first_name: string; last_name: string }
  type Fila = {
    id: string; employee_id: string; plantilla_nombre: string; plantilla_version: number
    estado: EstadoSolicitud; caduca_el: string; created_at: string; creada_por_email: string
    proceso_tarea_id: string | null; empleado: Nombre | Nombre[] | null
  }
  const filas = ((data ?? []) as Fila[])
    .filter(f => alcanzaA(alcance, f.employee_id))
    .map((f): FilaBandeja => {
      const e = Array.isArray(f.empleado) ? f.empleado[0] : f.empleado
      return {
        id: f.id,
        employeeId: f.employee_id,
        empleado: e ? `${e.first_name} ${e.last_name}`.trim() : '',
        documento: f.plantilla_nombre,
        version: f.plantilla_version,
        estado: estadoEfectivo({ estado: f.estado, caduca_el: f.caduca_el }, ahora),
        caducaEl: f.caduca_el,
        creadaEl: f.created_at,
        creadaPor: f.creada_por_email,
        procesoTareaId: f.proceso_tarea_id,
      }
    })
  return { ok: true, filas }
}
