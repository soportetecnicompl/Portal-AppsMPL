import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaAEmpresa, type Ambito } from '@/lib/empresas/ambito'
import { rondaTerminada } from './destino'
import { transicionPermitida, type DatosEdicionRonda, type DatosPregunta, type FilaPreguntaDeRonda } from './rondas'
import {
  COLUMNAS_PREGUNTA, COLUMNAS_RONDA, COLUMNAS_RONDA_PREGUNTA,
  type EstadoRonda, type PreguntaDeRonda, type PreguntaPulse, type RondaPulse,
} from './tipos'

/**
 * El IO de la administración del Pulse: el catálogo de preguntas (global, como las políticas) y las
 * rondas (de la empresa del ámbito, siempre con `clienteConAmbito`).
 *
 * No decide quién puede: eso lo hace admin-actions.ts antes de llamar. Las escrituras devuelven el
 * mensaje de error (ya en limpio, para mostrarlo) o null; una escritura que no tocó ninguna fila es
 * un error, no un éxito.
 *
 * ── Doble cerrojo ──
 * `rrhh_pulse_rondas` se lee con ámbito Y, además, cada fila se vuelve a comprobar en memoria
 * (`alcanzaAEmpresa`). `rrhh_pulse_ronda_preguntas` y `rrhh_pulse_participacion` no tienen
 * `empresa_id`: se piden por ids de rondas ya leídas con ámbito y se filtran otra vez por esos ids.
 *
 * ── Estado en el WHERE ──
 * Cada cambio de una ronda lleva su estado esperado como condición de la escritura: si otra pestaña
 * la abrió o cerró entre la lectura y la escritura, se tocan cero filas y se devuelve error.
 *
 * ── Consola ──
 * Solo se registra el mensaje de la base, nunca ids de rondas ni correos.
 */

const SUJETO_RONDA = 'La ronda'
const CERO_FILAS_RONDA = `${SUJETO_RONDA} no existe o está fuera de tu ámbito`
export const ERROR_GENERICO_RONDA = 'No se pudo guardar la ronda. Inténtalo de nuevo en un momento.'
const ERROR_GENERICO_PREGUNTA = 'No se pudo guardar la pregunta. Inténtalo de nuevo en un momento.'

/** Mensajes de los triggers de la migración, ya escritos para la persona. */
const MENSAJES_SQL_VISIBLES = new Set([
  'El corte de una encuesta no se cambia una vez publicada',
  'Una encuesta publicada no vuelve a borrador',
])

/**
 * Un error de una escritura sobre `rrhh_pulse_rondas`, en limpio. Los mensajes de los triggers pasan
 * tal cual; las restricciones conocidas se traducen; lo demás (red, permisos, lo que sea) se
 * reemplaza por un mensaje genérico y solo su texto va a la consola.
 */
export function traducirErrorRonda(mensaje: string): string {
  if (MENSAJES_SQL_VISIBLES.has(mensaje)) return mensaje
  if (mensaje === CERO_FILAS_RONDA) return 'La ronda cambió mientras tanto: recarga la página e inténtalo de nuevo'
  if (mensaje.includes('rrhh_pulse_rondas_fechas')) {
    return 'Una ronda abierta o cerrada necesita fechas de apertura y de cierre, en orden'
  }
  if (mensaje.includes('violates foreign key constraint')) {
    // La única FK que una edición puede romper es el departamento; un delete, las respuestas.
    return mensaje.includes('departamento')
      ? 'Ese departamento no existe'
      : 'La ronda tiene datos asociados y no se puede cambiar así'
  }
  if (mensaje.includes('violates check constraint')) return 'Algún dato de la ronda no es válido'
  console.error('Pulse: una escritura de ronda falló:', mensaje)
  return ERROR_GENERICO_RONDA
}

function errorRonda(mensaje: string | null): string | null {
  return mensaje === null ? null : traducirErrorRonda(mensaje)
}

// ── El catálogo ──────────────────────────────────────────────────────────────────

