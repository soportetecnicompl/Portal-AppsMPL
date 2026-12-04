import type { EtapaCalc, EtapaEstado, ProyectoAnalysis, RawPR, RawSnapshot } from "../types";
import { DAY, isMergeCommit, isoDay, round } from "./util";

/**
 * Estado del proyecto: etapas (de docs/estado-proyecto.json, mantenidas a mano) cruzadas con lo que
 * GitHub sabe (PRs por módulo, tiempo trabajado, qué salió a producción). Todo lo demás se calcula:
 * las fechas de lo hecho salen de los PRs de la etapa, y lo pendiente se proyecta con PERT.
 */

interface EtapaDef {
  id: string;
  nombre: string;
  descripcion?: string;
  estado: EtapaEstado;
  avance?: number;
  depende?: string[];
  /** Ámbitos de los títulos de PR (`feat(reclamos): …` → "reclamos") que pertenecen a esta etapa. */
  scopes?: string[];
  inicio?: string;
  fin?: string;
  /** Días: optimista, más probable, pesimista. */
  estimacion?: { o: number; m: number; p: number };
}

interface DefinicionProyecto {
  proyecto?: string;
  inicio?: string;
  etapas: EtapaDef[];
}

const ESTADOS: EtapaEstado[] = ["hecho", "en-curso", "pendiente"];
const Z95 = 1.645;
const SESION_HUECO_MS = 2 * 3_600_000;
const SESION_BASE_H = 0.5;

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function parseDefinicion(raw: string | null, avisos: string[]): DefinicionProyecto | null {
  if (!raw) return null;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    avisos.push("docs/estado-proyecto.json no es un JSON válido: se ignoran las etapas.");
    return null;
  }
  const arr = (json as { etapas?: unknown })?.etapas;
  if (!Array.isArray(arr)) {
    avisos.push('docs/estado-proyecto.json no tiene una lista "etapas".');
    return null;
  }
  const etapas: EtapaDef[] = [];
  const vistos = new Set<string>();
  for (const e of arr as Partial<EtapaDef>[]) {
    if (!e || typeof e.id !== "string" || typeof e.nombre !== "string" || !ESTADOS.includes(e.estado as EtapaEstado)) {
      avisos.push(`Etapa ignorada por incompleta: ${JSON.stringify(e)?.slice(0, 80)}`);
      continue;
    }
    if (vistos.has(e.id)) {
      avisos.push(`Etapa repetida ignorada: ${e.id}`);
      continue;
    }
    vistos.add(e.id);
    const est = e.estimacion;
    etapas.push({
      ...e,
      depende: Array.isArray(e.depende) ? e.depende.filter((d) => typeof d === "string") : [],
      estimacion: est && num(est.o) && num(est.m) && num(est.p) && est.o <= est.m && est.m <= est.p ? est : undefined,
    } as EtapaDef);
  }
  const j = json as DefinicionProyecto;
  return { proyecto: typeof j.proyecto === "string" ? j.proyecto : undefined, inicio: typeof j.inicio === "string" ? j.inicio : undefined, etapas };
}

/** Ámbito de un título convencional: `feat(reclamos): x` → "reclamos"; sin ámbito, el tipo. */
export function moduloDePR(title: string): string {
  const m = title.match(/^(\w+)(?:\(([^)]+)\))?!?:/);
  if (!m) return "sin ámbito";
  return (m[2] ?? m[1]).toLowerCase();
}

function sumarDias(base: number, dias: number): string {
  return isoDay(base + Math.round(dias) * DAY);
}

