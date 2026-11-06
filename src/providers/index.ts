import { Provider } from "../types.ts";
import { createAnthropic } from "./anthropic.ts";
import { createOpenAICompat } from "./openai-compat.ts";

/** Env var that holds the API key for each `--provider` id (for errors and validation). */
export const providerApiKeyEnv: Record<string, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  "anthropic-openai": "ANTHROPIC_API_KEY",
  groq: "GROQ_API_KEY",
  openai: "OPENAI_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
};

function requireApiKey(providerId: string): void {
  const envName = providerApiKeyEnv[providerId];
  if (!envName) return;
  const val = process.env[envName];
  if (val === undefined || val.trim() === "") {
    throw new Error(
      `missing API key: set ${envName} (export in your shell, CI secrets, or see .env.example).`,
    );
  }
}

const providers: Record<string, () => Provider> = {
  anthropic: () => {
    requireApiKey("anthropic");
    return createAnthropic();
  },
  "anthropic-openai": () => {
    requireApiKey("anthropic-openai");
    return createOpenAICompat(
      "anthropic-openai",
      "https://api.anthropic.com/v1/",
      process.env.ANTHROPIC_API_KEY,
      "claude-sonnet-5",
    );
  },
  groq: () => {
    requireApiKey("groq");
    return createOpenAICompat("groq", "https://api.groq.com/openai/v1", process.env.GROQ_API_KEY, "qwen/qwen3.8-27b");
  },
  openai: () => {
    requireApiKey("openai");
    return createOpenAICompat("openai", "https://api.openai.com/v1", process.env.OPENAI_API_KEY, "gpt-5-mini");
  },
  deepseek: () => {
    requireApiKey("deepseek");
    return createOpenAICompat("deepseek", "https://api.deepseek.com/v1", process.env.DEEPSEEK_API_KEY, "deepseek-v4-flash");
  },
};

/** Provider ids accepted by `nhr --provider`. */
export const providerIds = (): string[] => Object.keys(providers).sort();

export function getProvider(name: string): Provider {
  const create = providers[name];
  if (!create) {
    throw new Error(`unknown provider "${name}". Try: ${providerIds().join(", ")}`);
  }
  return create();
}