export async function getPreguntasCatalogo(): Promise<PreguntaPulse[]> {
  const { data, error } = await getSupabase()
    .from('rrhh_pulse_preguntas')
    .select(COLUMNAS_PREGUNTA)
    .order('orden')
    .order('texto')
  if (error) throw new Error(`No se pudo leer el catálogo de preguntas del Pulse: ${error.message}`)
  return (data ?? []) as unknown as PreguntaPulse[]
}

function errorPregunta(error: { message: string } | null, data: unknown[] | null): string | null {
  if (error) {
    console.error('Pulse: una escritura del catálogo falló:', error.message)
    return ERROR_GENERICO_PREGUNTA
  }
  return (data ?? []).length > 0 ? null : 'Esa pregunta no existe'
}

export async function guardarPreguntaEn(id: string | null, datos: DatosPregunta): Promise<string | null> {
  const fila = { texto: datos.texto, tipo: datos.tipo, categoria: datos.categoria, orden: datos.orden }
  const sb = getSupabase()
  const { data, error } = id === null
    ? await sb.from('rrhh_pulse_preguntas').insert(fila).select('id')
    : await sb.from('rrhh_pulse_preguntas').update(fila).eq('id', id).select('id')
  return errorPregunta(error, data)
}

export async function cambiarActivoPregunta(id: string, activo: boolean): Promise<string | null> {
  const { data, error } = await getSupabase()
    .from('rrhh_pulse_preguntas')
    .update({ activo })
    .eq('id', id)
    .select('id')
  return errorPregunta(error, data)
}

// ── Las rondas: lecturas ─────────────────────────────────────────────────────────

export type RondaResumen = RondaPulse & { preguntas: number; participaciones: number }

/**
 * Cuántas filas de una tabla hija tiene UNA ronda, contadas por la base (`count: 'exact', head:
 * true`): no viaja ninguna fila, así que ni el `max_rows` de PostgREST (1000) recorta la cifra ni
 * sale de la base quién participó.
 */
async function contarDeRonda(
  tabla: 'rrhh_pulse_ronda_preguntas' | 'rrhh_pulse_participacion', rondaId: string, que: string,
): Promise<number> {
  const { count, error } = await getSupabase()
    .from(tabla)
    .select('ronda_id', { count: 'exact', head: true })
    .eq('ronda_id', rondaId)
  if (error) throw new Error(`No se pudo contar ${que}: ${error.message}`)
  return count ?? 0
}

/** Las rondas de la empresa, con cuántas preguntas tienen y cuántas personas respondieron. */
export async function getRondas(ambito: Ambito): Promise<RondaResumen[]> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_pulse_rondas', COLUMNAS_RONDA)
    .order('created_at', { ascending: false })
  if (error) throw new Error(`No se pudieron leer las rondas del Pulse: ${error.message}`)
  // Doble cerrojo: solo se cuenta para rondas leídas con ámbito y que alcanzan a su empresa.
  const rondas = ((data ?? []) as RondaPulse[]).filter(r => alcanzaAEmpresa(ambito, r.empresa_id))

  // Un conteo por ronda y tabla: pocas rondas por empresa, y cada conteo es exacto.
  return Promise.all(rondas.map(async r => {
    const [preguntas, participaciones] = await Promise.all([
      contarDeRonda('rrhh_pulse_ronda_preguntas', r.id, 'las preguntas'),
      contarDeRonda('rrhh_pulse_participacion', r.id, 'la participación'),
    ])
    return { ...r, preguntas, participaciones }
  }))
}

/** La ronda, si existe DENTRO del ámbito (una de otra empresa es null, igual que una inexistente). */
async function getRonda(ambito: Ambito, id: string): Promise<RondaPulse | null> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_pulse_rondas', COLUMNAS_RONDA)
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(`No se pudo leer la ronda: ${error.message}`)
  const ronda = data as RondaPulse | null
  if (!ronda || ronda.id !== id || !alcanzaAEmpresa(ambito, ronda.empresa_id)) return null
  return ronda
}

