import { findBash } from "../tools/bash.ts";
import { getWorkspaceRoot } from "../tools/util.ts";
import { planBashSpawn, type BashSpawnPlan, type SandboxMode } from "../sandbox/index.ts";
export type BashPolicyMode = "auto" | "prompt" | "deny";

export type ShellPolicyDecision =
  | { action: "allow" }
  | { action: "deny"; reason: string }
  | { action: "prompt"; reason?: string };

let bashPolicyMode: BashPolicyMode = "prompt";

export function getBashPolicyMode(): BashPolicyMode {
  return bashPolicyMode;
}

export function setBashPolicyMode(mode: BashPolicyMode): void {
  bashPolicyMode = mode;
}

/** Default per plan P1.5: auto only when full profile and sandbox auto. */
export function defaultBashPolicyFor(profile: string, sandbox: SandboxMode): BashPolicyMode {
  return profile === "full" && sandbox === "auto" ? "auto" : "prompt";
}

const HARD_DENY: { test: (command: string) => boolean; reason: string }[] = [
  {
    test: (c) => /\bsudo\b/i.test(c),
    reason: "sudo is blocked by harness policy",
  },
  {
    test: (c) => /(?:^|[\s;&|])(?:su)(?:\s|$)/i.test(c) && !/\bsudo\b/i.test(c),
    reason: "su is blocked by harness policy",
  },
  {
    test: (c) => /\b(mkfs|mkswap|fdisk)\b/i.test(c),
    reason: "disk formatting tools are blocked by harness policy",
  },
  {
    test: (c) => /\bdd\b/i.test(c) && /\bof\s*=\s*\/dev\//i.test(c),
    reason: "dd to block devices is blocked by harness policy",
  },
];

const NETWORK_TOOLS = /\b(curl|wget|nc|ncat|netcat|telnet|ftp|ssh|scp|sftp)\b/i;

/** Test hook so policy smoke tests can assert auto-allow without bwrap (US-G27). */
let bashSpawnPlanTestHook: ((workspace: string, bash: string, command: string) => BashSpawnPlan | null) | null =
  null;

export function setBashSpawnPlanTestHook(
  hook: ((workspace: string, bash: string, command: string) => BashSpawnPlan | null) | null,
): void {
  bashSpawnPlanTestHook = hook;
}

export function planBashSpawnForPolicy(workspace: string, bash: string, command: string): BashSpawnPlan {
  const hooked = bashSpawnPlanTestHook?.(workspace, bash, command);
  if (hooked) return hooked;
  return planBashSpawn(workspace, bash, command);
}

function hardDenyReason(command: string): string | null {
  for (const rule of HARD_DENY) {
    if (rule.test(command)) return rule.reason;
  }
  return null;
}

/**
 * P1.5 shell policy — uses the same {@link planBashSpawn} path as the bash tool (US-G22, US-G27).
 */
export function evaluateShellPolicy(
  command: string,
  mode: BashPolicyMode = bashPolicyMode,
): ShellPolicyDecision {
  const trimmed = command.trim();
  if (!trimmed) {
    return { action: "deny", reason: "empty shell command" };
  }

  const catastrophic = hardDenyReason(trimmed);
  if (catastrophic) {
    return { action: "deny", reason: catastrophic };
  }

  if (mode === "deny") {
    return { action: "deny", reason: "bash is disabled (--bash-policy deny)" };
  }

  if (mode === "prompt") {
    return {
      action: "prompt",
      reason: "shell execution requires explicit approval",
    };
  }

  // mode === "auto" (US-G26)
  if (NETWORK_TOOLS.test(trimmed)) {
    return {
      action: "deny",
      reason:
        "outbound network shell tools are blocked under --bash-policy auto (v1 sandbox is filesystem-focused)",
    };
  }

  const workspace = getWorkspaceRoot();
  const bash = findBash();
  const plan = planBashSpawnForPolicy(workspace, bash, trimmed);

  if (plan.sandboxed) {
    return { action: "allow" };
  }

  return {
    action: "prompt",
    reason: "bash will run without kernel sandbox; approval required",
  };
}
