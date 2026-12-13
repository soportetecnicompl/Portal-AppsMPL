"use client";

import type { Analysis, EtapaCalc, EtapaEstado } from "@/lib/dashboard-dev/types";
import { Card, CardHeader, Empty, Pill, ProgressBar, SectionTitle, Stat } from "../ui";

const ESTADO: Record<EtapaEstado, { label: string; color: string; cls: string }> = {
  hecho: { label: "Hecho", color: "rgb(var(--dash-ok))", cls: "border-dash-ok/40 text-dash-ok" },
  "en-curso": { label: "En curso", color: "rgb(var(--dash-warn))", cls: "border-dash-warn/40 text-dash-warn" },
  pendiente: { label: "Pendiente", color: "rgb(var(--dash-muted))", cls: "border-dash-line text-dash-muted" },
};

const fecha = (iso: string | null) =>
  iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("es-HN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "—";

function EstadoBadge({ e }: { e: EtapaEstado }) {
  return <span className={`inline-flex shrink-0 rounded-[6px] border px-1.5 py-0.5 text-[11px] font-medium ${ESTADO[e].cls}`}>{ESTADO[e].label}</span>;
}

export function Proyecto({ a }: { a: Analysis }) {
  const p = a.proyecto;
  const nombre = (id: string) => p.etapas.find((e) => e.id === id)?.nombre ?? id;

  return (
    <div className="space-y-6" data-testid="vista-proyecto">
      <SectionTitle
        title={`Estado del proyecto · ${p.nombre}`}
        subtitle="Etapas del proyecto (docs/estado-proyecto.json) cruzadas con lo que GitHub sabe: PRs, tiempo trabajado y qué salió a producción."
      />

      {p.avisos.length > 0 && (
        <ul className="space-y-1 rounded-[10px] border border-dash-warn/30 bg-dash-warn/5 px-4 py-3 text-xs text-dash-warn">
          {p.avisos.map((w) => (
            <li key={w}>⚠ {w}</li>
          ))}
        </ul>
      )}

      {/* 1 · Resumen y 2 · Tiempo */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Avance por etapas" value={p.definido ? `${p.avancePct}%` : "—"} sub={p.definido ? `${p.etapas.filter((e) => e.estado === "hecho").length} de ${p.etapas.length} etapas hechas` : "Falta docs/estado-proyecto.json"} tone={p.definido ? "ok" : undefined} />
        <Stat label="Tiempo transcurrido" value={`${p.diasTranscurridos} días`} sub={p.inicio ? `desde ${fecha(p.inicio)}` : undefined} />
        <Stat label="Horas trabajadas (est.)" value={`${p.tiempo.horasEstimadas} h`} sub={`${p.tiempo.diasActivos} días con commits · ${p.tiempo.commits} commits`} />
        <Stat label="PRs integrados" value={p.tiempo.prsMergeados} sub={`${p.prsPorModulo.length} módulos tocados`} />
      </div>
      {p.definido && <ProgressBar value={p.avancePct} />}

      {!p.definido ? (
        <Card>
          <Empty>
            Este repositorio no tiene <code className="font-mono">docs/estado-proyecto.json</code>. Créalo con la lista de etapas y aparecerán aquí el Gantt, la ruta crítica y el orden de trabajo.
          </Empty>
        </Card>
      ) : (
        <>
          {/* 3 · Etapas */}
          <Card>
            <CardHeader title="Etapas" hint="Avance de cada etapa y de qué depende." />
            <ul className="divide-y divide-dash-line">
              {p.etapas.map((e) => (
                <li key={e.id} className="px-5 py-3" data-testid={`etapa-${e.id}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <EstadoBadge e={e.estado} />
                    <span className="text-[13px] font-medium">{e.nombre}</span>
                    {e.critica && <Pill className="border-dash-bad/40 text-dash-bad">Ruta crítica</Pill>}
                    <span className="dash-tabular ml-auto text-xs text-dash-muted">{e.avance}%</span>
                  </div>
                  {e.descripcion && <p className="mt-1 text-xs text-dash-muted">{e.descripcion}</p>}
                  <div className="mt-2">
                    <ProgressBar value={e.avance} color={ESTADO[e.estado].color} height={5} />
                  </div>
                  <p className="mt-1.5 text-[11px] text-dash-muted">
                    {e.depende.length > 0 && <>Depende de: {e.depende.map(nombre).join(", ")} · </>}
                    {e.prsTotal > 0 && <>{e.prsTotal} {e.prsTotal === 1 ? "PR" : "PRs"} · </>}
                    {fecha(e.inicio)} → {fecha(e.fin)}
                    {e.proyectada && " (proyectado)"}
                  </p>
                </li>
              ))}
            </ul>
          </Card>

          {/* 4 · Gantt */}
          <Gantt etapas={p.etapas} ahora={Date.parse(a.fetchedAt)} />

          {/* 5 · PERT y ruta crítica */}
          <Card>
            <CardHeader title="Ruta crítica (PERT)" hint="Esperado = (optimista + 4 × probable + pesimista) / 6, en días corridos. La holgura es cuánto puede atrasarse sin mover la fecha final." />
            {p.pert ? (
              <div className="grid gap-4 border-b border-dash-line px-5 py-4 sm:grid-cols-3">
                <div>
                  <p className="text-xs text-dash-muted">Lo que falta (ruta crítica)</p>
                  <p className="dash-tabular text-xl font-semibold">{p.pert.diasEsperados} días</p>
                  <p className="text-xs text-dash-muted">± {p.pert.sigma} (σ)</p>
                </div>
                <div>
                  <p className="text-xs text-dash-muted">Fecha esperada</p>
                  <p className="text-xl font-semibold">{fecha(p.pert.fechaEsperada)}</p>
                </div>
                <div>
                  <p className="text-xs text-dash-muted">Con 95% de confianza, antes del</p>
                  <p className="text-xl font-semibold">{fecha(p.pert.fechaPesimista)}</p>
                </div>
              </div>
            ) : (
              <Empty>No hay etapas pendientes con estimación (o/m/p) para calcular la ruta crítica.</Empty>
            )}
            {p.etapas.some((e) => e.estimacion && e.estado !== "hecho") && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="text-xs text-dash-muted">
                    <tr>
                      <th className="px-5 py-2 font-normal">Etapa</th>
                      <th className="px-3 py-2 font-normal">O / M / P</th>
                      <th className="px-3 py-2 font-normal">Esperado</th>
                      <th className="px-3 py-2 font-normal">σ</th>
                      <th className="px-5 py-2 font-normal">Holgura</th>
                    </tr>
                  </thead>
                  <tbody className="dash-tabular divide-y divide-dash-line">
                    {p.etapas
                      .filter((e) => e.estimacion && e.estado !== "hecho")
                      .map((e) => (
                        <tr key={e.id} className={e.critica ? "bg-dash-bad/5" : ""}>
                          <td className="px-5 py-2">{e.nombre}</td>
                          <td className="px-3 py-2 text-dash-muted">
                            {e.estimacion!.o} / {e.estimacion!.m} / {e.estimacion!.p}
                          </td>
                          <td className="px-3 py-2">{e.esperado} d</td>
                          <td className="px-3 py-2 text-dash-muted">{e.sigma}</td>
                          <td className={`px-5 py-2 ${e.critica ? "text-dash-bad" : "text-dash-muted"}`}>{e.critica ? "0 (crítica)" : `${e.holgura} d`}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* 6 · Orden de trabajo */}
          <Card>
            <CardHeader title="Orden de trabajo" hint="Qué sigue, respetando dependencias: lo que ya está en curso primero, luego lo que fija la fecha final." />
            {p.ordenTrabajo.length ? (
              <ol className="divide-y divide-dash-line">
                {p.ordenTrabajo.map((id, i) => {
                  const e = p.etapas.find((x) => x.id === id)!;
                  return (
                    <li key={id} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
                      <span className="dash-tabular w-5 text-xs text-dash-muted">{i + 1}</span>
                      <EstadoBadge e={e.estado} />
                      <span>{e.nombre}</span>
                      <span className="ml-auto text-xs text-dash-muted">{e.esperado !== null ? `~${e.esperado} d` : "sin estimar"}</span>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <Empty>No quedan etapas pendientes.</Empty>
            )}
          </Card>
        </>
      )}

      {/* 7 · PRs por módulo */}
      <Card>
        <CardHeader title="PRs por módulo" hint="Se agrupan por el ámbito del título (feat(reclamos): …)." />
        {p.prsPorModulo.length ? (
          <ul className="grid gap-x-8 px-5 py-3 sm:grid-cols-2">
            {p.prsPorModulo.slice(0, 20).map((m) => (
              <li key={m.modulo} className="flex items-center gap-3 py-1.5 text-[13px]">
                <span className="w-32 shrink-0 truncate" title={m.modulo}>{m.modulo}</span>
                <div className="flex-1">
                  <ProgressBar value={(m.mergeados / Math.max(1, p.prsPorModulo[0].total)) * 100} height={5} />
                </div>
                <span className="dash-tabular w-24 shrink-0 text-right text-xs text-dash-muted">
                  {m.mergeados}
                  {m.abiertos > 0 && ` + ${m.abiertos} abiertos`}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Sin PRs en el historial leído.</Empty>
        )}
      </Card>

      {/* 8 · Producción vs rama principal y 9 · Lo que salió */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Producción vs rama principal" hint={p.definido || a.proyecto.produccion ? "El portal no tiene staging: se compara main con el último despliegue de Production." : undefined} />
          {a.proyecto.produccion ? (
            <div className="px-5 py-4 text-[13px]" data-testid="produccion">
              <p>
                Producción está en <code className="font-mono">{a.proyecto.produccion.sha}</code> desde {fecha(a.proyecto.produccion.fecha)}.
              </p>
              {!a.proyecto.produccion.conocido ? (
                <p className="mt-2 text-dash-warn">Ese commit ya no está en el historial leído, así que no se puede saber cuánto va por delante main.</p>
              ) : a.proyecto.produccion.pendientes.length === 0 ? (
                <p className="mt-2 text-dash-ok">Main y producción están al día: no hay nada pendiente de salir.</p>
              ) : (
                <>
                  <p className="mt-2 text-dash-warn">{a.proyecto.produccion.pendientes.length === 1 ? "1 commit en main todavía no salió" : `${a.proyecto.produccion.pendientes.length} commits en main todavía no salieron`}:</p>
                  <ul className="mt-2 space-y-1 text-xs text-dash-muted">
                    {a.proyecto.produccion.pendientes.map((c) => (
                      <li key={c.sha} className="truncate">
                        <code className="font-mono">{c.sha}</code> {c.message}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          ) : (
            <Empty>No hay despliegues de Production registrados en GitHub.</Empty>
          )}
        </Card>
        <Card>
          <CardHeader title="Lo que salió (últimos 14 días)" hint="PRs integrados y si ya están en producción." />
          {a.proyecto.produccion?.prsRecientes.length ? (
            <ul className="divide-y divide-dash-line">
              {a.proyecto.produccion.prsRecientes.map((r) => (
                <li key={r.number} className="flex items-center gap-3 px-5 py-2 text-[13px]">
                  <a href={r.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:text-dash-accent">
                    <span className="dash-tabular text-dash-muted">#{r.number}</span> {r.title}
                  </a>
                  <span className={`shrink-0 text-[11px] ${r.enProduccion ? "text-dash-ok" : "text-dash-warn"}`}>{r.enProduccion ? "en producción" : "falta salir"}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Ningún PR integrado en las últimas dos semanas.</Empty>
          )}
        </Card>
      </div>
    </div>
  );
}

function Gantt({ etapas, ahora }: { etapas: EtapaCalc[]; ahora: number }) {
  const con = etapas.filter((e) => e.inicio && e.fin);
  if (!con.length) return null;
  const t = (s: string) => Date.parse(`${s.slice(0, 10)}T00:00:00Z`);
  const min = Math.min(...con.map((e) => t(e.inicio!)));
  const max = Math.max(...con.map((e) => t(e.fin!)), min + 86_400_000);
  const span = max - min;
  const hoy = ahora;
  const hoyPct = hoy >= min && hoy <= max ? ((hoy - min) / span) * 100 : null;
  return (
    <Card>
      <CardHeader title="Gantt" hint="Lo hecho usa fechas reales (PRs de la etapa); lo pendiente se proyecta desde hoy con la estimación PERT." right={<span className="text-xs text-dash-muted">{fecha(new Date(min).toISOString())} → {fecha(new Date(max).toISOString())}</span>} />
      <div className="px-5 py-4">
        <ul className="space-y-2">
          {con.map((e) => {
            const left = ((t(e.inicio!) - min) / span) * 100;
            const width = Math.max(1.5, ((t(e.fin!) - t(e.inicio!)) / span) * 100);
            return (
              <li key={e.id} className="grid grid-cols-[40%_1fr] items-center gap-3 text-xs">
                <span className="truncate" title={e.nombre}>{e.nombre}</span>
                <div className="relative h-4 rounded bg-dash-surface-2">
                  {hoyPct !== null && <div className="absolute inset-y-[-3px] z-10 w-px bg-dash-accent" style={{ left: `${hoyPct}%` }} aria-hidden />}
                  <div
                    className="absolute top-0 h-4 rounded"
                    style={{
                      left: `${left}%`,
                      width: `${Math.min(width, 100 - left)}%`,
                      background: ESTADO[e.estado].color,
                      opacity: e.proyectada ? 0.55 : 1,
                      outline: e.critica ? "1.5px solid rgb(var(--dash-bad))" : undefined,
                    }}
                    title={`${fecha(e.inicio)} → ${fecha(e.fin)}`}
                  />
                </div>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-[11px] text-dash-muted">Borde rojo = ruta crítica · barra clara = proyectado · línea azul = hoy.</p>
      </div>
    </Card>
  );
}