export async function getRondaConPreguntas(
  ambito: Ambito, id: string,
): Promise<{ ronda: RondaPulse; preguntas: PreguntaDeRonda[] } | null> {
  const ronda = await getRonda(ambito, id)
  if (!ronda) return null

  const preguntas = await getSupabase()
    .from('rrhh_pulse_ronda_preguntas')
    .select(COLUMNAS_RONDA_PREGUNTA)
    .eq('ronda_id', ronda.id)
    .order('orden')
  if (preguntas.error) throw new Error(`No se pudieron leer las preguntas de la ronda: ${preguntas.error.message}`)
  const propias = ((preguntas.data ?? []) as unknown as PreguntaDeRonda[])
    .filter(p => p.ronda_id === ronda.id)
    .sort((a, b) => a.orden - b.orden)
  return { ronda, preguntas: propias }
}

// ── Las rondas: escrituras ───────────────────────────────────────────────────────

/**
 * Una ronda nueva, en borrador, en la empresa del ámbito (`insertar` la pone; en el consolidado
 * lanza, por eso la acción lo comprueba antes). Si las preguntas no se pueden guardar, la ronda se
 * borra: un borrador vacío que nadie pidió solo confunde.
 */
export async function crearRondaEn(
  ambito: Ambito, datos: DatosEdicionRonda, filas: readonly FilaPreguntaDeRonda[], email: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const db = clienteConAmbito(ambito)
  const alta = await db.insertar('rrhh_pulse_rondas', {
    nombre: datos.nombre,
    estado: 'borrador',
    abre: datos.abre,
    cierra: datos.cierra,
    departamento_id: datos.departamentoId,
    sede: datos.sede,
    corte: datos.corte,
    creada_por: email,
  })
  if (alta.error) return { ok: false, error: traducirErrorRonda(alta.error) }
  const id = (alta.data[0] as { id?: string } | undefined)?.id
  if (!id) return { ok: false, error: ERROR_GENERICO_RONDA }

  const { error } = await getSupabase()
    .from('rrhh_pulse_ronda_preguntas')
    .insert(filas.map(f => ({ ronda_id: id, orden: f.orden, texto: f.texto, tipo: f.tipo })))
  if (error) {
    console.error('Pulse: no se pudieron guardar las preguntas de una ronda nueva:', error.message)
    const deshacer = await db.borrar('rrhh_pulse_rondas', id, SUJETO_RONDA, { estado: 'borrador' })
    if (deshacer) console.error('Pulse: no se pudo deshacer la ronda vacía:', deshacer)
    return { ok: false, error: ERROR_GENERICO_RONDA }
  }
  return { ok: true, id }
}

/** Nombre, fechas, destino y corte de un BORRADOR (el estado va en el WHERE). */
export async function actualizarRondaEn(ambito: Ambito, id: string, datos: DatosEdicionRonda): Promise<string | null> {
  return errorRonda(await clienteConAmbito(ambito).escribir('rrhh_pulse_rondas', id, {
    nombre: datos.nombre,
    abre: datos.abre,
    cierra: datos.cierra,
    departamento_id: datos.departamentoId,
    sede: datos.sede,
    corte: datos.corte,
  }, SUJETO_RONDA, { estado: 'borrador' }))
}

/**
 * Cambia el estado solo si la arista existe (`transicionPermitida`) y la ronda sigue en `de`.
 * La regla se repite acá, debajo de las acciones, porque la base NO impide cerrada→abierta: ningún
 * llamador futuro puede saltársela.
 */
export async function cambiarEstadoRondaEn(
  ambito: Ambito, id: string, de: EstadoRonda, a: EstadoRonda,
): Promise<string | null> {
  if (!transicionPermitida(de, a)) return 'Ese cambio de estado no está permitido'
  return errorRonda(
    await clienteConAmbito(ambito).escribir('rrhh_pulse_rondas', id, { estado: a }, SUJETO_RONDA, { estado: de }),
  )
}

