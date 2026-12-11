'use server'
import { revalidatePath } from 'next/cache'
import { alcanzaAEmpresa, type Ambito } from '@/lib/empresas/ambito'
import { fechaEnHonduras } from '@/lib/fechas'
import type { ContextoRrhh } from '@/lib/rrhh/guard'
import { getBanco } from './banco-server'
import {
  asignacionesFaltantes, copiarPreguntasAlCiclo, crearCicloEn, getAsignacionesDelCiclo, getFilasCiclos,
  getParticipantes, getPreguntasDelCiclo, insertarAsignaciones, limpiarCicloEnBorrador, marcarAbierto, marcarCerrado,
  MENSAJE_YA_ABIERTO, preguntasParaCopiar, type FilaCiclo,
} from './ciclos-server'
import { generarAsignaciones, tiposSinPreguntas, type TipoEvaluacion } from './dominio'
import { exigirAdministradorEvaluaciones } from './guard-evaluaciones'

/**
 * El ciclo de vida de una evaluación 360: crear, abrir, sincronizar y cerrar.
 *
 * ── Quién y dónde ──
 * Solo `puedeAdministrarEvaluaciones` (admin_rrhh). Cada acción empieza por `exigirAdministrador()`
 * —lo fija un test que lee este archivo—. Abrir, sincronizar y cerrar actúan sobre UN ciclo y por
 * eso rechazan el consolidado: el id se busca dentro del ámbito y uno de otra empresa es «no existe».
 * `crearCiclo` es la excepción a propósito: el consolidado le sirve para ELEGIR qué empresas, y
 * cada alta se escribe en la suya (la entrada nunca decide una empresa fuera del ámbito).
 *
 * ── Abrir congela el banco ──
 * Copia a `rrhh_eval_ciclo_preguntas` las preguntas activas de secciones activas (en su versión
 * vigente, con el nombre y el orden de la sección) y genera las asignaciones de los activos con
 * correo. Todos los rechazos (ya hay uno abierto, falta un tipo de pregunta, no es borrador) ocurren
 * ANTES de escribir nada; después, si el ciclo en borrador trae restos de un intento anterior,
 * primero se borran sus copias y asignaciones (R5), luego se vuelven a insertar, y la marca de
 * `abierto` es lo ÚLTIMO, así que reintentar tras una falla no duplica nada.
 * La regla de uno abierto por empresa también la impone un índice único parcial en la base.
 *
 * `entrada` y los ids llegan de un cliente sin tipar: se leen defensivamente y nunca lanzan.
 * Este archivo solo exporta acciones async: los tipos y helpers viven en ciclos-server.ts.
 */

const RUTA = '/portales/rrhh'
type Fallo = { ok: false; error: string }
type Resultado<T = object> = ({ ok: true } & T) | Fallo
const EN_CONSOLIDADO: Fallo = {
  ok: false,
  error: 'Elige una empresa: en el consolidado no se abren ni se cierran ciclos',
}
const CICLO_INVALIDO: Fallo = { ok: false, error: 'El ciclo no es válido' }
const CICLO_INEXISTENTE: Fallo = { ok: false, error: 'Ese ciclo no existe' }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/
const NOMBRE_MAX = 120
const PARA_EL_TIPO: Record<TipoEvaluacion, string> = {
  auto: 'la autoevaluación',
  lider: 'evaluar al líder',
  equipo: 'evaluar al equipo',
}

async function exigirAdministrador(): Promise<{ ok: true; ctx: ContextoRrhh } | Fallo> {
  return exigirAdministradorEvaluaciones()
}

/** Para las acciones sobre un ciclo concreto: una sola empresa, y el ciclo tiene que ser de ella. */
async function cicloDelAmbito(
  ctx: ContextoRrhh, id: unknown,
): Promise<{ ok: true; ambito: Ambito; ciclo: FilaCiclo; todos: FilaCiclo[] } | Fallo> {
  if (ctx.ambito.tipo === 'varias') return EN_CONSOLIDADO
  if (typeof id !== 'string' || !UUID.test(id)) return CICLO_INVALIDO
  const todos = await getFilasCiclos(ctx.ambito)
  const ciclo = todos.find(c => c.id === id)
  if (!ciclo) return CICLO_INEXISTENTE
  return { ok: true, ambito: ctx.ambito, ciclo, todos }
}

const esFechaReal = (f: string) => {
  const m = FECHA.exec(f)
  if (!m) return false
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const t = new Date(Date.UTC(a, mes - 1, d))
  return t.getUTCFullYear() === a && t.getUTCMonth() === mes - 1 && t.getUTCDate() === d
}

function sinPreguntasPara(
  tipos: TipoEvaluacion[],
): Fallo {
  return { ok: false, error: `No hay preguntas activas para ${PARA_EL_TIPO[tipos[0]!]}` }
}

