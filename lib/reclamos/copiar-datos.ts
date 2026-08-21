/**
 * Bloque de texto con los datos del reclamo, una línea `Campo: valor` por
 * dato, pensado para copiar y pegar en los portales de las aseguradoras.
 * Las líneas sin valor se omiten.
 */
export interface DatosReclamoCopia {
  caso?: string | null
  paciente?: string | null
  titular?: string | null
  identidad?: string | null
  poliza?: string | null
  aseguradora?: string | null
  diagnostico?: string | null
  monto?: number | null
  fecha_gasto?: string | null
}

export function armarDatosReclamo(d: DatosReclamoCopia): string {
  const lineas: string[] = []
  const poner = (etiqueta: string, valor: string | null | undefined) => {
    const v = (valor ?? '').trim()
    if (v) lineas.push(`${etiqueta}: ${v}`)
  }
  poner('Caso Salesforce', d.caso)
  poner('Paciente', d.paciente)
  poner('Titular', d.titular)
  poner('Identidad', d.identidad)
  poner('Póliza', d.poliza)
  poner('Aseguradora', d.aseguradora)
  poner('Diagnóstico', d.diagnostico)
  if (typeof d.monto === 'number' && Number.isFinite(d.monto)) {
    lineas.push(`Monto: L. ${d.monto.toLocaleString('es-HN', { minimumFractionDigits: 2 })}`)
  }
  poner('Fecha del gasto', d.fecha_gasto)
  return lineas.join('\n')
}

/**
 * Link directo al Case en Salesforce Lightning. Solo se arma con un Id de
 * registro real (15-18 alfanuméricos): el número de caso ("Reclamo 2026-...")
 * no sirve para el link.
 */
export function linkCaseSalesforce(caseId: string | null | undefined): string | null {
  const id = (caseId ?? '').trim()
  if (!/^[a-zA-Z0-9]{15,18}$/.test(id)) return null
  return `https://mpl.lightning.force.com/lightning/r/Case/${id}/view`
}
