import type { RawSnapshot, RoadmapAnalysis, RoadmapItem, RoadmapLane } from "../types";
import { isCriticalTodo } from "./debt";
import { DAY } from "./util";

const IN_PROGRESS = /(in.?progress|doing|wip|en curso|working)/i;
const NEXT_LABEL = /(next|sprint|ready|prioridad|priority|high|alta|p0|p1|urgent|urgente)/i;
const LANE_LIMIT = 14;

function age(from: string | null, now: number): string {
  if (!from) return "sin fecha";
  const d = Math.floor((now - Date.parse(from)) / DAY);
  return d <= 0 ? "hoy" : d === 1 ? "hace 1 día" : `hace ${d} días`;
}

export function buildRoadmap(snap: RawSnapshot, now = Date.now()): RoadmapAnalysis {
  const all: RoadmapItem[] = [];
  const push = (it: RoadmapItem) => all.push(it);
  const openPRBranches = new Set(snap.prs.filter((p) => p.state === "open").map((p) => p.headRef));

  // PRs abiertos → En curso ahora.
  for (const p of snap.prs.filter((x) => x.state === "open")) {
    push({
      id: `pr:${p.number}`, type: "pr", title: `#${p.number} ${p.title}`, url: p.url, lane: "now",
      meta: [p.draft ? "borrador" : "listo para revisión", `@${p.author}`, age(p.createdAt, now), p.headRef],
    });
  }

  // Issues abiertos.
  const openMilestones = snap.milestones
    .filter((m) => m.state === "open")
    .sort((a, b) => (a.dueOn ? Date.parse(a.dueOn) : Infinity) - (b.dueOn ? Date.parse(b.dueOn) : Infinity));
  const nextMilestone = openMilestones[0]?.title;
  for (const i of snap.issues.filter((x) => x.state === "open")) {
    let lane: RoadmapLane = "backlog";
    if (i.labels.some((l) => IN_PROGRESS.test(l)) || i.assignees.length > 0) lane = "now";
    else if ((nextMilestone && i.milestone === nextMilestone) || i.labels.some((l) => NEXT_LABEL.test(l))) lane = "next";
    push({
      id: `issue:${i.number}`, type: "issue", title: `#${i.number} ${i.title}`, url: i.url, lane,
      meta: [...i.labels.slice(0, 3), ...(i.milestone ? [`🎯 ${i.milestone}`] : []), ...i.assignees.map((a) => `@${a}`), age(i.createdAt, now)],
    });
  }

  // Ramas con trabajo sin integrar (y sin PR abierto).
  for (const b of snap.branches) {
    if (!b.aheadBy || openPRBranches.has(b.name)) continue;
    const days = b.lastCommitDate ? Math.floor((now - Date.parse(b.lastCommitDate)) / DAY) : null;
    const lane: RoadmapLane = days === null ? "backlog" : days <= 14 ? "now" : days <= 45 ? "next" : "backlog";
    push({
      id: `branch:${b.name}`, type: "branch", title: b.name, lane,
      meta: [`${b.aheadBy} commit(s) sin integrar`, `último ${age(b.lastCommitDate, now)}`, "sin PR"],
    });
  }

  // TODO/FIXME críticos → backlog (los no críticos solo suman al conteo).
  const crit = snap.todos.filter(isCriticalTodo).slice(0, 12);
  for (const t of crit) {
    push({
      id: `todo:${t.file}:${t.line}:${t.text}`, type: "todo", lane: "backlog",
      title: `${t.kind}: ${t.text || t.file}`, meta: [t.line ? `${t.file}:${t.line}` : t.file],
    });
  }

  // Casillas pendientes de PENDIENTES.md / ROADMAP.md.
  for (const d of snap.docTasks.filter((x) => !x.done).slice(0, 25)) {
    push({
      id: `doc:${d.file}:${d.line}`, type: "todo", lane: "backlog", title: d.text,
      meta: [`${d.file}:${d.line}`, "lista de pendientes"],
    });
  }

  const lanes: Record<RoadmapLane, RoadmapItem[]> = { now: [], next: [], backlog: [] };
  const totals: Record<RoadmapLane, number> = { now: 0, next: 0, backlog: 0 };
  const docOpen = snap.docTasks.filter((x) => !x.done).length;
  for (const it of all) {
    totals[it.lane]++;
    if (lanes[it.lane].length < LANE_LIMIT) lanes[it.lane].push(it);
  }
  // El conteo del backlog refleja todas las casillas, no solo las mostradas.
  totals.backlog += Math.max(0, docOpen - Math.min(docOpen, 25));
  return { lanes, totals };
}
