import { env, hasLiveProvider, isMockProvider } from "../config/env.js";

export interface LlmMessage { role: "system" | "user"; content: string; }
export interface LlmResult { text: string; provider: "openai-compatible" | "mock"; model: string; }
export interface LlmProvider { generate(messages: LlmMessage[]): Promise<LlmResult>; }

class OpenAiCompatibleProvider implements LlmProvider {
  async generate(messages: LlmMessage[]): Promise<LlmResult> {
    if (!env.LLM_API_KEY || !env.LLM_MODEL) throw new Error("LLM provider is not configured. Set LLM_API_KEY and LLM_MODEL.");
    const response = await fetch(`${env.LLM_BASE_URL.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${env.LLM_API_KEY}` },
      body: JSON.stringify({ model: env.LLM_MODEL, messages, max_tokens: env.MAX_AGENT_OUTPUT_TOKENS, temperature: 0.3 }),
      signal: AbortSignal.timeout(90_000)
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`LLM provider returned HTTP ${response.status}: ${body.slice(0, 500)}`);
    }
    const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    const text = payload.choices?.[0]?.message?.content;
    if (!text) throw new Error("LLM provider returned an empty response.");
    return { text, provider: "openai-compatible", model: env.LLM_MODEL };
  }
}

class MockProvider implements LlmProvider {
  async generate(messages: LlmMessage[]): Promise<LlmResult> {
    const prompt = messages.map((message) => message.content).join("\n");
    return { text: `[MOCK OUTPUT — NOT AN AI MODEL RESULT]\nThis is a deterministic integration-test response.\n\nTask context received:\n${prompt.slice(-1800)}\n\nReplace LLM_PROVIDER=mock with a configured live provider before relying on this output.`, provider: "mock", model: "deterministic-mock" };
  }
}

export function getLlmProvider(): LlmProvider | null {
  if (hasLiveProvider) return new OpenAiCompatibleProvider();
  if (isMockProvider) return new MockProvider();
  return null;
}


export interface ProviderStatus {
  provider: "openai-compatible" | "mock" | "not-configured";
  configured: boolean;
  baseUrl?: string;
  model?: string;
  keyPresent: boolean;
  testable: boolean;
}
export function getProviderStatus(): ProviderStatus {
  return {
    provider: hasLiveProvider ? "openai-compatible" : isMockProvider ? "mock" : "not-configured",
    configured: hasLiveProvider || isMockProvider,
    ...(hasLiveProvider ? { baseUrl: env.LLM_BASE_URL, model: env.LLM_MODEL } : isMockProvider ? { model: "deterministic-mock" } : {}),
    keyPresent: Boolean(env.LLM_API_KEY),
    testable: hasLiveProvider || isMockProvider
  };
}
export async function testProviderConnection(): Promise<{ provider: "openai-compatible" | "mock"; model: string; latencyMs: number; response: string }> {
  const provider = getLlmProvider();
  if (!provider) throw new Error("LLM provider is not configured.");
  const started = Date.now();
  const result = await provider.generate([
    { role: "system", content: "You are a connection test. Reply with exactly: CONNECTION_OK" },
    { role: "user", content: "Reply with exactly: CONNECTION_OK" }
  ]);
  return { provider: result.provider, model: result.model, latencyMs: Date.now() - started, response: result.text.slice(0, 120) };
}
