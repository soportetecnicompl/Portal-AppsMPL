import type { HealthAnalysis, Light, ModuleInfo, ProgressAnalysis, RawSnapshot } from "../types";
import { commitKind, DAY, isMergeCommit } from "./util";
import { workItemsMode } from "./kpis";

const BUG_LABEL = /(bug|defect|error|incidente|cr[ií]tico|critical|hotfix|regresi)/i;

export function isBugIssue(labels: string[], title: string): boolean {
  return labels.some((l) => BUG_LABEL.test(l)) || /^(fix|bug)\b/i.test(title);
}

export function analyzeHealth(snap: RawSnapshot, now = Date.now()): HealthAnalysis {
  const real = snap.commits.filter((c) => !isMergeCommit(c.message));
  const times = real.map((c) => Date.parse(c.date));
  const lastCommit = times.length ? Math.max(...times) : null;
  const lastCommitDaysAgo = lastCommit === null ? null : Math.floor((now - lastCommit) / DAY);
  const commitsLast14d = times.filter((t) => now - t <= 14 * DAY).length;
  const commitsLast28d = times.filter((t) => now - t <= 28 * DAY).length;

  const openBugs = snap.issues.filter((i) => i.state === "open" && isBugIssue(i.labels, i.title)).length;
  const stalePRs = snap.prs.filter((p) => p.state === "open" && !p.draft && now - Date.parse(p.createdAt) > 14 * DAY).length;

  const recent = real.filter((c) => now - Date.parse(c.date) <= 14 * DAY);
  const fixShare = recent.length ? recent.filter((c) => commitKind(c.message) === "fix").length / recent.length : 0;

  const reasons: string[] = [];
  let light: Light = "healthy";
  const raise = (to: Light) => {
    if (to === "critical" || (to === "at_risk" && light === "healthy")) light = to;
  };

  if (lastCommitDaysAgo === null || lastCommitDaysAgo > 30) {
    raise("critical");
    reasons.push(lastCommitDaysAgo === null ? "No hay commits en el historial." : `Sin commits hace ${lastCommitDaysAgo} días.`);
  } else if (lastCommitDaysAgo > 10) {
    raise("at_risk");
    reasons.push(`El último commit fue hace ${lastCommitDaysAgo} días.`);
  }
  if (commitsLast28d === 0 && lastCommitDaysAgo !== null && lastCommitDaysAgo <= 30) {
    raise("critical");
    reasons.push("Ningún commit en las últimas 4 semanas.");
  } else if (commitsLast14d < 3 && commitsLast28d > 0) {
    raise("at_risk");
    reasons.push(`Solo ${commitsLast14d} commits en las últimas 2 semanas.`);
  }
  if (openBugs >= 10) {
    raise("critical");
    reasons.push(`${openBugs} bugs abiertos.`);
  } else if (openBugs >= 4) {
    raise("at_risk");
    reasons.push(`${openBugs} bugs abiertos.`);
  } else if (openBugs > 0) {
    reasons.push(`${openBugs} bug(s) abierto(s).`);
  }
  if (stalePRs >= 3) {
    raise("at_risk");
    reasons.push(`${stalePRs} PRs abiertos hace más de 14 días sin integrarse.`);
  }
  if (recent.length >= 10 && fixShare >= 0.7) {
    raise("at_risk");
    reasons.push(`${Math.round(fixShare * 100)}% de los commits recientes son correcciones (fix:).`);
  }
  if (light === "healthy") {
    reasons.unshift(
      `Actividad constante: ${commitsLast14d} commits en 2 semanas${lastCommitDaysAgo !== null ? `, el último hace ${lastCommitDaysAgo === 0 ? "menos de un día" : `${lastCommitDaysAgo} día(s)`}` : ""}.`,
    );
    if (openBugs === 0) reasons.push("Sin bugs abiertos registrados en issues.");
  }

  return { light, reasons, lastCommitDaysAgo, commitsLast14d, commitsLast28d, openBugs, stalePRs };
}

export function analyzeProgress(snap: RawSnapshot, modules: ModuleInfo[]): ProgressAnalysis {
  const mode = workItemsMode(snap);
  const src = mode === "issues" ? snap.issues : snap.prs;
  const closed = src.filter((x) => x.state === "closed").length;
  const total = src.length;
  const issuesPct = total >= 3 ? Math.round((closed / total) * 100) : null;

  const completed = modules.filter((m) => m.maturity === "completed").length;
  const inProgress = modules.filter((m) => m.maturity === "in_progress").length;
  const skeleton = modules.filter((m) => m.maturity === "skeleton").length;
  const modulesPct = modules.length ? Math.round(((completed + inProgress * 0.5) / modules.length) * 100) : 0;
  const globalPct = issuesPct === null ? modulesPct : Math.round(issuesPct * 0.5 + modulesPct * 0.5);

  return {
    globalPct, issuesPct, modulesPct, issuesClosed: closed, issuesTotal: total,
    modulesCompleted: completed, modulesInProgress: inProgress, modulesSkeleton: skeleton, mode,
  };
}
