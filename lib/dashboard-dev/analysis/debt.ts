import type { DebtAlert, ModuleInfo, OutdatedDep, RawSnapshot, Severity, TodoItem } from "../types";
import { parsePackageJson } from "./stack";
import { fileExt, LOGIC_EXT, TEST_FILE_RE } from "./util";

const CRITICAL_WORDS = /(security|seguridad|urgent|urgente|cr[ií]tico|critical|vulnerab|bug|auth|rls|leak|hardcod|password|contrase|secret|broken|roto)/i;

export function isCriticalTodo(t: TodoItem): boolean {
  return t.kind !== "TODO" || CRITICAL_WORDS.test(t.text);
}

function parseSemver(v: string): [number, number, number] | null {
  const m = v.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  return m ? [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)] : null;
}

export function findOutdated(snap: RawSnapshot): OutdatedDep[] {
  const out = new Map<string, OutdatedDep>();
  for (const m of snap.manifests) {
    if (m.kind !== "package.json") continue;
    const p = parsePackageJson(m);
    if (!p) continue;
    for (const [name, spec] of Object.entries({ ...p.devDeps, ...p.deps })) {
      const latest = snap.npmLatest[name];
      if (!latest || out.has(name)) continue;
      const cur = parseSemver(spec.replace(/^[\^~>=<\s]+/, ""));
      const lat = parseSemver(latest);
      if (!cur || !lat) continue; // workspace:, git:, *, tags...
      const gap = lat[0] > cur[0] ? "major" : lat[1] > cur[1] ? "minor" : lat[2] > cur[2] ? "patch" : null;
      if (gap) out.set(name, { name, current: spec.replace(/^[\^~>=<\s]+/, ""), latest, gap });
    }
  }
  const rank = { major: 0, minor: 1, patch: 2 } as const;
  return [...out.values()].sort((a, b) => rank[a.gap] - rank[b.gap] || a.name.localeCompare(b.name));
}

export interface DebtResult {
  alerts: DebtAlert[];
  outdated: OutdatedDep[];
  todoTotal: number;
  fixmeTotal: number;
  criticalTodos: number;
}

export function analyzeDebt(snap: RawSnapshot, modules: ModuleInfo[]): DebtResult {
  const alerts: DebtAlert[] = [];
  const paths = snap.tree.map((t) => t.path);

  // 1) Módulos con código y sin pruebas.
  const untested = modules
    .filter((m) => m.sourceFiles >= 4 && m.testFiles === 0)
    .sort((a, b) => b.lines - a.lines)
    .slice(0, 6);
  for (const m of untested) {
    const sev: Severity = m.lines >= 1500 ? "high" : "medium";
    alerts.push({
      id: `sin-tests:${m.path}`,
      kind: "sin-tests",
      severity: sev,
      title: `Sin pruebas: ${m.path}`,
      detail: `${m.sourceFiles} archivos de código (~${m.lines} líneas) y ningún archivo de pruebas.`,
    });
  }

  // 2) TODO/FIXME críticos.
  const critical = snap.todos.filter(isCriticalTodo);
  const fixmes = snap.todos.filter((t) => t.kind !== "TODO").length;
  if (critical.length) {
    alerts.push({
      id: "todo-critico:resumen",
      kind: "todo-critico",
      severity: fixmes > 0 ? "high" : "medium",
      title: `${critical.length} comentarios TODO/FIXME críticos`,
      detail: critical
        .slice(0, 4)
        .map((t) => `${t.kind} ${t.file}${t.line ? `:${t.line}` : ""} — ${t.text || "(sin texto)"}`)
        .join("\n"),
    });
  }

  // 3) Dependencias desactualizadas.
  const outdated = findOutdated(snap);
  const majors = outdated.filter((o) => o.gap === "major");
  if (majors.length) {
    alerts.push({
      id: "dependencia:major",
      kind: "dependencia",
      severity: majors.length >= 5 ? "high" : "medium",
      title: `${majors.length} dependencias con versión mayor atrasada`,
      detail: majors
        .slice(0, 6)
        .map((o) => `${o.name} ${o.current} → ${o.latest}`)
        .join("\n"),
    });
  }
  const minors = outdated.filter((o) => o.gap === "minor");
  if (minors.length >= 5) {
    alerts.push({
      id: "dependencia:minor",
      kind: "dependencia",
      severity: "low",
      title: `${minors.length} dependencias con versión menor atrasada`,
      detail: minors.slice(0, 6).map((o) => `${o.name} ${o.current} → ${o.latest}`).join("\n"),
    });
  }

  // 4) Archivos muy grandes.
  const threshold = snap.scanMode === "tarball" ? 700 : 1200;
  const big = [...snap.sourceFiles]
    .filter((f) => LOGIC_EXT.has(fileExt(f.path)) && !TEST_FILE_RE.test(f.path) && f.lines >= threshold)
    .sort((a, b) => b.lines - a.lines);
  if (big.length) {
    const approx = snap.scanMode === "api" ? "~" : "";
    alerts.push({
      id: "archivo-grande:resumen",
      kind: "archivo-grande",
      severity: "medium",
      title: `${big.length} archivos de más de ${threshold} líneas`,
      detail: big
        .slice(0, 4)
        .map((f) => `${f.path} (${approx}${f.lines} líneas)`)
        .join("\n"),
    });
  }

  // 5) Infraestructura de calidad.
  const logicFiles = paths.filter((p) => LOGIC_EXT.has(fileExt(p)));
  const testFiles = logicFiles.filter((p) => TEST_FILE_RE.test(p)).length;
  if (logicFiles.length >= 10 && testFiles === 0) {
    alerts.push({ id: "infra:sin-tests", kind: "infra", severity: "high", title: "El repositorio no tiene pruebas automatizadas", detail: `${logicFiles.length} archivos de código sin ninguna prueba.` });
  }
  if (!paths.some((p) => p.startsWith(".github/workflows/"))) {
    alerts.push({ id: "infra:sin-ci", kind: "infra", severity: "medium", title: "Sin integración continua (GitHub Actions)", detail: "No hay workflows en .github/workflows: nada valida los PRs antes de integrarlos." });
  }
  if (!snap.manifests.some((m) => m.kind === "README.md")) {
    alerts.push({ id: "infra:sin-readme", kind: "infra", severity: "low", title: "Falta README.md en la raíz", detail: "Nuevas personas no tienen una guía de arranque del proyecto." });
  }

  const order = { critical: 0, high: 1, medium: 2, low: 3 } as const;
  alerts.sort((a, b) => order[a.severity] - order[b.severity]);

  return { alerts, outdated, todoTotal: snap.todos.length, fixmeTotal: fixmes, criticalTodos: critical.length };
}
