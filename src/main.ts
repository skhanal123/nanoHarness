import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { loadEnv, userEnvFileHint } from "./config/env.ts";
import { getProvider, providerIds } from "./providers/index.ts";
import type { Provider } from "./types.ts";
import { tools } from "./tools/index.ts";
import { createAgentRenderer } from "./ui/renderer.ts";
import { shouldUseColor } from "./ui/theme.ts";
import { runOneShot } from "./session/one-shot.ts";
import { runRepl } from "./session/repl.ts";

// Shell/CI env wins; optional user file and cwd `.env` fill gaps (see plan Phase B).
loadEnv();

const pkgVersion = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version as string;

function printHelp(): void {
  const names = providerIds().join(", ");
  console.log(`nanoHarness — terminal agent CLI

Usage:
  nhr                          Interactive session (TTY stdin)
  nhr -p "your prompt" [--provider <name>] [--model <model>]

Options:
  -p, --prompt     User prompt (one-shot mode; omit for interactive REPL)
  --provider       Model provider (default: deepseek). One of: ${names}
  --model          Override the provider default model
  --no-color       Plain output (no ANSI styling)
  -h, --help       Show this message
  --version        Print version number

Interactive session:
  Run nhr in a terminal (TTY stdin) for multi-turn chat; use -p for one-shot scripts/CI.
  Commands: /help, /clear (reset context), /exit or /quit; Ctrl+D also exits.

Environment:
  Precedence: shell/CI (highest), then optional user file (${userEnvFileHint()}),
  then ./.env in the current working directory. User file is optional so you do not
  need to export keys in every new terminal. Variable names: see .env.example.
  Colors: disabled when NO_COLOR is set or with --no-color; FORCE_COLOR can enable
  ANSI when stdout is not a TTY.

Examples:
  nhr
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
    "no-color": { type: "boolean", default: false },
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

if (!values.prompt && !process.stdin.isTTY) {
  console.error(`nhr: no prompt and stdin is not interactive. Use: nhr -p "your task"
Or run nhr in a terminal without piping stdin for an interactive session.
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
const mode = values.prompt ? ("one-shot" as const) : ("repl" as const);
const useColor = shouldUseColor({
  forcePlain: Boolean(values["no-color"]),
});
const renderer = createAgentRenderer({
  provider,
  model,
  mode,
  useColor,
});

const sessionOpts = { provider, model, tools, onEvent: renderer.onEvent, renderer };

if (values.prompt) {
  try {
    await runOneShot({ ...sessionOpts, prompt: values.prompt });
  } catch (e) {
    console.error(`nhr: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
  process.exit(0);
}

await runRepl(sessionOpts);
process.exit(0);
