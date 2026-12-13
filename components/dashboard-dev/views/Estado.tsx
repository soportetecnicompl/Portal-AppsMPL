"use client";

import { Activity, GitPullRequest } from "lucide-react";
import type { Analysis, Light } from "@/lib/dashboard-dev/types";
import { Card, CardHeader, MATURITY, ProgressBar, SectionTitle, Stat } from "../ui";

const LIGHTS: Record<Light, { label: string; color: string; desc: string }> = {
  healthy: { label: "Saludable", color: "rgb(var(--dash-ok))", desc: "Actividad constante y sin bugs acumulados." },
  at_risk: { label: "En riesgo", color: "rgb(var(--dash-warn))", desc: "Hay señales que conviene atender pronto." },
  critical: { label: "Crítico", color: "rgb(var(--dash-bad))", desc: "El proyecto está detenido o con demasiados bugs abiertos." },
};

export function Estado({ a }: { a: Analysis }) {
  const l = LIGHTS[a.health.light];
  const p = a.progress;
  const unit = p.mode === "issues" ? "issues cerrados" : "PRs cerrados";

  return (
    <div>
      <SectionTitle title="Estado y semáforo" subtitle="Avance global del proyecto y salud del desarrollo según la actividad reciente y los bugs abiertos." />

      <div className="mb-6 grid gap-4 lg:grid-cols-5">
        <Card className="p-6 lg:col-span-2">
          <div className="flex items-center gap-5">
            <div className="flex flex-col gap-2 rounded-full border border-dash-line bg-dash-bg p-2.5" aria-hidden>
              {(["critical", "at_risk", "healthy"] as Light[]).map((k) => {
                const on = a.health.light === k;
                return (
                  <span
                    key={k}
                    className={`size-7 rounded-full ${on ? "dash-light-on" : ""}`}
                    style={{ background: on ? LIGHTS[k].color : "rgb(var(--dash-surface-2))", color: LIGHTS[k].color, opacity: on ? 1 : 0.5 }}
                  />
                );
              })}
            </div>
            <div>
              <p className="text-xs text-dash-muted">Estado de salud</p>
              <p className="text-3xl font-semibold tracking-tight" style={{ color: l.color }} data-testid="semaforo">
                {l.label}
              </p>
              <p className="mt-1 text-sm text-dash-muted">{l.desc}</p>
            </div>
          </div>
          <ul className="mt-5 space-y-1.5 border-t border-dash-line pt-4 text-[13px]">
            {a.health.reasons.map((r) => (
              <li key={r} className="flex gap-2">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full" style={{ background: l.color }} />
                {r}
              </li>
            ))}
          </ul>
        </Card>

        <Card className="p-6 lg:col-span-3">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-xs text-dash-muted">Progreso global</p>
              <p className="dash-tabular text-4xl font-semibold tracking-tight" data-testid="progreso-global">
                {p.globalPct}%
              </p>
            </div>
            <p className="max-w-[17rem] text-right text-xs text-dash-muted">
              {p.issuesPct === null ? "Calculado solo con módulos implementados." : `Promedio de ${unit} y módulos implementados.`}
            </p>
          </div>
          <div className="mt-3">
            <ProgressBar value={p.globalPct} height={12} />
          </div>
          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 flex justify-between text-[13px]">
                <span>{p.mode === "issues" ? "Issues" : "Pull requests"} cerrados</span>
                <span className="dash-tabular text-dash-muted">{p.issuesPct === null ? "sin datos" : `${p.issuesClosed}/${p.issuesTotal}`}</span>
              </div>
              <ProgressBar value={p.issuesPct ?? 0} color="rgb(var(--dash-ok))" />
              {p.mode === "prs" && <p className="mt-1.5 text-[11px] text-dash-muted">El repositorio casi no usa issues: el trabajo se mide con PRs.</p>}
            </div>
            <div>
              <div className="mb-1.5 flex justify-between text-[13px]">
                <span>Módulos implementados</span>
                <span className="dash-tabular text-dash-muted">{p.modulesPct}%</span>
              </div>
              <ProgressBar value={p.modulesPct} color="rgb(var(--dash-accent))" />
              <p className="mt-1.5 text-[11px] text-dash-muted">Completado cuenta 1, en progreso 0,5 y esqueleto 0.</p>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-2 border-t border-dash-line pt-4 text-xs">
            {(["completed", "in_progress", "skeleton"] as const).map((k) => (
              <span key={k} className={`rounded-[6px] border px-2 py-1 ${MATURITY[k].cls}`}>
                {MATURITY[k].label}: {k === "completed" ? p.modulesCompleted : k === "in_progress" ? p.modulesInProgress : p.modulesSkeleton}
              </span>
            ))}
          </div>
        </Card>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
        <Stat
          label="Último commit"
          value={a.health.lastCommitDaysAgo === null ? "—" : a.health.lastCommitDaysAgo === 0 ? "hoy" : `hace ${a.health.lastCommitDaysAgo} d`}
          sub={`${a.health.commitsLast28d} commits en 28 días`}
          tone={a.health.lastCommitDaysAgo !== null && a.health.lastCommitDaysAgo > 10 ? "warn" : "ok"}
        />
        <Stat label="Commits en 14 días" value={a.health.commitsLast14d} sub="sin contar merges" />
        <Stat label="Bugs abiertos" value={a.health.openBugs} tone={a.health.openBugs >= 4 ? "bad" : a.health.openBugs > 0 ? "warn" : "ok"} sub="issues con etiqueta bug/error/crítico" />
        <Stat label="PRs estancados" value={a.health.stalePRs} tone={a.health.stalePRs >= 3 ? "warn" : "ok"} sub="abiertos hace más de 14 días" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Cómo se calcula el semáforo" right={<Activity size={15} className="text-dash-accent" />} />
          <ul className="space-y-2 px-5 py-4 text-[13px] text-dash-muted">
            <li>
              <b className="text-dash-ok">Saludable</b>: último commit de hace ≤ 10 días, ≥ 3 commits en 2 semanas, menos de 4 bugs y menos de 3 PRs estancados.
            </li>
            <li>
              <b className="text-dash-warn">En riesgo</b>: último commit entre 10 y 30 días, poca actividad, 4–9 bugs abiertos, 3+ PRs estancados o ≥ 70% de commits recientes son correcciones.
            </li>
            <li>
              <b className="text-dash-bad">Crítico</b>: más de 30 días sin commits, ninguno en 4 semanas o 10+ bugs abiertos.
            </li>
          </ul>
        </Card>
        <Card>
          <CardHeader title="Hitos (milestones)" right={<GitPullRequest size={15} className="text-dash-accent" />} />
          {a.milestones.length === 0 ? (
            <p className="px-5 py-6 text-sm text-dash-muted">El repositorio no tiene hitos definidos. Crear un hito por entrega permite medir el avance por fecha.</p>
          ) : (
            <ul className="divide-y divide-dash-line">
              {a.milestones.map((m) => {
                const total = m.openIssues + m.closedIssues;
                return (
                  <li key={m.title} className="px-5 py-3">
                    <div className="mb-1.5 flex justify-between text-[13px]">
                      <a href={m.url} target="_blank" rel="noreferrer" className="hover:underline">
                        {m.title}
                      </a>
                      <span className="dash-tabular text-dash-muted">
                        {m.closedIssues}/{total}
                        {m.dueOn ? ` · vence ${m.dueOn.slice(0, 10)}` : ""}
                      </span>
                    </div>
                    <ProgressBar value={total ? (m.closedIssues / total) * 100 : 0} color="rgb(var(--dash-ok))" height={6} />
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
