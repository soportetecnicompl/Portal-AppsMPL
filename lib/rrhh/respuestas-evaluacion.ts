import type { ClienteConAmbito } from '@/lib/empresas/cliente'

/**
 * Guarda UNA respuesta de una evaluación: la actualiza si ya existe, la crea si no.
 *
 * ── Por qué no es un `upsert` ──
 * La escritura de antes era `upsert(..., { onConflict: 'evaluacion_id,competencia_nombre,origen' })`,
 * que ACTUALIZA la fila existente. El envoltorio por empresa no tiene un verbo equivalente a propósito:
 * `upsertarEnEmpresa` solo acepta `ignoreDuplicates: true`, porque un `DO UPDATE` sin WHERE de ámbito
 * podría pisar —y reescribirle la empresa a— una fila de otra empresa con la misma clave. Acá se hace
 * en dos pasos que sí pasan por el ámbito: se LEE la respuesta por `tabla()` (acotada) y se escribe con
 * `escribir()` por id, que además cuenta filas; o se inserta con `insertarEnEmpresa`.
 *
 * ── La empresa es la de la EVALUACIÓN ──
 * Una respuesta es hija de su evaluación y lleva columna propia (`20261130000000`). Se le pone la
 * empresa del padre, no la del ámbito de quien escribe: tienen que coincidir siempre. Quien llama ya
 * leyó la evaluación con su cliente, así que `insertarEnEmpresa` vuelve a comprobar que esa empresa
 * esté dentro del ámbito.
 *
 * ── La carrera ──
 * Dos escrituras simultáneas de la misma competencia pueden pasar las dos por «no existe»; la segunda
 * choca con el unique y recibe 23505. Se reintenta una vez: ahora la fila existe y se actualiza.
 *
 * Devuelve el mensaje de error, o `null` si escribió. Vive en su propio módulo y NO dentro de un
 * archivo `'use server'`, por la misma razón que `empresaDelColaborador`: exportar una función de uno
 * de esos archivos la vuelve una Server Action invocable por POST.
 */

export type OrigenRespuestaEscrita = 'evaluador' | 'colaborador'

export interface RespuestaAEscribir {
  evaluacionId: string
  competenciaId: string
  competenciaNombre: string
  peso: number
  calificacion: number
  comentario: string
  origen: OrigenRespuestaEscrita
}

export async function guardarRespuestaDeEvaluacion(
  db: ClienteConAmbito,
  empresaId: string,
  r: RespuestaAEscribir,
): Promise<string | null> {
  for (let intento = 0; intento < 2; intento++) {
    const { data: existente, error: errorLectura } = await db
      .tabla('rrhh_evaluacion_respuestas', 'id')
      .eq('evaluacion_id', r.evaluacionId)
      .eq('competencia_nombre', r.competenciaNombre)
      .eq('origen', r.origen)
      .maybeSingle()
    if (errorLectura) return errorLectura.message

    const id = (existente as { id: string } | null)?.id
    if (id) {
      return db.escribir(
        'rrhh_evaluacion_respuestas',
        id,
        {
          competencia_id: r.competenciaId,
          peso: r.peso,
          calificacion: r.calificacion,
          comentario: r.comentario,
        },
        'La respuesta',
      )
    }

    const alta = await db.insertarEnEmpresa('rrhh_evaluacion_respuestas', empresaId, {
      evaluacion_id: r.evaluacionId,
      competencia_id: r.competenciaId,
      competencia_nombre: r.competenciaNombre,
      peso: r.peso,
      calificacion: r.calificacion,
      comentario: r.comentario,
      origen: r.origen,
    })
    if (!alta.error) return null
    // 23505: otra escritura la creó entre la lectura y el alta. Se vuelve a leer y se actualiza.
    if (alta.codigo !== '23505') return alta.error
  }
  return 'La respuesta cambió mientras se guardaba: probá de nuevo'
}
