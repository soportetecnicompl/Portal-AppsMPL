import type { ExecutiveReport } from "../types";
import { parseReport, SYSTEM_PROMPT, type Summary } from "./report";

export interface LlmConfig {
  apiKey: string;
  model: string;
}

const MODELO_POR_DEFECTO = "claude-sonnet-5-5";

/** La clave vive solo en el entorno. Sin ella el reporte se arma con reglas locales. */
export function llmConfigFromEnv(): LlmConfig | null {
  const apiKey = process.env.AI_API_KEY?.trim();
  if (!apiKey) return null;
  return { apiKey, model: process.env.AI_MODEL?.trim() || MODELO_POR_DEFECTO };
}

/**
 * Pide el diagnóstico a Anthropic. Esta función es el único punto que habla con el proveedor:
 * para cambiar de LLM basta con reemplazar su cuerpo, `parseReport` y `SYSTEM_PROMPT` no cambian.
 */
export async function generateWithLlm(cfg: LlmConfig, summary: Summary): Promise<ExecutiveReport> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": cfg.apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: 2000,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: `Métricas del proyecto (JSON):\n${JSON.stringify(summary, null, 2)}` }],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`El LLM respondió ${res.status}`);
  const data = (await res.json()) as { content: { type: string; text?: string }[] };
  const text = data.content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
  return parseReport(text, cfg.model);
}
