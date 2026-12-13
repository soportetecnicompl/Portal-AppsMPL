import { afterEach, describe, expect, it, vi } from "vitest";
import { analyzeKpis } from "@/lib/dashboard-dev/analysis/kpis";
import { classifyMaturity } from "@/lib/dashboard-dev/analysis/modules";
import { commitKind, isMergeCommit } from "@/lib/dashboard-dev/analysis/util";
import { parseRepoUrl } from "@/lib/dashboard-dev/github/client";
import { readTar } from "@/lib/dashboard-dev/github/tarball";
import { generateWithLlm } from "@/lib/dashboard-dev/report/llm";
import { parseReport } from "@/lib/dashboard-dev/report/report";
import type { RawSnapshot } from "@/lib/dashboard-dev/types";

// ───── helpers ─────
function tarHeader(name: string, size: number, type = "0"): Buffer {
  const h = Buffer.alloc(512);
  h.write(name, 0, "utf8");
  h.write(size.toString(8).padStart(11, "0") + "\0", 124, "ascii");
  h.write(type, 156, "ascii");
  return h;
}
function tarFile(name: string, content: string): Buffer {
  const body = Buffer.from(content);
  const pad = Buffer.alloc((512 - (body.length % 512)) % 512);
  return Buffer.concat([tarHeader(name, body.length), body, pad]);
}
async function* chunks(buf: Buffer, size: number) {
  for (let i = 0; i < buf.length; i += size) yield buf.subarray(i, i + size);
}

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-03T12:00:00Z");
const iso = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString();

function snapshot(partial: Partial<RawSnapshot>): RawSnapshot {
  return {
    repo: { fullName: "o/r", description: null, htmlUrl: "", defaultBranch: "main", language: null, stars: 0, isPrivate: false, createdAt: iso(100), pushedAt: iso(0), openIssuesCount: 0 },
    tree: [], treeTruncated: false, manifests: [], commits: [], commitsTruncated: false, prs: [], issues: [], milestones: [],
    branches: [], deployments: [], todos: [], docTasks: [], estadoProyectoRaw: null, sourceFiles: [], scanMode: "tarball", npmLatest: {}, warnings: [], fetchedAt: iso(0),
    ...partial,
  };
}

describe("lector tar", () => {
  it("devuelve contenido solo de lo pedido y quita el directorio raíz", async () => {
    const tar = Buffer.concat([
      tarHeader("pax_global_header", 0, "g"),
      tarFile("owner-repo-abc/package.json", '{"name":"x"}'),
      tarFile("owner-repo-abc/src/big.bin", "x".repeat(1500)),
      tarFile("owner-repo-abc/src/a.ts", "// TODO: algo\n"),
      Buffer.alloc(1024),
    ]);
    const seen: Record<string, string | null> = {};
    // trozos de 100 bytes: fuerza cortes en mitad de cabeceras y cuerpos
    for await (const f of readTar(chunks(tar, 100), (p) => p.endsWith(".json") || p.endsWith(".ts"))) {
      seen[f.path] = f.content ? f.content.toString() : null;
    }
    expect(seen).toEqual({ "package.json": '{"name":"x"}', "src/big.bin": null, "src/a.ts": "// TODO: algo\n" });
  });
});

describe("utilidades", () => {
  it("acepta distintos formatos de URL", () => {
    expect(parseRepoUrl("https://github.com/a/b.git")).toEqual({ owner: "a", name: "b" });
    expect(parseRepoUrl("git@github.com:a/b.git")).toEqual({ owner: "a", name: "b" });
    expect(parseRepoUrl("a/b")).toEqual({ owner: "a", name: "b" });
    expect(() => parseRepoUrl("???")).toThrow();
  });
  it("clasifica commits convencionales y merges", () => {
    expect(commitKind("feat(ui): botón")).toBe("feat");
    expect(commitKind("fix!: algo")).toBe("fix");
    expect(commitKind("chore: x")).toBe("other");
    expect(isMergeCommit("Merge pull request #1 from a/b")).toBe(true);
  });
  it("madurez de módulos", () => {
    const base = { testFiles: 0, todos: 0, isDocs: false, files: 10 };
    expect(classifyMaturity({ ...base, sourceFiles: 2, lines: 400 }).maturity).toBe("skeleton");
    expect(classifyMaturity({ ...base, sourceFiles: 10, lines: 2000, todos: 30 }).maturity).toBe("in_progress");
    expect(classifyMaturity({ ...base, sourceFiles: 10, lines: 2000, testFiles: 4 }).maturity).toBe("completed");
  });
});

