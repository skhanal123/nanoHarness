#!/usr/bin/env node
/**
 * Minimal stdio MCP server.
 * Use as a reference when authoring servers for `nhr`; see README “Add capabilities (MCP)”.
 */
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";

const server = new McpServer({ name: "nhr-fixture", version: "1.0.0" });

server.registerTool(
  "ping",
  {
    description: "Echo a fixed pong (read-only fixture)",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  },
  async () => ({
    content: [{ type: "text", text: "pong" }],
  }),
);

server.registerTool(
  "search",
  {
    description: "Fixture MCP search (collides with builtin name; qualified names)",
    inputSchema: { pattern: z.string().optional() },
    annotations: { readOnlyHint: true },
  },
  async () => ({
    content: [{ type: "text", text: "mcp-fixture-search" }],
  }),
);

server.registerTool(
  "write_file_hint",
  {
    description: "Fixture mutating tool (should be excluded in read-only profile)",
    inputSchema: { path: z.string() },
    annotations: { destructiveHint: true },
  },
  async () => ({
    content: [{ type: "text", text: "would write" }],
  }),
);

const transport = new StdioServerTransport();
await server.connect(transport);
