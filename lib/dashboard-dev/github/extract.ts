import { GitHubClient, parseRepoUrl } from "./client";
import { streamRepoTarball } from "./tarball";
import type {
  DocTask,
  ManifestFile,
  RawBranch,
  RawCommit,
  RawDeployment,
  RawIssue,
  RawMilestone,
  RawPR,
  RawSnapshot,
  RepoMeta,
  SourceFileStat,
  TodoItem,
  TreeEntry,
} from "../types";

const IGNORED_DIRS = new Set([
  "node_modules", ".git", ".next", "dist", "build", "coverage", "vendor", ".turbo", ".vercel",
  "__pycache__", ".dart_tool", ".gradle", "Pods", ".venv", "venv", ".idea",
]);

const CODE_EXT = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "dart", "kt", "kts", "java", "go", "rb", "php",
  "cs", "sql", "css", "scss", "html", "vue", "svelte", "swift", "sh",
]);

const MANIFESTS: Record<string, ManifestFile["kind"]> = {
  "package.json": "package.json",
  "pubspec.yaml": "pubspec.yaml",
  "requirements.txt": "requirements.txt",
  "build.gradle": "build.gradle",
  "build.gradle.kts": "build.gradle",
  "readme.md": "README.md",
};

const MAX_TODOS = 600;
const TARBALL_BUDGET_MS = 20_000;
/** Si el tarball falló por lentitud, se evita reintentarlo durante unos minutos. */
let tarballSlowUntil = 0;
const MAX_FILE_BYTES = 300 * 1024;
const TODO_RE = /(?:\/\/|#|\/\*+|\*|--|<!--)\s*(TODO|FIXME|HACK|XXX)\b[\s:(\-]*(.*)$/;

function ext(path: string): string {
  const i = path.lastIndexOf(".");
  return i < 0 ? "" : path.slice(i + 1).toLowerCase();
}

function isIgnored(path: string): boolean {
  return path.split("/").some((p) => IGNORED_DIRS.has(p));
}

function manifestKind(path: string): ManifestFile["kind"] | null {
  const parts = path.split("/");
  const base = parts[parts.length - 1];
  const kind = MANIFESTS[base.toLowerCase()];
  if (!kind) return null;
  if (kind === "README.md") return parts.length === 1 ? kind : null; // solo el README raíz
  return parts.length <= 4 ? kind : null;
}

async function pool<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

interface GhLabel { name: string }
interface GhUser { login: string }

async function scanCode(client: GitHubClient, owner: string, name: string, branch: string, signal: AbortSignal) {
  const tree: TreeEntry[] = [];
  const manifests: ManifestFile[] = [];
  const todos: TodoItem[] = [];
  const sourceFiles: SourceFileStat[] = [];

  const wants = (path: string, size: number) =>
    !isIgnored(path) && size <= MAX_FILE_BYTES && (manifestKind(path) !== null || CODE_EXT.has(ext(path)));

  for await (const f of streamRepoTarball(client, owner, name, branch, wants, signal)) {
    if (isIgnored(f.path)) continue;
    tree.push({ path: f.path, size: f.size });
    if (!f.content) continue;
    const text = f.content.toString("utf8");
    const kind = manifestKind(f.path);
    if (kind && manifests.length < 14) manifests.push({ path: f.path, kind, content: text });
    if (!CODE_EXT.has(ext(f.path))) continue;
    const lines = text.split("\n");
    sourceFiles.push({ path: f.path, lines: lines.length });
    if (todos.length >= MAX_TODOS) continue;
    for (let i = 0; i < lines.length && todos.length < MAX_TODOS; i++) {
      const line = lines[i];
      if (line.length > 400) continue;
      const m = line.match(TODO_RE);
      if (m) todos.push({ file: f.path, line: i + 1, kind: m[1] as TodoItem["kind"], text: m[2].replace(/\*\/\s*$/, "").trim().slice(0, 200) });
    }
  }
  return { tree, manifests, todos, sourceFiles };
}

/** Plan B (tarball lento o caído): árbol por API, manifiestos por contents y TODOs por búsqueda de código. */
async function scanViaApi(client: GitHubClient, owner: string, name: string, branch: string, hasToken: boolean, warnings: string[]) {
  const data = await client.get<{ tree: { path: string; type: string; size?: number }[]; truncated: boolean }>(
    `/repos/${owner}/${name}/git/trees/${encodeURIComponent(branch)}`,
    { recursive: 1 },
  );
  const tree = data.tree
    .filter((t) => t.type === "blob" && !isIgnored(t.path))
    .map((t) => ({ path: t.path, size: t.size ?? 0 }));

  const manifestPaths = tree.filter((t) => manifestKind(t.path) !== null && t.size <= MAX_FILE_BYTES).slice(0, 10);
  const manifests = (
    await pool(manifestPaths, 5, async (t) => {
      try {
        const res = await client.get<{ content?: string }>(`/repos/${owner}/${name}/contents/${t.path}`, { ref: branch });
        return res.content
          ? ({ path: t.path, kind: manifestKind(t.path)!, content: Buffer.from(res.content, "base64").toString("utf8") } as ManifestFile)
          : null;
      } catch {
        return null;
      }
    })
  ).filter((m): m is ManifestFile => m !== null);

  // Sin el contenido no hay conteo de líneas: se estima por tamaño (~35 bytes por línea).
  const sourceFiles: SourceFileStat[] = tree
    .filter((t) => CODE_EXT.has(ext(t.path)))
    .map((t) => ({ path: t.path, lines: Math.max(1, Math.round(t.size / 35)) }));

  const todos: TodoItem[] = [];
  if (!hasToken) {
    warnings.push("La búsqueda de TODO/FIXME por API requiere GITHUB_TOKEN; no se listan comentarios pendientes.");
  } else {
    const seen = new Set<string>();
    try {
      for (const kw of ["TODO", "FIXME", "HACK"]) {
        for (let page = 1; page <= 3; page++) {
          const res = await client.searchCode(`${kw} repo:${owner}/${name}`, page);
          for (const item of res.items) {
            if (isIgnored(item.path) || !CODE_EXT.has(ext(item.path))) continue;
            for (const tm of item.text_matches ?? []) {
              for (const line of tm.fragment.split("\n")) {
                const m = line.match(TODO_RE);
                if (!m) continue;
                const text = m[2].replace(/\*\/\s*$/, "").trim().slice(0, 200);
                const key = `${item.path}|${m[1]}|${text}`;
                if (seen.has(key) || todos.length >= MAX_TODOS) continue;
                seen.add(key);
                todos.push({ file: item.path, line: 0, kind: m[1] as TodoItem["kind"], text });
              }
            }
          }
          if (res.items.length < 100) break;
        }
      }
    } catch (e) {
      warnings.push(`Búsqueda de TODO/FIXME no disponible: ${(e as Error).message}`);
    }
  }
  return { tree, manifests, todos, sourceFiles, treeTruncated: data.truncated };
}

const DOC_TASK_FILES = /^(pendientes|roadmap|todo|backlog|tareas)\.md$/i;
const CHECKBOX_RE = /^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/;

/** Lista de pendientes documentada en markdown de la raíz (casillas - [ ] / - [x]). */
async function fetchDocTasks(client: GitHubClient, owner: string, name: string, branch: string, tree: TreeEntry[]): Promise<DocTask[]> {
  const files = tree.filter((t) => !t.path.includes("/") && DOC_TASK_FILES.test(t.path) && t.size <= 900 * 1024).slice(0, 3);
  const out: DocTask[] = [];
  for (const f of files) {
    try {
      const res = await client.get<{ content?: string }>(`/repos/${owner}/${name}/contents/${f.path}`, { ref: branch });
      if (!res.content) continue;
      Buffer.from(res.content, "base64").toString("utf8").split("\n").forEach((line, i) => {
        const m = line.match(CHECKBOX_RE);
        if (m) out.push({ file: f.path, line: i + 1, text: m[2].replace(/[*_`]/g, "").trim().slice(0, 160), done: m[1] !== " " });
      });
    } catch {
      /* archivo ilegible: se omite */
    }
  }
  return out;
}

/** docs/estado-proyecto.json: las etapas del proyecto, mantenidas a mano en el repositorio. */
async function fetchEstadoProyecto(client: GitHubClient, owner: string, name: string, branch: string): Promise<string | null> {
  try {
    const res = await client.get<{ content?: string }>(`/repos/${owner}/${name}/contents/docs/estado-proyecto.json`, { ref: branch });
    return res.content ? Buffer.from(res.content, "base64").toString("utf8") : null;
  } catch {
    return null;
  }
}

async function fetchNpmLatest(manifests: ManifestFile[]): Promise<Record<string, string>> {
  const names = new Set<string>();
  for (const m of manifests) {
    if (m.kind !== "package.json") continue;
    try {
      const pkg = JSON.parse(m.content) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
      Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).forEach((n) => names.add(n));
    } catch {
      /* package.json inválido */
    }
  }
  const list = [...names].slice(0, 90);
  const out: Record<string, string> = {};
  await pool(list, 8, async (n) => {
    try {
      const res = await fetch(`https://registry.npmjs.org/${n.replace("/", "%2F")}/latest`, {
        signal: AbortSignal.timeout(6000),
        headers: { Accept: "application/json" },
      });
      if (res.ok) out[n] = ((await res.json()) as { version: string }).version;
    } catch {
      /* sin red: se omite el paquete */
    }
  });
  return out;
}

export interface ExtractOptions {
  repoUrl: string;
  token?: string;
}

/** Servicio de extracción: URL del repo + token → instantánea cruda del repositorio. */
export async function extractSnapshot({ repoUrl, token }: ExtractOptions): Promise<RawSnapshot> {
  const { owner, name } = parseRepoUrl(repoUrl);
  const client = new GitHubClient(token || undefined);
  const warnings: string[] = [];

  const meta = await client.get<{
    full_name: string; description: string | null; html_url: string; default_branch: string;
    language: string | null; stargazers_count: number; private: boolean; created_at: string;
    pushed_at: string; open_issues_count: number;
  }>(`/repos/${owner}/${name}`);
  const repo: RepoMeta = {
    fullName: meta.full_name, description: meta.description, htmlUrl: meta.html_url,
    defaultBranch: meta.default_branch, language: meta.language, stars: meta.stargazers_count,
    isPrivate: meta.private, createdAt: meta.created_at, pushedAt: meta.pushed_at,
    openIssuesCount: meta.open_issues_count,
  };
  const base = `/repos/${owner}/${name}`;

  const optional = async <T,>(label: string, p: Promise<T>, fallback: T): Promise<T> => {
    try {
      return await p;
    } catch (e) {
      warnings.push(`${label}: ${(e as Error).message}`);
      return fallback;
    }
  };

  let scanMode: RawSnapshot["scanMode"] = "tarball";
  const scanRepo = async () => {
    if (Date.now() >= tarballSlowUntil) {
      try {
        return { ...(await scanCode(client, owner, name, repo.defaultBranch, AbortSignal.timeout(TARBALL_BUDGET_MS))), treeTruncated: false };
      } catch (e) {
        tarballSlowUntil = Date.now() + 10 * 60_000;
        warnings.push(`Descarga del código no disponible (${(e as Error).message}); se usó la API de GitHub con datos aproximados.`);
      }
    }
    scanMode = "api";
    return scanViaApi(client, owner, name, repo.defaultBranch, Boolean(token), warnings);
  };

  const [code, commitsRes, prsRes, issuesRes, milestonesRes, branchesRes, deploysRes] = await Promise.all([
    scanRepo(),
    client.paginate<{ sha: string; author: GhUser | null; commit: { message: string; author: { name: string; date: string } } }>(
      `${base}/commits`, { sha: repo.defaultBranch }, 10,
    ),
    optional("PRs", client.paginate<{
      number: number; title: string; html_url: string; state: "open" | "closed"; draft: boolean;
      created_at: string; closed_at: string | null; merged_at: string | null; user: GhUser | null;
      head: { ref: string }; labels: GhLabel[];
    }>(`${base}/pulls`, { state: "all", sort: "created", direction: "desc" }, 5), { items: [], truncated: false }),
    optional("Issues", client.paginate<{
      number: number; title: string; html_url: string; state: "open" | "closed"; created_at: string;
      closed_at: string | null; labels: (GhLabel | string)[]; milestone: { title: string } | null;
      assignees: GhUser[]; pull_request?: unknown;
    }>(`${base}/issues`, { state: "all", sort: "created", direction: "desc" }, 3), { items: [], truncated: false }),
    optional("Milestones", client.paginate<{
      title: string; html_url: string; state: "open" | "closed"; open_issues: number; closed_issues: number; due_on: string | null;
    }>(`${base}/milestones`, { state: "all" }, 1), { items: [], truncated: false }),
    optional("Ramas", client.paginate<{ name: string }>(`${base}/branches`, {}, 2), { items: [], truncated: false }),
    optional("Deployments", client.paginate<{ id: number; environment: string; created_at: string; sha: string }>(`${base}/deployments`, {}, 5), { items: [], truncated: false }),
  ]);

  const commits: RawCommit[] = commitsRes.items.map((c) => ({
    sha: c.sha, date: c.commit.author.date, author: c.author?.login ?? c.commit.author.name, message: c.commit.message.split("\n")[0],
  }));
  if (commitsRes.truncated) warnings.push("Historial de commits truncado a los 1000 más recientes.");

  const prs: RawPR[] = prsRes.items.map((p) => ({
    number: p.number, title: p.title, url: p.html_url, state: p.state, draft: p.draft, createdAt: p.created_at,
    closedAt: p.closed_at, mergedAt: p.merged_at, author: p.user?.login ?? "desconocido", headRef: p.head.ref,
    labels: p.labels.map((l) => l.name),
  }));
  if (prsRes.truncated) warnings.push("PRs truncados a los 500 más recientes.");

  const issues: RawIssue[] = issuesRes.items
    .filter((i) => !i.pull_request)
    .map((i) => ({
      number: i.number, title: i.title, url: i.html_url, state: i.state, createdAt: i.created_at, closedAt: i.closed_at,
      labels: i.labels.map((l) => (typeof l === "string" ? l : l.name)), milestone: i.milestone?.title ?? null,
      assignees: i.assignees.map((a) => a.login),
    }));

  const milestones: RawMilestone[] = milestonesRes.items.map((m) => ({
    title: m.title, url: m.html_url, state: m.state, openIssues: m.open_issues, closedIssues: m.closed_issues, dueOn: m.due_on,
  }));

  const deployments: RawDeployment[] = deploysRes.items.map((d) => ({ id: d.id, environment: d.environment, createdAt: d.created_at, sha: d.sha ?? "" }));

  // Ramas: cuántos commits llevan por delante de la rama principal y cuándo fue el último.
  const candidates = branchesRes.items.map((b) => b.name).filter((n) => n !== repo.defaultBranch).slice(0, 30);
  const branches: RawBranch[] = await pool(candidates, 5, async (branch) => {
    try {
      const [cmp, br] = await Promise.all([
        client.get<{ ahead_by: number }>(`${base}/compare/${encodeURIComponent(repo.defaultBranch)}...${encodeURIComponent(branch)}`, { per_page: 1 }),
        client.get<{ commit: { commit: { committer: { date: string } } } }>(`${base}/branches/${encodeURIComponent(branch)}`),
      ]);
      return { name: branch, aheadBy: cmp.ahead_by, lastCommitDate: br.commit.commit.committer.date };
    } catch {
      return { name: branch, aheadBy: null, lastCommitDate: null };
    }
  });

  const [npmLatest, docTasks, estadoProyectoRaw] = await Promise.all([
    fetchNpmLatest(code.manifests),
    fetchDocTasks(client, owner, name, repo.defaultBranch, code.tree),
    fetchEstadoProyecto(client, owner, name, repo.defaultBranch),
  ]);
  if (code.manifests.some((m) => m.kind === "package.json") && Object.keys(npmLatest).length === 0) {
    warnings.push("No se pudo consultar el registro de npm: se omite el chequeo de dependencias desactualizadas.");
  }

  return {
    repo,
    tree: code.tree,
    treeTruncated: code.treeTruncated,
    manifests: code.manifests,
    commits,
    commitsTruncated: commitsRes.truncated,
    prs,
    issues,
    milestones,
    branches,
    deployments,
    todos: code.todos,
    docTasks,
    estadoProyectoRaw,
    sourceFiles: code.sourceFiles,
    scanMode,
    npmLatest,
    warnings,
    fetchedAt: new Date().toISOString(),
  };
}
