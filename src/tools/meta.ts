/** Tool classification for the policy gate (P1-lite); P1-full rules can use the same kinds. */
export type ToolKind = "read" | "write" | "shell" | "search" | "interactive";

const TOOL_KINDS: Record<string, ToolKind> = {
  list: "read",
  stat: "read",
  read: "read",
  skill_read: "read",
  head: "read",
  tail: "read",
  wc: "read",
  find: "search",
  search: "search",
  write: "write",
  edit: "write",
  mkdir: "write",
  bash: "shell",
  ask_user: "interactive",
  delegate_task: "interactive",
  submit_handoff_result: "interactive",
};

export function toolKind(name: string): ToolKind {
  const kind = TOOL_KINDS[name];
  if (!kind) throw new Error(`nhr: missing tool kind metadata for "${name}"`);
  return kind;
}
