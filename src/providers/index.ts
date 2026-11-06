import { Provider } from "../types.ts";
import { createAnthropic } from "./anthropic.ts";
import { createOpenAICompat } from "./openai-compat.ts";

const providers: Record<string, () => Provider> = {
  anthropic: createAnthropic,
  "anthropic-openai": () =>
    createOpenAICompat(
      "anthropic-openai",
      "https://api.anthropic.com/v1/",
      process.env.ANTHROPIC_API_KEY!,
      "claude-sonnet-5",
    ),
  groq: () =>
    createOpenAICompat("groq", "https://api.groq.com/openai/v1", process.env.GROQ_API_KEY!, "qwen/qwen3.8-27b"),
  openai: () =>
    createOpenAICompat("openai", "https://api.openai.com/v1", process.env.OPENAI_API_KEY!, "gpt-5-mini"),
  deepseek: () =>
    createOpenAICompat("deepseek", "https://api.deepseek.com/v1", process.env.DEEPSEEK_API_KEY!, "deepseek-v4-flash"),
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