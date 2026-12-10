import 'server-only'
import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { CODIGOS_SISTEMA, esDeSistema } from './texto'

export const TABLA_PLANTILLAS = 'rrhh_plantillas_documento'

const TITULO_DE_SISTEMA: Record<string, string> = {
  hoja_responsabilidad_equipos: 'Hoja de responsabilidad de equipos',
  devolucion_equipos: 'Constancia de devolución de equipos',
}

export type VersionTexto = { version: number; activa: boolean; creada: string }
export type PlantillaTexto = {
  codigo: string
  titulo: string
  texto: string
  version: number
  deSistema: boolean
  versiones: VersionTexto[]
}

interface FilaPlantilla {
  codigo: string
  version: number
  titulo: string
  texto: string
  activa: boolean
  created_at: string
}

/**
 * Las plantillas de texto de las empresas del ámbito: por código, el texto de la versión ACTIVA y el
 * historial de versiones (la más nueva primero). Los códigos de sistema aparecen siempre, aunque la
 * empresa aún no tenga fila (`version: 0`, texto vacío).
 *
 * NO es una server action: recibe el ámbito como parámetro. Quien la llame (la página) tiene que
 * comprobar antes el permiso (`exigirGestorPlantillas` / `puedeGestionarPlantillas`); aquí no se
 * comprueba. Con varias empresas (consolidado) es solo de lectura y agrupa por código.
 */
export async function getPlantillasTexto(
  ambito: Ambito,
): Promise<{ ok: true; plantillas: PlantillaTexto[] } | { ok: false; error: string }> {
  try {
    const { data, error } = await clienteConAmbito(ambito)
      .tabla(TABLA_PLANTILLAS, 'codigo,version,titulo,texto,activa,created_at')
    if (error) return { ok: false, error: `No se pudo leer las plantillas: ${error.message}` }

    const porCodigo = new Map<string, FilaPlantilla[]>()
    for (const f of (data ?? []) as FilaPlantilla[]) {
      porCodigo.set(f.codigo, [...(porCodigo.get(f.codigo) ?? []), f])
    }
    const codigos = [
      ...CODIGOS_SISTEMA,
      ...[...porCodigo.keys()].filter(c => !esDeSistema(c)).sort(),
    ]
    const plantillas = codigos.map((codigo): PlantillaTexto => {
      const filas = (porCodigo.get(codigo) ?? []).slice().sort((a, b) => b.version - a.version)
      const activa = filas.find(f => f.activa)
      return {
        codigo,
        titulo: activa?.titulo ?? TITULO_DE_SISTEMA[codigo] ?? codigo,
        texto: activa?.texto ?? '',
        version: activa?.version ?? 0,
        deSistema: esDeSistema(codigo),
        versiones: filas.map(f => ({ version: f.version, activa: f.activa, creada: f.created_at })),
      }
    })
    return { ok: true, plantillas }
  } catch (e) {
    return { ok: false, error: `No se pudo leer las plantillas: ${e instanceof Error ? e.message : 'error desconocido'}` }
  }
}
