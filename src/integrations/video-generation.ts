import { z } from "zod";
import { env } from "../config/env.js";

const predictionSchema = z.object({
  id: z.string().optional(),
  status: z.enum(["starting", "processing", "succeeded", "failed", "canceled"]),
  output: z.union([z.string(), z.array(z.string())]).nullable().optional(),
  error: z.string().nullable().optional(),
  urls: z.object({ get: z.string().url().optional() }).optional()
});

export function getVideoGenerationStatus() {
  return {
    provider: "replicate",
    configured: Boolean(env.REPLICATE_API_TOKEN),
    keyPresent: Boolean(env.REPLICATE_API_TOKEN),
    model: env.REPLICATE_VIDEO_MODEL,
    maxPromptLength: 1800,
    timeoutMs: 180000
  };
}

function safeVideoUrl(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "https:" || !(url.hostname === "replicate.delivery" || url.hostname.endsWith(".replicate.delivery"))) {
    throw new Error("Unsupported video output URL.");
  }
  return url.toString();
}

export async function generateVideo(prompt: string): Promise<{ video: { url: string; provider: "replicate"; model: string }; latencyMs: number }> {
  if (!env.REPLICATE_API_TOKEN) throw new Error("Video provider is not configured.");
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 180000);
  try {
    let response = await fetch("https://api.replicate.com/v1/models/" + env.REPLICATE_VIDEO_MODEL + "/predictions", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + env.REPLICATE_API_TOKEN,
        "Content-Type": "application/json",
        Prefer: "wait=30"
      },
      body: JSON.stringify({ input: { prompt, prompt_optimizer: true } }),
      signal: controller.signal
    });
    if (!response.ok) throw new Error("Video provider request failed.");
    let parsed = predictionSchema.safeParse(await response.json());
    if (!parsed.success) throw new Error("Unexpected video provider response.");
    let prediction = parsed.data;
    while (prediction.status === "starting" || prediction.status === "processing") {
      if (!prediction.urls?.get) throw new Error("Missing prediction polling URL.");
      await new Promise(resolve => setTimeout(resolve, 1500));
      response = await fetch(prediction.urls.get, {
        headers: { Authorization: "Bearer " + env.REPLICATE_API_TOKEN },
        signal: controller.signal
      });
      if (!response.ok) throw new Error("Video polling failed.");
      parsed = predictionSchema.safeParse(await response.json());
      if (!parsed.success) throw new Error("Unexpected video polling response.");
      prediction = parsed.data;
    }
    if (prediction.status !== "succeeded") throw new Error("Video generation did not succeed.");
    const output = prediction.output ? (Array.isArray(prediction.output) ? prediction.output : [prediction.output]) : [];
    const first = output.find(value => typeof value === "string" && value.length > 0);
    if (!first) throw new Error("No video output returned.");
    return {
      video: { url: safeVideoUrl(first), provider: "replicate", model: env.REPLICATE_VIDEO_MODEL },
      latencyMs: Date.now() - started
    };
  } finally {
    clearTimeout(timer);
  }
}