export function analyzeProyecto(snap: RawSnapshot, now = Date.now()): ProyectoAnalysis {
  const avisos: string[] = [];
  const def = parseDefinicion(snap.estadoProyectoRaw, avisos);
  const prsVivos = snap.prs.filter((p) => p.state === "open" || p.mergedAt);

  // ── Tiempo ──
  const commits = snap.commits.filter((c) => !isMergeCommit(c.message));
  const fechas = commits.map((c) => Date.parse(c.date)).sort((a, b) => a - b);
  let horas = 0;
  for (let i = 0, ini = 0; i < fechas.length; i++) {
    const finSesion = i === fechas.length - 1 || fechas[i + 1] - fechas[i] > SESION_HUECO_MS;
    if (finSesion) {
      horas += (fechas[i] - fechas[ini]) / 3_600_000 + SESION_BASE_H;
      ini = i + 1;
    }
  }
  const primerCommit = fechas[0] ?? Date.parse(snap.repo.createdAt);
  const inicioMs = def?.inicio ? Date.parse(def.inicio) : primerCommit;
  const inicio = Number.isFinite(inicioMs) ? isoDay(inicioMs) : null;
  const tiempo = {
    commits: commits.length,
    prsMergeados: snap.prs.filter((p) => p.mergedAt).length,
    diasActivos: new Set(fechas.map((t) => isoDay(t))).size,
    horasEstimadas: Math.round(horas),
  };

  // ── PRs por módulo ──
  const mapa = new Map<string, { total: number; mergeados: number; abiertos: number; ultimo: number }>();
  for (const p of prsVivos) {
    const mod = moduloDePR(p.title);
    const e = mapa.get(mod) ?? { total: 0, mergeados: 0, abiertos: 0, ultimo: 0 };
    e.total++;
    if (p.mergedAt) e.mergeados++;
    else e.abiertos++;
    e.ultimo = Math.max(e.ultimo, Date.parse(p.mergedAt ?? p.createdAt));
    mapa.set(mod, e);
  }
  const prsPorModulo = [...mapa.entries()]
    .map(([modulo, e]) => ({ modulo, total: e.total, mergeados: e.mergeados, abiertos: e.abiertos, ultimo: e.ultimo ? isoDay(e.ultimo) : null }))
    .sort((a, b) => b.total - a.total || a.modulo.localeCompare(b.modulo));

  // ── Producción vs rama principal ──
  const produccion = analyzeProduccion(snap, prsVivos, now);

  if (!def) {
    return { definido: false, nombre: snap.repo.fullName, inicio, diasTranscurridos: inicio ? Math.max(0, Math.floor((now - Date.parse(inicio)) / DAY)) : 0, avancePct: 0, etapas: [], pert: null, ordenTrabajo: [], tiempo, prsPorModulo, produccion, avisos };
  }

  // ── Etapas ──
  const porId = new Map(def.etapas.map((e) => [e.id, e]));
  for (const e of def.etapas) {
    for (const d of e.depende ?? []) if (!porId.has(d)) avisos.push(`La etapa "${e.id}" depende de "${d}", que no existe.`);
  }
  const pendientes = def.etapas.filter((e) => e.estado !== "hecho");
  const idsPend = new Set(pendientes.map((e) => e.id));
  const preds = (e: EtapaDef) => (e.depende ?? []).filter((d) => idsPend.has(d) && d !== e.id);

  const duracion = (e: EtapaDef): number => {
    if (!e.estimacion) return 0;
    const esp = (e.estimacion.o + 4 * e.estimacion.m + e.estimacion.p) / 6;
    return e.estado === "en-curso" ? esp * (1 - Math.min(100, Math.max(0, e.avance ?? 50)) / 100) : esp;
  };

  // Pasada hacia adelante (inicio más temprano), con guarda contra ciclos.
  const ES = new Map<string, number>();
  const EF = new Map<string, number>();
  const visitando = new Set<string>();
  const adelante = (e: EtapaDef): number => {
    if (EF.has(e.id)) return EF.get(e.id)!;
    if (visitando.has(e.id)) {
      avisos.push(`Dependencia circular en la etapa "${e.id}": se ignora ese vínculo.`);
      return 0;
    }
    visitando.add(e.id);
    const es = Math.max(0, ...preds(e).map((d) => adelante(porId.get(d)!)));
    visitando.delete(e.id);
    ES.set(e.id, es);
    EF.set(e.id, es + duracion(e));
    return es + duracion(e);
  };
  pendientes.forEach(adelante);
  const fin = Math.max(0, ...[...EF.values()]);

  // Pasada hacia atrás (fin más tardío) → holgura.
  const sucesores = new Map<string, EtapaDef[]>();
  for (const e of pendientes) for (const d of preds(e)) sucesores.set(d, [...(sucesores.get(d) ?? []), e]);
  const LF = new Map<string, number>();
  const atras = (e: EtapaDef, guarda = new Set<string>()): number => {
    if (LF.has(e.id)) return LF.get(e.id)!;
    if (guarda.has(e.id)) return fin;
    guarda.add(e.id);
    const ss = sucesores.get(e.id) ?? [];
    const lf = ss.length ? Math.min(...ss.map((s) => atras(s, guarda) - duracion(s))) : fin;
    guarda.delete(e.id);
    LF.set(e.id, lf);
    return lf;
  };
  pendientes.forEach((e) => atras(e));

  // Ruta crítica: desde la etapa que termina última, retrocediendo por la predecesora que fija su inicio.
  const rutaCritica: string[] = [];
  let actual = [...pendientes].filter((e) => duracion(e) > 0).sort((a, b) => EF.get(b.id)! - EF.get(a.id)!)[0];
  const enRuta = new Set<string>();
  while (actual && !enRuta.has(actual.id)) {
    enRuta.add(actual.id);
    rutaCritica.unshift(actual.id);
    actual = preds(actual).map((d) => porId.get(d)!).sort((a, b) => EF.get(b.id)! - EF.get(a.id)!)[0];
  }

  const hoy = now;
  const etapas: EtapaCalc[] = def.etapas.map((e) => {
    const misPRs: RawPR[] = prsVivos.filter((p) => (e.scopes ?? []).includes(moduloDePR(p.title)));
    const conFecha = misPRs.map((p) => Date.parse(p.createdAt));
    const mergeadas = misPRs.filter((p) => p.mergedAt).map((p) => Date.parse(p.mergedAt!));
    const avance = e.estado === "hecho" ? 100 : e.estado === "pendiente" ? 0 : Math.min(100, Math.max(0, e.avance ?? 50));
    const esp = e.estimacion ? (e.estimacion.o + 4 * e.estimacion.m + e.estimacion.p) / 6 : null;
    const sigma = e.estimacion ? (e.estimacion.p - e.estimacion.o) / 6 : null;
    const pend = e.estado !== "hecho";
    let ini: string | null = e.inicio ?? (conFecha.length ? isoDay(Math.min(...conFecha)) : null);
    let fn: string | null = e.fin ?? (e.estado === "hecho" && mergeadas.length ? isoDay(Math.max(...mergeadas)) : null);
    let proyectada = false;
    if (pend && e.estimacion) {
      // Lo pendiente se proyecta desde hoy; lo que ya empezó conserva su inicio real.
      if (e.estado === "pendiente" || !ini) ini = sumarDias(hoy, ES.get(e.id) ?? 0);
      fn = sumarDias(hoy, EF.get(e.id) ?? 0);
      proyectada = true;
    }
    const holgura = pend && e.estimacion ? round((LF.get(e.id) ?? fin) - (EF.get(e.id) ?? 0), 1) : null;
    return {
      id: e.id,
      nombre: e.nombre,
      descripcion: e.descripcion ?? "",
      estado: e.estado,
      avance,
      depende: (e.depende ?? []).filter((d) => porId.has(d)),
      inicio: ini,
      fin: fn,
      proyectada,
      prsTotal: misPRs.length,
      estimacion: e.estimacion ?? null,
      esperado: esp === null ? null : round(esp, 1),
      sigma: sigma === null ? null : round(sigma, 1),
      holgura,
      critica: enRuta.has(e.id),
    };
  });

  const sigmaRuta = Math.sqrt(
    rutaCritica.reduce((s, id) => {
      const est = porId.get(id)?.estimacion;
      return est ? s + ((est.p - est.o) / 6) ** 2 : s;
    }, 0),
  );
  const diasEsperados = rutaCritica.reduce((s, id) => s + duracion(porId.get(id)!), 0);
  const pert = rutaCritica.length
    ? {
        diasEsperados: round(diasEsperados, 1),
        sigma: round(sigmaRuta, 1),
        rutaCritica,
        fechaEsperada: sumarDias(hoy, diasEsperados),
        fechaPesimista: sumarDias(hoy, diasEsperados + Z95 * sigmaRuta),
      }
    : null;

  const ordenTrabajo = pendientes
    .map((e) => e.id)
    .sort((a, b) => {
      const ea = porId.get(a)!;
      const eb = porId.get(b)!;
      return (ES.get(a)! - ES.get(b)!) || (ea.estado === "en-curso" ? -1 : 0) - (eb.estado === "en-curso" ? -1 : 0) || (enRuta.has(b) ? 1 : 0) - (enRuta.has(a) ? 1 : 0);
    });

  return {
    definido: true,
    nombre: def.proyecto ?? snap.repo.fullName,
    inicio,
    diasTranscurridos: inicio ? Math.max(0, Math.floor((now - Date.parse(inicio)) / DAY)) : 0,
    avancePct: etapas.length ? Math.round(etapas.reduce((s, e) => s + e.avance, 0) / etapas.length) : 0,
    etapas,
    pert,
    ordenTrabajo,
    tiempo,
    prsPorModulo,
    produccion,
    avisos,
  };
}