/** Solo borradores, y el estado va en el WHERE. Una ronda con respuestas además lo impide la FK. */
export async function eliminarRondaEn(ambito: Ambito, id: string): Promise<string | null> {
  return errorRonda(await clienteConAmbito(ambito).borrar('rrhh_pulse_rondas', id, SUJETO_RONDA, { estado: 'borrador' }))
}

// ── Mezclar ─────────────────────────────────────────────────────────────────────

/**
 * Llama a `rrhh_pulse_mezclar`. Idempotente en la base (una ronda ya mezclada vuelve sin hacer
 * nada) y la base se rehúsa con una ronda que no terminó. Quien llama tiene que haber leído la ronda
 * con ámbito antes: la función SQL no conoce empresas.
 */
export async function mezclarRondaEn(rondaId: string): Promise<string | null> {
  const { error } = await getSupabase().rpc('rrhh_pulse_mezclar', { p_ronda: rondaId })
  if (!error) return null
  console.error('Pulse: rrhh_pulse_mezclar falló:', error.message)
  return 'Las respuestas de la encuesta aún no se mezclaron: inténtalo de nuevo en un momento'
}

/**
 * Mezcla las respuestas de una ronda que ya terminó —cerrada, o abierta con su cierre ya pasado— y
 * todavía no se mezcló. Para la lectura de resultados (Task 14), que no debe mostrar nada de una
 * ronda terminada sin mezclar. No lanza por la mezcla: devuelve el error como valor.
 */
export async function mezclarSiTerminada(
  ambito: Ambito, rondaId: string, hoy: string,
): Promise<{ ok: true; mezclo: boolean } | { ok: false; error: string }> {
  const ronda = await getRonda(ambito, rondaId)
  if (!ronda) return { ok: false, error: 'Esa ronda no existe' }
  if (!rondaTerminada(ronda, hoy) || ronda.mezclada_el !== null) return { ok: true, mezclo: false }
  const error = await mezclarRondaEn(ronda.id)
  return error ? { ok: false, error } : { ok: true, mezclo: true }
}

const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : 'error desconocido')

/**
 * Mezcla, sin prometer nada, toda ronda del ámbito que ya TERMINÓ —cerrada, o abierta con su cierre
 * ya pasado en Honduras— y todavía no se mezcló. Una ronda que termina por fecha no pasa por
 * "Cerrar": sin esto quedaría sin mezclar (participación y respuestas enlazables por `xmin`) hasta
 * que alguien la cerrara o abriera sus resultados. La llama la página del Pulse antes de listar.
 *
 * NUNCA lanza: ni una lectura fallida ni una mezcla fallida tumban la página. A la consola va solo
 * el mensaje, nunca ids de rondas.
 */
export async function mezclarTerminadasDelAmbito(ambito: Ambito, hoy: string): Promise<void> {
  let candidatas: RondaPulse[]
  try {
    const { data, error } = await clienteConAmbito(ambito)
      .tabla('rrhh_pulse_rondas', COLUMNAS_RONDA)
      .in('estado', ['abierta', 'cerrada'])
    if (error) throw new Error(error.message)
    candidatas = ((data ?? []) as RondaPulse[]).filter(
      r => alcanzaAEmpresa(ambito, r.empresa_id) && r.mezclada_el === null && rondaTerminada(r, hoy),
    )
  } catch (e) {
    console.error('Pulse: no se pudieron leer las rondas por mezclar:', mensajeDe(e))
    return
  }

  for (const r of candidatas) {
    try {
      const resultado = await mezclarSiTerminada(ambito, r.id, hoy)
      if (!resultado.ok) console.error('Pulse: no se pudo mezclar una ronda terminada:', resultado.error)
    } catch (e) {
      console.error('Pulse: no se pudo mezclar una ronda terminada:', mensajeDe(e))
    }
  }
}
