import type { Analysis, ExecutiveReport, Severity } from "../types";

/** Resumen compacto de métricas: es lo único que se envía al LLM (nunca código ni secretos). */
export function buildSummary(a: Analysis) {
  const k = a.kpis;
  return {
    repositorio: a.repo.fullName,
    descripcion: a.repo.description,
    stack: a.stack.cards.filter((c) => c.items.length).map((c) => ({ categoria: c.category, tecnologias: c.items.map((i) => i.name) })),
    arquitectura: a.stack.architecture,
    semaforo: a.health.light,
    motivos_semaforo: a.health.reasons,
    progreso: {
      global_pct: a.progress.globalPct,
      items_cerrados_pct: a.progress.issuesPct,
      modulos_pct: a.progress.modulesPct,
      modulos: { completados: a.progress.modulesCompleted, en_progreso: a.progress.modulesInProgress, esqueleto: a.progress.modulesSkeleton },
      unidad_de_trabajo: a.progress.mode === "issues" ? "issues" : "pull requests",
    },
    kpis: {
      commits_por_semana: k.commitsPerWeekAvg,
      despliegues_por_semana: k.deploysPerWeekAvg,
      origen_despliegues: k.deploysSource,
      cycle_time_horas_promedio: k.cycleTimeHoursAvg,
      cycle_time_horas_mediana: k.cycleTimeHoursMedian,
      porcentaje_fix_sobre_fix_mas_feat: k.fixFeatRatio,
      commits: { feat: k.featCount, fix: k.fixCount, otros: k.otherCount },
      prs: k.prs,
      autores_activos: k.authors.length,
    },
    proyeccion: {
      pendientes: k.projection.remaining,
      unidad: k.projection.workUnit,
      cierres_por_semana: k.projection.closedPerWeek,
      nuevos_por_semana: k.projection.openedPerWeek,
      semanas_para_terminar: k.projection.weeksToFinish,
      fecha_estimada: k.projection.etaDate,
      confianza: k.projection.confidence,
    },
    deuda_tecnica: {
      alertas: a.debt.alerts.slice(0, 10).map((x) => ({ severidad: x.severity, titulo: x.title })),
      todo_total: a.debt.todoTotal,
      fixme_total: a.debt.fixmeTotal,
      dependencias_mayor_atrasada: a.debt.outdated.filter((o) => o.gap === "major").length,
    },
    hoja_de_ruta: { en_curso: a.roadmap.totals.now, proximo_sprint: a.roadmap.totals.next, backlog: a.roadmap.totals.backlog },
    modulos_esqueleto_o_en_progreso: a.modules.filter((m) => m.maturity !== "completed").slice(0, 8).map((m) => `${m.path} (${m.maturity})`),
  };
}

export type Summary = ReturnType<typeof buildSummary>;

export const SYSTEM_PROMPT = `Eres un director de ingeniería que redacta reportes ejecutivos en español para gerencia no técnica y líderes técnicos.
Recibirás métricas calculadas automáticamente de un repositorio. Interpreta la arquitectura y el estado del desarrollo sin inventar datos que no estén en las métricas.
Responde SOLO con un objeto JSON válido (sin texto adicional ni bloques de código) con esta forma exacta:
{
  "diagnostico": "párrafo de 3 a 5 frases con el estado general, el ritmo y la tendencia",
  "riesgos": [ { "titulo": "…", "detalle": "1-2 frases con la evidencia numérica", "severidad": "critical|high|medium|low" } ],
  "pasos": [ { "titulo": "…", "detalle": "1-2 frases con la acción concreta" } ]
}
"riesgos" debe tener exactamente 3 elementos (los mayores riesgos, del más grave al menos grave) y "pasos" exactamente 5 (accionables y priorizados).`;

function sev(s: unknown): Severity {
  return s === "critical" || s === "high" || s === "medium" || s === "low" ? s : "medium";
}

