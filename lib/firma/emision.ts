import 'server-only'
import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito, type ClienteConAmbito } from '@/lib/empresas/cliente'
import { enviarCorreo } from '@/lib/correo'
import { revalidatePath } from 'next/cache'
import { armarCorreoFirma } from './correo'
import { enlaceDeFirma } from './server'
import { caducaEl, estadoEfectivo, type EstadoSolicitud } from './solicitud'
import { generarToken } from './token'

// Emitir una solicitud de firma y dejar libre el índice único. Vive acá y no en `actions.ts` porque
// ese archivo es 'use server': exportar de él volvería estas funciones endpoints públicos.

const revalidar = () => revalidatePath('/portales/rrhh', 'layout')

export type Resultado<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }
export type Contexto = { email: string; ambito: Ambito }

/**
 * El resultado de `emitir`. En el fallo, `solicitudId` viene SOLO si la fila se creó y lo que falló
 * fue el correo: quien la llama (la hoja de equipos) necesita el id para vincular lo que cubre.
 */
export type ResultadoEmision =
  | { ok: true; id: string; enviadoA: string }
  | { ok: false; error: string; solicitudId?: string }

export const YA_HAY_PENDIENTE =
  'Ya hay una solicitud pendiente de ese documento para esa persona. Anúlala, o espera a que venza, antes de pedir otra.'

export interface Persona {
  correo: string
  nombre: string
}

export interface CopiaPlantilla {
  nombre: string
  path: string
  sha256: string
  version: number
}

/**
 * Inserta la solicitud nueva con un token nuevo y manda el correo.
 *
 * Quien llama ya dejó libre el índice único (marcó o anuló lo anterior). Si el insert aun así choca
 * (otra petición se adelantó) devuelve el error amable. Si el correo falla, la fila se queda.
 *
 * `origen`: quién pide la firma en el correo (por defecto Recursos Humanos).
 *
 * `cerroAnterior`: quien llama acaba de anular o vencer la solicitud anterior (un reenvío). Si el
 * insert falla entonces, la persona se queda SIN enlace válido y el mensaje tiene que decirlo: ni el
 * «ya hay una pendiente» del índice único (sería falso: la anterior ya está cerrada) ni un genérico.
 */
export async function emitir(
  ctx: Contexto,
  empresaId: string,
  employeeId: string,
  persona: Persona,
  copia: CopiaPlantilla,
  procesoTareaId: string | null,
  base: string,
  cerroAnterior = false,
  origen = 'Recursos Humanos',
): Promise<ResultadoEmision> {
  const { token, hash } = generarToken()
  const caduca = caducaEl(new Date())

  const alta = await clienteConAmbito(ctx.ambito).insertarEnEmpresa('rrhh_solicitudes_firma', empresaId, {
    employee_id: employeeId,
    plantilla_nombre: copia.nombre,
    plantilla_storage_path: copia.path,
    plantilla_sha256: copia.sha256,
    plantilla_version: copia.version,
    token_hash: hash,
    estado: 'pendiente',
    caduca_el: caduca.toISOString(),
    proceso_tarea_id: procesoTareaId,
    creada_por_email: ctx.email,
  })
  const creada = alta.data[0] as { id: string } | undefined
  // Con insert fallido o no, la lista de la bandeja puede haber cambiado (se cerró la anterior).
  revalidar()
  if (alta.error || !creada) {
    if (cerroAnterior) {
      return {
        ok: false,
        error: 'No se pudo emitir el enlace nuevo y el anterior ya no sirve: la persona se quedó sin ' +
          'ningún enlace válido. Crea una solicitud nueva desde la bandeja de firmas.',
      }
    }
    if (alta.codigo === '23505') return { ok: false, error: YA_HAY_PENDIENTE }
    return { ok: false, error: `No se pudo crear la solicitud: ${alta.error ?? 'sin datos'}` }
  }

  const envio = await enviarCorreo(armarCorreoFirma({
    nombre: persona.nombre,
    documento: copia.nombre,
    enlace: enlaceDeFirma(base, token),
    caduca,
    para: persona.correo,
    origen,
  }))
  if ('error' in envio) {
    return {
      ok: false,
      error: `La solicitud se creó, pero no se pudo enviar el correo: ${envio.error}. ` +
        'Puedes reenviarla desde la bandeja de firmas.',
      solicitudId: creada.id,
    }
  }
  return { ok: true, id: creada.id, enviadoA: persona.correo }
}

/**
 * Deja libre el índice único de pendientes para (persona, tarea o documento).
 *
 * Una pendiente VIGENTE bloquea (hay que anularla o reenviarla). Una pendiente VENCIDA por fecha se
 * marca `vencida` ahora: en la base seguía `pendiente` y bloquearía el insert. La escritura va
 * acotada a `estado = 'pendiente'`: si entre la lectura y la escritura alguien la firmó, no se pisa
 * y la acción falla en vez de declararla vencida.
 */
export async function liberarPendientes(
  db: ClienteConAmbito,
  employeeId: string,
  plantillaPath: string,
  procesoTareaId: string | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  let q = db
    .tabla('rrhh_solicitudes_firma', 'id,estado,caduca_el')
    .eq('employee_id', employeeId)
    .eq('estado', 'pendiente')
  q = procesoTareaId
    ? q.eq('proceso_tarea_id', procesoTareaId)
    : q.is('proceso_tarea_id', null).eq('plantilla_storage_path', plantillaPath)
  const { data, error } = await q
  if (error) return { ok: false, error: `No se pudieron leer las solicitudes anteriores: ${error.message}` }

  const ahora = new Date()
  const pendientes = (data ?? []) as { id: string; estado: EstadoSolicitud; caduca_el: string }[]
  const vencidas: string[] = []
  for (const p of pendientes) {
    if (estadoEfectivo(p, ahora) === 'pendiente') return { ok: false, error: YA_HAY_PENDIENTE }
    vencidas.push(p.id)
  }
  for (const id of vencidas) {
    const errorEscritura = await db.escribir(
      'rrhh_solicitudes_firma', id, { estado: 'vencida' }, 'Esa solicitud', { estado: 'pendiente' },
    )
    if (errorEscritura) return { ok: false, error: `No se pudo cerrar la solicitud vencida: ${errorEscritura}` }
  }
  return { ok: true }
}
