import type { AgentEvent } from "../agent/loop.ts";
import { redactForLogs } from "../config/redact.ts";
import type { Provider } from "../types.ts";

export function createAgentEventHandler(
  provider: Provider,
  model: string,
): (event: AgentEvent) => void {
  return (event: AgentEvent) => {
    if (event.type === "text") process.stdout.write(event.delta);
    else if (event.type === "tool_start")
      console.log(
        `\n -> ${event.call.name} ${redactForLogs(JSON.stringify(event.call.arguments))}`,
      );
    else if (event.type === "tool_end") {
      const lines = event.result.split("\n").length;
      console.log(
        `\n ${event.isError ? redactForLogs(event.result) : lines}`,
      );
    } else if (event.type === "turn_end") {
      const { usage, stopReason } = event.message;
      console.log(
        `\n\n  Provider: ${provider.name}, Model: ${model}, Input: ${usage.input}, Output: ${usage.output}, Stop Reason: ${stopReason}`,
      );
    }
  };
}