/** Valida y normaliza la respuesta del modelo. Lanza si no tiene la forma esperada. */
export function parseReport(text: string, model: string): ExecutiveReport {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("La respuesta del modelo no contiene JSON.");
  const raw = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
  const riesgos = Array.isArray(raw.riesgos) ? raw.riesgos : [];
  const pasos = Array.isArray(raw.pasos) ? raw.pasos : [];
  if (typeof raw.diagnostico !== "string" || riesgos.length === 0 || pasos.length === 0) {
    throw new Error("La respuesta del modelo no tiene diagnóstico, riesgos y pasos.");
  }
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    generatedBy: "llm",
    model,
    diagnostico: raw.diagnostico,
    riesgos: riesgos.slice(0, 3).map((r) => {
      const o = r as Record<string, unknown>;
      return { titulo: str(o.titulo), detalle: str(o.detalle), severidad: sev(o.severidad) };
    }),
    pasos: pasos.slice(0, 5).map((p) => {
      const o = p as Record<string, unknown>;
      return { titulo: str(o.titulo), detalle: str(o.detalle) };
    }),
  };
}

const LIGHT_ES = { healthy: "saludable", at_risk: "en riesgo", critical: "crítico" } as const;

/** Reporte determinista basado en reglas, para cuando no hay clave de LLM configurada. */
export function heuristicReport(a: Analysis): ExecutiveReport {
  const k = a.kpis;
  const p = k.projection;
  const risks: { titulo: string; detalle: string; severidad: Severity; peso: number }[] = [];

  if (a.health.light !== "healthy") {
    risks.push({ titulo: "Actividad o estabilidad por debajo de lo sano", detalle: a.health.reasons.join(" "), severidad: a.health.light === "critical" ? "critical" : "high", peso: 100 });
  }
  const untested = a.debt.alerts.filter((x) => x.kind === "sin-tests" || x.id === "infra:sin-tests");
  if (untested.length) {
    risks.push({ titulo: "Cobertura de pruebas insuficiente", detalle: `${untested.length} alertas de módulos o repositorio sin pruebas (p. ej. ${untested[0].title.replace("Sin pruebas: ", "")}). Un cambio puede romper funciones sin que nadie lo note.`, severidad: "high", peso: 80 });
  }
  const majors = a.debt.outdated.filter((o) => o.gap === "major");
  if (majors.length) {
    risks.push({ titulo: "Dependencias con versiones mayores atrasadas", detalle: `${majors.length} paquetes con versión mayor pendiente (${majors.slice(0, 3).map((o) => o.name).join(", ")}). Cuanto más se espera, más cara y riesgosa es la actualización.`, severidad: majors.length >= 5 ? "high" : "medium", peso: 60 });
  }
  if (p.weeksToFinish === null && p.remaining > 0) {
    risks.push({ titulo: "Entrega no proyectable", detalle: `Hay ${p.remaining} elementos pendientes y ninguno se cerró en 4 semanas.`, severidad: "high", peso: 90 });
  } else if (p.netPerWeek <= 0 && p.remaining > 0) {
    risks.push({ titulo: "El pendiente no está bajando", detalle: `Se abren ${p.openedPerWeek}/semana y se cierran ${p.closedPerWeek}/semana: el pendiente no baja.`, severidad: "high", peso: 85 });
  }
  if (k.fixFeatRatio !== null && k.fixFeatRatio >= 50) {
    risks.push({ titulo: "Mucho esfuerzo en correcciones", detalle: `${k.fixFeatRatio}% de los commits convencionales son fix: frente a feat:, señal de inestabilidad o deuda.`, severidad: "medium", peso: 55 });
  }
  if (a.progress.modulesSkeleton > 0) {
    risks.push({ titulo: "Módulos todavía en esqueleto", detalle: `${a.progress.modulesSkeleton} módulos con muy poco código (${a.modules.filter((m) => m.maturity === "skeleton").slice(0, 3).map((m) => m.path).join(", ")}).`, severidad: "medium", peso: 50 });
  }
  if (a.debt.criticalTodos > 0) {
    risks.push({ titulo: "Pendientes críticos en el código", detalle: `${a.debt.criticalTodos} comentarios TODO/FIXME críticos sin resolver.`, severidad: "high", peso: 70 });
  }
  if (k.authors.length === 1) {
    risks.push({ titulo: "Dependencia de una sola persona", detalle: `Todos los commits recientes son de ${k.authors[0].name}: factor de bus igual a 1.`, severidad: "medium", peso: 65 });
  }
  if (k.cycleTimeHoursAvg !== null && k.cycleTimeHoursAvg > 24 * 5) {
    risks.push({ titulo: "Ciclo de integración lento", detalle: `Los PRs tardan en promedio ${(k.cycleTimeHoursAvg / 24).toFixed(1)} días en integrarse.`, severidad: "medium", peso: 45 });
  }
  const fillers = [
    { titulo: "Sin automatización de validación", detalle: "Revisa que cada PR corra pruebas y linters antes de integrarse.", severidad: "low" as Severity, peso: 1 },
    { titulo: "Conocimiento concentrado en documentos manuales", detalle: "Mantén README y guías operativas actualizados con cada cambio estructural.", severidad: "low" as Severity, peso: 0 },
    { titulo: "Falta de visibilidad del avance", detalle: "Sin issues ni hitos, el avance solo se puede inferir de los PRs.", severidad: "low" as Severity, peso: -1 },
  ];
  const top3 = [...risks, ...fillers].sort((x, y) => y.peso - x.peso).slice(0, 3);

  const steps = [
    { titulo: "Revisar el semáforo y sus causas", detalle: a.health.light === "healthy" ? "Mantener el ritmo actual y revisar semanalmente los mismos indicadores." : `Atacar primero: ${a.health.reasons[0] ?? "la causa principal del semáforo"}` },
    { titulo: "Cerrar la cobertura de pruebas en lo crítico", detalle: untested.length ? `Empezar por ${untested[0].title.replace("Sin pruebas: ", "")} y exigir pruebas en cada PR nuevo de ese módulo.` : "Mantener la exigencia de pruebas en cada PR nuevo." },
    { titulo: "Planificar la actualización de dependencias", detalle: majors.length ? `Actualizar una dependencia mayor por sprint, empezando por ${majors[0].name} (${majors[0].current} → ${majors[0].latest}).` : "Programar una revisión mensual de dependencias." },
    { titulo: "Convertir los pendientes en issues con hito", detalle: `Hay ${a.roadmap.totals.backlog} elementos en backlog y ${a.roadmap.totals.now} en curso; asignar hito y responsable permite medir el avance real.` },
    { titulo: "Fijar un compromiso de entrega con el ritmo medido", detalle: p.etaDate ? `Con el ritmo de 4 semanas (${p.closedPerWeek} cierres/semana) el pendiente termina hacia ${p.etaDate}; confianza ${p.confidence}.` : "Definir un objetivo semanal de cierres para poder proyectar una fecha." },
  ];

  return {
    generatedBy: "heuristic",
    diagnostico: `El proyecto está en estado ${LIGHT_ES[a.health.light]} con un avance global estimado del ${a.progress.globalPct}%. Se registran ${k.commitsPerWeekAvg} commits y ${k.deploysPerWeekAvg} despliegues por semana, con un cycle time de ${k.cycleTimeHoursAvg !== null ? `${(k.cycleTimeHoursAvg).toFixed(1)} horas` : "dato no disponible"} en promedio. De ${a.modules.length} módulos, ${a.progress.modulesCompleted} están completados, ${a.progress.modulesInProgress} en progreso y ${a.progress.modulesSkeleton} en esqueleto. ${p.etaDate && p.remaining > 0 ? `A este ritmo, los ${p.remaining} elementos pendientes se cerrarían hacia ${p.etaDate}.` : ""}`.trim(),
    riesgos: top3.map(({ peso: _peso, ...r }) => r),
    pasos: steps,
  };
}
