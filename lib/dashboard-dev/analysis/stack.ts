import type { ManifestFile, RawSnapshot, StackAnalysis, TechCard, TechCategory, TechItem } from "../types";
import { fileExt, TEST_FILE_RE } from "./util";

interface Rule {
  match: RegExp;
  category: TechCategory;
  label: string;
}

// Reglas por nombre de paquete (npm). El primer acierto gana.
const NPM_RULES: Rule[] = [
  { match: /^next$/, category: "Frontend", label: "Next.js" },
  { match: /^react$/, category: "Frontend", label: "React" },
  { match: /^vue$/, category: "Frontend", label: "Vue" },
  { match: /^svelte$/, category: "Frontend", label: "Svelte" },
  { match: /^@angular\/core$/, category: "Frontend", label: "Angular" },
  { match: /^tailwindcss$/, category: "Frontend", label: "Tailwind CSS" },
  { match: /^lucide-react$/, category: "Frontend", label: "Lucide Icons" },
  { match: /^recharts$/, category: "Frontend", label: "Recharts" },
  { match: /^framer-motion$|^motion$/, category: "Frontend", label: "Framer Motion" },
  { match: /^@radix-ui\//, category: "Frontend", label: "Radix UI" },
  { match: /^@tanstack\/react-query$/, category: "Frontend", label: "TanStack Query" },
  { match: /^zustand$/, category: "Frontend", label: "Zustand" },
  { match: /^react-hook-form$/, category: "Frontend", label: "React Hook Form" },
  { match: /^express$/, category: "Backend", label: "Express" },
  { match: /^fastify$/, category: "Backend", label: "Fastify" },
  { match: /^@nestjs\/core$/, category: "Backend", label: "NestJS" },
  { match: /^hono$/, category: "Backend", label: "Hono" },
  { match: /^zod$/, category: "Backend", label: "Zod (validación)" },
  { match: /^next-auth$|^@auth\/core$/, category: "Backend", label: "Auth.js (NextAuth)" },
  { match: /^jsonwebtoken$|^jose$/, category: "Backend", label: "JWT" },
  { match: /^@supabase\/(supabase-js|ssr)$/, category: "Base de datos", label: "Supabase" },
  { match: /^@prisma\/client$|^prisma$/, category: "Base de datos", label: "Prisma" },
  { match: /^drizzle-orm$/, category: "Base de datos", label: "Drizzle ORM" },
  { match: /^pg$|^postgres$|^@vercel\/postgres$/, category: "Base de datos", label: "PostgreSQL (driver)" },
  { match: /^mysql2?$/, category: "Base de datos", label: "MySQL" },
  { match: /^mongoose$|^mongodb$/, category: "Base de datos", label: "MongoDB" },
  { match: /^firebase(-admin)?$/, category: "Base de datos", label: "Firebase" },
  { match: /^ioredis$|^redis$|^@upstash\/redis$/, category: "Base de datos", label: "Redis" },
  { match: /^openai$/, category: "APIs externas", label: "OpenAI API" },
  { match: /^@anthropic-ai\/sdk$/, category: "APIs externas", label: "Anthropic API" },
  { match: /^stripe$|^@stripe\//, category: "APIs externas", label: "Stripe" },
  { match: /^twilio$/, category: "APIs externas", label: "Twilio" },
  { match: /^resend$|^nodemailer$|^@sendgrid\/mail$/, category: "APIs externas", label: "Correo transaccional" },
  { match: /^googleapis$|^@googleapis\//, category: "APIs externas", label: "Google APIs" },
  { match: /^@microsoft\/microsoft-graph-client$|^@azure\//, category: "APIs externas", label: "Microsoft / Azure" },
  { match: /^@aws-sdk\/|^aws-sdk$/, category: "APIs externas", label: "AWS SDK" },
  { match: /^@sentry\//, category: "APIs externas", label: "Sentry" },
  { match: /^@vercel\/(blob|analytics|speed-insights|kv)$/, category: "Infraestructura", label: "Servicios Vercel" },
  { match: /^typescript$/, category: "Calidad", label: "TypeScript" },
  { match: /^vitest$/, category: "Calidad", label: "Vitest" },
  { match: /^jest$/, category: "Calidad", label: "Jest" },
  { match: /^@playwright\/test$|^playwright$/, category: "Calidad", label: "Playwright" },
  { match: /^cypress$/, category: "Calidad", label: "Cypress" },
  { match: /^eslint$/, category: "Calidad", label: "ESLint" },
  { match: /^prettier$/, category: "Calidad", label: "Prettier" },
  { match: /^@testing-library\//, category: "Calidad", label: "Testing Library" },
];

const PY_RULES: Rule[] = [
  { match: /^django$/i, category: "Backend", label: "Django" },
  { match: /^flask$/i, category: "Backend", label: "Flask" },
  { match: /^fastapi$/i, category: "Backend", label: "FastAPI" },
  { match: /^(sqlalchemy|psycopg2(-binary)?|asyncpg)$/i, category: "Base de datos", label: "SQL (Python)" },
  { match: /^pymongo$/i, category: "Base de datos", label: "MongoDB" },
  { match: /^(openai|anthropic)$/i, category: "APIs externas", label: "API de LLM" },
  { match: /^(requests|httpx)$/i, category: "APIs externas", label: "Cliente HTTP" },
  { match: /^pytest$/i, category: "Calidad", label: "pytest" },
];

const DART_RULES: Rule[] = [
  { match: /^flutter$/, category: "Frontend", label: "Flutter" },
  { match: /^(supabase_flutter|firebase_core|cloud_firestore|sqflite|drift)$/, category: "Base de datos", label: "Datos (Flutter)" },
  { match: /^(dio|http|retrofit)$/, category: "APIs externas", label: "Cliente HTTP (Dart)" },
  { match: /^(flutter_test|mockito|integration_test)$/, category: "Calidad", label: "Pruebas (Flutter)" },
];

function addTech(map: Map<TechCategory, Map<string, TechItem>>, category: TechCategory, item: TechItem) {
  const m = map.get(category) ?? new Map<string, TechItem>();
  if (!m.has(item.name)) m.set(item.name, item);
  map.set(category, m);
}

function cleanVersion(v: string): string {
  return v.replace(/^[\^~>=<\s]+/, "");
}

export interface ParsedDeps {
  deps: Record<string, string>;
  devDeps: Record<string, string>;
  workspaces: boolean;
}

export function parsePackageJson(m: ManifestFile): ParsedDeps | null {
  try {
    const p = JSON.parse(m.content) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      workspaces?: unknown;
    };
    return { deps: p.dependencies ?? {}, devDeps: p.devDependencies ?? {}, workspaces: Boolean(p.workspaces) };
  } catch {
    return null;
  }
}

function parseRequirements(content: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of content.split("\n")) {
    const m = line.trim().match(/^([A-Za-z0-9_.-]+)\s*(?:[=<>~!]=?\s*([\w.*]+))?/);
    if (m && !line.trim().startsWith("#") && !line.trim().startsWith("-")) out[m[1]] = m[2] ?? "";
  }
  return out;
}

function parsePubspec(content: string): Record<string, string> {
  const out: Record<string, string> = {};
  let inDeps = false;
  for (const line of content.split("\n")) {
    if (/^(dependencies|dev_dependencies):/.test(line)) {
      inDeps = true;
      continue;
    }
    if (/^\S/.test(line)) inDeps = false;
    const m = inDeps && line.match(/^\s{2}([a-z0-9_]+):\s*(.*)$/);
    if (m) out[m[1]] = cleanVersion(m[2].trim());
  }
  return out;
}

function readmeExcerpt(content: string): string | null {
  const para = content
    .split(/\n\s*\n/)
    .map((p) => p.replace(/[#>*`_\[\]]/g, "").replace(/\(https?:[^)]*\)/g, "").trim())
    .find((p) => p.length > 40 && !p.startsWith("!["));
  return para ? para.replace(/\s+/g, " ").slice(0, 320) : null;
}

const LANG_BY_EXT: Record<string, string> = {
  ts: "TypeScript", tsx: "TypeScript", js: "JavaScript", jsx: "JavaScript", mjs: "JavaScript", py: "Python",
  dart: "Dart", kt: "Kotlin", java: "Java", go: "Go", rb: "Ruby", php: "PHP", cs: "C#", sql: "SQL", swift: "Swift", vue: "Vue", svelte: "Svelte",
};

export function analyzeStack(snap: RawSnapshot): StackAnalysis {
  const map = new Map<TechCategory, Map<string, TechItem>>();
  const architecture: string[] = [];
  let dependencyCount = 0;
  let workspaces = false;

  for (const m of snap.manifests) {
    if (m.kind === "package.json") {
      const p = parsePackageJson(m);
      if (!p) continue;
      workspaces ||= p.workspaces;
      const all = { ...p.devDeps, ...p.deps };
      dependencyCount += Object.keys(all).length;
      for (const [name, version] of Object.entries(all)) {
        const rule = NPM_RULES.find((r) => r.match.test(name));
        if (rule) addTech(map, rule.category, { name: rule.label, version: cleanVersion(version), source: m.path });
      }
    } else if (m.kind === "requirements.txt" || m.kind === "pubspec.yaml") {
      const deps = m.kind === "requirements.txt" ? parseRequirements(m.content) : parsePubspec(m.content);
      const rules = m.kind === "requirements.txt" ? PY_RULES : DART_RULES;
      dependencyCount += Object.keys(deps).length;
      for (const [name, version] of Object.entries(deps)) {
        const rule = rules.find((r) => r.match.test(name));
        if (rule) addTech(map, rule.category, { name: rule.label, version: version || undefined, source: m.path });
      }
      if (m.kind === "pubspec.yaml" && /^flutter:/m.test(m.content)) addTech(map, "Frontend", { name: "Flutter", source: m.path });
    } else if (m.kind === "build.gradle") {
      const c = m.content;
      if (/org\.springframework\.boot/.test(c)) addTech(map, "Backend", { name: "Spring Boot", source: m.path });
      if (/com\.android\.(application|library)/.test(c)) addTech(map, "Frontend", { name: "Android (Gradle)", source: m.path });
      if (/retrofit|okhttp/.test(c)) addTech(map, "APIs externas", { name: "Retrofit / OkHttp", source: m.path });
      if (/androidx\.room|firebase/.test(c)) addTech(map, "Base de datos", { name: "Room / Firebase", source: m.path });
      if (/junit|mockito/.test(c)) addTech(map, "Calidad", { name: "JUnit", source: m.path });
      dependencyCount += (c.match(/(implementation|api|compileOnly|testImplementation)\s*[("']/g) ?? []).length;
    }
  }

  const paths = snap.tree.map((t) => t.path);
  const has = (re: RegExp) => paths.some((p) => re.test(p));

  const migrations = paths.filter((p) => /(^|\/)supabase\/migrations\/.+\.sql$/.test(p)).length;
  if (migrations) {
    addTech(map, "Base de datos", { name: "PostgreSQL (Supabase)", version: `${migrations} migraciones`, source: "supabase/migrations" });
    architecture.push(`Esquema de base de datos versionado: ${migrations} migraciones SQL en supabase/migrations.`);
  }
  if (has(/(^|\/)supabase\/functions\//)) addTech(map, "Backend", { name: "Supabase Edge Functions", source: "supabase/functions" });

  const apiRoutes = paths.filter((p) => /(^|\/)app\/.*\/?route\.(ts|js)$/.test(p) || /(^|\/)pages\/api\//.test(p)).length;
  if (apiRoutes) {
    addTech(map, "Backend", { name: "Next.js API Routes", version: `${apiRoutes} rutas`, source: "app/**/route.ts" });
    architecture.push(`API propia dentro de Next.js: ${apiRoutes} rutas (route.ts).`);
  }
  if (has(/(^|\/)app\/.*layout\.(tsx|jsx)$/)) architecture.push("Next.js con App Router (carpeta app/ con layouts).");
  else if (has(/(^|\/)pages\/_app\./)) architecture.push("Next.js con Pages Router.");

  if (has(/(^|\/)vercel\.json$/)) addTech(map, "Infraestructura", { name: "Vercel", source: "vercel.json" });
  if (has(/(^|\/)Dockerfile$/)) addTech(map, "Infraestructura", { name: "Docker", source: "Dockerfile" });
  if (has(/^\.github\/workflows\//)) addTech(map, "Infraestructura", { name: "GitHub Actions", source: ".github/workflows" });
  if (has(/(^|\/)turbo\.json$/)) addTech(map, "Infraestructura", { name: "Turborepo", source: "turbo.json" });
  if (snap.deployments.length) addTech(map, "Infraestructura", { name: "Despliegues GitHub", version: `${snap.deployments.length}+`, source: "API deployments" });

  const tops = new Set(paths.map((p) => p.split("/")[0]));
  if (workspaces || (tops.has("apps") && tops.has("packages"))) architecture.push("Monorepo con múltiples aplicaciones/paquetes.");
  else if (tops.has("apps")) architecture.push("Carpeta apps/ con aplicaciones separadas dentro del repositorio.");

  const testFiles = paths.filter((p) => TEST_FILE_RE.test(p) && fileExt(p) !== "md").length;
  architecture.push(testFiles ? `${testFiles} archivos de pruebas.` : "No hay archivos de pruebas automatizadas.");

  const readme = snap.manifests.find((m) => m.kind === "README.md");

  // Lenguajes por bytes de código.
  const bytesByLang = new Map<string, number>();
  for (const t of snap.tree) {
    const lang = LANG_BY_EXT[fileExt(t.path)];
    if (lang) bytesByLang.set(lang, (bytesByLang.get(lang) ?? 0) + t.size);
  }
  const languages = [...bytesByLang.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([l]) => l);

  const order: TechCategory[] = ["Frontend", "Backend", "Base de datos", "APIs externas", "Infraestructura", "Calidad"];
  const cards: TechCard[] = order.map((category) => ({ category, items: [...(map.get(category)?.values() ?? [])] }));

  return {
    cards,
    languages,
    architecture,
    manifestsFound: snap.manifests.map((m) => m.path),
    readmeExcerpt: readme ? readmeExcerpt(readme.content) : null,
    dependencyCount,
  };
}
