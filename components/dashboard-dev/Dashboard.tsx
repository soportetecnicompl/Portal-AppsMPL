"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, ClipboardList, FileText, Kanban, Loader2, Moon, RefreshCw, ScanSearch, Sun, Timer, type LucideIcon } from "lucide-react";
import type { Analysis } from "@/lib/dashboard-dev/types";
import { Cronometria } from "./views/Cronometria";
import { Estado } from "./views/Estado";
import { HojaRuta } from "./views/HojaRuta";
import { Proyecto } from "./views/Proyecto";
import { Radiografia } from "./views/Radiografia";
import { Reporte } from "./views/Reporte";

type ViewKey = "proyecto" | "radiografia" | "estado" | "cronometria" | "ruta" | "reporte";

const NAV: { key: ViewKey; label: string; icon: LucideIcon }[] = [
  { key: "proyecto", label: "Estado del proyecto", icon: ClipboardList },
  { key: "radiografia", label: "Radiografía", icon: ScanSearch },
  { key: "estado", label: "Estado y semáforo", icon: Activity },
  { key: "cronometria", label: "Cronometría y KPIs", icon: Timer },
  { key: "ruta", label: "Hoja de ruta", icon: Kanban },
  { key: "reporte", label: "Reporte con IA", icon: FileText },
];

const STEPS = [
  "Consultando el repositorio…",
  "Leyendo commits, PRs e issues…",
  "Revisando ramas y despliegues…",
  "Escaneando el código en busca de TODO/FIXME…",
  "Comparando dependencias con npm…",
  "Calculando métricas…",
];

const THEME_KEY = "dashboard-dev-theme";

interface Props {
  defaultRepo: string;
  hasToken: boolean;
  hasAi: boolean;
}

