"use client";

import { useState } from "react";
import { ClipboardCopy, Loader2, ShieldAlert, Sparkles } from "lucide-react";
import type { Analysis, ExecutiveReport } from "@/lib/dashboard-dev/types";
import { Card, CardHeader, Pill, SectionTitle, SeverityBadge } from "../ui";

function toMarkdown(a: Analysis, r: ExecutiveReport): string {
  return [
    `# Reporte ejecutivo — ${a.repo.fullName}`,
    "",
    r.diagnostico,
    "",
    "## Los 3 mayores riesgos",
    ...r.riesgos.map((x, i) => `${i + 1}. **${x.titulo}** (${x.severidad}) — ${x.detalle}`),
    "",
    "## 5 pasos recomendados",
    ...r.pasos.map((x, i) => `${i + 1}. **${x.titulo}** — ${x.detalle}`),
  ].join("\n");
}

export function Reporte({ a, aiConfigured }: { a: Analysis; aiConfigured: boolean }) {
  const [report, setReport] = useState<ExecutiveReport | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  async function generate() {
    setLoading(true);
    setError(null);
    setWarning(null);
    try {
      const res = await fetch("/api/admin/dashboard/report", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ analysis: a }) });
      const data = (await res.json()) as { report?: ExecutiveReport; warning?: string; error?: string };
      if (!res.ok || !data.report) throw new Error(data.error ?? "No se pudo generar el reporte.");
      setReport(data.report);
      setWarning(data.warning ?? null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <SectionTitle title="Reporte ejecutivo con IA" subtitle="Envía el resumen de métricas (no el código) a un modelo de lenguaje y devuelve un diagnóstico, los 3 mayores riesgos y 5 pasos recomendados." />

      <Card className="mb-6 flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="text-sm text-dash-muted">
          <p className="text-dash-fg">
            {aiConfigured ? "Modelo de IA configurado." : "Sin AI_API_KEY: se generará un reporte con reglas locales."}
          </p>
          <p className="mt-0.5 text-xs">Se enviará: semáforo, progreso, KPIs, proyección, alertas de deuda y conteos de la hoja de ruta.</p>
        </div>
        <button
          onClick={generate}
          disabled={loading}
          data-testid="generar-reporte"
          className="inline-flex items-center gap-2 rounded-[10px] bg-dash-accent px-4 py-2.5 text-sm font-medium text-dash-bg transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {loading ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
          {loading ? "Generando…" : "Generar Reporte Ejecutivo con IA"}
        </button>
      </Card>

      {error && <p className="mb-4 rounded-[10px] border border-dash-bad/40 bg-dash-bad/10 px-4 py-3 text-sm text-dash-bad">{error}</p>}
      {warning && <p className="mb-4 rounded-[10px] border border-dash-warn/40 bg-dash-warn/10 px-4 py-3 text-sm text-dash-warn">{warning}</p>}

      {report && (
        <div className="space-y-4" data-testid="reporte">
          <Card>
            <CardHeader
              title="Diagnóstico"
              right={
                <div className="flex items-center gap-2">
                  <Pill>{report.generatedBy === "llm" ? `IA · ${report.model}` : "reglas locales"}</Pill>
                  <button
                    onClick={async () => {
                      await navigator.clipboard.writeText(toMarkdown(a, report));
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-[6px] border border-dash-line px-2 py-1 text-xs text-dash-muted hover:text-dash-fg"
                  >
                    <ClipboardCopy size={12} /> {copied ? "Copiado" : "Copiar"}
                  </button>
                </div>
              }
            />
            <p className="px-5 py-4 text-[15px] leading-relaxed">{report.diagnostico}</p>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title="Los 3 mayores riesgos" right={<ShieldAlert size={15} className="text-dash-bad" />} />
              <ol className="divide-y divide-dash-line">
                {report.riesgos.map((r, i) => (
                  <li key={i} className="px-5 py-4">
                    <div className="flex items-center gap-2">
                      <span className="dash-tabular grid size-5 place-items-center rounded-full bg-dash-surface-2 text-[11px] text-dash-muted">{i + 1}</span>
                      <p className="text-sm font-medium">{r.titulo}</p>
                      <SeverityBadge severity={r.severidad} />
                    </div>
                    <p className="mt-1.5 pl-7 text-[13px] text-dash-muted">{r.detalle}</p>
                  </li>
                ))}
              </ol>
            </Card>
            <Card>
              <CardHeader title="5 pasos recomendados" right={<Sparkles size={15} className="text-dash-accent" />} />
              <ol className="divide-y divide-dash-line">
                {report.pasos.map((p, i) => (
                  <li key={i} className="px-5 py-4">
                    <div className="flex items-center gap-2">
                      <span className="dash-tabular grid size-5 place-items-center rounded-full bg-dash-accent/15 text-[11px] text-dash-accent">{i + 1}</span>
                      <p className="text-sm font-medium">{p.titulo}</p>
                    </div>
                    <p className="mt-1.5 pl-7 text-[13px] text-dash-muted">{p.detalle}</p>
                  </li>
                ))}
              </ol>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
