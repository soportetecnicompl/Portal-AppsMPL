// Tipos compartidos entre el servicio de extracción, el análisis y la interfaz.

export interface RepoRef {
  owner: string;
  name: string;
}

// ───────────── Datos crudos (salida del servicio de extracción) ─────────────

export interface RepoMeta {
  fullName: string;
  description: string | null;
  htmlUrl: string;
  defaultBranch: string;
  language: string | null;
  stars: number;
  isPrivate: boolean;
  createdAt: string;
  pushedAt: string;
  openIssuesCount: number;
}

export interface TreeEntry {
  path: string;
  size: number;
}

export interface ManifestFile {
  path: string;
  kind: "package.json" | "pubspec.yaml" | "requirements.txt" | "build.gradle" | "README.md";
  content: string;
}

export interface RawCommit {
  sha: string;
  date: string;
  author: string;
  message: string;
}

export interface RawPR {
  number: number;
  title: string;
  url: string;
  state: "open" | "closed";
  draft: boolean;
  createdAt: string;
  closedAt: string | null;
  mergedAt: string | null;
  author: string;
  headRef: string;
  labels: string[];
}

export interface RawIssue {
  number: number;
  title: string;
  url: string;
  state: "open" | "closed";
  createdAt: string;
  closedAt: string | null;
  labels: string[];
  milestone: string | null;
  assignees: string[];
}

export interface RawMilestone {
  title: string;
  url: string;
  state: "open" | "closed";
  openIssues: number;
  closedIssues: number;
  dueOn: string | null;
}

export interface RawBranch {
  name: string;
  /** Commits por delante de la rama por defecto (0 = ya integrada). */
  aheadBy: number | null;
  lastCommitDate: string | null;
}

export interface RawDeployment {
  id: number;
  environment: string;
  createdAt: string;
  sha: string;
}

export interface TodoItem {
  file: string;
  line: number;
  kind: "TODO" | "FIXME" | "HACK" | "XXX";
  text: string;
}

export interface DocTask {
  file: string;
  line: number;
  text: string;
  done: boolean;
}

export interface SourceFileStat {
  path: string;
  lines: number;
}

export interface RawSnapshot {
  repo: RepoMeta;
  tree: TreeEntry[];
  treeTruncated: boolean;
  manifests: ManifestFile[];
  commits: RawCommit[];
  commitsTruncated: boolean;
  prs: RawPR[];
  issues: RawIssue[];
  milestones: RawMilestone[];
  branches: RawBranch[];
  deployments: RawDeployment[];
  todos: TodoItem[];
  /** Casillas "- [ ]" de PENDIENTES.md / ROADMAP.md / TODO.md en la raíz. */
  docTasks: DocTask[];
  /** Contenido de docs/estado-proyecto.json (etapas del proyecto), si existe. */
  estadoProyectoRaw: string | null;
  sourceFiles: SourceFileStat[];
  /** "tarball": líneas y TODOs exactos. "api": líneas estimadas por tamaño y TODOs vía búsqueda de código. */
  scanMode: "tarball" | "api";
  /** Versiones más recientes en npm por paquete (si hubo red). */
  npmLatest: Record<string, string>;
  warnings: string[];
  fetchedAt: string;
}

// ───────────── Análisis (lo que consume la interfaz) ─────────────

export type Severity = "critical" | "high" | "medium" | "low";
export type Maturity = "completed" | "in_progress" | "skeleton";
export type TechCategory = "Frontend" | "Backend" | "Base de datos" | "APIs externas" | "Infraestructura" | "Calidad";

export interface TechItem {
  name: string;
  version?: string;
  source: string;
}

export interface TechCard {
  category: TechCategory;
  items: TechItem[];
}

export interface StackAnalysis {
  cards: TechCard[];
  languages: string[];
  architecture: string[];
  manifestsFound: string[];
  readmeExcerpt: string | null;
  dependencyCount: number;
}

export interface ModuleInfo {
  path: string;
  files: number;
  sourceFiles: number;
  testFiles: number;
  lines: number;
  todos: number;
  maturity: Maturity;
  reason: string;
}

export interface DebtAlert {
  id: string;
  kind: "sin-tests" | "todo-critico" | "dependencia" | "archivo-grande" | "infra";
  severity: Severity;
  title: string;
  detail: string;
}

export interface OutdatedDep {
  name: string;
  current: string;
  latest: string;
  gap: "major" | "minor" | "patch";
}

export type Light = "healthy" | "at_risk" | "critical";

export interface HealthAnalysis {
  light: Light;
  reasons: string[];
  lastCommitDaysAgo: number | null;
  commitsLast14d: number;
  commitsLast28d: number;
  openBugs: number;
  stalePRs: number;
}

