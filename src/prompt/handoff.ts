/**
 * Multi-agent handoff contract (`nhr-handoff/1.0.0`).
 *
 * Orchestrators emit {@link HandoffDelegationPacket} to worker invocations
 * and collect {@link HandoffResultPacket} without passing full transcripts.
 *
 * @example JSON shapes (informal schema for adopters)
 * ```json
 * {
 *   "delegation": {
 *     "task_id": "task-7f3a",
 *     "goal": "Fix failing vitest in packages/api",
 *     "constraints": ["no dependency major bumps", "match existing error style"],
 *     "scope_paths": ["packages/api"],
 *     "role_id": "default"
 *   },
 *   "result": {
 *     "task_id": "task-7f3a",
 *     "status": "completed",
 *     "blockers": [],
 *     "artifacts": [{ "path": "packages/api/src/foo.ts", "summary": "null guard added" }],
 *     "summary": "Tests green; one file changed."
 *   }
 * }
 * ```
 */

export const HANDOFF_PACKET_VERSION = "nhr-handoff/1.0.0";

export type HandoffTaskStatus =
  | "pending"
  | "in_progress"
  | "completed"
  | "failed"
  | "blocked"
  | "cancelled";

/** Worker-bound task issued by a future orchestrator (delegation). */
export type HandoffDelegationPacket = {
  task_id: string;
  goal: string;
  constraints?: string[];
  scope_paths?: string[];
  /** Shipped role card id (v1 worker: `"default"`). */
  role_id?: string;
};

export type HandoffArtifact = {
  /** Workspace-relative path when the artifact is a file change or output file. */
  path?: string;
  label?: string;
  summary?: string;
};

/** Worker reply to the orchestrator after a delegated task. */
export type HandoffResultPacket = {
  task_id: string;
  status: HandoffTaskStatus;
  blockers?: string[];
  artifacts?: HandoffArtifact[];
  summary?: string;
};

const TASK_STATUSES: readonly HandoffTaskStatus[] = [
  "pending",
  "in_progress",
  "completed",
  "failed",
  "blocked",
  "cancelled",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseHandoffResultPacket(
  raw: unknown,
): { ok: true; packet: HandoffResultPacket } | { ok: false; error: string } {
  if (!isRecord(raw)) return { ok: false, error: "handoff result must be an object" };
  const task_id = raw.task_id;
  const status = raw.status;
  if (typeof task_id !== "string" || !task_id.trim()) {
    return { ok: false, error: "task_id must be a non-empty string" };
  }
  if (typeof status !== "string" || !TASK_STATUSES.includes(status as HandoffTaskStatus)) {
    return { ok: false, error: `status must be one of: ${TASK_STATUSES.join(", ")}` };
  }
  const packet: HandoffResultPacket = {
    task_id: task_id.trim(),
    status: status as HandoffTaskStatus,
  };
  if (raw.summary !== undefined) {
    if (typeof raw.summary !== "string") {
      return { ok: false, error: "summary must be a string when set" };
    }
    packet.summary = raw.summary;
  }
  if (raw.blockers !== undefined) {
    if (!Array.isArray(raw.blockers)) {
      return { ok: false, error: "blockers must be an array of strings when set" };
    }
    for (let i = 0; i < raw.blockers.length; i++) {
      if (typeof raw.blockers[i] !== "string") {
        return { ok: false, error: `blockers[${i}] must be a string` };
      }
    }
    packet.blockers = raw.blockers as string[];
  }
  if (raw.artifacts !== undefined) {
    if (!Array.isArray(raw.artifacts)) {
      return { ok: false, error: "artifacts must be an array when set" };
    }
    const artifacts: HandoffArtifact[] = [];
    for (let i = 0; i < raw.artifacts.length; i++) {
      const item = raw.artifacts[i];
      if (!isRecord(item)) return { ok: false, error: `artifacts[${i}] must be an object` };
      const entry: HandoffArtifact = {};
      if (item.path !== undefined) {
        if (typeof item.path !== "string") {
          return { ok: false, error: `artifacts[${i}].path must be a string` };
        }
        entry.path = item.path;
      }
      if (item.label !== undefined) {
        if (typeof item.label !== "string") {
          return { ok: false, error: `artifacts[${i}].label must be a string` };
        }
        entry.label = item.label;
      }
      if (item.summary !== undefined) {
        if (typeof item.summary !== "string") {
          return { ok: false, error: `artifacts[${i}].summary must be a string` };
        }
        entry.summary = item.summary;
      }
      artifacts.push(entry);
    }
    packet.artifacts = artifacts;
  }
  return { ok: true, packet };
}

export function formatHandoffResultForTool(packet: HandoffResultPacket): string {
  return JSON.stringify({ version: HANDOFF_PACKET_VERSION, ...packet }, null, 2);
}