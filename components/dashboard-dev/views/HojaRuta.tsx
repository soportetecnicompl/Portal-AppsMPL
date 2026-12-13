"use client";

import { CircleDot, FileText, GitBranch, GitPullRequest, MessageSquareWarning } from "lucide-react";
import type { Analysis, RoadmapItem, RoadmapLane } from "@/lib/dashboard-dev/types";
import { Card, Empty, Pill, SectionTitle } from "../ui";

const LANES: { key: RoadmapLane; title: string; desc: string; color: string }[] = [
  { key: "now", title: "En curso ahora", desc: "PRs abiertos, issues asignados y ramas con actividad en los últimos 14 días", color: "rgb(var(--dash-accent))" },
  { key: "next", title: "Próximo sprint", desc: "Issues del hito más cercano o priorizados, y ramas detenidas de 15 a 45 días", color: "rgb(var(--dash-warn))" },
  { key: "backlog", title: "Backlog", desc: "Issues sin priorizar, TODO/FIXME críticos, pendientes de documentos y ramas viejas", color: "rgb(var(--dash-muted))" },
];

const ICON = { pr: GitPullRequest, issue: CircleDot, branch: GitBranch, todo: MessageSquareWarning } as const;

function ItemCard({ it }: { it: RoadmapItem }) {
  const Icon = it.id.startsWith("doc:") ? FileText : ICON[it.type];
  const body = (
    <div className="rounded-[10px] border border-dash-line bg-dash-surface-2 p-3 transition-colors hover:border-dash-accent/50">
      <div className="flex gap-2">
        <Icon size={14} className="mt-0.5 shrink-0 text-dash-muted" />
        <p className="min-w-0 break-words text-[13px] leading-snug">{it.title}</p>
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {it.meta.map((m, i) => (
          <Pill key={i}>{m}</Pill>
        ))}
      </div>
    </div>
  );
  return it.url ? (
    <a href={it.url} target="_blank" rel="noreferrer" className="block">
      {body}
    </a>
  ) : (
    body
  );
}

export function HojaRuta({ a }: { a: Analysis }) {
  const r = a.roadmap;
  return (
    <div>
      <SectionTitle title="Hoja de ruta" subtitle="Tablero armado automáticamente con issues abiertos, ramas sin integrar, PRs, comentarios TODO/FIXME y casillas de PENDIENTES.md." />
      <div className="grid gap-4 lg:grid-cols-3">
        {LANES.map((lane) => {
          const items = r.lanes[lane.key];
          const hidden = r.totals[lane.key] - items.length;
          return (
            <Card key={lane.key} className="flex min-h-[18rem] flex-col">
              <div className="border-b border-dash-line px-4 py-3.5">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-2 text-sm font-medium">
                    <span className="size-2 rounded-full" style={{ background: lane.color }} />
                    {lane.title}
                  </h3>
                  <span className="dash-tabular rounded-[6px] bg-dash-surface-2 px-2 py-0.5 text-xs text-dash-muted" data-testid={`lane-${lane.key}-count`}>
                    {r.totals[lane.key]}
                  </span>
                </div>
                <p className="mt-1 text-xs text-dash-muted">{lane.desc}</p>
              </div>
              <div className="dash-scroll-thin flex-1 space-y-2.5 overflow-y-auto p-3" style={{ maxHeight: "70vh" }}>
                {items.length === 0 ? <Empty>Nada aquí por ahora.</Empty> : items.map((it) => <ItemCard key={it.id} it={it} />)}
                {hidden > 0 && <p className="py-1 text-center text-xs text-dash-muted">+ {hidden} más no mostrados</p>}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