export function Dashboard({ defaultRepo, hasToken, hasAi }: Props) {
  const [repo, setRepo] = useState(defaultRepo);
  const [view, setView] = useState<ViewKey>("proyecto");
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [light, setLight] = useState(false);
  const started = useRef(false);

  const run = useCallback(async (repoUrl: string, force = false) => {
    setLoading(true);
    setError(null);
    setStep(0);
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 4500);
    try {
      const res = await fetch("/api/admin/dashboard/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ repoUrl, force }),
      });
      const data = (await res.json()) as { analysis?: Analysis; error?: string };
      if (!res.ok || !data.analysis) throw new Error(data.error ?? `Error ${res.status}`);
      setAnalysis(data.analysis);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      clearInterval(timer);
      setLoading(false);
    }
  }, []);

  // Al abrir: recupera el tema guardado y analiza el repositorio por defecto.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    try {
      const stored = localStorage.getItem(THEME_KEY) === "light";
      queueMicrotask(() => setLight(stored));
    } catch {
      /* sin almacenamiento */
    }
    if (defaultRepo) queueMicrotask(() => void run(defaultRepo));
  }, [defaultRepo, run]);

  function toggleTheme() {
    const next = !light;
    setLight(next);
    try {
      localStorage.setItem(THEME_KEY, next ? "light" : "dark");
    } catch {
      /* sin almacenamiento */
    }
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (repo.trim() && !loading) void run(repo.trim(), true);
  };

  return (
    <div className="dash-root rounded-[12px] border border-dash-line" data-theme={light ? "light" : undefined}>
      <header className="rounded-t-[12px] border-b border-dash-line bg-dash-surface/60">
        <form onSubmit={submit} className="flex flex-wrap items-center gap-2 px-4 py-3">
          <input
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            placeholder="https://github.com/propietario/repositorio"
            aria-label="URL del repositorio"
            data-testid="repo-input"
            className="min-w-[14rem] flex-1 rounded-[10px] border border-dash-line bg-dash-surface px-3 py-2 font-mono text-[13px] text-dash-fg outline-none transition-colors placeholder:text-dash-muted focus:border-dash-accent"
          />
          <button
            type="submit"
            disabled={loading || !repo.trim()}
            data-testid="analizar"
            className="inline-flex items-center gap-2 rounded-[10px] bg-dash-fg px-3.5 py-2 text-[13px] font-medium text-dash-bg transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            Analizar
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Cambiar tema del dashboard"
            className="rounded-[10px] border border-dash-line p-2 text-dash-muted hover:text-dash-fg"
          >
            {light ? <Moon size={14} /> : <Sun size={14} />}
          </button>
        </form>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-2" aria-label="Vistas del dashboard">
          {NAV.map((n, i) => (
            <button
              key={n.key}
              onClick={() => {
                setView(n.key);
                window.scrollTo({ top: 0 });
              }}
              aria-current={view === n.key ? "page" : undefined}
              data-testid={`nav-${n.key}`}
              className={`flex shrink-0 items-center gap-2 rounded-[10px] px-3 py-1.5 text-[13px] transition-colors ${
                view === n.key ? "bg-dash-surface-2 text-dash-fg" : "text-dash-muted hover:bg-dash-surface-2/60 hover:text-dash-fg"
              }`}
            >
              <n.icon size={14} className={view === n.key ? "text-dash-accent" : ""} />
              {n.label}
              <span className="dash-tabular text-[10px] text-dash-muted">{i + 1}</span>
            </button>
          ))}
          <span className="ml-auto hidden shrink-0 items-center self-center pr-1 text-[11px] text-dash-muted sm:flex">
            {analysis ? `Datos de ${new Date(analysis.fetchedAt).toLocaleTimeString("es-HN", { hour: "2-digit", minute: "2-digit" })} · ` : ""}
            {hasToken ? "con token de GitHub" : "sin GITHUB_TOKEN (límites bajos)"}
          </span>
        </nav>
      </header>

      <div className="px-4 py-6 sm:px-6">
        {error && (
          <div role="alert" className="mb-6 rounded-[10px] border border-dash-bad/40 bg-dash-bad/10 px-4 py-3 text-sm text-dash-bad">
            {error}
          </div>
        )}

        {loading && (
          <div className="mb-6 flex items-center gap-3 rounded-[10px] border border-dash-line bg-dash-surface px-4 py-3 text-sm" role="status">
            <Loader2 size={15} className="animate-spin text-dash-accent" />
            <span>{STEPS[step]}</span>
            <span className="ml-auto hidden text-xs text-dash-muted sm:block">La primera vez puede tardar hasta un minuto</span>
          </div>
        )}

        {!analysis && loading && (
          <div className="space-y-4">
            <div className="dash-skeleton h-28" />
            <div className="grid gap-4 sm:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="dash-skeleton h-36" />
              ))}
            </div>
          </div>
        )}

        {!analysis && !loading && !error && (
          <div className="grid place-items-center py-20 text-center">
            <ScanSearch size={32} className="mb-4 text-dash-accent" />
            <h2 className="text-lg font-semibold">Analiza un repositorio</h2>
            <p className="mt-1 max-w-md text-sm text-dash-muted">Pega la URL de un repositorio de GitHub y pulsa Analizar.</p>
          </div>
        )}

        {analysis && (
          <div className={loading ? "pointer-events-none opacity-60 transition-opacity" : "transition-opacity"}>
            {analysis.warnings.length > 0 && (
              <ul className="mb-6 space-y-1 rounded-[10px] border border-dash-warn/30 bg-dash-warn/5 px-4 py-3 text-xs text-dash-warn">
                {analysis.warnings.map((w) => (
                  <li key={w}>⚠ {w}</li>
                ))}
              </ul>
            )}
            {view === "proyecto" && <Proyecto a={analysis} />}
            {view === "radiografia" && <Radiografia a={analysis} />}
            {view === "estado" && <Estado a={analysis} />}
            {view === "cronometria" && <Cronometria a={analysis} />}
            {view === "ruta" && <HojaRuta a={analysis} />}
            {view === "reporte" && <Reporte a={analysis} aiConfigured={hasAi} />}
          </div>
        )}
      </div>
    </div>
  );
}
