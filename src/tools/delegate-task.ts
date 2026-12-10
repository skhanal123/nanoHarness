import type { ToolDefinition } from "../types.ts";
import { DEFAULT_ROLE_ID, isShippedRoleId, roleSpec, workerRoleIds } from "../prompt/roles.ts";
import {
  buildDelegationPacket,
  getOrchestratorParentContext,
  runDelegatedWorker,
} from "../orchestrator/runtime.ts";
import { formatHandoffResultForTool } from "../prompt/handoff.ts";

function parseStringArray(
  raw: unknown,
  field: string,
): { ok: true; value: string[] } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, value: [] };
  if (!Array.isArray(raw)) return { ok: false, error: `${field} must be an array of strings` };
  for (let i = 0; i < raw.length; i++) {
    if (typeof raw[i] !== "string") {
      return { ok: false, error: `${field}[${i}] must be a string` };
    }
  }
  return { ok: true, value: raw as string[] };
}

/** Parse model-supplied delegate_task arguments (exported for smoke tests). */
export function parseDelegateTaskArgs(
  raw: unknown,
):
  | {
      ok: true;
      goal: string;
      constraints: string[];
      scope_paths: string[];
      role_id: string;
    }
  | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "arguments must be an object" };
  }
  const args = raw as Record<string, unknown>;
  const goal = args.goal;
  if (typeof goal !== "string" || !goal.trim()) {
    return { ok: false, error: "goal must be a non-empty string" };
  }
  const constraints = parseStringArray(args.constraints, "constraints");
  if (!constraints.ok) return constraints;
  const scope_paths = parseStringArray(args.scope_paths, "scope_paths");
  if (!scope_paths.ok) return scope_paths;
  const role_id =
    args.role_id === undefined
      ? DEFAULT_ROLE_ID
      : typeof args.role_id === "string"
        ? args.role_id.trim()
        : "";
  if (!role_id) return { ok: false, error: "role_id must be a non-empty string when set" };
  if (!isShippedRoleId(role_id)) {
    return { ok: false, error: `unknown role_id ${JSON.stringify(role_id)}` };
  }
  return {
    ok: true,
    goal: goal.trim(),
    constraints: constraints.value,
    scope_paths: scope_paths.value,
    role_id,
  };
}

const WORKER_ROLE_HINT = workerRoleIds()
  .map((id) => `${id} (${roleSpec(id).profileCeiling} ceiling)`)
  .join("; ");

export const delegateTaskTool: ToolDefinition = {
  name: "delegate_task",
  description: `Spawn a worker agent with a fresh context (handoff delegation packet). Returns a structured HandoffResultPacket — not the worker tool transcript. Sync: blocks until the worker finishes. Worker roles: ${WORKER_ROLE_HINT}.`,
  parameters: {
    type: "object",
    properties: {
      goal: {
        type: "string",
        description: "Clear outcome for the worker (one bounded task).",
      },
      constraints: {
        type: "array",
        items: { type: "string" },
        description: "Optional policy or style constraints.",
      },
      scope_paths: {
        type: "array",
        items: { type: "string" },
        description: "Optional workspace-relative paths to prefer.",
      },
      role_id: {
        type: "string",
        enum: [...workerRoleIds()],
        description:
          "Worker role card id (orchestrator/coordinator roles cannot be delegated).",
      },
    },
    required: ["goal"],
  },
  async execute(args: Record<string, unknown>): Promise<string> {
    const parsed = parseDelegateTaskArgs(args);
    if (!parsed.ok) throw new Error(parsed.error);
    if (roleSpec(parsed.role_id).canDelegate) {
      throw new Error(`role_id ${JSON.stringify(parsed.role_id)} cannot be used for worker delegation`);
    }
    const parent = getOrchestratorParentContext();
    const delegation = buildDelegationPacket({
      goal: parsed.goal,
      constraints: parsed.constraints.length ? parsed.constraints : undefined,
      scope_paths: parsed.scope_paths.length ? parsed.scope_paths : undefined,
      role_id: parsed.role_id,
    });
    const result = await runDelegatedWorker({ delegation, parent });
    return formatHandoffResultForTool(result);
  },
};