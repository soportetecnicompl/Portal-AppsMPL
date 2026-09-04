import { describe, it, expect } from 'vitest'
import { ESCALA_MAX, type Competencia } from './desempeno'
import {
  calificacionValida, compararRespuestas, mayoresDiferencias, progresoAutoevaluacion,
  puedeAutoevaluarse, veLaAutoevaluacion,
  type PoliticaAutoevaluacion, type RespuestaConOrigen,
} from './autoevaluacion'

const ACTIVA: PoliticaAutoevaluacion = { activa: true, visibleAntes: false }
const VISIBLE: PoliticaAutoevaluacion = { activa: true, visibleAntes: true }
const APAGADA: PoliticaAutoevaluacion = { activa: false, visibleAntes: true }

const comp = (nombre: string, activo = true): Competencia =>
  ({ id: nombre, nombre, peso: 1, activo, puesto_id: null } as unknown as Competencia)

const r = (
  competencia_nombre: string, calificacion: number, origen: string, comentario = '',
): RespuestaConOrigen => ({ competencia_nombre, calificacion, peso: 1, origen, comentario })

describe('puedeAutoevaluarse', () => {
  const base = {
    politica: ACTIVA,
    esElEvaluado: true,
    estadoEvaluacion: 'borrador' as const,
    autoevaluacionEnviada: false,
  }

  it('el evaluado puede, mientras la evaluación sigue en borrador', () => {
    expect(puedeAutoevaluarse(base)).toEqual({ ok: true })
  })

  it('con la política apagada, nadie', () => {
    expect(puedeAutoevaluarse({ ...base, politica: APAGADA }))
      .toMatchObject({ ok: false, motivo: 'desactivada' })
  })

  /** Como al firmar: quién es el evaluado lo decide la identidad, no un permiso. */
  it('nadie autoevalúa a otro', () => {
    expect(puedeAutoevaluarse({ ...base, esElEvaluado: false }))
      .toMatchObject({ ok: false, motivo: 'no_es_el_evaluado' })
  })

  /**
   * Sin este cierre, alguien podría ver la nota de su jefe y reescribir la suya para que coincida
   * —o para que no—, y dejaría de ser su versión.
   */
  it('una vez enviada, no se cambia', () => {
    expect(puedeAutoevaluarse({ ...base, autoevaluacionEnviada: true }))
      .toMatchObject({ ok: false, motivo: 'ya_enviada' })
  })

  /** Autoevaluarse conociendo la nota del jefe no es autoevaluarse. */
  it('cuando la jefatura envía, la ventana se cierra aunque no haya escrito nada', () => {
    for (const estado of ['enviada', 'firmada'] as const) {
      expect(puedeAutoevaluarse({ ...base, estadoEvaluacion: estado }), estado)
        .toMatchObject({ ok: false, motivo: 'evaluacion_cerrada' })
    }
  })

  it('cada rechazo trae una explicación en palabras', () => {
    const x = puedeAutoevaluarse({ ...base, esElEvaluado: false })
    expect(x.ok).toBe(false)
    if (!x.ok) expect(x.explicacion.length).toBeGreaterThan(10)
  })
})

