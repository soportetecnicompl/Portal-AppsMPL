import type { Analysis, RawSnapshot } from "../types";
import { analyzeDebt } from "./debt";
import { analyzeHealth, analyzeProgress } from "./health";
import { analyzeKpis } from "./kpis";
import { analyzeModules } from "./modules";
import { analyzeProyecto } from "./proyecto";
import { buildRoadmap } from "./roadmap";
import { analyzeStack } from "./stack";

/** Convierte la instantánea cruda en todas las métricas que muestra el dashboard. */
export function analyze(snap: RawSnapshot, now = Date.now()): Analysis {
  const modules = analyzeModules(snap);
  return {
    repo: snap.repo,
    fetchedAt: snap.fetchedAt,
    warnings: snap.warnings,
    scanMode: snap.scanMode,
    stack: analyzeStack(snap),
    modules,
    debt: analyzeDebt(snap, modules),
    progress: analyzeProgress(snap, modules),
    health: analyzeHealth(snap, now),
    kpis: analyzeKpis(snap, now),
    roadmap: buildRoadmap(snap, now),
    milestones: snap.milestones,
    proyecto: analyzeProyecto(snap, now),
  };
}
