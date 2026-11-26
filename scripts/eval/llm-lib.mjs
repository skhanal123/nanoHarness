#!/usr/bin/env node
/**
 * Phase 5 — optional LLM eval helpers (API keys, scenarios doc, cache path).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { loadYaml, repoRoot, writeRepoFile } from "./lib.mjs";

export const LLM_SCENARIOS_PATH = "evals/scenarios/llm.yaml";
export const LLM_SUITE_CACHE_PATH = "evals/.cache/llm-suite.json";
export const LLM_SUITE_ID = "nhr-llm@1";

export async function loadEvalDotenv() {
  const root = repoRoot();
  const { config } = await import("dotenv");
  const paths = [
    join(root, ".env"),
    process.env.USERPROFILE
      ? join(process.env.USERPROFILE, ".nanoharness.env")
      : null,
    process.env.HOME
      ? join(process.env.HOME, ".config", "nanoharness", "env")
      : null,
  ].filter(Boolean);
  for (const p of paths) {
    if (existsSync(p)) config({ path: p });
  }
}

export function loadLlmScenariosDoc() {
  return loadYaml(LLM_SCENARIOS_PATH);
}

/**
 * @param {object} [overrides]
 * @returns {Promise<{ providerId: string, model: string, envName?: string, hasKey: boolean, provider?: import('../../dist/types.js').Provider }>}
 */
export async function resolveLlmProviderConfig(overrides = {}) {
  const mod = await import(
    pathToFileURL(join(repoRoot(), "dist/providers/index.js")).href
  );
  const doc = loadLlmScenariosDoc();
  const defaults = doc.defaults ?? {};
  const providerId =
    process.env.NHR_EVAL_LLM_PROVIDER ??
    overrides.provider ??
    defaults.provider ??
    "deepseek";
  const envName = mod.providerApiKeyEnv[providerId];
  const key = envName ? process.env[envName]?.trim() : "";
  const hasKey = Boolean(key);
  let model =
    process.env.NHR_EVAL_LLM_MODEL ??
    overrides.model ??
    defaults.model ??
    undefined;
  let provider;
  if (hasKey) {
    provider = mod.getProvider(providerId);
    if (!model) model = provider.defaultModel;
  }
  return {
    providerId,
    model: model ?? "",
    envName,
    hasKey,
    provider,
  };
}

export function writeLlmSuiteCache(suite) {
  writeRepoFile(LLM_SUITE_CACHE_PATH, `${JSON.stringify(suite, null, 2)}\n`);
}

export function readLlmSuiteCache() {
  const abs = join(repoRoot(), LLM_SUITE_CACHE_PATH);
  if (!existsSync(abs)) return undefined;
  try {
    return JSON.parse(readFileSync(abs, "utf8"));
  } catch {
    return undefined;
  }
}