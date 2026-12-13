import type { ReactNode } from "react";
import type { Maturity, Severity } from "@/lib/dashboard-dev/types";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-[12px] border border-dash-line bg-dash-surface ${className}`}>{children}</div>;
}

export function CardHeader({ title, hint, right }: { title: string; hint?: string; right?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-dash-line px-5 py-3.5">
      <div>
        <h3 className="text-[13px] font-medium text-dash-fg">{title}</h3>
        {hint && <p className="mt-0.5 text-xs text-dash-muted">{hint}</p>}
      </div>
      {right}
    </div>
  );
}

export function SectionTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="mb-5">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {subtitle && <p className="mt-1 max-w-3xl text-sm text-dash-muted">{subtitle}</p>}
    </div>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "ok" | "warn" | "bad" }) {
  const color = tone === "ok" ? "text-dash-ok" : tone === "warn" ? "text-dash-warn" : tone === "bad" ? "text-dash-bad" : "text-dash-fg";
  return (
    <Card className="p-4">
      <p className="text-xs text-dash-muted">{label}</p>
      <p className={`dash-tabular mt-1.5 text-2xl font-semibold tracking-tight ${color}`}>{value}</p>
      {sub && <p className="mt-1 text-xs text-dash-muted">{sub}</p>}
    </Card>
  );
}

const SEV: Record<Severity, { label: string; cls: string }> = {
  critical: { label: "Crítica", cls: "border-dash-bad/40 bg-dash-bad/10 text-dash-bad" },
  high: { label: "Alta", cls: "border-dash-bad/30 bg-dash-bad/10 text-dash-bad" },
  medium: { label: "Media", cls: "border-dash-warn/40 bg-dash-warn/10 text-dash-warn" },
  low: { label: "Baja", cls: "border-dash-line bg-dash-surface-2 text-dash-muted" },
};

export function SeverityBadge({ severity }: { severity: Severity }) {
  const s = SEV[severity];
  return <span className={`inline-flex shrink-0 items-center rounded-[6px] border px-1.5 py-0.5 text-[11px] font-medium ${s.cls}`}>{s.label}</span>;
}

export const MATURITY: Record<Maturity, { label: string; color: string; cls: string }> = {
  completed: { label: "Completado", color: "rgb(var(--dash-ok))", cls: "border-dash-ok/40 text-dash-ok" },
  in_progress: { label: "En progreso", color: "rgb(var(--dash-warn))", cls: "border-dash-warn/40 text-dash-warn" },
  skeleton: { label: "Esqueleto inicial", color: "rgb(var(--dash-muted))", cls: "border-dash-line text-dash-muted" },
};

export function Pill({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center rounded-[6px] border border-dash-line bg-dash-surface-2 px-2 py-0.5 text-[11px] text-dash-muted ${className}`}>{children}</span>;
}

export function ProgressBar({ value, color = "rgb(var(--dash-accent))", height = 8 }: { value: number; color?: string; height?: number }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div
      className="w-full overflow-hidden rounded-full bg-dash-surface-2"
      style={{ height }}
      role="progressbar"
      aria-valuenow={Math.round(v)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${v}%`, background: color }} />
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-5 py-8 text-center text-sm text-dash-muted">{children}</p>;
}

export const chartTooltip = {
  contentStyle: {
    background: "rgb(var(--dash-surface-2))",
    border: "1px solid rgb(var(--dash-line))",
    borderRadius: 8,
    fontSize: 12,
    color: "rgb(var(--dash-fg))",
  },
  labelStyle: { color: "rgb(var(--dash-muted))" },
  cursor: { fill: "color-mix(in srgb, rgb(var(--dash-fg)) 6%, transparent)" },
} as const;

export function formatHours(h: number | null): string {
  if (h === null) return "—";
  if (h < 48) return `${h.toFixed(1)} h`;
  return `${(h / 24).toFixed(1)} d`;
}