describe('veLaAutoevaluacion', () => {
  const jefe = { esElEvaluado: false, estadoEvaluacion: 'borrador' as const }

  /**
   * El punto entero de que sea configurable: ver la nota de la persona mientras se evalúa ancla el
   * criterio, y no hay forma de saber después cuánto influyó.
   */
  it('en borrador, la jefatura la ve sólo si la política lo dice', () => {
    expect(veLaAutoevaluacion({ ...jefe, politica: ACTIVA })).toBe(false)
    expect(veLaAutoevaluacion({ ...jefe, politica: VISIBLE })).toBe(true)
  })

  it('una vez enviada, las dos columnas se leen juntas pase lo que pase', () => {
    for (const estado of ['enviada', 'firmada'] as const) {
      expect(veLaAutoevaluacion({ ...jefe, politica: ACTIVA, estadoEvaluacion: estado }), estado)
        .toBe(true)
    }
  })

  /** Esconderle a alguien lo que acaba de escribir sería absurdo. */
  it('el evaluado ve la suya siempre', () => {
    expect(veLaAutoevaluacion({
      esElEvaluado: true, estadoEvaluacion: 'borrador', politica: ACTIVA,
    })).toBe(true)
  })

  it('con la política apagada no la ve nadie, ni el evaluado', () => {
    expect(veLaAutoevaluacion({
      esElEvaluado: true, estadoEvaluacion: 'firmada', politica: APAGADA,
    })).toBe(false)
  })
})

describe('compararRespuestas', () => {
  const catalogo = [comp('Comunicación'), comp('Trabajo en equipo')]

  it('pone las dos notas de cada competencia en el mismo renglón', () => {
    const filas = compararRespuestas(
      [r('Comunicación', 4, 'evaluador', 'Bien'), r('Comunicación', 3, 'colaborador', 'Puedo más')],
      catalogo,
    )
    expect(filas).toEqual([{
      competencia: 'Comunicación',
      evaluador: 4,
      colaborador: 3,
      comentarioEvaluador: 'Bien',
      comentarioColaborador: 'Puedo más',
      diferencia: -1,
    }])
  })

  it('la diferencia es colaborador menos evaluador', () => {
    const alta = compararRespuestas(
      [r('Comunicación', 2, 'evaluador'), r('Comunicación', 5, 'colaborador')], catalogo)
    expect(alta[0]!.diferencia).toBe(3)
  })

  /** Una diferencia contra un hueco no es una diferencia. */
  it('sin una de las dos notas, no hay diferencia', () => {
    const soloJefe = compararRespuestas([r('Comunicación', 4, 'evaluador')], catalogo)
    expect(soloJefe[0]).toMatchObject({ evaluador: 4, colaborador: null, diferencia: null })

    const soloYo = compararRespuestas([r('Comunicación', 4, 'colaborador')], catalogo)
    expect(soloYo[0]).toMatchObject({ evaluador: null, colaborador: 4, diferencia: null })
  })

  it('una respuesta sin origen cuenta como del evaluador, que es lo que había antes', () => {
    const filas = compararRespuestas(
      [{ competencia_nombre: 'Comunicación', calificacion: 4, peso: 1 }], catalogo)
    expect(filas[0]).toMatchObject({ evaluador: 4, colaborador: null })
  })

  /** El orden lo manda el catálogo: ordenar por diferencia haría saltar la lista al corregir. */
  it('respeta el orden del catálogo', () => {
    const filas = compararRespuestas(
      [r('Trabajo en equipo', 5, 'evaluador'), r('Comunicación', 4, 'evaluador')], catalogo)
    expect(filas.map(f => f.competencia)).toEqual(['Comunicación', 'Trabajo en equipo'])
  })

  it('las competencias sin ninguna respuesta no ocupan un renglón vacío', () => {
    const filas = compararRespuestas([r('Comunicación', 4, 'evaluador')], catalogo)
    expect(filas.map(f => f.competencia)).toEqual(['Comunicación'])
  })

  /** Una competencia desactivada después de evaluar sigue teniendo respuestas que existieron. */
  it('una competencia que salió del catálogo se muestra al final, no desaparece', () => {
    const filas = compararRespuestas(
      [r('Puntualidad', 3, 'evaluador'), r('Comunicación', 4, 'evaluador')],
      [comp('Comunicación'), comp('Puntualidad', false)],
    )
    expect(filas.map(f => f.competencia)).toEqual(['Comunicación', 'Puntualidad'])
  })

  it('no repite un renglón aunque la competencia esté en el catálogo y en las respuestas', () => {
    const filas = compararRespuestas(
      [r('Comunicación', 4, 'evaluador'), r('Comunicación', 2, 'colaborador')], catalogo)
    expect(filas).toHaveLength(1)
  })
})

