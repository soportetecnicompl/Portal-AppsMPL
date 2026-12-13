'use server'
import { revalidatePath } from 'next/cache'
import { ambitoUna, type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { empresaDelSolicitante } from '@/lib/empresas/guard'
import { requireRrhhPerms } from './guard'
import { guardarRespuestaDeEvaluacion } from './respuestas-evaluacion'
import { ESCALA_MAX, aplicablesA, bloqueoEvaluacionesAnteriores } from './desempeno'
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

/**
 * Estado y titularidad, en un solo paso. Las dos acciones empiezan por acá.
 *
 * ── El ámbito es el de la PERSONA, no el de su sesión ──
 * Quien escribe es la persona evaluada, y el ámbito de su sesión es la empresa que tenga activa en la
 * franja —o el consolidado, que no encontraría nada—: puede no ser la de su evaluación. Se resuelve
 * con la empresa del empleado por su correo (`empresaDelSolicitante`, el mismo criterio del alta
 * pública de tickets) y la titularidad se comprueba igual por correo, así que el ámbito no abre nada:
 * solo ubica la evaluación en la empresa donde la persona trabaja.
 *
 * Devuelve ese ámbito y la empresa de la evaluación para que las acciones escriban con ellos.
 */
async function exigirAutoevaluacion(
  evaluacionId: string,
): Promise<
  | { ok: true; employeeId: string; puestoId: string | null; empresaId: string; ambito: Ambito }
  | { ok: false; error: string }
> {
  const { email } = await requireRrhhPerms()
  const bloqueo = bloqueoEvaluacionesAnteriores()
  if (bloqueo) return bloqueo

  const empresaDeLaPersona = await empresaDelSolicitante(email)
  if (!empresaDeLaPersona) return { ok: false, error: 'No encontramos tu ficha en el padrón' }
  const ambito = ambitoUna(empresaDeLaPersona)

  const { data, error } = await clienteConAmbito(ambito)
    .tabla(
      'rrhh_evaluaciones',
      'id,empresa_id,employee_id,estado,autoevaluacion_enviada_el,colaborador:employees(puesto_id)',
    )
    .eq('id', evaluacionId)
    .maybeSingle()

  if (error) return { ok: false, error: `No se pudo leer la evaluación: ${error.message}` }
  const ev = data as {
    empresa_id: string
    employee_id: string
    estado: 'borrador' | 'enviada' | 'firmada'
    autoevaluacion_enviada_el: string | null
    colaborador: { puesto_id: string | null } | null
  } | null
  if (!ev) return { ok: false, error: 'Esa evaluación no existe' }

  const titular = await esElEvaluado(ambito, evaluacionId, email)
  const politica = await getPoliticaAutoevaluacion()

  const decision = puedeAutoevaluarse({
    politica,
    esElEvaluado: titular?.esElEvaluado ?? false,
    estadoEvaluacion: ev.estado,
    autoevaluacionEnviada: ev.autoevaluacion_enviada_el !== null,
  })
  if (!decision.ok) return { ok: false, error: decision.explicacion }

  return {
    ok: true,
    employeeId: ev.employee_id,
    puestoId: ev.colaborador?.puesto_id ?? null,
    empresaId: ev.empresa_id,
    ambito,
  }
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

  // Con el origen: sin él, la autoevaluación pisaría la respuesta del evaluador sobre la misma
  // competencia, que es exactamente lo que el unique nuevo de la migración evita. La respuesta lleva
  // la empresa de su evaluación.
  const error = await guardarRespuestaDeEvaluacion(clienteConAmbito(permitido.ambito), permitido.empresaId, {
    evaluacionId,
    competenciaId: competencia.id,
    competenciaNombre: competencia.nombre,
    peso: competencia.peso,
    calificacion: datos.calificacion,
    comentario: datos.comentario?.trim() ?? '',
    origen: 'colaborador',
  })

  if (error) return { ok: false, error: `No se pudo guardar: ${error}` }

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

  const db = clienteConAmbito(permitido.ambito)
  const [{ data: filas }, todas] = await Promise.all([
    db.tabla('rrhh_evaluacion_respuestas', 'competencia_nombre,peso,calificacion,origen')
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

  // La condición `autoevaluacion_enviada_el: null` (un `IS NULL` en el WHERE) además de la
  // comprobación de arriba: entre leer y escribir pudo enviarse, y sin esto la segunda pasada pisaría
  // la fecha de la primera. Si no toca ninguna fila, `escribir` lo devuelve como error: la evaluación
  // se acaba de leer, así que lo más probable es que la hayan enviado en medio.
  const error = await db.escribir(
    'rrhh_evaluaciones',
    evaluacionId,
    { autoevaluacion_enviada_el: new Date().toISOString() },
    'Tu autoevaluación',
    { autoevaluacion_enviada_el: null },
  )

  if (error) return { ok: false, error: `No se pudo enviar: ${error}` }

  revalidar()
  return { ok: true }
}
