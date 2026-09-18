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
  const porId = new Map(conceptos.map(c => [c.id, c]))

  // Una base que apunta afuera de la corrida se ignora: el concepto puede no aplicar a esta
  // empresa o estar fuera de vigencia, y eso no es un error del catálogo.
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
