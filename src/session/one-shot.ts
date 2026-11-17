import type { AgentEvent } from "../agent/loop.ts";
import { runAgent } from "../agent/loop.ts";
import type { Message, Provider, Tool } from "../types.ts";

export type OneShotOptions = {
  provider: Provider;
  model: string;
  tools: Tool[];
  toolsByQualifiedName?: ReadonlyMap<string, Tool>;
  prompt: string;
  onEvent: (event: AgentEvent) => void;
  /** Optional workspace guide from `GUIDE.md` (US-H8). */
  system?: string;
  /** Allow policy-prompted tools (e.g. bash) without interactive approval (US-G08). */
  trust?: boolean;
};

/** Single-turn `nhr -p "…"` — unchanged contract for scripts, CI, and README examples. */
export async function runOneShot(opts: OneShotOptions): Promise<void> {
  const messages: Message[] = [{ role: "user", content: opts.prompt }];
  await runAgent({
    provider: opts.provider,
    model: opts.model,
    system: opts.system,
    tools: opts.tools,
    toolsByQualifiedName: opts.toolsByQualifiedName,
    messages,
    onEvent: opts.onEvent,
    sessionMode: "one-shot",
    trust: opts.trust,
  });
}
