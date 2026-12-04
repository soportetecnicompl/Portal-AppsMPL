import { NextResponse } from 'next/server'
import { exigirSuperAdmin } from '@/lib/dashboard-dev/acceso'
import { generateWithLlm, llmConfigFromEnv } from '@/lib/dashboard-dev/report/llm'
import { buildSummary, heuristicReport } from '@/lib/dashboard-dev/report/report'
import type { Analysis } from '@/lib/dashboard-dev/types'

export const runtime = 'nodejs'
export const maxDuration = 90

/**
 * Reporte ejecutivo. Al LLM solo viaja el resumen de métricas de `buildSummary` (conteos, fechas y
 * nombres de módulos), nunca código fuente ni valores de variables. Solo super admin.
 */
export async function POST(req: Request) {
  const acceso = await exigirSuperAdmin()
  if (!acceso.ok) return NextResponse.json({ error: acceso.error }, { status: acceso.status })

  const body = (await req.json().catch(() => null)) as { analysis?: Analysis } | null
  const analysis = body?.analysis
  if (!analysis?.repo?.fullName || !analysis.kpis || !analysis.health) {
    return NextResponse.json({ error: 'Falta el análisis del repositorio.' }, { status: 400 })
  }

  const cfg = llmConfigFromEnv()
  if (!cfg) {
    return NextResponse.json({
      report: heuristicReport(analysis),
      warning: 'AI_API_KEY no está configurada: este reporte se generó con reglas locales, no con un modelo de IA.',
    })
  }
  try {
    return NextResponse.json({ report: await generateWithLlm(cfg, buildSummary(analysis)) })
  } catch (e) {
    return NextResponse.json({
      report: heuristicReport(analysis),
      warning: `El modelo de IA no respondió (${(e as Error).message.slice(0, 120)}). Se muestra un reporte generado con reglas locales.`,
    })
  }
}
