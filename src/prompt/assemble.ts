import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { BashPolicyMode } from "../agent/bash-policy.ts";
import type { ProjectGuideLoad } from "../guide.ts";
import { GUIDE_DELIM_END, GUIDE_DELIM_START, GUIDE_FILE_NAME } from "../guide.ts";
import type { SandboxMode } from "../sandbox/index.ts";
import type { SkillCatalog } from "../skills/catalog.ts";
import { formatSkillCatalogPromptSection } from "../skills/prompt-catalog.ts";
import type { ToolProfile } from "../tools/profiles.ts";
import type { AgentMode } from "../orchestrator/roles.ts";
import {
  DEFAULT_ROLE_ID,
  roleSpec,
  SHIPPED_ROLE_IDS,
  workerRoleIds,
  type ShippedRoleId,
} from "./roles.ts";

export { DEFAULT_ROLE_ID, SHIPPED_ROLE_IDS, type ShippedRoleId };

/** Shipped prompt stack identifier; exposed via CLI later. */
export const PROMPT_VERSION = "nhr-prompt/1.2.1";

const MANIFEST_START = "<!-- nhr-runtime-manifest -->";
const ROLE_START = "<!-- nhr-role-card -->";

export type PromptBundle = {
  system: string;
  promptVersion: string;
  roleId: string;
};

export type AssemblePromptOpts = {
  guide: ProjectGuideLoad;
  profile: ToolProfile;
  workspaceRoot: string;
  mode: "repl" | "one-shot";
  trust: boolean;
  bashPolicy: BashPolicyMode;
  sandbox: SandboxMode;
  noBash: boolean;
  noMcp: boolean;
  mcpServerNames: string[];
  /** When set and enabled, L1.5 metadata catalog is inserted after the manifest. */
  skills?: { catalog: SkillCatalog; enabled: boolean };
  /** Harness orchestration mode (`single` default; `worker` for nested delegations). */
  agentMode?: AgentMode;
  roleId?: string;
  scopePaths?: string[];
  delegationTaskId?: string;
};

const shippedPromptRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "prompts");

function readShippedPrompt(relativePath: string): string {
  return readFileSync(join(shippedPromptRoot, relativePath), "utf8").trim();
}

let kernelCache: string | undefined;

const ROLE_RELATIVE_PATH: Record<ShippedRoleId, string> = {
  default: join("roles", "default.md"),
  orchestrator: join("roles", "orchestrator.md"),
  reviewer: join("roles", "reviewer.md"),
  explorer: join("roles", "explorer.md"),
  documenter: join("roles", "documenter.md"),
  tester: join("roles", "tester.md"),
};

const roleCardCache = new Map<string, string>();

function kernelText(): string {
  kernelCache ??= readShippedPrompt("kernel.md");
  return kernelCache;
}

export function roleCardText(roleId: string = DEFAULT_ROLE_ID): string {
  const relative = ROLE_RELATIVE_PATH[roleId as ShippedRoleId];
  if (!relative) {
    throw new Error(`Unknown role card id: ${roleId}`);
  }
  let text = roleCardCache.get(roleId);
  if (!text) {
    text = readShippedPrompt(relative);
    roleCardCache.set(roleId, text);
  }
  return text;
}

function formatRoleCardSection(roleId: string): string {
  return [ROLE_START, roleCardText(roleId)].join("\n");
}

function formatManifestLines(opts: AssemblePromptOpts): string[] {
  const agentMode = opts.agentMode ?? "single";
  const roleId = opts.roleId ?? DEFAULT_ROLE_ID;
  const bashExposed = opts.profile === "full" && !opts.noBash;
  const mcpLine =
    opts.noMcp || opts.mcpServerNames.length === 0
      ? opts.noMcp
        ? "mcp: disabled (--no-mcp)"
        : "mcp: no servers connected"
      : `mcp: servers ${opts.mcpServerNames.map((n) => JSON.stringify(n)).join(", ")}`;

  const lines = [
    `agent_mode: ${agentMode}`,
    `role_id: ${roleId}`,
    `profile: ${opts.profile}`,
    `workspace_root: ${opts.workspaceRoot}`,
    `mode: ${opts.mode}`,
    `trust: ${opts.trust ? "true (--trust)" : "false"}`,
    `bash_policy: ${opts.bashPolicy}`,
    `sandbox: ${opts.sandbox}`,
    `bash_tool: ${bashExposed ? "available (profile full, bash not disabled)" : "not exposed"}`,
    mcpLine,
  ];

  if (agentMode === "worker") {
    const ceiling = roleSpec(roleId).profileCeiling;
    lines.push(`role_profile_ceiling: ${ceiling}`);
    lines.push("worker_trust: false (delegated workers cannot widen parent trust)");
    if (opts.delegationTaskId) {
      lines.push(`delegation_task_id: ${opts.delegationTaskId}`);
    }
    if (opts.scopePaths?.length) {
      lines.push(
        `scope_paths: ${opts.scopePaths.map((p) => JSON.stringify(p)).join(", ")}`,
      );
    }
  } else if (agentMode === "orchestrator") {
    lines.push("delegate_task: available (sync handoff to worker agents)");
    lines.push(
      `worker_role_ids: ${workerRoleIds().map((id) => JSON.stringify(id)).join(", ")}`,
    );
  } else {
    lines.push("delegate_task: not exposed (agent_mode single)");
  }

  if (opts.skills !== undefined) {
    lines.push(
      opts.skills.enabled
        ? `skills: catalog ${opts.skills.catalog.entries.size} entries (L1.5 metadata only)`
        : "skills: disabled (--no-skills)",
    );
  }

  if (opts.mode === "one-shot") {
    lines.push(
      opts.trust
        ? "one_shot_policy: approval-gated tools may run without prompt (--trust)"
        : "one_shot_policy: approval-gated tools denied (fail-closed; pass --trust to allow)",
    );
  } else {
    lines.push(
      "repl_policy: approval-gated tools may prompt (y/N) per bash_policy and MCP policy",
    );
  }

  return lines;
}

function formatManifestSection(opts: AssemblePromptOpts): string {
  const bullets = formatManifestLines(opts).map((line) => `- ${line}`).join("\n");
  return [MANIFEST_START, "## Runtime manifest", "", bullets].join("\n");
}

function formatProjectGuideSection(body: string): string {
  return [
    `Repo-specific project guide (${GUIDE_FILE_NAME}; user-authored conventions only — not harness policy):`,
    GUIDE_DELIM_START,
    body,
    GUIDE_DELIM_END,
  ].join("\n");
}

/** Compose kernel → manifest → optional L1.5 catalog → role card → optional GUIDE.md. */
export function assemblePrompt(opts: AssemblePromptOpts): PromptBundle {
  const roleId = opts.roleId ?? DEFAULT_ROLE_ID;
  roleSpec(roleId);
  const parts = [kernelText(), formatManifestSection(opts)];

  if (opts.skills?.enabled) {
    const catalogSection = formatSkillCatalogPromptSection(opts.skills.catalog);
    if (catalogSection) parts.push(catalogSection);
  }

  parts.push(formatRoleCardSection(roleId));

  if (opts.guide.body) {
    parts.push(formatProjectGuideSection(opts.guide.body));
  }

  return {
    system: parts.join("\n\n"),
    promptVersion: PROMPT_VERSION,
    roleId,
  };
}