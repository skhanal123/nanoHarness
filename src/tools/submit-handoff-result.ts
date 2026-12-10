import type { ToolDefinition } from "../types.ts";
import { parseHandoffResultPacket, formatHandoffResultForTool } from "../prompt/handoff.ts";
import { captureHandoffResult } from "../orchestrator/worker-handoff.ts";

export const submitHandoffResultTool: ToolDefinition = {
  name: "submit_handoff_result",
  description:
    "Required to finish a delegated worker task. Submit the structured handoff result for the active task_id (ends the worker run).",
  parameters: {
    type: "object",
    properties: {
      task_id: { type: "string", description: "Must match the delegated task_id." },
      status: {
        type: "string",
        enum: ["completed", "failed", "blocked", "cancelled"],
        description: "Terminal status for this delegation.",
      },
      summary: { type: "string", description: "Short outcome for the orchestrator." },
      blockers: {
        type: "array",
        items: { type: "string" },
        description: "Optional reasons the task could not proceed.",
      },
      artifacts: {
        type: "array",
        items: {
          type: "object",
          properties: {
            path: { type: "string" },
            label: { type: "string" },
            summary: { type: "string" },
          },
        },
        description: "Optional files or outputs the orchestrator should know about.",
      },
    },
    required: ["task_id", "status"],
  },
  async execute(args: Record<string, unknown>): Promise<string> {
    const parsed = parseHandoffResultPacket(args);
    if (!parsed.ok) throw new Error(parsed.error);
    captureHandoffResult(parsed.packet);
    return formatHandoffResultForTool(parsed.packet);
  },
};