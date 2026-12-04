import { analyze } from './analysis'
import { parseRepoUrl } from './github/client'
import { extractSnapshot } from './github/extract'
import type { Analysis } from './types'

const REPO_POR_DEFECTO = 'soportetecnicompl/Portal-AppsMPL'
const TTL_MS = 5 * 60_000

// Caché por instancia: sirve para no repetir el análisis al cambiar de pestaña o recargar. En
// Vercel cada instancia tiene la suya, y está bien: lo peor que pasa es repetir un análisis.
const cache = new Map<string, { at: number; data: Analysis }>()
const enCurso = new Map<string, Promise<Analysis>>()

/** El repositorio que se analiza si el formulario viene vacío. */
export function repoPorDefecto(): string {
  const owner = process.env.REPO_OWNER?.trim()
  const name = process.env.REPO_NAME?.trim()
  return owner && name ? `${owner}/${name}` : REPO_POR_DEFECTO
}

export function hayToken(): boolean {
  return Boolean(process.env.GITHUB_TOKEN?.trim())
}

/** Extrae y analiza un repositorio. El token sale SIEMPRE del entorno del servidor. */
export async function analizarRepo(repoUrl: string, forzar = false): Promise<{ analysis: Analysis; cached: boolean }> {
  const { owner, name } = parseRepoUrl(repoUrl)
  const clave = `${owner}/${name}`.toLowerCase()

  const guardado = cache.get(clave)
  if (guardado && !forzar && Date.now() - guardado.at < TTL_MS) return { analysis: guardado.data, cached: true }

  let trabajo = enCurso.get(clave)
  if (!trabajo) {
    trabajo = extractSnapshot({ repoUrl: `${owner}/${name}`, token: process.env.GITHUB_TOKEN?.trim() || undefined })
      .then((snap) => analyze(snap))
      .finally(() => enCurso.delete(clave))
    enCurso.set(clave, trabajo)
  }
  const data = await trabajo
  cache.set(clave, { at: Date.now(), data })
  return { analysis: data, cached: false }
}
