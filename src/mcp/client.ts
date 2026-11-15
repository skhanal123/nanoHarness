import { Client, type ClientOptions } from "@modelcontextprotocol/client";

/** Shown to MCP servers during initialize / per-request clientInfo (2026-07-28). */
export const MCP_CLIENT_INFO = { name: "nanoharness", version: "1.0.0" } as const;

/**
 * Prefer the current MCP revision (2026-07-28) via `server/discover`, with
 * automatic fallback to the legacy `initialize` handshake for older stdio servers.
 *
 * @see https://ts.sdk.modelcontextprotocol.io/v2/protocol-versions.md
 */
export const MCP_CLIENT_OPTIONS = {
  versionNegotiation: { mode: "auto" as const },
} satisfies ClientOptions;

export function createMcpClient(): Client {
  return new Client(MCP_CLIENT_INFO, MCP_CLIENT_OPTIONS);
}
