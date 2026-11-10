import {
  defaultPolicyEvaluator,
  resolvePolicyDecision,
  type PolicyEvaluator,
  type PolicyRequest,
} from "./policy.ts";
import type {
  AssistantMessage,
  Message,
  Provider,
  Tool,
  ToolCallBlock,
} from "../types.ts";
import { toolKind } from "../tools/meta.ts";

export type AgentEvent =
  | { type: "text"; delta: string }
  | { type: "tool_start"; call: ToolCallBlock }
  | { type: "tool_end"; call: ToolCallBlock; result: string; isError: boolean }
  | {
      type: "tool_policy";
      call: ToolCallBlock;
      outcome: "denied" | "skipped";
      message: string;
    }
  | { type: "turn_end"; message: AssistantMessage }
  | { type: "message"; message: Message };

export type AgentOptions = {
  provider: Provider;
  model: string;
  system?: string;
  tools: Tool[];
  messages: Message[];
  maxTurns?: number;
  onEvent: (event: AgentEvent) => void;
  sessionMode?: "repl" | "one-shot";
  trust?: boolean;
  /** Defaults to {@link defaultPolicyEvaluator}. */
  policy?: PolicyEvaluator;
  onPolicyPrompt?: (request: PolicyRequest) => Promise<boolean>;
};

export async function runAgent(opts: AgentOptions): Promise<void> {
  const { provider, model, system, tools, messages, onEvent } = opts;
  const maxTurns = opts.maxTurns ?? 20;
  const sessionMode = opts.sessionMode ?? "one-shot";
  const trust = opts.trust ?? false;
  const evaluatePolicy = opts.policy ?? defaultPolicyEvaluator;

  const push = (message: Message) => {
    messages.push(message);
    onEvent({ type: "message", message });
  };

  for (let turn = 1; turn <= maxTurns; ++turn) {
    let assistant: AssistantMessage | undefined;
    for await (const event of provider.stream({ messages, model, system, tools })) {
      if (event.type === "text_delta") onEvent({ type: "text", delta: event.delta });
      else assistant = event.message;
    }
    if (!assistant) throw new Error("nhr: model returned no assistant message");
    push(assistant);
    onEvent({ type: "turn_end", message: assistant });

    if (assistant.stopReason !== "toolUse") return;

    for (const call of assistant.content) {
      if (call.type !== "toolCall") continue;
      onEvent({ type: "tool_start", call });
      let result: string;
      let isError = false;

      try {
        const tool = tools.find((t) => t.name === call.name);
        if (!tool) throw new Error(`unknown tool name: ${call.name}`);

        const kind = tool.kind ?? toolKind(tool.name);
        const policyRequest: PolicyRequest = {
          toolName: call.name,
          kind,
          arguments: call.arguments,
          sessionMode,
          trust,
        };
        const decision = evaluatePolicy(policyRequest);
        const resolution = await resolvePolicyDecision(decision, policyRequest, {
          trust,
          onPrompt: opts.onPolicyPrompt,
        });

        if (resolution.resolved === "skip") {
          onEvent({
            type: "tool_policy",
            call,
            outcome: resolution.outcome,
            message: resolution.message,
          });
          result = `Error: ${resolution.message}`;
          isError = true;
        } else {
          result = await tool.execute(call.arguments);
        }
      } catch (e) {
        result = `Error ${e instanceof Error ? e.message : String(e)}`;
        isError = true;
      }
      onEvent({ type: "tool_end", call, result, isError });
      push({
        role: "toolResult",
        toolCallId: call.id,
        toolName: call.name,
        content: result,
        isError,
      });
    }
  }
  throw new Error(`nhr: stopped after ${maxTurns} turns without finishing`);
}
