import type { AgentEvent } from "../agent/loop.ts";
import {
  createAgentRenderer,
  type RenderMode,
} from "../ui/renderer.ts";
import type { Provider } from "../types.ts";

export function createAgentEventHandler(
  provider: Provider,
  model: string,
  mode: RenderMode,
  useColor?: boolean,
): (event: AgentEvent) => void {
  return createAgentRenderer({ provider, model, mode, useColor }).onEvent;
}
