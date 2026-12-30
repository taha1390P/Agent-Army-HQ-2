import type { ToolRisk } from "../domain/types.js";
import { getWebResearchStatus } from "./web-research.js";
import { getImageGenerationStatus } from "./image-generation.js";
import { getVideoGenerationStatus } from "./video-generation.js";

export interface ToolDescriptor {
  id: string;
  name: string;
  category: "research" | "media" | "automation" | "developer";
  description: string;
  risk: ToolRisk;
  status: "registered" | "not_configured" | "disabled";
  requiresApproval: boolean;
  executionEnabled: boolean;
}

export const TOOL_REGISTRY: ToolDescriptor[] = [
  { id: "web-research", name: "Web Research Connector", category: "research", description: "Search public web sources through an approved connector.", risk: "medium", status: "not_configured", requiresApproval: true, executionEnabled: false },
  { id: "image-generation", name: "Image Generation Connector", category: "media", description: "Create images through a configured image provider.", risk: "medium", status: "not_configured", requiresApproval: true, executionEnabled: false },
  { id: "video-generation", name: "Video Generation Connector", category: "media", description: "Create video assets through a configured video provider.", risk: "high", status: "not_configured", requiresApproval: true, executionEnabled: false },
  { id: "workflow-automation", name: "Workflow Automation Connector", category: "automation", description: "Trigger workflows or modify connected services.", risk: "critical", status: "disabled", requiresApproval: true, executionEnabled: false },
  { id: "developer-tools", name: "Developer Tool Connector", category: "developer", description: "Use repository and build tools with scoped permissions.", risk: "high", status: "not_configured", requiresApproval: true, executionEnabled: false }
];

export const getTool = (id: string) => TOOL_REGISTRY.find(tool => tool.id === id);

export function getToolRegistry() {
  const researchReady = getWebResearchStatus().configured;
  const imageReady = getImageGenerationStatus().configured;
  const videoReady = getVideoGenerationStatus().configured;
  return TOOL_REGISTRY.map(tool => {
    if (tool.id === "web-research") return { ...tool, status: researchReady ? "registered" as const : "not_configured" as const, executionEnabled: researchReady };
    if (tool.id === "image-generation") return { ...tool, status: imageReady ? "registered" as const : "not_configured" as const, executionEnabled: imageReady };
    if (tool.id === "video-generation") return { ...tool, status: videoReady ? "registered" as const : "not_configured" as const, executionEnabled: videoReady };
    return tool;
  });
}