describe('mayoresDiferencias', () => {
  const catalogo = ['A', 'B', 'C', 'D'].map(n => comp(n))
  const filas = compararRespuestas([
    r('A', 5, 'evaluador'), r('A', 5, 'colaborador'),   // sin diferencia
    r('B', 2, 'evaluador'), r('B', 5, 'colaborador'),   // +3
    r('C', 5, 'evaluador'), r('C', 3, 'colaborador'),   // -2
    r('D', 4, 'evaluador'),                              // sin la otra mitad
  ], catalogo)

  /**
   * Que la persona se ponga cuatro puntos MENOS es tan digno de conversar como al revés — y a
   * menudo más. El caso de abajo es el que distingue las dos ordenaciones: con `-4` y `+2`, por
   * magnitud gana el negativo y por signo ganaría el positivo. Sin él, un orden por signo pasaba
   * este test sin que se notara.
   */
  it('ordena por diferencia absoluta, no por signo', () => {
    expect(mayoresDiferencias(filas).map(f => f.competencia)).toEqual(['B', 'C'])

    const conNegativoGrande = compararRespuestas([
      r('X', 5, 'evaluador'), r('X', 1, 'colaborador'),   // -4
      r('Y', 2, 'evaluador'), r('Y', 4, 'colaborador'),   // +2
    ], [comp('X'), comp('Y')])
    expect(mayoresDiferencias(conNegativoGrande).map(f => f.competencia)).toEqual(['X', 'Y'])
  })

  it('deja fuera las que coinciden y las que no tienen las dos notas', () => {
    const nombres = mayoresDiferencias(filas, 10).map(f => f.competencia)
    expect(nombres).not.toContain('A')
    expect(nombres).not.toContain('D')
  })

  it('respeta el tope que se le pide', () => {
    expect(mayoresDiferencias(filas, 1).map(f => f.competencia)).toEqual(['B'])
  })

  it('sin diferencias devuelve una lista vacía, no un renglón en cero', () => {
    const iguales = compararRespuestas(
      [r('A', 4, 'evaluador'), r('A', 4, 'colaborador')], [comp('A')])
    expect(mayoresDiferencias(iguales)).toEqual([])
  })
})

describe('progresoAutoevaluacion', () => {
  const catalogo = [comp('A'), comp('B'), comp('C', false)]

  it('cuenta sólo las respuestas del colaborador contra el catálogo activo', () => {
    const p = progresoAutoevaluacion(
      [r('A', 4, 'colaborador'), r('B', 5, 'evaluador')], catalogo)
    expect(p).toEqual({ respondidas: 1, total: 2, faltan: ['B'] })
  })

  it('completa no deja nada faltando', () => {
    const p = progresoAutoevaluacion(
      [r('A', 4, 'colaborador'), r('B', 3, 'colaborador')], catalogo)
    expect(p).toEqual({ respondidas: 2, total: 2, faltan: [] })
  })

  /** Enviar cierra la ventana: enviar a medias deja competencias en blanco para siempre. */
  it('sin ninguna respuesta propia, falta todo el catálogo activo', () => {
    expect(progresoAutoevaluacion([], catalogo).faltan).toEqual(['A', 'B'])
  })
})

describe('calificacionValida', () => {
  it('acepta los enteros de la escala', () => {
    for (const n of [1, 3, ESCALA_MAX]) expect(calificacionValida(n, ESCALA_MAX)).toBe(true)
  })

  it('rechaza lo de afuera, lo fraccionario y lo que no es número', () => {
    for (const n of [0, -1, ESCALA_MAX + 1, 2.5, NaN]) {
      expect(calificacionValida(n, ESCALA_MAX), String(n)).toBe(false)
    }
  })
})