describe("KPIs y proyección", () => {
  it("proyecta con el ritmo de las últimas 4 semanas", () => {
    // 8 PRs cerrados en las últimas 4 semanas (2 por semana) y 6 abiertos → 3 semanas
    const closed = Array.from({ length: 8 }, (_, i) => ({
      number: i + 1, title: "t", url: "", state: "closed" as const, draft: false, createdAt: iso(26 - i * 3), closedAt: iso(20 - i * 2.5),
      mergedAt: iso(20 - i * 2.5), author: "a", headRef: `b${i}`, labels: [],
    }));
    const open = Array.from({ length: 6 }, (_, i) => ({
      number: 100 + i, title: "o", url: "", state: "open" as const, draft: false, createdAt: iso(60), closedAt: null,
      mergedAt: null, author: "a", headRef: `o${i}`, labels: [],
    }));
    const k = analyzeKpis(snapshot({ prs: [...closed, ...open] }), NOW);
    expect(k.projection.remaining).toBe(6);
    expect(k.projection.closedPerWeek).toBe(2);
    expect(k.projection.weeksToFinish).toBe(3);
    expect(k.projection.etaDate).toBe(new Date(NOW + 21 * DAY).toISOString().slice(0, 10));
  });

  it("sin cierres recientes no inventa una fecha", () => {
    const open = [{ number: 1, title: "o", url: "", state: "open" as const, draft: false, createdAt: iso(5), closedAt: null, mergedAt: null, author: "a", headRef: "x", labels: [] }];
    const k = analyzeKpis(snapshot({ prs: open }), NOW);
    expect(k.projection.etaDate).toBeNull();
    expect(k.projection.weeksToFinish).toBeNull();
  });

  it("calcula fix vs feat sin contar merges y el cycle time", () => {
    const commits = ["feat: a", "feat: b", "fix: c", "Merge pull request #1", "docs: d"].map((message, i) => ({ sha: String(i), date: iso(2), author: "a", message }));
    const prs = [{ number: 1, title: "t", url: "", state: "closed" as const, draft: false, createdAt: iso(3), closedAt: iso(2), mergedAt: iso(2), author: "a", headRef: "h", labels: [] }];
    const k = analyzeKpis(snapshot({ commits, prs }), NOW);
    expect([k.featCount, k.fixCount, k.otherCount]).toEqual([2, 1, 1]);
    expect(k.fixFeatRatio).toBe(33);
    expect(k.cycleTimeHoursAvg).toBe(24);
  });
});

describe("reporte con LLM", () => {
  afterEach(() => vi.unstubAllGlobals());

  const json = JSON.stringify({
    diagnostico: "Todo bien.",
    riesgos: [1, 2, 3, 4].map((n) => ({ titulo: `r${n}`, detalle: "d", severidad: n === 1 ? "high" : "raro" })),
    pasos: [1, 2, 3, 4, 5, 6].map((n) => ({ titulo: `p${n}`, detalle: "d" })),
  });

  it("parsea JSON envuelto en bloque de código y normaliza", () => {
    const r = parseReport("```json\n" + json + "\n```", "m");
    expect(r.riesgos).toHaveLength(3);
    expect(r.pasos).toHaveLength(5);
    expect(r.riesgos[1].severidad).toBe("medium");
  });

  it("rechaza respuestas sin forma", () => {
    expect(() => parseReport("hola", "m")).toThrow();
    expect(() => parseReport('{"diagnostico":"x"}', "m")).toThrow();
  });

  it("llama a Anthropic con la clave en la cabecera", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ content: [{ type: "text", text: json }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await generateWithLlm({ apiKey: "k-test", model: "claude-sonnet-5-5" }, {} as never);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe("k-test");
    expect(r.generatedBy).toBe("llm");
  });

  it("si el proveedor falla lanza, sin filtrar el cuerpo de la respuesta", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("clave k-secreta inválida", { status: 401 })));
    await expect(generateWithLlm({ apiKey: "k-secreta", model: "m" }, {} as never)).rejects.toThrow("401");
    await expect(generateWithLlm({ apiKey: "k-secreta", model: "m" }, {} as never)).rejects.not.toThrow(/k-secreta/);
  });
});
