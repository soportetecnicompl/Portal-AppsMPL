import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import type { GitHubClient } from "./client";

export interface TarFile {
  path: string; // sin el directorio raíz "owner-repo-sha/"
  size: number;
  content: Buffer | null; // null si no se pidió el contenido
}

const MAX_COMPRESSED_BYTES = 120 * 1024 * 1024;

function octal(buf: Buffer): number {
  const s = buf.toString("ascii").replace(/\0.*$/, "").trim();
  return s ? parseInt(s, 8) : 0;
}

function cstr(buf: Buffer): string {
  return buf.toString("utf8").replace(/\0.*$/, "");
}

/** Extrae `path=` de un registro pax extendido ("NN path=valor\n"). */
function paxPath(body: Buffer): string | undefined {
  for (const line of body.toString("utf8").split("\n")) {
    const m = line.match(/^\d+ path=(.*)$/);
    if (m) return m[1];
  }
  return undefined;
}

/**
 * Lector tar en streaming. Solo conserva en memoria el contenido de los archivos
 * para los que `wantsContent` devuelve true; el resto se salta byte a byte.
 */
export async function* readTar(
  source: AsyncIterable<Buffer>,
  wantsContent: (path: string, size: number) => boolean,
): AsyncGenerator<TarFile> {
  let buf: Buffer = Buffer.alloc(0);
  let pendingPath: string | undefined;

  type State =
    | { kind: "header" }
    | { kind: "skip"; left: number }
    | { kind: "collect"; total: number; size: number; path: string; pax: boolean; emit: boolean };
  let state: State = { kind: "header" };

  for await (const chunk of source) {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    for (;;) {
      if (state.kind === "skip") {
        const n = Math.min(buf.length, state.left);
        buf = buf.subarray(n);
        state.left -= n;
        if (state.left > 0) break;
        state = { kind: "header" };
        continue;
      }
      if (state.kind === "collect") {
        if (buf.length < state.total) break;
        const body = buf.subarray(0, state.size);
        buf = buf.subarray(state.total);
        const cur = state;
        state = { kind: "header" };
        if (cur.pax) {
          pendingPath = paxPath(body);
        } else if (cur.emit) {
          yield { path: cur.path, size: cur.size, content: Buffer.from(body) };
        }
        continue;
      }
      // header
      if (buf.length < 512) break;
      const h = buf.subarray(0, 512);
      buf = buf.subarray(512);
      if (h.every((b) => b === 0)) continue;
      const size = octal(h.subarray(124, 136));
      const type = String.fromCharCode(h[156] || 48);
      const pad = (512 - (size % 512)) % 512;
      let name = cstr(h.subarray(0, 100));
      const prefix = cstr(h.subarray(345, 500));
      if (prefix) name = `${prefix}/${name}`;
      if (pendingPath) {
        name = pendingPath;
        pendingPath = undefined;
      }
      if (type === "x") {
        state = { kind: "collect", total: size + pad, size, path: name, pax: true, emit: false };
      } else if (type === "g" || type === "5" || (type !== "0" && type !== "7")) {
        state = size + pad > 0 ? { kind: "skip", left: size + pad } : { kind: "header" };
      } else {
        const rel = name.split("/").slice(1).join("/");
        if (!rel) {
          state = { kind: "skip", left: size + pad };
        } else if (wantsContent(rel, size)) {
          state = { kind: "collect", total: size + pad, size, path: rel, pax: false, emit: true };
        } else {
          yield { path: rel, size, content: null };
          state = size + pad > 0 ? { kind: "skip", left: size + pad } : { kind: "header" };
        }
      }
    }
  }
}

/** Descarga el tarball de una rama y lo expone como flujo de archivos. */
export async function* streamRepoTarball(
  client: GitHubClient,
  owner: string,
  repo: string,
  ref: string,
  wantsContent: (path: string, size: number) => boolean,
  signal?: AbortSignal,
): AsyncGenerator<TarFile> {
  const res = await client.raw(`/repos/${owner}/${repo}/tarball/${encodeURIComponent(ref)}`, signal);
  if (!res.body) throw new Error("GitHub no devolvió el archivo comprimido del repositorio.");
  const src = Readable.fromWeb(res.body as never);
  let bytes = 0;
  src.on("data", (c: Buffer) => {
    bytes += c.length;
    if (bytes > MAX_COMPRESSED_BYTES) src.destroy(new Error("El repositorio es demasiado grande para escanear el código (>120 MB)."));
  });
  const gz = createGunzip();
  src.on("error", (e) => gz.destroy(e));
  signal?.addEventListener("abort", () => src.destroy(new Error("tiempo de descarga agotado")), { once: true });
  src.pipe(gz);
  yield* readTar(gz as AsyncIterable<Buffer>, wantsContent);
}