export interface ProgressAnalysis {
  globalPct: number;
  issuesPct: number | null;
  modulesPct: number;
  issuesClosed: number;
  issuesTotal: number;
  modulesCompleted: number;
  modulesInProgress: number;
  modulesSkeleton: number;
  mode: "issues" | "prs";
}

export interface WeekPoint {
  week: string; // lunes ISO (YYYY-MM-DD)
  label: string; // dd/mm
  commits: number;
  deploys: number;
  feat: number;
  fix: number;
  other: number;
  scope: number;
  done: number;
  remaining: number;
  ideal: number | null;
  opened: number;
  closed: number;
}

export interface Projection {
  workUnit: "issues" | "PRs";
  remaining: number;
  /** De qué se compone el pendiente proyectado. */
  breakdown: { items: number; branches: number; docTasks: number; criticalTodos: number };
  closedPerWeek: number;
  openedPerWeek: number;
  netPerWeek: number;
  weeksToFinish: number | null;
  etaDate: string | null;
  confidence: "alta" | "media" | "baja";
  note: string;
  /** Pendientes esperados semana a semana (k = 0 es hoy). */
  series: { label: string; projected: number }[];
}

export interface KpiAnalysis {
  weeks: WeekPoint[];
  commitsPerWeekAvg: number;
  deploysPerWeekAvg: number;
  deploysSource: "production" | "all-deployments" | "merged-prs";
  cycleTimeHoursAvg: number | null;
  cycleTimeHoursMedian: number | null;
  mergedPRsCount: number;
  featCount: number;
  fixCount: number;
  otherCount: number;
  fixFeatRatio: number | null;
  authors: { name: string; commits: number }[];
  prs: { open: number; closed: number; merged: number };
  projection: Projection;
}

export type RoadmapLane = "now" | "next" | "backlog";

export interface RoadmapItem {
  id: string;
  type: "issue" | "pr" | "branch" | "todo";
  title: string;
  url?: string;
  meta: string[];
  lane: RoadmapLane;
}

export interface RoadmapAnalysis {
  lanes: Record<RoadmapLane, RoadmapItem[]>;
  totals: Record<RoadmapLane, number>;
}

export interface Analysis {
  repo: RepoMeta;
  fetchedAt: string;
  warnings: string[];
  scanMode: "tarball" | "api";
  stack: StackAnalysis;
  modules: ModuleInfo[];
  debt: { alerts: DebtAlert[]; outdated: OutdatedDep[]; todoTotal: number; fixmeTotal: number; criticalTodos: number };
  progress: ProgressAnalysis;
  health: HealthAnalysis;
  kpis: KpiAnalysis;
  roadmap: RoadmapAnalysis;
  milestones: RawMilestone[];
  proyecto: ProyectoAnalysis;
}

// ───────────── Estado del proyecto (etapas, PERT, tiempo, producción) ─────────────

export type EtapaEstado = "hecho" | "en-curso" | "pendiente";

export interface EtapaCalc {
  id: string;
  nombre: string;
  descripcion: string;
  estado: EtapaEstado;
  avance: number;
  depende: string[];
  /** Fechas (YYYY-MM-DD) reales o, en lo pendiente, proyectadas desde hoy. */
  inicio: string | null;
  fin: string | null;
  proyectada: boolean;
  prsTotal: number;
  estimacion: { o: number; m: number; p: number } | null;
  esperado: number | null;
  sigma: number | null;
  holgura: number | null;
  critica: boolean;
}

export interface ProyectoAnalysis {
  definido: boolean;
  nombre: string;
  inicio: string | null;
  diasTranscurridos: number;
  avancePct: number;
  etapas: EtapaCalc[];
  pert: { diasEsperados: number; sigma: number; rutaCritica: string[]; fechaEsperada: string | null; fechaPesimista: string | null } | null;
  ordenTrabajo: string[];
  tiempo: { commits: number; prsMergeados: number; diasActivos: number; horasEstimadas: number };
  prsPorModulo: { modulo: string; total: number; mergeados: number; abiertos: number; ultimo: string | null }[];
  produccion: {
    sha: string;
    fecha: string;
    /** false si el sha de producción ya no está en el historial leído. */
    conocido: boolean;
    pendientes: { sha: string; message: string; date: string }[];
    prsRecientes: { number: number; title: string; url: string; mergedAt: string; enProduccion: boolean }[];
  } | null;
  avisos: string[];
}

// ───────────── Reporte ejecutivo ─────────────

export interface ExecutiveReport {
  generatedBy: "llm" | "heuristic";
  model?: string;
  diagnostico: string;
  riesgos: { titulo: string; detalle: string; severidad: Severity }[];
  pasos: { titulo: string; detalle: string }[];
}
