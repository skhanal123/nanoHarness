import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { loadEnv, userEnvFileHint } from "./config/env.ts";
import { redactForLogs } from "./config/redact.ts";
import { getProvider, providerIds } from "./providers/index.ts";
import type { AssistantMessage, Message, Provider } from "./types.ts";
import { tools } from "./tools/index.ts";
import { runAgent, AgentEvent } from "./agent/loop.ts";

// Shell/CI env wins; optional user file and cwd `.env` fill gaps (see plan Phase B).
loadEnv();

const pkgVersion = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version as string;

function printHelp(): void {
  const names = providerIds().join(", ");
  console.log(`nanoHarness — terminal agent CLI

Usage:
  nhr -p "your prompt" [--provider <name>] [--model <model>]

Options:
  -p, --prompt     User prompt (required unless --help or --version)
  --provider       Model provider (default: deepseek). One of: ${names}
  --model          Override the provider default model
  -h, --help       Show this message
  --version        Print version number

Environment:
  Precedence: shell/CI (highest), then optional user file (${userEnvFileHint()}),
  then ./.env in the current working directory. User file is optional so you do not
  need to export keys in every new terminal. Variable names: see .env.example.

Examples:
  nhr -p "list files in src"
  nhr -p "summarize README.md" --provider anthropic
`);
}

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    help: { type: "boolean", short: "h" },
    version: { type: "boolean" },
    prompt: { type: "string", short: "p" },
    provider: { type: "string", default: "deepseek" },
    model: { type: "string" },
  },
  allowPositionals: false,
  strict: true,
});

if (values.help) {
  printHelp();
  process.exit(0);
}

if (values.version) {
  console.log(pkgVersion);
  process.exit(0);
}

if (!values.prompt) {
  console.error(`nhr: missing prompt. Example: nhr -p "your task here" [--provider deepseek]
Run nhr --help for options.`);
  process.exit(1);
}

let provider: Provider;
try {
  provider = getProvider(values.provider);
} catch (e) {
  console.error(`nhr: ${e instanceof Error ? e.message : String(e)}
Run nhr --help for valid --provider values.`);
  process.exit(1);
}

const model = values.model ?? provider.defaultModel;
const messages: Message[] = [{ role: "user", content: values.prompt }];

await runAgent({
  provider,
  model,
  tools,
  messages,
  onEvent: (event: AgentEvent) => {
    if (event.type === "text") process.stdout.write(event.delta);
    else if (event.type === "tool_start")
      console.log(`\n -> ${event.call.name} ${redactForLogs(JSON.stringify(event.call.arguments))}`);
    else if (event.type === "tool_end") {
      const lines = event.result.split("\n").length;
      console.log(`\n ${event.isError ? redactForLogs(event.result) : lines}`);
    } else if (event.type === "turn_end") {
      const { usage, stopReason } = event.message;
      console.log(`\n\n  ${provider.name} ... ${model} ... ${usage.input} ... ${usage.output} ... ${stopReason}`);
    }
  },
});

async function callModel1(): Promise<AssistantMessage> {
  for await (const event of provider.stream({ messages, model, tools })) {
    if (event.type === "text_delta") process.stdout.write(event.delta);
    else {
      const { usage, stopReason } = event.message;
      console.log(`\n\n  ${provider.name} ... ${model} ... ${usage.input} ... ${usage.output} ... ${stopReason}`);
      return event.message;
    }
  }
  throw new Error("stream ended without a final message");
}