export async function crearCiclo(
  entrada: { nombre: string; inicio: string; cierre: string; empresaIds: string[] },
): Promise<Resultado<{ ids: string[] }>> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  const { ctx } = g
  if (typeof entrada !== 'object' || entrada === null || Array.isArray(entrada)) {
    return { ok: false, error: 'El ciclo no es válido' }
  }
  const e = entrada as Record<string, unknown>

  const nombre = typeof e.nombre === 'string' ? e.nombre.trim() : ''
  if (!nombre) return { ok: false, error: 'Escribe el nombre del ciclo' }
  if (nombre.length > NOMBRE_MAX) return { ok: false, error: `El nombre no puede pasar de ${NOMBRE_MAX} caracteres` }
  if (typeof e.inicio !== 'string' || !esFechaReal(e.inicio)) {
    return { ok: false, error: 'Elige una fecha de inicio válida' }
  }
  if (typeof e.cierre !== 'string' || !esFechaReal(e.cierre)) {
    return { ok: false, error: 'Elige una fecha de cierre válida' }
  }
  if (e.cierre < e.inicio) return { ok: false, error: 'La fecha de cierre no puede ser anterior a la de inicio' }

  if (!Array.isArray(e.empresaIds) || e.empresaIds.length === 0) {
    return { ok: false, error: 'Elige al menos una empresa' }
  }
  if (e.empresaIds.some(id => typeof id !== 'string' || id.trim() === '')) {
    return { ok: false, error: 'Las empresas elegidas no son válidas' }
  }
  const empresaIds = [...new Set((e.empresaIds as string[]).map(id => id.trim()))]
  if (empresaIds.some(id => !alcanzaAEmpresa(ctx.ambito, id))) {
    return { ok: false, error: 'No tienes acceso a una de las empresas elegidas' }
  }

  const ids: string[] = []
  for (const empresaId of empresaIds) {
    const r = await crearCicloEn(ctx.ambito, empresaId, { nombre, inicio: e.inicio, cierre: e.cierre }, ctx.email)
    if (!r.ok) {
      if (ids.length > 0) revalidatePath(RUTA, 'layout')
      return {
        ok: false,
        error: ids.length === 0
          ? r.error
          : `Se crearon ${ids.length} de ${empresaIds.length} ciclos: ${r.error} Revisa la lista antes de reintentar.`,
      }
    }
    ids.push(r.id)
  }
  revalidatePath(RUTA, 'layout')
  return { ok: true, ids }
}

export async function abrirCiclo(id: string): Promise<Resultado<{ asignaciones: number }>> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  const c = await cicloDelAmbito(g.ctx, id)
  if (!c.ok) return c
  const { ambito, ciclo } = c

  // 1. Rechazos, todos ANTES de escribir.
  if (ciclo.estado !== 'borrador') return { ok: false, error: 'Solo se abre un ciclo en borrador' }
  if (ciclo.cierre < fechaEnHonduras()) {
    return { ok: false, error: 'La fecha de cierre de este ciclo ya pasó' }
  }
  if (c.todos.some(o => o.id !== ciclo.id && o.empresa_id === ciclo.empresa_id && o.estado === 'abierto')) {
    return { ok: false, error: MENSAJE_YA_ABIERTO }
  }
  const preguntas = preguntasParaCopiar(await getBanco(ambito))
  const personas = await getParticipantes(ambito, ciclo.empresa_id)
  if (personas.length === 0) {
    return { ok: false, error: 'No hay colaboradores activos con correo para evaluar' }
  }
  const asignaciones = generarAsignaciones(personas)
  const faltan = tiposSinPreguntas(preguntas, asignaciones)
  if (faltan.length > 0) return sinPreguntasPara(faltan)

  // 2. Reconciliar: lo que dejó un intento anterior se borra (en borrador nada se pudo contestar),
  //    para que un banco o un padrón que cambiaron no se mezclen con lo viejo. Luego las escrituras
  //    idempotentes; abrir es lo último.
  const errorLimpieza = await limpiarCicloEnBorrador(ambito, ciclo.id)
  if (errorLimpieza) return { ok: false, error: errorLimpieza }
  const errorCopia = await copiarPreguntasAlCiclo(ambito, ciclo.empresa_id, ciclo.id, preguntas)
  if (errorCopia) return { ok: false, error: errorCopia }
  const errorAsignaciones = await insertarAsignaciones(ambito, ciclo.empresa_id, ciclo.id, asignaciones)
  if (errorAsignaciones) return { ok: false, error: errorAsignaciones }
  const errorAbrir = await marcarAbierto(ambito, ciclo.id)
  if (errorAbrir) return { ok: false, error: errorAbrir }

  revalidatePath(RUTA, 'layout')
  return { ok: true, asignaciones: asignaciones.length }
}

export async function sincronizarAsignaciones(id: string): Promise<Resultado<{ nuevas: number }>> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  const c = await cicloDelAmbito(g.ctx, id)
  if (!c.ok) return c
  const { ambito, ciclo } = c
  if (ciclo.estado !== 'abierto') return { ok: false, error: 'Solo se sincroniza un ciclo abierto' }

  const personas = await getParticipantes(ambito, ciclo.empresa_id)
  const faltantes = asignacionesFaltantes(
    generarAsignaciones(personas), await getAsignacionesDelCiclo(ambito, ciclo.id),
  )
  if (faltantes.length === 0) return { ok: true, nuevas: 0 }

  // Las preguntas del ciclo ya están congeladas: un tipo sin ninguna no se podría contestar.
  const copiadas = await getPreguntasDelCiclo(ambito, ciclo.id)
  const sinPreguntas = tiposSinPreguntas(
    copiadas.map(p => ({ aplicaAuto: p.aplica_auto, aplicaLider: p.aplica_lider, aplicaEquipo: p.aplica_equipo })),
    faltantes,
  )
  if (sinPreguntas.length > 0) return sinPreguntasPara(sinPreguntas)

  const error = await insertarAsignaciones(ambito, ciclo.empresa_id, ciclo.id, faltantes)
  if (error) return { ok: false, error }
  revalidatePath(RUTA, 'layout')
  return { ok: true, nuevas: faltantes.length }
}

export async function cerrarCiclo(id: string): Promise<Resultado> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  const c = await cicloDelAmbito(g.ctx, id)
  if (!c.ok) return c
  const { ambito, ciclo } = c
  if (ciclo.estado === 'cerrado') return { ok: false, error: 'Ese ciclo ya está cerrado' }
  if (ciclo.estado !== 'abierto') return { ok: false, error: 'Solo se cierra un ciclo abierto' }

  const error = await marcarCerrado(ambito, ciclo.id)
  if (error) return { ok: false, error }
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}
