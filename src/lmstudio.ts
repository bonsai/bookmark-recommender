/**
 * lmstudio — LM Studio API client (via Windows curl.exe proxy)
 * LM StudioはWindows 127.0.0.1で動作中 → curl.exe経由でアクセス
 */

const BASE = "http://127.0.0.1:1234/v1";

// ── curl.exe 経由でリクエスト ────────────────────────────────
async function curlPost(path: string, body: object): Promise<any> {
  const url = `${BASE}${path}`;
  const json = JSON.stringify(body);
  const { execSync } = await import("node:child_process");
  const cmd = `curl.exe -s -X POST "${url}" -H "Content-Type: application/json" -d '${json.replace(/'/g, "'\\''")}'`;
  const out = execSync(cmd, { encoding: "utf-8", timeout: 30000 });
  return JSON.parse(out);
}

async function curlGet(path: string): Promise<any> {
  const url = `${BASE}${path}`;
  const { execSync } = await import("node:child_process");
  const cmd = `curl.exe -s "${url}"`;
  const out = execSync(cmd, { encoding: "utf-8", timeout: 10000 });
  return JSON.parse(out);
}

// ── Embedding ────────────────────────────────────────────────
export async function embed(texts: string[]): Promise<number[][]> {
  const data = await curlPost("/embeddings", {
    model: "text-embedding-nomic-embed-text-v1.5",
    input: texts,
  });
  return data.data.map((d: any) => d.embedding);
}

export async function embedOne(text: string): Promise<number[]> {
  const [v] = await embed([text]);
  return v;
}

// ── Cosine similarity ────────────────────────────────────────
export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) + 1e-10);
}

// ── Chat completion ──────────────────────────────────────────
export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export async function chat(
  messages: ChatMessage[],
  opts?: { model?: string; temperature?: number; max_tokens?: number }
): Promise<string> {
  const data = await curlPost("/chat/completions", {
    model: opts?.model ?? "google/gemma-4-e4b",
    messages,
    temperature: opts?.temperature ?? 0.7,
    max_tokens: opts?.max_tokens ?? 4096,
  });
  return data.choices[0].message.content;
}

// ── Health check ─────────────────────────────────────────────
export async function health(): Promise<{ ok: boolean; models: string[] }> {
  try {
    const data = await curlGet("/models");
    return { ok: true, models: data.data.map((m: any) => m.id) };
  } catch {
    return { ok: false, models: [] };
  }
}
