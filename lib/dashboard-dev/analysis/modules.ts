import type { Maturity, ModuleInfo, RawSnapshot } from "../types";
import { fileExt, LOGIC_EXT, TEST_FILE_RE } from "./util";

// Carpetas que agrupan módulos: se expanden un nivel (apps/portal, packages/ui...).
const CONTAINERS = new Set(["apps", "packages", "services", "modules", "app", "src", "lib", "components", "features"]);
const SKIP_TOP = new Set(["public", "assets", "static", "images", "node_modules"]);
const DOC_MODULES = /^(docs?|documentacion|documentación|tests?|__tests__|e2e|spec)$/i;

/** Clave de módulo para una ruta, o null si no pertenece a ninguno. */
function moduleKey(path: string, expandable: Set<string>): string | null {
  const parts = path.split("/");
  if (parts.length < 2) return null; // archivos sueltos de la raíz
  const top = parts[0];
  if (top.startsWith(".") || SKIP_TOP.has(top)) return null;
  if (expandable.has(top)) return parts.length >= 3 ? `${top}/${parts[1]}` : `${top}/(raíz)`;
  return top;
}

export function classifyMaturity(m: {
  sourceFiles: number;
  lines: number;
  testFiles: number;
  todos: number;
  isDocs: boolean;
  files: number;
}): { maturity: Maturity; reason: string } {
  if (m.isDocs) {
    return m.files >= 3
      ? { maturity: "completed", reason: `Documentación con ${m.files} archivos.` }
      : { maturity: "skeleton", reason: `Documentación mínima (${m.files} archivos).` };
  }
  const density = m.lines > 0 ? (m.todos / m.lines) * 1000 : 0;
  if (m.sourceFiles <= 2 || m.lines < 150) {
    return { maturity: "skeleton", reason: `Solo ${m.sourceFiles} archivos de código (~${m.lines} líneas).` };
  }
  if (density >= 5) {
    return { maturity: "in_progress", reason: `${m.todos} TODO/FIXME en ~${m.lines} líneas (${density.toFixed(1)} por 1000).` };
  }
  if (m.sourceFiles > 0 && m.testFiles === 0 && m.lines < 800) {
    return { maturity: "in_progress", reason: `Tamaño reducido (~${m.lines} líneas) y sin pruebas.` };
  }
  const tests = m.testFiles > 0 ? `${m.testFiles} pruebas` : "sin pruebas";
  return { maturity: "completed", reason: `~${m.lines} líneas en ${m.sourceFiles} archivos, ${tests}, pocos pendientes.` };
}

export function analyzeModules(snap: RawSnapshot): ModuleInfo[] {
  // Un contenedor solo se expande si tiene ≥ 2 subcarpetas.
  const subdirs = new Map<string, Set<string>>();
  for (const t of snap.tree) {
    const [top, second] = t.path.split("/");
    if (second !== undefined && t.path.split("/").length >= 3 && CONTAINERS.has(top)) {
      const s = subdirs.get(top) ?? new Set();
      s.add(second);
      subdirs.set(top, s);
    }
  }
  const expandable = new Set([...subdirs.entries()].filter(([, s]) => s.size >= 2).map(([k]) => k));

  const linesByPath = new Map(snap.sourceFiles.map((f) => [f.path, f.lines]));
  const todosByModule = new Map<string, number>();
  for (const td of snap.todos) {
    const k = moduleKey(td.file, expandable);
    if (k) todosByModule.set(k, (todosByModule.get(k) ?? 0) + 1);
  }

  const acc = new Map<string, { files: number; sourceFiles: number; testFiles: number; lines: number }>();
  for (const t of snap.tree) {
    const k = moduleKey(t.path, expandable);
    if (!k) continue;
    const a = acc.get(k) ?? { files: 0, sourceFiles: 0, testFiles: 0, lines: 0 };
    a.files++;
    const ext = fileExt(t.path);
    if (LOGIC_EXT.has(ext)) {
      if (TEST_FILE_RE.test(t.path)) a.testFiles++;
      else {
        a.sourceFiles++;
        a.lines += linesByPath.get(t.path) ?? Math.round(t.size / 35);
      }
    }
    acc.set(k, a);
  }

  const modules: ModuleInfo[] = [];
  for (const [path, a] of acc) {
    const todos = todosByModule.get(path) ?? 0;
    const isDocs = DOC_MODULES.test(path.split("/").pop() ?? "");
    const hasLogic = a.sourceFiles + a.testFiles > 0;
    const sqlOnly = !hasLogic && snap.tree.some((t) => t.path.startsWith(`${path}/`) && fileExt(t.path) === "sql");
    let maturity: Maturity;
    let reason: string;
    if (sqlOnly) {
      maturity = a.files >= 5 ? "completed" : "in_progress";
      reason = `${a.files} archivos SQL/config.`;
    } else if (!hasLogic && !isDocs) {
      maturity = a.files >= 3 ? "in_progress" : "skeleton";
      reason = `${a.files} archivos sin código de lógica (configuración o recursos).`;
    } else {
      ({ maturity, reason } = classifyMaturity({ ...a, todos, isDocs }));
    }
    modules.push({ path, files: a.files, sourceFiles: a.sourceFiles, testFiles: a.testFiles, lines: a.lines, todos, maturity, reason });
  }
  return modules.sort((x, y) => y.lines - x.lines || y.files - x.files);
}
