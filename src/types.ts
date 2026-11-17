import type { ToolKind } from "./tools/meta.ts";

export type Usage = { input: number; output: number };
export type StopReason = "stop" | "length" | "toolUse";


export type TextBlock =  {type: "text"; text: string}
export type ToolCallBlock = {type: "toolCall", id: string; name: string, arguments: Record<string, unknown>}
export type ContentBlock = TextBlock | ToolCallBlock;

export type UserMessage = { role: "user"; content: string };
export type AssistantMessage = {
  role: "assistant";
  content: ContentBlock[];
  usage: Usage;
  stopReason: StopReason;
};

export type ToolResultMessage = {
  role: "toolResult";
  toolCallId: string;
  toolName: string,
  content: string,
  isError: boolean,
}

export type Message = UserMessage | AssistantMessage | ToolResultMessage;

export type ToolSpec = {name: string, description: string, parameters: Record<string, unknown>}

/** Tool module export before `kind` is attached in tools/index.ts. */
export type ToolDefinition = ToolSpec & {
  execute: (args: Record<string, unknown>) => Promise<string>;
};

/** Provenance for policy/logging/UI; not sent to model providers (ToolSpec fields only). */
export type ToolSource = "builtin" | "mcp";

export type Tool = ToolDefinition & {
  kind: ToolKind;
  source?: ToolSource;
  /** Stable registry key; builtin tools keep short names for backward compatibility. */
  qualifiedName?: string;
  /** MCP `openWorldHint` — used by policy for network-oriented approval (US-I8). */
  mcpOpenWorld?: boolean;
};

export type Toolset = {
  tools: Tool[];
  byQualifiedName: ReadonlyMap<string, Tool>;
};

export type StreamEvent =
  | { type: "text_delta"; delta: string }
  | { type: "tool_use_stream_start" }
  | { type: "done"; message: AssistantMessage };

export type StreamOptions = {
  messages: Message[];
  model: string;
  system?: string;
  tools?: ToolSpec[]
};

export interface Provider {
  name: string;
  defaultModel: string;
  stream(opts: StreamOptions): AsyncIterable<StreamEvent>;
}