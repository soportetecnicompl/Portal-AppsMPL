import type { RepoRef } from "../types";

const API = "https://api.github.com";

export class GitHubError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = "GitHubError";
  }
}

/** Acepta URL https, ssh, "github.com/o/r" o "o/r". */
export function parseRepoUrl(input: string): RepoRef {
  const raw = input.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  const m =
    raw.match(/github\.com[/:]([^/\s]+)\/([^/\s#?]+)/i) ?? raw.match(/^([\w.-]+)\/([\w.-]+)$/);
  if (!m) throw new GitHubError("URL de repositorio no válida. Usa https://github.com/propietario/repo.", 400);
  return { owner: m[1], name: m[2] };
}

export class GitHubClient {
  rateRemaining: number | null = null;

  constructor(private token?: string) {}

  headers(accept = "application/vnd.github+json"): Record<string, string> {
    const h: Record<string, string> = {
      Accept: accept,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "dashboard-mpl",
    };
    if (this.token) h.Authorization = `Bearer ${this.token}`;
    return h;
  }

  private async request(
    path: string,
    params?: Record<string, string | number>,
    opts: { signal?: AbortSignal; accept?: string } = {},
  ): Promise<Response> {
    const url = new URL(path.startsWith("http") ? path : API + path);
    for (const [k, v] of Object.entries(params ?? {})) url.searchParams.set(k, String(v));
    const res = await fetch(url, { headers: this.headers(opts.accept), cache: "no-store", signal: opts.signal });
    const remaining = res.headers.get("x-ratelimit-remaining");
    if (remaining !== null) this.rateRemaining = Number(remaining);
    if (!res.ok) throw await this.toError(res);
    return res;
  }

  private async toError(res: Response): Promise<GitHubError> {
    let detail = "";
    try {
      detail = ((await res.json()) as { message?: string }).message ?? "";
    } catch {
      /* sin cuerpo */
    }
    if (res.status === 401) return new GitHubError("Token de GitHub inválido o vencido.", 401);
    if (res.status === 404)
      return new GitHubError(
        this.token
          ? "Repositorio no encontrado, o el token no tiene acceso a él."
          : "Repositorio no encontrado. Si es privado, configura GITHUB_TOKEN.",
        404,
      );
    if (res.status === 403 || res.status === 429) {
      const reset = res.headers.get("x-ratelimit-reset");
      const when = reset ? ` Se restablece a las ${new Date(Number(reset) * 1000).toLocaleTimeString("es-HN")}.` : "";
      return new GitHubError(`Límite de la API de GitHub alcanzado (${detail || res.status}).${when}`, 429);
    }
    return new GitHubError(`GitHub respondió ${res.status}${detail ? `: ${detail}` : ""}`, res.status);
  }

  async get<T>(path: string, params?: Record<string, string | number>): Promise<T> {
    return (await this.request(path, params)).json() as Promise<T>;
  }

  /** Recorre páginas hasta `maxPages` o hasta que una página venga incompleta. */
  async paginate<T>(
    path: string,
    params: Record<string, string | number> = {},
    maxPages = 3,
  ): Promise<{ items: T[]; truncated: boolean }> {
    const perPage = 100;
    const items: T[] = [];
    for (let page = 1; page <= maxPages; page++) {
      const chunk = (await (await this.request(path, { ...params, per_page: perPage, page })).json()) as T[];
      items.push(...chunk);
      if (chunk.length < perPage) return { items, truncated: false };
    }
    return { items, truncated: true };
  }

  /** Respuesta cruda (para el tarball). */
  async raw(path: string, signal?: AbortSignal): Promise<Response> {
    return this.request(path, undefined, { signal });
  }

  /** Búsqueda de código con fragmentos de coincidencia (requiere token). */
  async searchCode(
    q: string,
    page: number,
  ): Promise<{ items: { path: string; text_matches?: { fragment: string }[] }[]; total_count: number }> {
    const res = await this.request("/search/code", { q, per_page: 100, page }, { accept: "application/vnd.github.text-match+json" });
    return res.json();
  }
}
