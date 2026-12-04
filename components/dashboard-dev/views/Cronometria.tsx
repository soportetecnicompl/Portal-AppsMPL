"use client";

import { CalendarClock } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Analysis } from "@/lib/dashboard-dev/types";
import { Card, CardHeader, chartTooltip, Empty, formatHours, Pill, SectionTitle, Stat } from "../ui";

const GRID = "rgb(var(--dash-line))";
const AXIS = { fontSize: 11, fill: "rgb(var(--dash-muted))" } as const;
const DEPLOY_SRC = { production: "despliegues a producción", "all-deployments": "despliegues (todos los entornos)", "merged-prs": "PRs integrados (no hay despliegues registrados)" } as const;

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso + "T12:00:00Z").toLocaleDateString("es-HN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

export function Cronometria({ a }: { a: Analysis }) {
  const k = a.kpis;
  const p = k.projection;
  const unit = p.workUnit === "issues" ? "issues" : "PRs";
  const confTone = p.confidence === "alta" ? "text-dash-ok" : p.confidence === "media" ? "text-dash-warn" : "text-dash-bad";

  return (
    <div>
      <SectionTitle title="Cronometría y KPIs" subtitle="Ritmo de entrega de las últimas 12 semanas y proyección de la fecha de cierre según el ritmo de las últimas 4." />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
        <Stat label="Commits por semana" value={k.commitsPerWeekAvg} sub="promedio 12 semanas, sin merges" />
        <Stat label="Despliegues por semana" value={k.deploysPerWeekAvg} sub={DEPLOY_SRC[k.deploysSource]} />
        <Stat
          label="Cycle Time (PR → merge)"
          value={formatHours(k.cycleTimeHoursAvg)}
          sub={`mediana ${formatHours(k.cycleTimeHoursMedian)} · ${k.mergedPRsCount} PRs`}
        />
        <Stat
          label="fix: sobre fix + feat"
          value={k.fixFeatRatio === null ? "—" : `${k.fixFeatRatio}%`}
          tone={k.fixFeatRatio !== null && k.fixFeatRatio >= 60 ? "warn" : undefined}
          sub={`${k.fixCount} fix · ${k.featCount} feat · ${k.otherCount} otros`}
        />
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Commits y despliegues por semana" hint="Barras: commits · línea: despliegues" />
          <div className="h-64 px-2 pb-3 pt-4">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={k.weeks} margin={{ left: -18, right: 12 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} />
                <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip {...chartTooltip} />
                <Bar dataKey="commits" name="Commits" fill="rgb(var(--dash-accent))" radius={[4, 4, 0, 0]} />
                <Line dataKey="deploys" name="Despliegues" stroke="rgb(var(--dash-ok))" strokeWidth={2} dot={{ r: 3 }} type="monotone" />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Mezcla feat: vs fix: por semana" hint="Commits con prefijo convencional" />
          <div className="h-64 px-2 pb-3 pt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={k.weeks} margin={{ left: -18, right: 12 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} />
                <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip {...chartTooltip} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="feat" name="feat" stackId="a" fill="rgb(var(--dash-ok))" />
                <Bar dataKey="fix" name="fix" stackId="a" fill="rgb(var(--dash-bad))" />
                <Bar dataKey="other" name="otros" stackId="a" fill="color-mix(in srgb, rgb(var(--dash-muted)) 55%, transparent)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Burnup" hint={`Alcance acumulado vs ${unit} cerrados`} />
          <div className="h-64 px-2 pb-3 pt-4">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={k.weeks} margin={{ left: -18, right: 12 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} />
                <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip {...chartTooltip} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line dataKey="scope" name="Alcance (creados)" stroke="rgb(var(--dash-warn))" strokeWidth={2} dot={false} type="stepAfter" />
                <Line dataKey="done" name="Completados (cerrados)" stroke="rgb(var(--dash-ok))" strokeWidth={2} dot={false} type="stepAfter" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Burndown" hint={`${unit} abiertos vs línea ideal`} />
          <div className="h-64 px-2 pb-3 pt-4">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={k.weeks} margin={{ left: -18, right: 12 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} />
                <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip {...chartTooltip} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line dataKey="ideal" name="Ideal" stroke="rgb(var(--dash-muted))" strokeDasharray="5 4" strokeWidth={1.5} dot={false} />
                <Line dataKey="remaining" name="Abiertos" stroke="rgb(var(--dash-accent))" strokeWidth={2} dot={{ r: 2.5 }} type="monotone" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card className="mb-6">
        <CardHeader title="Proyección de fecha de entrega" hint="Según el ritmo de cierre de las últimas 4 semanas" right={<CalendarClock size={15} className="text-dash-accent" />} />
        <div className="grid gap-6 p-5 lg:grid-cols-3">
          <div>
            <p className="text-xs text-dash-muted">Fecha estimada de cierre del pendiente</p>
            <p className="mt-1 text-3xl font-semibold tracking-tight" data-testid="eta">
              {p.remaining === 0 ? "Sin pendientes" : p.etaDate ? fmtDate(p.etaDate) : "No proyectable"}
            </p>
            <p className="mt-1 text-sm text-dash-muted">
              {p.weeksToFinish !== null && p.remaining > 0 ? `En unas ${p.weeksToFinish} semanas · ` : ""}
              confianza <b className={confTone}>{p.confidence}</b>
            </p>
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-[13px]">
              <dt className="text-dash-muted">Pendiente total</dt>
              <dd className="dash-tabular text-right">{p.remaining}</dd>
              <dt className="text-dash-muted">Cierres / semana</dt>
              <dd className="dash-tabular text-right">{p.closedPerWeek}</dd>
              <dt className="text-dash-muted">Nuevos / semana</dt>
              <dd className="dash-tabular text-right">{p.openedPerWeek}</dd>
              <dt className="text-dash-muted">Balance neto</dt>
              <dd className={`dash-tabular text-right ${p.netPerWeek > 0 ? "text-dash-ok" : "text-dash-warn"}`}>{p.netPerWeek > 0 ? "+" : ""}{p.netPerWeek}</dd>
            </dl>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Pill>{p.breakdown.items} {unit} abiertos</Pill>
              {p.breakdown.branches > 0 && <Pill>{p.breakdown.branches} {p.breakdown.branches === 1 ? "rama" : "ramas"} sin PR</Pill>}
              {p.breakdown.docTasks > 0 && <Pill>{p.breakdown.docTasks} casillas en docs</Pill>}
              {p.breakdown.criticalTodos > 0 && <Pill>{p.breakdown.criticalTodos} TODO críticos</Pill>}
            </div>
            <p className="mt-3 text-xs text-dash-muted">{p.note}</p>
          </div>
          <div className="h-64 lg:col-span-2">
            {p.series.length === 0 ? (
              <Empty>{p.remaining === 0 ? "No hay trabajo pendiente que proyectar." : "Sin cierres recientes: no hay ritmo con el cual proyectar."}</Empty>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={p.series} margin={{ left: -18, right: 12, top: 6 }}>
                  <defs>
                    <linearGradient id="proj" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="rgb(var(--dash-accent))" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="rgb(var(--dash-accent))" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                  <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip {...chartTooltip} />
                  <Area dataKey="projected" name="Pendiente proyectado" stroke="rgb(var(--dash-accent))" strokeWidth={2} fill="url(#proj)" type="monotone" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Autores (12 semanas)" />
          {k.authors.length === 0 ? (
            <Empty>Sin commits en el periodo.</Empty>
          ) : (
            <ul className="divide-y divide-dash-line">
              {k.authors.map((au) => (
                <li key={au.name} className="flex justify-between px-5 py-2.5 text-[13px]">
                  <span>{au.name}</span>
                  <span className="dash-tabular text-dash-muted">{au.commits} commits</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Pull requests" />
          <div className="grid grid-cols-3 gap-3 p-5 text-center">
            <div>
              <p className="dash-tabular text-2xl font-semibold text-dash-accent">{k.prs.open}</p>
              <p className="text-xs text-dash-muted">abiertos</p>
            </div>
            <div>
              <p className="dash-tabular text-2xl font-semibold">{k.prs.closed}</p>
              <p className="text-xs text-dash-muted">cerrados</p>
            </div>
            <div>
              <p className="dash-tabular text-2xl font-semibold text-dash-ok">{k.prs.merged}</p>
              <p className="text-xs text-dash-muted">integrados</p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
