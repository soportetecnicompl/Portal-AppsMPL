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
 * Dominio Lightning del org de Salesforce, sin barra final. Lleva el prefijo
 * NEXT_PUBLIC_ porque el link se arma en el navegador (detalle del reclamo y
 * último paso del wizard), a diferencia de las URLs de webhook, que se quedan
 * en el servidor; ver lib/reclamos/webhook-auth.ts.
 */
function dominioLightning(): string | null {
  const url = process.env.NEXT_PUBLIC_SALESFORCE_LIGHTNING_URL?.trim().replace(/\/+$/, '')
  return url || null
}

/**
 * Link directo al Case en Salesforce Lightning. Devuelve null —y la interfaz
 * entonces no muestra el link— en dos casos:
 *
 * - el Id no es un Id de registro (15-18 alfanuméricos): el número de caso
 *   ("Reclamo 2026-...") no sirve para el link;
 * - falta NEXT_PUBLIC_SALESFORCE_LIGHTNING_URL. Ahí sí hay un Id bueno, así que
 *   es un despliegue mal configurado: se avisa por consola en vez de armar una
 *   URL rota en silencio.
 */
export function linkCaseSalesforce(caseId: string | null | undefined): string | null {
  const id = (caseId ?? '').trim()
  if (!/^[a-zA-Z0-9]{15,18}$/.test(id)) return null
  const dominio = dominioLightning()
  if (!dominio) {
    console.warn('Configuración faltante: NEXT_PUBLIC_SALESFORCE_LIGHTNING_URL; no se muestra el link al Case')
    return null
  }
  return `${dominio}/lightning/r/Case/${id}/view`
}
