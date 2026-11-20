/**
 * Multi-agent handoff contract (types only in v1 — no orchestrator router).
 *
 * Future orchestrators emit {@link HandoffDelegationPacket} to worker invocations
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