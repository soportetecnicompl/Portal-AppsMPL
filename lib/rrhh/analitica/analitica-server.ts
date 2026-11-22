import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { esConsolidado, nombresDeEmpresa, type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import type { Empresa } from '@/lib/empresas/types'
import { aplicarAlcance, type Alcance } from '../alcance'
import type { ClienteRrhh, ConsultaRrhh } from '../cliente'
import { getPuestos } from '../catalogos'
import { getColaboradores } from '../queries'
import { proximoVencimiento } from '../saldo'
import { getSaldosDelPadron, type SaldoDeColaborador } from '../saldo-server'
import { getAusenciasDelRango, getFeriados } from '../solicitudes'
import { ausentesHoy } from '../tablero'
import { armarAnalitica, type DatosAnalitica, type FueraHoy } from './analitica'
import type { AusenciaAnalitica, IncapacidadAnalitica } from './ausentismo'
import {
  COLUMNAS_CONTRATO, COLUMNAS_EVALUACION, COLUMNAS_INCAPACIDAD, COLUMNAS_PROCESO,
} from './columnas'
import { idsDelConjunto, soloDelConjunto } from './conjunto'
import type { ContratoAnalitico, EvaluacionAnalitica, ProcesoAnalitico } from './contratos'
import { armarDetalle, type DetalleAnalitica, type FichaPersona } from './detalle'
import { periodoAnterior, ventanasMensuales } from './periodos'
import type { Rango } from './tipos'
import type { SaldoAnalitico } from './vacaciones'
import { velarSegunAlcance } from './velo'

export interface ContextoAnalitica {
  ambito: Ambito
  alcance: Alcance
  empresas: Empresa[]
  /** El id del colaborador de quien mira, para velar los tipos sensibles de las ausencias ajenas. */
  miEmployeeId: string | null
}

export interface ParametrosAnalitica {
  rango: Rango
  comparar: boolean
  hoy: string
}

/**
 * Las tres tablas que `leer()` sabe leer, como UNIÓN CERRADA y no como `string`.
 *
 * El guardián de `lib/empresas/tablas.ts` es textual, así que no ve un `cliente.from(tabla)` con el
 * nombre en una variable — por eso este archivo declara una exención. Este tipo no lo arregla, pero
 * cierra la otra mitad del problema: agregar una cuarta tabla al helper deja de ser un cambio
 * invisible y pasa a ser un error de compilación, con la revisión que eso obliga. Es la misma idea
 * que `TablaConEmpresa`.
 *
 * Las tres siguen sin `empresa_id` hasta el PR 2. El día que lo tengan, este helper desaparece y
 * las tres lecturas pasan a `clienteConAmbito`.
 */
type TablaDeLaFoto = 'rrhh_contratos' | 'rrhh_evaluaciones' | 'rrhh_procesos'

/**
 * Cuántos ids entran en el `in` de una consulta.
 *
 * El `in` de PostgREST viaja en la URL, y una lista larga la desborda. El repositorio ya tiene el
 * precedente probado en `lib/rrhh/guard.ts` (`getEmployeeIdsPorEmails`, trozos de 80); acá los ids
 * son uuids sin comillas ni escapes, así que 200 entran de sobra. Con el tope del padrón en 2000
 * son 10 consultas en el peor caso y UNA en el real, de unas 60 personas.
 */
const IDS_POR_CONSULTA = 200

export type ResultadoAnalitica = DatosAnalitica & {
  detalle: DetalleAnalitica
  /**
   * `true` si no se pudieron calcular los saldos de vacaciones: las listas de saldos vienen vacías y
   * la pestaña de Vacaciones NO debe pintar sus cifras como si fueran ceros. La pantalla lo avisa y
   * la descarga se niega.
   */
  saldosEnError?: boolean
}

/**
 * Los saldos de hoy, o un mapa vacío con la marca de que fallaron.
 *
 * `getSaldosDelPadron` LANZA si falla una de sus lecturas (un saldo sin las ausencias sale inflado).
 * Acá el error se acota a la pestaña de Vacaciones, como `getSaldoParaPantalla` hace en las páginas de
 * vacaciones: el resto del tablero (plantilla, ausentismo, contratos) no se cae por eso. Y no se
 * convierte en «nadie tiene saldo»: la marca viaja hasta la pantalla.
 */
async function saldosDeHoy(
  hoy: string, ambito: Ambito,
): Promise<{ saldos: Map<string, SaldoDeColaborador>; enError: boolean }> {
  try {
    return { saldos: await getSaldosDelPadron(hoy, ambito), enError: false }
  } catch (e) {
    console.error('[analitica] no se pudieron calcular los saldos de vacaciones:', e instanceof Error ? e.message : 'error desconocido')
    return { saldos: new Map(), enError: true }
  }
}

/**
 * Lee con ámbito y alcance y entrega el resultado ya armado.
 *
 * Dos cerrojos, a propósito:
 *  1. Cada consulta aplica el ALCANCE (`aplicarAlcance`).
 *  2. Lo leído se filtra en memoria por el conjunto de ids de `getColaboradores(ámbito, alcance)`.
 *     `getAusenciasDelRango` y las incapacidades YA aplican el ámbito de empresa en la consulta
 *     (este filtro es su segundo cerrojo); las que pasan por `leer()` —contratos, evaluaciones y
 *     procesos— todavía NO: con alcance `todos` en una sola empresa traerían filas de las demás, y
 *     lo único que las frena es este filtro. La de contratos la migra C-A6 (la columna ya está
 *     desde C-A1); las otras dos, C-B4, cuando el PR 2B les ponga `empresa_id`.
 * Una lectura que falla lanza: nunca se convierte en lista vacía, porque "no hay datos" y "la
 * consulta falló" no pueden verse igual en un tablero.
 */
export async function getAnalitica(
  ctx: ContextoAnalitica, params: ParametrosAnalitica,
): Promise<ResultadoAnalitica> {
  const { ambito, alcance } = ctx
  const { rango, comparar, hoy } = params
  const anterior = comparar ? periodoAnterior(rango) : null
  const desdeConsulta = anterior ? anterior.desde : rango.desde

  const personas = await getColaboradores(ambito, alcance, { incluirInactivos: true })
  const ids = idsDelConjunto(personas)

  const cliente = getSupabase() as unknown as ClienteRrhh
  // Las incapacidades van por el cliente con ámbito, no por `leer()`: ahí el nombre de la tabla
  // viaja en una variable y el guardián de `lib/empresas/tablas.test.ts`, que es textual, no la ve.
  // Mismos filtros, mismo alcance y mismo filtro en memoria que las demás.
  const leerIncapacidades = async (): Promise<(IncapacidadAnalitica & { employee_id: string })[]> => {
    const q = aplicarAlcance(
      clienteConAmbito(ambito).tabla('rrhh_incapacidades', COLUMNAS_INCAPACIDAD)
        .eq('estado', 'registrada').not('hasta', 'lt', desdeConsulta).not('desde', 'gt', rango.hasta),
      alcance, 'employee_id',
    )
    const { data, error } = await q
    if (error) throw new Error(`No se pudo leer rrhh_incapacidades para la analítica: ${error.message}`)
    return soloDelConjunto((data ?? []) as unknown as (IncapacidadAnalitica & { employee_id: string })[], ids)
  }
  const leer = async <T extends { employee_id: string }>(
    tabla: TablaDeLaFoto, columnas: string, filtrar: (q: ConsultaRrhh) => ConsultaRrhh = q => q,
  ): Promise<T[]> => {
    // Un conjunto vacío deja pasar NADA, nunca «sin filtro» (lib/rrhh/analitica/conjunto.ts). Sin
    // trozos que recorrer no se hace ninguna consulta, que es la misma respuesta —cero filas— sin
    // pagar un viaje. Lo que NO se puede hacer es saltarse el `in` porque la lista esté vacía: eso
    // convertiría «no ve a nadie» en «ve a todos».
    if (ids.size === 0) return []

    const lista = [...ids]
    const trozos: string[][] = []
    for (let i = 0; i < lista.length; i += IDS_POR_CONSULTA) {
      trozos.push(lista.slice(i, i + IDS_POR_CONSULTA))
    }

    const paginas = await Promise.all(trozos.map(async trozo => {
      let q = cliente.from(tabla).select(columnas)
      q = filtrar(q)
      // EL CERROJO, EN LA CONSULTA. `rrhh_evaluaciones` y `rrhh_procesos` todavía no llevan
      // `empresa_id` —lo pone el PR 2B—, y `rrhh_contratos` ya lo lleva desde C-A1 pero sigue
      // leyéndose por acá hasta que C-A6 la saque del helper; mientras tanto, el ámbito no se
      // aplica en esta consulta. Lo que sí se puede es acotar por los ids
      // del conjunto, que YA están calculados (`getColaboradores(ámbito, alcance)` arriba): la
      // diferencia es entre «la fila se descartó en memoria» y «la fila nunca salió de la base».
      q = q.in('employee_id', trozo)
      q = aplicarAlcance(q, alcance, 'employee_id')
      const { data, error } = await q
      if (error) throw new Error(`No se pudo leer ${tabla} para la analítica: ${error.message}`)
      return (data ?? []) as unknown as T[]
    }))

    // El cerrojo en memoria SE QUEDA, como segundo. No es redundancia por gusto: es la red por si
    // el `in` se pierde en una edición, y es lo único que protege si alguien agrega una lectura
    // nueva sin acordarse del primero.
    return soloDelConjunto(paginas.flat(), ids)
  }

  const ventanas = ventanasMensuales({ desde: desdeConsulta, hasta: rango.hasta })
  const [
    ausenciasPorVentana, ausenciasHoy, incapacidades, contratos, evaluaciones, procesos, feriados,
    saldosDeLaFoto,
  ] = await Promise.all([
    Promise.all(ventanas.map(v => getAusenciasDelRango(ambito, alcance, v.desde, v.hasta))),
    getAusenciasDelRango(ambito, alcance, hoy, hoy),
    leerIncapacidades(),
    leer<ContratoAnalitico>('rrhh_contratos', COLUMNAS_CONTRATO, q => q.eq('vigente', true)),
    leer<EvaluacionAnalitica>('rrhh_evaluaciones', COLUMNAS_EVALUACION),
    leer<ProcesoAnalitico>('rrhh_procesos', COLUMNAS_PROCESO, q => q.in('estado', ['abierto', 'bloqueado'])),
    getFeriados(),
    saldosDeHoy(hoy, ambito), // vacaciones: siempre la foto de hoy, no depende del periodo
  ])
  const saldosMapa = saldosDeLaFoto.saldos

  const ausencias: AusenciaAnalitica[] = soloDelConjunto(ausenciasPorVentana.flat(), ids).map(a => ({
    employee_id: a.employee_id, fecha: a.fecha, tipo: a.tipo, departamentoId: a.departamentoId,
  }))

  // Quién está fuera hoy. Con alcance de equipo los tipos sensibles ajenos se velan en el
  // SERVIDOR (velarAjenas): velar en el componente dejaría el tipo real viajando en el HTML.
  const deHoy = soloDelConjunto(ausenciasHoy, ids)
  const visibles = velarSegunAlcance(deHoy, alcance.tipo, ctx.miEmployeeId)
  const ausentesDeHoy = ausentesHoy(visibles, hoy, ctx.miEmployeeId)
  const fueraHoy: FueraHoy[] = ausentesDeHoy.map(x => ({ colaborador: x.colaborador, tipos: x.tipos }))

  const departamentoDe = new Map(personas.map(p => [p.id, p.departamento_id]))
  const saldos: SaldoAnalitico[] = []
  for (const id of ids) {
    const s = saldosMapa.get(id)
    if (!s) continue
    saldos.push({
      employee_id: id,
      departamentoId: departamentoDe.get(id) ?? null,
      disponible: s.saldo.disponible,
      vencimiento: proximoVencimiento(s.saldo),
    })
  }

  // Los nombres de departamento salen del padrón ya leído: un departamento sin nadie no aparece.
  const nombresDepartamento = await nombresDeDepartamentos(ambito, personas.map(p => p.departamento_id))

  const datos = armarAnalitica({
    hoy, rango, comparar,
    personas, ausencias,
    incapacidades,
    saldos, contratos, evaluaciones, procesos,
    feriados: feriados.fechas,
    fueraHoy,
    nombresDepartamento,
    nombresEmpresa: nombresDeEmpresa(ctx.empresas),
    consolidado: esConsolidado(ambito),
  })

  // Puestos SIN banda salarial: el `false` es lo que impide que viaje la compensación.
  const puestos = await getPuestos(ambito, false, { incluirInactivos: true })
  const nombrePuesto = new Map(puestos.map(p => [p.id, p.nombre]))
  const nombresEmpresa = nombresDeEmpresa(ctx.empresas)
  // Las fichas salen SOLO de `personas` (el conjunto ya acotado): quien no está ahí no tiene ficha.
  const fichas = new Map<string, FichaPersona>(personas.map(p => [p.id, {
    id: p.id,
    nombre: `${p.first_name} ${p.last_name}`,
    departamento: p.departamento_id ? (nombresDepartamento.get(p.departamento_id) ?? '') : '',
    sede: p.sede,
    puesto: p.puesto_id ? (nombrePuesto.get(p.puesto_id) ?? '') : '',
    empresa: p.empresa_id ? (nombresEmpresa.get(p.empresa_id) ?? '') : '',
    tipoContrato: p.tipo_contrato,
    estadoLaboral: p.estado_laboral,
    inicio: p.start_date,
    fin: p.end_date,
  }]))

  const detalle = armarDetalle({
    hoy, rango,
    alcanceTipo: alcance.tipo,
    miEmployeeId: ctx.miEmployeeId,
    personas, fichas,
    ausencias, incapacidades, saldos, contratos, evaluaciones, procesos,
    fueraHoy: ausentesDeHoy.map(x => ({ employeeId: x.employeeId, tipos: x.tipos })),
  })

  return { ...datos, detalle, saldosEnError: saldosDeLaFoto.enError }
}

/**
 * Los nombres de los departamentos que aparecen en la foto.
 *
 * Va por el cliente con ámbito desde el Incremento 3: `rrhh_departamentos` entró a
 * `TABLAS_CON_EMPRESA`. Los ids ya vienen de personas leídas con ámbito, así que el filtro no
 * cambia lo que sale — lo que cambia es que ahora el guardián lo ve, y este archivo puede seguir
 * declarando CERO apariciones en `ARCHIVOS_EXENTOS`.
 */
async function nombresDeDepartamentos(
  ambito: Ambito, ids: readonly (string | null)[],
): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter((i): i is string => !!i))]
  if (unicos.length === 0) return new Map()
  const { data, error } = await clienteConAmbito(ambito).tabla('rrhh_departamentos', 'id,nombre').in('id', unicos)
  if (error) throw new Error(`No se pudieron leer los departamentos para la analítica: ${error.message}`)
  return new Map(((data ?? []) as unknown as { id: string; nombre: string }[]).map(d => [d.id, d.nombre]))
}
