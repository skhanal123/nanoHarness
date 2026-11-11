/**
 * Strip values that look like secrets from strings we print to the console (US-B4).
 * Does not log env var names beyond what we already print for "missing key" errors.
 */

const SENSITIVE_ENV_KEY =
  /(?:API[_-]?KEY|_SECRET|SECRET[_A-Z]|_TOKEN|TOKEN|PASSWORD|AUTH|BEARER|PRIVATE[_-]?KEY)/i;

/** Whether an env var name should not be forwarded to shell children (US-G16). */
export function isSensitiveEnvKey(key: string): boolean {
  return SENSITIVE_ENV_KEY.test(key) || /_KEY$/i.test(key);
}

/**
 * Copy of the current process env with credentials stripped, for bash spawns (US-G16).
 */
export function envForShellChild(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env)) {
    if (isSensitiveEnvKey(key)) delete env[key];
  }
  return env;
}

/** Env keys whose values should never appear verbatim in log output. */
function collectEnvValuesToRedact(): string[] {
  const out: string[] = [];
  for (const [key, val] of Object.entries(process.env)) {
    if (!val || val.length < 8) continue;
    if (isSensitiveEnvKey(key)) {
      out.push(val);
    }
  }
  // Longest first so nested or overlapping literals get fully covered
  return [...new Set(out)].sort((a, b) => b.length - a.length);
}

let cachedSensitiveValues: string[] | null = null;

function sensitiveEnvLiteralValues(): string[] {
  cachedSensitiveValues ??= collectEnvValuesToRedact();
  return cachedSensitiveValues;
}

/** Heuristic patterns for common credential shapes in arbitrary text. */
function redactKnownPatterns(s: string): string {
  return s
    .replace(/\bsk-(?:ant-)?[a-zA-Z0-9_-]{20,}\b/g, "[redacted]")
    .replace(/\bBearer\s+[a-zA-Z0-9._\-/+=]{20,}\b/gi, "Bearer [redacted]")
    .replace(/\bBasic\s+[a-zA-Z0-9+/]{20,}={0,2}\b/g, "Basic [redacted]");
}

/**
 * Replace literals that match sensitive env values, then apply pattern redaction.
 */
export function redactForLogs(input: string): string {
  let s = input;
  for (const literal of sensitiveEnvLiteralValues()) {
    if (s.includes(literal)) {
      s = s.split(literal).join("[redacted]");
    }
  }
  return redactKnownPatterns(s);
}
