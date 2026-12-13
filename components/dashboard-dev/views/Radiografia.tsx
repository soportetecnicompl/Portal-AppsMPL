"use client";

import { useState } from "react";
import { AlertTriangle, Boxes, Database, FlaskConical, Globe, Layers, Plug, Server, Cloud } from "lucide-react";
import type { Analysis, Maturity, TechCategory } from "@/lib/dashboard-dev/types";
import { Card, CardHeader, Empty, MATURITY, Pill, SectionTitle, SeverityBadge, Stat } from "../ui";

const ICONS: Record<TechCategory, typeof Layers> = {
  Frontend: Layers,
  Backend: Server,
  "Base de datos": Database,
  "APIs externas": Plug,
  Infraestructura: Cloud,
  Calidad: FlaskConical,
};

export function Radiografia({ a }: { a: Analysis }) {
  const [filter, setFilter] = useState<Maturity | "all">("all");
  const main = a.stack.cards.filter((c) => ["Frontend", "Backend", "Base de datos", "APIs externas"].includes(c.category));
  const extra = a.stack.cards.filter((c) => c.category === "Infraestructura" || c.category === "Calidad");
  const modules = a.modules.filter((m) => filter === "all" || m.maturity === filter);
  const maxLines = Math.max(1, ...a.modules.map((m) => m.lines));
  const counts = {
    completed: a.progress.modulesCompleted,
    in_progress: a.progress.modulesInProgress,
    skeleton: a.progress.modulesSkeleton,
  };

  return (
    <div>
      <SectionTitle title="Radiografía" subtitle="Qué tecnologías usa el proyecto, qué tan maduro está cada módulo y dónde se acumula la deuda técnica." />

      <Card className="mb-6 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Globe size={15} className="text-dash-accent" />
          <a href={a.repo.htmlUrl} target="_blank" rel="noreferrer" className="font-medium hover:underline">
            {a.repo.fullName}
          </a>
          <Pill>{a.repo.isPrivate ? "privado" : "público"}</Pill>
          <Pill>rama {a.repo.defaultBranch}</Pill>
          {a.stack.languages.map((l) => (
            <Pill key={l}>{l}</Pill>
          ))}
          <Pill>{a.stack.dependencyCount} dependencias</Pill>
        </div>
        {(a.repo.description || a.stack.readmeExcerpt) && <p className="mt-3 max-w-4xl text-sm text-dash-muted">{a.repo.description ?? a.stack.readmeExcerpt}</p>}
        <ul className="mt-3 grid gap-1 text-[13px] text-dash-muted sm:grid-cols-2">
          {a.stack.architecture.map((t) => (
            <li key={t} className="flex gap-2">
              <span className="mt-1.5 size-1 shrink-0 rounded-full bg-dash-accent" />
              {t}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-dash-muted">
          Manifiestos leídos: {a.stack.manifestsFound.length ? a.stack.manifestsFound.join(", ") : "ninguno (package.json, pubspec.yaml, requirements.txt, build.gradle)"}
        </p>
      </Card>

      <div className="mb-3 grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
        {main.map((c) => (
          <TechCardView key={c.category} card={c} />
        ))}
      </div>
      <div className="mb-8 grid gap-4 sm:grid-cols-2">
        {extra.map((c) => (
          <TechCardView key={c.category} card={c} compact />
        ))}
      </div>

      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <Boxes size={16} className="text-dash-accent" /> Mapa de módulos
          </h3>
          <p className="mt-0.5 text-xs text-dash-muted">Heurística: tamaño del código, pruebas y densidad de TODO/FIXME. El ancho de la barra indica líneas de código.</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(["all", "completed", "in_progress", "skeleton"] as const).map((k) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`rounded-[6px] border px-2.5 py-1 text-xs transition-colors ${filter === k ? "border-dash-accent bg-dash-accent/10 text-dash-fg" : "border-dash-line text-dash-muted hover:text-dash-fg"}`}
            >
              {k === "all" ? `Todos (${a.modules.length})` : `${MATURITY[k].label} (${counts[k]})`}
            </button>
          ))}
        </div>
      </div>
      <div className="mb-8 grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
        {modules.map((m) => (
          <Card key={m.path} className="overflow-hidden">
            <div className="p-3.5" title={m.reason}>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-mono text-[13px]">{m.path}</span>
                <span className={`shrink-0 rounded-[6px] border px-1.5 py-0.5 text-[11px] ${MATURITY[m.maturity].cls}`}>{MATURITY[m.maturity].label}</span>
              </div>
              <div className="mt-2.5 h-1 w-full rounded bg-dash-surface-2">
                <div className="h-1 rounded" style={{ width: `${Math.max(3, (m.lines / maxLines) * 100)}%`, background: MATURITY[m.maturity].color }} />
              </div>
              <p className="dash-tabular mt-2 text-xs text-dash-muted">
                {m.files} archivos · {m.lines.toLocaleString("es-HN")} líneas · {m.testFiles} pruebas{m.todos ? ` · ${m.todos} TODO` : ""}
              </p>
            </div>
          </Card>
        ))}
        {modules.length === 0 && <Card className="sm:col-span-2 xl:col-span-3"><Empty>No hay módulos con ese estado.</Empty></Card>}
      </div>

      <div className="mb-3 grid gap-4 sm:grid-cols-3">
        <Stat label="Comentarios TODO / FIXME" value={a.debt.todoTotal} sub={a.scanMode === "api" ? "vía búsqueda de código (aproximado)" : "escaneo completo del código"} />
        <Stat label="TODO/FIXME críticos" value={a.debt.criticalTodos} tone={a.debt.criticalTodos ? "bad" : "ok"} sub={`${a.debt.fixmeTotal} FIXME / HACK / XXX`} />
        <Stat
          label="Dependencias desactualizadas"
          value={a.debt.outdated.length}
          tone={a.debt.outdated.some((o) => o.gap === "major") ? "warn" : "ok"}
          sub={`${a.debt.outdated.filter((o) => o.gap === "major").length} con versión mayor atrasada`}
        />
      </div>

      <Card>
        <CardHeader title="Alertas de deuda técnica" hint="Ordenadas por severidad" right={<AlertTriangle size={15} className="text-dash-warn" />} />
        {a.debt.alerts.length === 0 ? (
          <Empty>Sin alertas: no se detectó deuda técnica relevante.</Empty>
        ) : (
          <ul className="divide-y divide-dash-line">
            {a.debt.alerts.map((al) => (
              <li key={al.id} className="flex items-start gap-3 px-5 py-3.5">
                <SeverityBadge severity={al.severity} />
                <div className="min-w-0">
                  <p className="text-sm font-medium">{al.title}</p>
                  <p className="mt-0.5 whitespace-pre-line break-words font-mono text-xs text-dash-muted">{al.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function TechCardView({ card, compact }: { card: Analysis["stack"]["cards"][number]; compact?: boolean }) {
  const Icon = ICONS[card.category];
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center gap-2 text-sm font-medium">
        <span className="grid size-7 place-items-center rounded-[6px] bg-dash-accent/10 text-dash-accent">
          <Icon size={15} />
        </span>
        {card.category}
      </div>
      {card.items.length === 0 ? (
        <p className="text-xs text-dash-muted">No se detectó nada en los manifiestos.</p>
      ) : (
        <ul className={compact ? "flex flex-wrap gap-1.5" : "space-y-1.5"}>
          {card.items.map((i) =>
            compact ? (
              <li key={i.name}>
                <Pill>{i.name}{i.version ? ` ${i.version}` : ""}</Pill>
              </li>
            ) : (
              <li key={i.name} className="flex items-baseline justify-between gap-2 text-[13px]">
                <span>{i.name}</span>
                {i.version && <span className="dash-tabular truncate font-mono text-[11px] text-dash-muted">{i.version}</span>}
              </li>
            ),
          )}
        </ul>
      )}
    </Card>
  );
}
