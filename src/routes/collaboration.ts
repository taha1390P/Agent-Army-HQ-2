import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AGENTS } from "../agents/registry.js";
import { store } from "../storage/memory-store.js";

const createSchema = z.object({
  missionId: z.string().uuid().optional(),
  senderAgentId: z.string().min(1).max(80),
  recipientAgentId: z.string().min(1).max(80),
  kind: z.enum(["handoff", "question", "review", "response", "broadcast"]),
  subject: z.string().trim().min(3).max(160),
  content: z.string().trim().min(1).max(8000)
});

export async function registerCollaborationRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Params: { agentId: string }; Querystring: { direction?: "inbox" | "sent" | "all"; missionId?: string; limit?: string } }>("/api/agents/:agentId/messages", async (request, reply) => {
    const { agentId } = request.params;
    if (!AGENTS.some(agent => agent.id === agentId)) return reply.code(404).send({ error: "Agent not found." });
    const direction = request.query.direction ?? "inbox";
    if (!["inbox", "sent", "all"].includes(direction)) return reply.code(400).send({ error: "Invalid message direction." });
    if (request.query.missionId && !z.string().uuid().safeParse(request.query.missionId).success) return reply.code(400).send({ error: "Invalid missionId." });
    const limit = Math.min(100, Math.max(1, Number(request.query.limit) || 50));
    return { messages: await store.listAgentMessages(agentId, direction, request.query.missionId, limit) };
  });

  app.post("/api/messages", async (request, reply) => {
    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid agent message.", details: parsed.error.flatten() });
    const input = parsed.data;
    if (!AGENTS.some(agent => agent.id === input.senderAgentId) || !AGENTS.some(agent => agent.id === input.recipientAgentId)) {
      return reply.code(400).send({ error: "Sender and recipient must be registered agents." });
    }
    if (input.senderAgentId === input.recipientAgentId) return reply.code(400).send({ error: "An agent cannot message itself." });
    if (input.missionId && !await store.getMission(input.missionId)) return reply.code(404).send({ error: "Mission not found." });
    if (input.kind === "broadcast") {
      const recipients = AGENTS.filter(agent => agent.id !== input.senderAgentId);
      const messages = await Promise.all(recipients.map(agent => store.createAgentMessage({ ...input, recipientAgentId: agent.id })));
      return reply.code(201).send({ messages, deliveredTo: messages.length });
    }
    const message = await store.createAgentMessage(input);
    return reply.code(201).send({ message });
  });

  app.patch<{ Params: { id: string } }>("/api/messages/:id", async (request, reply) => {
    const id = z.string().uuid().safeParse(request.params.id);
    const body = z.object({ status: z.enum(["read", "resolved"]) }).safeParse(request.body);
    if (!id.success || !body.success) return reply.code(400).send({ error: "Invalid message update." });
    const message = await store.updateAgentMessageStatus(id.data, body.data.status);
    if (!message) return reply.code(404).send({ error: "Message not found." });
    return { message };
  });
}
