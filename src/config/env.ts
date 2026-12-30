import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().positive().default(3000),
  API_AUTH_TOKEN: z.string().min(24).optional(),
  API_READ_TOKEN: z.string().min(24).optional(),
  AGENT_API_TOKENS: z.string().default("{}"),
  AGENT_TOOL_PERMISSIONS: z.string().default("{}"),
  API_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(10).max(10_000).default(300),
  DATABASE_URL: z.string().url().optional(),
  LLM_PROVIDER: z.enum(["openai-compatible", "mock", ""]).default(""),
  LLM_API_KEY: z.string().optional(),
  LLM_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  LLM_MODEL: z.string().default(""),
  MAX_AGENT_OUTPUT_TOKENS: z.coerce.number().int().positive().max(8000).default(1200),
  RESOURCE_MAX_MISSION_ESTIMATED_TOKENS: z.coerce.number().int().min(0).max(10_000_000).default(0),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().min(250).max(30_000).default(1000),
  WORKER_LEASE_MS: z.coerce.number().int().min(10_000).max(900_000).default(120_000),
  WEB_RESEARCH_API_KEY: z.string().optional(),
  REPLICATE_API_TOKEN: z.string().optional(),
  REPLICATE_IMAGE_MODEL: z.string().regex(/^[a-z0-9-]+\/[a-z0-9-]+$/i).default("black-forest-labs/flux-schnell"),
  REPLICATE_VIDEO_MODEL: z.string().regex(/^[a-z0-9-]+\/[a-z0-9-]+$/i).default("minimax/video-01"),
  WEB_RESEARCH_BASE_URL: z.string().url().refine((value) => new URL(value).protocol === "https:", "Research endpoint must use HTTPS").default("https://api.tavily.com/search"),
});

export const env = schema.parse(process.env);
export const hasLiveProvider = env.LLM_PROVIDER === "openai-compatible" && Boolean(env.LLM_API_KEY && env.LLM_MODEL);
export const isMockProvider = env.LLM_PROVIDER === "mock";

if (env.NODE_ENV === "production" && !env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be configured in production. Refusing to start with volatile in-memory storage.");
}
