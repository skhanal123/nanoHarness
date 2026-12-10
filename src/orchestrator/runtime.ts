import { randomUUID } from "node:crypto";
import { runAgent, type AgentEvent } from "../agent/loop.ts";
import type { PolicyRequest } from "../agent/policy.ts";
import type { BashPolicyMode } from "../agent/bash-policy.ts";
import { assemblePrompt } from "../prompt/assemble.ts";
import type {
  HandoffDelegationPacket,
  HandoffResultPacket,
} from "../prompt/handoff.ts";
import { HANDOFF_PACKET_VERSION } from "../prompt/handoff.ts";
import type { ProjectGuideLoad } from "../guide.ts";
import type { SandboxMode } from "../sandbox/index.ts";
import type { SkillCatalog } from "../skills/catalog.ts";
import type { Message, Provider, Tool } from "../types.ts";
import { buildToolset } from "../tools/registry.ts";
import type { ToolProfile } from "../tools/profiles.ts";
import {
  DEFAULT_ROLE_ID,
  effectiveProfileForRole,
  isShippedRoleId,
  type AgentMode,
} from "./roles.ts";
import {
  beginWorkerHandoff,
  endWorkerHandoff,
  takeCapturedHandoffResult,
} from "./worker-handoff.ts";

export type OrchestratorParentContext = {
  provider: Provider;
  model: string;
  sessionMode: "repl" | "one-shot";
  trust: boolean;
  profile: ToolProfile;
  noBash: boolean;
  noMcp: boolean;
  mcpServerNames: string[];
  mcpExtensions: Tool[];
  workspaceRoot: string;
  bashPolicy: BashPolicyMode;
  sandbox: SandboxMode;
  guide: ProjectGuideLoad;
  skills?: { catalog: SkillCatalog; enabled: boolean };
  toolsByQualifiedName: ReadonlyMap<string, Tool>;
  onPolicyPrompt?: (request: PolicyRequest) => Promise<boolean>;
  onEvent?: (event: AgentEvent) => void;
};

let parentContext: OrchestratorParentContext | undefined;

export function setOrchestratorParentContext(
  ctx: OrchestratorParentContext | undefined,
): void {
  parentContext = ctx;
}

export function patchOrchestratorParentContext(
  patch: Partial<OrchestratorParentContext>,
): void {
  if (!parentContext) return;
  parentContext = { ...parentContext, ...patch };
}

export function getOrchestratorParentContext(): OrchestratorParentContext {
  if (!parentContext) {
    throw new Error("delegate_task requires an active orchestrator session context");
  }
  return parentContext;
}

function formatWorkerUserMessage(delegation: HandoffDelegationPacket): string {
  const lines = [
    `Delegated task (${HANDOFF_PACKET_VERSION})`,
    `task_id: ${delegation.task_id}`,
    "",
    "## Goal",
    delegation.goal,
  ];
  if (delegation.constraints?.length) {
    lines.push("", "## Constraints", ...delegation.constraints.map((c) => `- ${c}`));
  }
  if (delegation.scope_paths?.length) {
    lines.push(
      "",
      "## Scope paths (prefer staying within)",
      ...delegation.scope_paths.map((p) => `- ${p}`),
    );
  }
  lines.push(
    "",
    "You do not have the parent conversation. When done, call submit_handoff_result with your outcome.",
  );
  return lines.join("\n");
}

export type RunDelegatedWorkerOpts = {
  delegation: HandoffDelegationPacket;
  parent: OrchestratorParentContext;
  maxTurns?: number;
};

/** Sync handoff: nested `runAgent` with fresh messages and worker prompt/tools. */
export async function runDelegatedWorker(
  opts: RunDelegatedWorkerOpts,
): Promise<HandoffResultPacket> {
  const { delegation, parent } = opts;
  const roleId = delegation.role_id ?? DEFAULT_ROLE_ID;
  if (!isShippedRoleId(roleId)) {
    return {
      task_id: delegation.task_id,
      status: "failed",
      summary: `Unknown role_id ${JSON.stringify(roleId)}`,
    };
  }

  const workerProfile = effectiveProfileForRole(parent.profile, roleId);
  const workerToolset = buildToolset({
    profile: workerProfile,
    noBash: parent.noBash,
    extensions: parent.mcpExtensions,
    agentMode: "worker" satisfies AgentMode,
  });

  const workerSystem = assemblePrompt({
    guide: parent.guide,
    profile: workerProfile,
    workspaceRoot: parent.workspaceRoot,
    mode: parent.sessionMode,
    trust: false,
    bashPolicy: parent.bashPolicy,
    sandbox: parent.sandbox,
    noBash: parent.noBash,
    noMcp: parent.noMcp,
    mcpServerNames: parent.mcpServerNames,
    skills: parent.skills,
    agentMode: "worker",
    roleId,
    scopePaths: delegation.scope_paths,
    delegationTaskId: delegation.task_id,
  });

  const messages: Message[] = [
    { role: "user", content: formatWorkerUserMessage(delegation) },
  ];

  beginWorkerHandoff(delegation.task_id);
  const noopEvent = opts.parent.onEvent;
  try {
    await runAgent({
      provider: parent.provider,
      model: parent.model,
      system: workerSystem.system,
      tools: workerToolset.tools,
      toolsByQualifiedName: workerToolset.byQualifiedName,
      messages,
      maxTurns: opts.maxTurns ?? 16,
      onEvent: noopEvent ?? (() => {}),
      sessionMode: parent.sessionMode,
      trust: false,
      onPolicyPrompt: parent.onPolicyPrompt,
      onToolExecuted: ({ toolName, isError }) => {
        if (toolName === "submit_handoff_result" && !isError) return "stop";
        return "continue";
      },
    });
  } finally {
    endWorkerHandoff();
  }

  const result = takeCapturedHandoffResult();
  if (result) return result;

  return {
    task_id: delegation.task_id,
    status: "failed",
    summary: "Worker ended without submit_handoff_result",
  };
}

/** Eval oracles set `NHR_EVAL_FIXED_TASK_ID=1` for deterministic nested handoff scripts. */
export const EVAL_FIXED_TASK_ID = "eval-task-fixed";

export function newTaskId(): string {
  if (process.env.NHR_EVAL_FIXED_TASK_ID === "1") {
    return EVAL_FIXED_TASK_ID;
  }
  return randomUUID().slice(0, 8);
}

export function buildDelegationPacket(input: {
  goal: string;
  constraints?: string[];
  scope_paths?: string[];
  role_id?: string;
  task_id?: string;
}): HandoffDelegationPacket {
  return {
    task_id: input.task_id ?? newTaskId(),
    goal: input.goal,
    constraints: input.constraints,
    scope_paths: input.scope_paths,
    role_id: input.role_id ?? DEFAULT_ROLE_ID,
  };
}