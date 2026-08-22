import { PERIODOS_ACUMULABLES, periodosDe } from './saldo'

/**
 * Conciliación de la carga inicial de saldos de vacaciones.
 *
 * ── Por qué conciliar y no importar ──
 * Este es el hueco que reveló el demo de Legadmi: su ejecutiva describió su propia implementación
 * como "carga de históricos, de saldos… los saldos de vacaciones, la antigüedad de los
 * trabajadores". El motor de devengo estaba diseñado; el saldo con el que arranca, no.
 *
 * Y la respuesta no es importar el Excel. Un motor de cálculo correcto sobre un saldo inicial
 * importado a ciegas da resultados incorrectos que NADIE puede detectar después: un error de
 * importación queda indistinguible de un cálculo correcto, y nadie vuelve a revisarlo.
 *
 * Así que la pantalla muestra las tres cosas —lo que el sistema calcula, lo que dice el Excel, y
 * la diferencia— y RRHH confirma o corrige fila por fila. Es más trabajo una vez y es la única
 * forma de que el número quede defendible.
 *
 * Módulo PURO: sin Supabase y sin `new Date()`.
 */

export interface EntradaConciliacion {
  id: string
  nombre: string
  start_date: string | null
  /** Lo que RRHH dice que tiene en el Excel. `null` mientras no lo haya declarado. */
  declarado: number | null
}

export type EstadoConciliacion = 'coincide' | 'difiere' | 'sin_declarar' | 'sin_ingreso'

export interface FilaConciliacion {
  id: string
  nombre: string
  start_date: string | null
  /** Lo que otorga el artículo 346 según la antigüedad, sumando los períodos vivos. `null` si no hay fecha de ingreso. */
  calculado: number | null
  declarado: number | null
  /** `declarado - calculado`. Es el ajuste que hay que registrar como `dias_iniciales`. */
  diferencia: number
  estado: EstadoConciliacion
}

/**
 * Compara, por colaborador, lo que el sistema calcula contra lo que RRHH declara.
 *
 * Alguien sin fecha de ingreso se marca `sin_ingreso` y su `calculado` es `null`, no `0`. Es una
 * distinción que importa: un cero se leería como "no le corresponde nada", y lo que pasa en
 * realidad es que falta un dato sin el cual no se puede saber. Cargar sobre eso dejaría la base
 * apoyada en una suposición.
 */
export function conciliar(
  entradas: readonly EntradaConciliacion[],
  hoy: string,
): FilaConciliacion[] {
  return entradas.map(e => {
    if (!e.start_date) {
      return {
        id: e.id, nombre: e.nombre, start_date: null,
        calculado: null, declarado: e.declarado, diferencia: 0, estado: 'sin_ingreso' as const,
      }
    }

    // Solo los períodos vivos: los que ya vencieron por acumulación no son saldo.
    const periodos = periodosDe(e.start_date, hoy)
    const vivos = periodos.slice(-PERIODOS_ACUMULABLES)
    const calculado = vivos.reduce((n, p) => n + p.dias_derecho, 0)

    if (e.declarado === null || e.declarado === undefined) {
      return {
        id: e.id, nombre: e.nombre, start_date: e.start_date,
        calculado, declarado: null, diferencia: 0, estado: 'sin_declarar' as const,
      }
    }

    const diferencia = e.declarado - calculado
    return {
      id: e.id, nombre: e.nombre, start_date: e.start_date,
      calculado, declarado: e.declarado, diferencia,
      estado: diferencia === 0 ? ('coincide' as const) : ('difiere' as const),
    }
  })
}

export interface ResumenConciliacion {
  total: number
  coinciden: number
  difieren: number
  sinDeclarar: number
  sinIngreso: number
  /**
   * Si TODAS las diferencias son el mismo número, este es ese número. Es la señal de que no hay
   * 44 errores individuales sino un desajuste de criterio —el caso clásico es llevar el Excel en
   * días corridos cuando el artículo 346 habla de hábiles— y eso se resuelve una vez, antes de
   * cargar, no fila por fila.
   */
  desajusteSistematico: number | null
  /** Solo se puede cargar cuando no queda nada sin declarar ni sin fecha de ingreso. */
  listoParaCargar: boolean
}

export function resumirConciliacion(filas: readonly FilaConciliacion[]): ResumenConciliacion {
  const cuenta = (e: EstadoConciliacion) => filas.filter(f => f.estado === e).length

  const diferencias = filas.filter(f => f.estado === 'difiere').map(f => f.diferencia)
  // Hace falta más de una para hablar de patrón: una sola diferencia es una diferencia.
  const desajusteSistematico =
    diferencias.length > 1 && new Set(diferencias).size === 1 ? diferencias[0] : null

  const sinDeclarar = cuenta('sin_declarar')
  const sinIngreso = cuenta('sin_ingreso')

  return {
    total: filas.length,
    coinciden: cuenta('coincide'),
    difieren: cuenta('difiere'),
    sinDeclarar,
    sinIngreso,
    desajusteSistematico,
    listoParaCargar: filas.length > 0 && sinDeclarar === 0 && sinIngreso === 0,
  }
}