function analyzeProduccion(snap: RawSnapshot, prsVivos: RawPR[], now: number): ProyectoAnalysis["produccion"] {
  const prod = snap.deployments.filter((d) => /prod/i.test(d.environment) && d.sha).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  if (!prod) return null;
  const idx = snap.commits.findIndex((c) => c.sha === prod.sha);
  const pendientes =
    idx > 0
      ? snap.commits
          .slice(0, idx)
          .filter((c) => !isMergeCommit(c.message))
          .slice(0, 30)
          .map((c) => ({ sha: c.sha.slice(0, 7), message: c.message, date: c.date }))
      : [];
  const desde = now - 14 * DAY;
  const prodMs = Date.parse(prod.createdAt);
  const prsRecientes = prsVivos
    .filter((p) => p.mergedAt && Date.parse(p.mergedAt) >= desde)
    .sort((a, b) => Date.parse(b.mergedAt!) - Date.parse(a.mergedAt!))
    .slice(0, 12)
    .map((p) => ({ number: p.number, title: p.title, url: p.url, mergedAt: p.mergedAt!, enProduccion: Date.parse(p.mergedAt!) <= prodMs }));
  return { sha: prod.sha.slice(0, 7), fecha: prod.createdAt, conocido: idx >= 0, pendientes, prsRecientes };
}
