import { z } from "zod";
import { env } from "../config/env.js";

const responseSchema = z.object({
  answer: z.string().nullable().optional(),
  results: z.array(z.object({
    title: z.string().optional(),
    url: z.string().url(),
    content: z.string().optional(),
    score: z.number().optional(),
    published_date: z.string().nullable().optional()
  })).max(20)
});

export interface WebResearchResult {
  title: string;
  url: string;
  snippet: string;
  score?: number;
  publishedDate?: string;
}

export function getWebResearchStatus() {
  return {
    provider: "tavily",
    configured: Boolean(env.WEB_RESEARCH_API_KEY),
    keyPresent: Boolean(env.WEB_RESEARCH_API_KEY),
    endpoint: env.WEB_RESEARCH_BASE_URL,
    maxResults: 5,
    timeoutMs: 12_000
  };
}

export async function searchPublicWeb(query: string): Promise<{ answer?: string; results: WebResearchResult[]; latencyMs: number }> {
  if (!env.WEB_RESEARCH_API_KEY) throw new Error("Web research provider is not configured.");
  const started = Date.now();
  const response = await fetch(env.WEB_RESEARCH_BASE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: env.WEB_RESEARCH_API_KEY,
      query,
      search_depth: "basic",
      max_results: 5,
      include_answer: true,
      include_raw_content: false
    }),
    signal: AbortSignal.timeout(12_000)
  });
  if (!response.ok) throw new Error("Web research provider request failed.");
  const raw: unknown = await response.json();
  const parsed = responseSchema.safeParse(raw);
  if (!parsed.success) throw new Error("Web research provider returned an unexpected response.");
  const results = parsed.data.results.slice(0, 5).map((item) => {
    const url = new URL(item.url);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Provider returned an unsupported URL.");
    return {
      title: (item.title ?? "Untitled source").slice(0, 300),
      url: url.toString(),
      snippet: (item.content ?? "").slice(0, 1600),
      ...(typeof item.score === "number" ? { score: item.score } : {}),
      ...(item.published_date ? { publishedDate: item.published_date.slice(0, 80) } : {})
    };
  });
  return {
    ...(parsed.data.answer ? { answer: parsed.data.answer.slice(0, 4000) } : {}),
    results,
    latencyMs: Date.now() - started
  };
}
