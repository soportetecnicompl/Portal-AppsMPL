import type { KpiAnalysis, Projection, RawSnapshot, WeekPoint } from "../types";
import { isCriticalTodo } from "./debt";
import { avg, commitKind, DAY, isMergeCommit, isoDay, median, round, shortLabel, WEEK, weekStart } from "./util";

export const WINDOW_WEEKS = 12;

export interface WorkItem {
  createdAt: number;
  closedAt: number | null;
}

/** Con pocos issues, el flujo de trabajo real está en los PRs. */
export function workItemsMode(snap: RawSnapshot): "issues" | "prs" {
  return snap.issues.length >= 5 ? "issues" : "prs";
}

export function workItems(snap: RawSnapshot, mode: "issues" | "prs"): WorkItem[] {
  const src = mode === "issues" ? snap.issues : snap.prs;
  return src.map((x) => ({
    createdAt: Date.parse(x.createdAt),
    closedAt: x.closedAt ? Date.parse(x.closedAt) : null,
  }));
}

export function analyzeKpis(snap: RawSnapshot, now = Date.now()): KpiAnalysis {
  const currentWeek = weekStart(now);
  const starts = Array.from({ length: WINDOW_WEEKS }, (_, i) => currentWeek - (WINDOW_WEEKS - 1 - i) * WEEK);
  const idx = (t: number) => Math.floor((weekStart(t) - starts[0]) / WEEK);

  const weeks: WeekPoint[] = starts.map((s) => ({
    week: isoDay(s), label: shortLabel(s), commits: 0, deploys: 0, feat: 0, fix: 0, other: 0,
    scope: 0, done: 0, remaining: 0, ideal: null, opened: 0, closed: 0,
  }));

  // Commits (sin merges): frecuencia y mezcla feat / fix.
  const authors = new Map<string, number>();
  let featCount = 0, fixCount = 0, otherCount = 0;
  for (const c of snap.commits) {
    if (isMergeCommit(c.message)) continue;
    const t = Date.parse(c.date);
    const i = idx(t);
    if (i < 0 || i >= WINDOW_WEEKS) continue;
    weeks[i].commits++;
    const k = commitKind(c.message);
    weeks[i][k]++;
    if (k === "feat") featCount++;
    else if (k === "fix") fixCount++;
    else otherCount++;
    authors.set(c.author, (authors.get(c.author) ?? 0) + 1);
  }

  // Despliegues: producción si existe; si no, todos; si no hay, PRs integrados.
  const prodDeploys = snap.deployments.filter((d) => /prod/i.test(d.environment));
  let deploysSource: KpiAnalysis["deploysSource"] = "production";
  let deployDates: number[];
  if (prodDeploys.length) deployDates = prodDeploys.map((d) => Date.parse(d.createdAt));
  else if (snap.deployments.length) {
    deploysSource = "all-deployments";
    deployDates = snap.deployments.map((d) => Date.parse(d.createdAt));
  } else {
    deploysSource = "merged-prs";
    deployDates = snap.prs.filter((p) => p.mergedAt).map((p) => Date.parse(p.mergedAt!));
  }
  for (const t of deployDates) {
    const i = idx(t);
    if (i >= 0 && i < WINDOW_WEEKS) weeks[i].deploys++;
  }

  // Burndown / burnup sobre issues (o PRs).
  const mode = workItemsMode(snap);
  const items = workItems(snap, mode);
  weeks.forEach((w, i) => {
    const end = Math.min(starts[i] + WEEK, now);
    w.scope = items.filter((it) => it.createdAt <= end).length;
    w.done = items.filter((it) => it.closedAt !== null && it.closedAt <= end).length;
    w.remaining = w.scope - w.done;
    w.opened = items.filter((it) => it.createdAt >= starts[i] && it.createdAt < starts[i] + WEEK).length;
    w.closed = items.filter((it) => it.closedAt !== null && it.closedAt >= starts[i] && it.closedAt < starts[i] + WEEK).length;
  });
  const first = weeks[0].remaining;
  weeks.forEach((w, i) => (w.ideal = round(first * (1 - i / (WINDOW_WEEKS - 1)), 1)));

  // Cycle time: creación → merge de PRs integrados en la ventana (o todos si hay pocos).
  const merged = snap.prs.filter((p) => p.mergedAt);
  const inWindow = merged.filter((p) => Date.parse(p.mergedAt!) >= starts[0]);
  const sample = inWindow.length >= 3 ? inWindow : merged;
  const hours = sample.map((p) => (Date.parse(p.mergedAt!) - Date.parse(p.createdAt)) / 3_600_000);

  const projection = project(weeks, items, mode, snap, now);
  const total = featCount + fixCount;

  return {
    weeks,
    commitsPerWeekAvg: round(avg(weeks.map((w) => w.commits)), 1),
    deploysPerWeekAvg: round(avg(weeks.map((w) => w.deploys)), 1),
    deploysSource,
    cycleTimeHoursAvg: hours.length ? round(avg(hours), 1) : null,
    cycleTimeHoursMedian: hours.length ? round(median(hours), 1) : null,
    mergedPRsCount: sample.length,
    featCount, fixCount, otherCount,
    fixFeatRatio: total ? round((fixCount / total) * 100, 0) : null,
    authors: [...authors.entries()].map(([name, commits]) => ({ name, commits })).sort((a, b) => b.commits - a.commits).slice(0, 8),
    prs: {
      open: snap.prs.filter((p) => p.state === "open").length,
      closed: snap.prs.filter((p) => p.state === "closed").length,
      merged: merged.length,
    },
    projection,
  };
}

