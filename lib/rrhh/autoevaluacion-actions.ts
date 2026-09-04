'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireRrhhPerms } from './guard'
import { ESCALA_MAX, aplicablesA } from './desempeno'
import { getTodasLasCompetencias } from './desempeno-server'
import { getPoliticaAutoevaluacion } from './politicas'
import { esElEvaluado } from './autoevaluacion-server'
import { calificacionValida, progresoAutoevaluacion, puedeAutoevaluarse } from './autoevaluacion'

/**
 * Escribir y cerrar la autoevaluación.
 *
 * ── Ningún permiso habilita esto ──
 * Lo habilita SER la persona evaluada, resuelto contra el padrón por el correo de la sesión. Un
 * administrador tiene alcance sobre las 44 personas y no puede autoevaluar a ninguna — es
 * exactamente la misma regla que hace que `firmarEvaluacion` signifique algo. Si un permiso
 * pudiera escribir acá, la autoevaluación sería una segunda opinión del jefe.
 *
 * ── La ventana se cierra sola ──
 * `puedeAutoevaluarse` la cierra por dos caminos: al enviarla, y cuando la jefatura envía la suya.
 * Los dos existen por lo mismo — una autoevaluación escrita o corregida conociendo la nota del
 * jefe no es una autoevaluación.
 */

const RUTA = '/portales/rrhh'
const revalidar = () => revalidatePath(RUTA, 'layout')

type Resultado<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }

/** Estado y titularidad, en un solo paso. Las dos acciones empiezan por acá. */
async function exigirAutoevaluacion(
  evaluacionId: string,
): Promise<{ ok: true; employeeId: string; puestoId: string | null } | { ok: false; error: string }> {
  const { email } = await requireRrhhPerms()

  const sb = getSupabase()
  const { data, error } = await sb
    .from('rrhh_evaluaciones')
    .select('id,employee_id,estado,autoevaluacion_enviada_el,colaborador:employees(puesto_id)')
    .eq('id', evaluacionId)
    .maybeSingle()

  if (error) return { ok: false, error: `No se pudo leer la evaluación: ${error.message}` }
  const ev = data as {
    employee_id: string
    estado: 'borrador' | 'enviada' | 'firmada'
    autoevaluacion_enviada_el: string | null
    colaborador: { puesto_id: string | null } | null
  } | null
  if (!ev) return { ok: false, error: 'Esa evaluación no existe' }

  const titular = await esElEvaluado(evaluacionId, email)
  const politica = await getPoliticaAutoevaluacion()

  const decision = puedeAutoevaluarse({
    politica,
    esElEvaluado: titular?.esElEvaluado ?? false,
    estadoEvaluacion: ev.estado,
    autoevaluacionEnviada: ev.autoevaluacion_enviada_el !== null,
  })
  if (!decision.ok) return { ok: false, error: decision.explicacion }

  return { ok: true, employeeId: ev.employee_id, puestoId: ev.colaborador?.puesto_id ?? null }
}

/**
 * Guarda la calificación de una competencia, del lado del colaborador.
 *
 * El nombre y el peso se copian del catálogo igual que en `guardarRespuesta`: las dos columnas
 * tienen que quedar comparables renglón contra renglón dentro de tres años, aunque el catálogo
 * cambie. Si una copiara y la otra no, la comparación empezaría a fallar justo en las competencias
 * que se renombraron.
 */
export async function guardarAutoevaluacion(
  evaluacionId: string,
  datos: { competenciaId: string; calificacion: number; comentario?: string },
): Promise<Resultado> {
  const permitido = await exigirAutoevaluacion(evaluacionId)
  if (!permitido.ok) return permitido

  if (!calificacionValida(datos.calificacion, ESCALA_MAX)) {
    return { ok: false, error: `La calificación va de 1 a ${ESCALA_MAX}` }
  }

  // El catálogo se resuelve acá contra el puesto de la persona, igual que lo hace la pantalla: una
  // competencia que no le aplica no se puede calificar aunque llegue en la llamada.
  const catalogo = aplicablesA(permitido.puestoId, await getTodasLasCompetencias())
  const competencia = catalogo.find(c => c.id === datos.competenciaId && c.activo)
  if (!competencia) return { ok: false, error: 'Esa competencia no está en tu catálogo activo' }

  const { error } = await getSupabase()
    .from('rrhh_evaluacion_respuestas')
    .upsert(
      {
        evaluacion_id: evaluacionId,
        competencia_id: competencia.id,
        competencia_nombre: competencia.nombre,
        peso: competencia.peso,
        calificacion: datos.calificacion,
        comentario: datos.comentario?.trim() ?? '',
        origen: 'colaborador',
      },
      // Con el origen: sin él, la autoevaluación pisaría la respuesta del evaluador sobre la misma
      // competencia, que es exactamente lo que el unique nuevo de la migración evita.
      { onConflict: 'evaluacion_id,competencia_nombre,origen' },
    )

  if (error) return { ok: false, error: `No se pudo guardar: ${error.message}` }

  revalidar()
  return { ok: true }
}

/**
 * Cierra la autoevaluación. A partir de acá no se cambia.
 *
 * Se exige completa por la misma razón que `puedeEnviar` del lado del evaluador: enviar cierra la
 * ventana, así que enviar a medias deja competencias en blanco para siempre.
 *
 * El progreso se RECALCULA desde la base y no se confía en lo que trajo la pantalla: entre el
 * render y el clic alguien pudo agregar una competencia al catálogo del puesto.
 */
export async function enviarAutoevaluacion(evaluacionId: string): Promise<Resultado> {
  const permitido = await exigirAutoevaluacion(evaluacionId)
  if (!permitido.ok) return permitido

  const sb = getSupabase()
  const [{ data: filas }, todas] = await Promise.all([
    sb.from('rrhh_evaluacion_respuestas')
      .select('competencia_nombre,peso,calificacion,origen')
      .eq('evaluacion_id', evaluacionId),
    getTodasLasCompetencias(),
  ])

  const respuestas = ((filas ?? []) as unknown as
    { competencia_nombre: string; peso: number | string; calificacion: number; origen: string }[])
    .map(r => ({ ...r, peso: Number(r.peso) }))

  const catalogo = aplicablesA(permitido.puestoId, todas)
  const progreso = progresoAutoevaluacion(respuestas, catalogo)

  if (progreso.total === 0) {
    return { ok: false, error: 'Tu puesto no tiene competencias activas que calificar' }
  }
  if (progreso.faltan.length > 0) {
    return {
      ok: false,
      error: `Te faltan ${progreso.faltan.length} de ${progreso.total}: ` +
        `${progreso.faltan.join(', ')}. Al enviar ya no se puede cambiar, así que conviene ` +
        `completarla antes.`,
    }
  }

  // `.is('autoevaluacion_enviada_el', null)` además de la comprobación de arriba: entre leer y
  // escribir pudo enviarse, y sin esto la segunda pasada pisaría la fecha de la primera.
  const { data, error } = await sb
    .from('rrhh_evaluaciones')
    .update({ autoevaluacion_enviada_el: new Date().toISOString() })
    .eq('id', evaluacionId)
    .is('autoevaluacion_enviada_el', null)
    .select('id')
    .maybeSingle()

  if (error) return { ok: false, error: `No se pudo enviar: ${error.message}` }
  if (!data) return { ok: false, error: 'Tu autoevaluación ya había sido enviada' }

  revalidar()
  return { ok: true }
}
