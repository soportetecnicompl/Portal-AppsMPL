export const DAY = 86_400_000;
export const WEEK = 7 * DAY;

/** Lunes (UTC) de la semana de `d`, a las 00:00. */
export function weekStart(d: Date | number): number {
  const t = typeof d === "number" ? d : d.getTime();
  const date = new Date(t);
  const dow = (date.getUTCDay() + 6) % 7; // lunes = 0
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - dow * DAY;
}

export function isoDay(t: number): string {
  return new Date(t).toISOString().slice(0, 10);
}

export function shortLabel(t: number): string {
  const d = new Date(t);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function avg(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function round(n: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

export function isMergeCommit(message: string): boolean {
  return /^Merge (pull request|branch|remote-tracking)/i.test(message);
}

export type CommitKind = "feat" | "fix" | "other";

export function commitKind(message: string): CommitKind {
  const m = message.match(/^(\w+)(\([^)]*\))?!?:/);
  const type = (m?.[1] ?? "").toLowerCase();
  if (type === "feat" || type === "feature") return "feat";
  if (type === "fix" || type === "hotfix" || type === "bugfix") return "fix";
  if (!m && /^(fix|hotfix|corrige|arregla)\b/i.test(message)) return "fix";
  return "other";
}

export const TEST_FILE_RE = /(\.|_)(test|spec)\.[a-z]+$|(^|\/)(__tests__|tests?|e2e)\//i;
export const LOGIC_EXT = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "dart", "kt", "kts", "java", "go", "rb", "php", "cs", "vue", "svelte", "swift",
]);

export function fileExt(path: string): string {
  const i = path.lastIndexOf(".");
  return i < 0 ? "" : path.slice(i + 1).toLowerCase();
}
