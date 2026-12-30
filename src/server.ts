import "dotenv/config";
import Fastify from "fastify";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().positive().default(3000),
});

const env = envSchema.parse(process.env);
const app = Fastify({ logger: true });

app.get("/health", async () => ({
  status: "ok",
  service: "agent-army-hq",
  environment: env.NODE_ENV,
  timestamp: new Date().toISOString(),
}));

const start = async (): Promise<void> => {
  try {
    await app.listen({ host: env.HOST, port: env.PORT });
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
};

await start();
