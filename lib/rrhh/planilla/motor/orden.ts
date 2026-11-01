import { ErrorDeCatalogo, type Concepto, type BaseDeclarada } from '../tipos'

/**
 * El orden en que se evalúan los conceptos.
 *
 * La columna `orden` del catálogo es la intención de quien lo configuró, pero no alcanza: si el ISR
 * declara al IHSS como parte de su base, el IHSS tiene que calcularse antes aunque su `orden` diga
 * lo contrario. Esto es un orden topológico que respeta `orden` como desempate.
 *
 * Un ciclo LANZA en vez de colgarse o de calcular con un cero de más: 'a' sobre la base de 'b' y
 * 'b' sobre la de 'a' es un catálogo mal configurado, y el momento de enterarse es antes de correr
 * la planilla, no cuando alguien nota que le pagaron mal.
 */
export function ordenarConceptos(
  conceptos: Concepto[],
  bases: BaseDeclarada[],
): Concepto[] {
  // Dos filas con la misma clave y vigencias solapadas son LEGALES en la base: el índice único es
  // parcial (`where vigente_hasta is null`), así que solo impide dos vigentes-sin-fin-de-vigencia a
  // la vez. Si las dos llegan a la misma corrida, el motor calcula las dos: doble descuento, sin
  // aviso. Acá se rechaza porque es el único punto por el que pasan todos los conceptos juntos.
  const vistasPorClave = new Set<string>()
  const vistosPorId = new Set<string>()
  for (const c of conceptos) {
    if (vistasPorClave.has(c.clave)) {
      throw new ErrorDeCatalogo(
        `El concepto '${c.clave}' viene dos veces en la corrida. Dos filas con la misma clave y vigencias solapadas se descontarían dos veces.`,
      )
    }
    if (vistosPorId.has(c.id)) {
      throw new ErrorDeCatalogo(
        `El concepto '${c.clave}' viene dos veces en la corrida con el mismo id (${c.id}).`,
      )
    }
    vistasPorClave.add(c.clave)
    vistosPorId.add(c.id)
  }

  const porId = new Map(conceptos.map(c => [c.id, c]))

  // Una base que apunta afuera de la corrida se ignora PARA ARMAR EL GRAFO: el concepto puede no
  // aplicar a esta empresa o estar fuera de vigencia, y el trabajo de esta función es ordenar lo
  // que hay — no hay nada que ordenar contra algo que no vino.
  //
  // OJO, y por esto el comentario gemelo en index.ts: ignorarla acá NO significa que se pueda
  // valuar en cero después. `baseDe` LANZA sobre la misma base que acá se saltea, y las dos cosas
  // son correctas: ordenar sin ella se puede, calcular sin ella no. No unificar.
  const dependencias = new Map<string, string[]>()
  for (const c of conceptos) dependencias.set(c.id, [])
  for (const b of bases) {
    if (porId.has(b.conceptoId) && porId.has(b.integraId)) {
      dependencias.get(b.conceptoId)!.push(b.integraId)
    }
  }

  const pendientes = [...conceptos].sort((a, b) => a.orden - b.orden || a.clave.localeCompare(b.clave))
  const resueltos: Concepto[] = []
  const yaResuelto = new Set<string>()

  while (pendientes.length > 0) {
    const listo = pendientes.findIndex(c =>
      dependencias.get(c.id)!.every(dep => yaResuelto.has(dep)),
    )

    if (listo === -1) {
      const trabados = pendientes.map(c => c.clave).join(', ')
      throw new ErrorDeCatalogo(
        `Hay un ciclo en las bases del catálogo: ${trabados}. Un concepto no puede calcularse sobre sí mismo, ni directa ni indirectamente.`,
      )
    }

    const [c] = pendientes.splice(listo, 1)
    resueltos.push(c)
    yaResuelto.add(c.id)
  }

  return resueltos
}
