import { NextResponse } from 'next/server'
import { exigirSuperAdmin } from '@/lib/dashboard-dev/acceso'
import { GitHubError } from '@/lib/dashboard-dev/github/client'
import { analizarRepo, repoPorDefecto } from '@/lib/dashboard-dev/servicio'

export const runtime = 'nodejs'
export const maxDuration = 120

/** Extrae el repositorio de GitHub y devuelve todas las métricas del dashboard. Solo super admin. */
export async function POST(req: Request) {
  const acceso = await exigirSuperAdmin()
  if (!acceso.ok) return NextResponse.json({ error: acceso.error }, { status: acceso.status })

  const body = (await req.json().catch(() => ({}))) as { repoUrl?: string; force?: boolean }
  const repoUrl = body.repoUrl?.trim() || repoPorDefecto()

  try {
    return NextResponse.json(await analizarRepo(repoUrl, Boolean(body.force)))
  } catch (e) {
    if (e instanceof GitHubError) return NextResponse.json({ error: e.message }, { status: e.status })
    return NextResponse.json({ error: 'No se pudo analizar el repositorio.' }, { status: 500 })
  }
}