function project(weeks: WeekPoint[], items: WorkItem[], mode: "issues" | "prs", snap: RawSnapshot, now: number): Projection {
  const last4 = weeks.slice(-4);
  const closedPerWeek = round(avg(last4.map((w) => w.closed)), 2);
  const openedPerWeek = round(avg(last4.map((w) => w.opened)), 2);
  const netPerWeek = round(closedPerWeek - openedPerWeek, 2);
  // Pendiente = trabajo abierto + ramas sin PR + casillas sin marcar en PENDIENTES.md/ROADMAP.md + TODO/FIXME críticos.
  const openPRBranches = new Set(snap.prs.filter((p) => p.state === "open").map((p) => p.headRef));
  const breakdown = {
    items: items.filter((it) => it.closedAt === null).length,
    branches: snap.branches.filter((b) => (b.aheadBy ?? 0) > 0 && !openPRBranches.has(b.name)).length,
    docTasks: snap.docTasks.filter((d) => !d.done).length,
    criticalTodos: snap.todos.filter(isCriticalTodo).length,
  };
  const remaining = breakdown.items + breakdown.branches + breakdown.docTasks + breakdown.criticalTodos;

  const mean = closedPerWeek;
  const sd = Math.sqrt(avg(last4.map((w) => (w.closed - mean) ** 2)));
  const cv = mean > 0 ? sd / mean : Infinity;
  const confidence: Projection["confidence"] = cv < 0.35 ? "alta" : cv < 0.8 ? "media" : "baja";

  let weeksToFinish: number | null = null;
  let etaDate: string | null = null;
  let note: string;
  if (remaining === 0) {
    weeksToFinish = 0;
    etaDate = isoDay(now);
    note = "No hay trabajo pendiente: nada que proyectar.";
  } else if (closedPerWeek <= 0) {
    note = "No se cerró ningún elemento en las últimas 4 semanas: no se puede proyectar una fecha.";
  } else {
    weeksToFinish = round(remaining / closedPerWeek, 1);
    etaDate = isoDay(now + weeksToFinish * WEEK);
    note =
      netPerWeek <= 0
        ? "Ojo: entra trabajo nuevo al mismo ritmo o más rápido del que se cierra; la fecha asume que no entra nada más."
        : "Estimación lineal: pendientes actuales ÷ ritmo de cierre de las últimas 4 semanas, sin trabajo nuevo.";
    if (breakdown.docTasks + breakdown.branches + breakdown.criticalTodos > 0) {
      note += " El pendiente suma elementos de distinto tamaño (PRs/issues, ramas, casillas de documentos): úsalo como orden de magnitud.";
    }
  }

  const series: Projection["series"] = [];
  if (weeksToFinish !== null && weeksToFinish > 0) {
    const steps = Math.min(Math.ceil(weeksToFinish) + 1, 40);
    for (let k = 0; k <= steps; k++) {
      series.push({ label: shortLabel(now + k * WEEK), projected: Math.max(0, round(remaining - closedPerWeek * k, 1)) });
    }
  }

  return {
    workUnit: mode === "issues" ? "issues" : "PRs",
    remaining, breakdown, closedPerWeek, openedPerWeek, netPerWeek, weeksToFinish, etaDate, confidence, note, series,
  };
}

export { DAY };
