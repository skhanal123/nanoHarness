#!/usr/bin/env node
/** Smoke tests for US-H8 / US-H9 — workspace GUIDE.md → system prompt. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const guideModule = pathToFileURL(join(root, "dist/guide.js")).href;

const {
  GUIDE_MAX_BYTES,
  loadProjectGuide,
} = await import(guideModule);

const failures = [];

function assert(condition, label) {
  if (!condition) failures.push(label);
}

const workspace = mkdtempSync(join(tmpdir(), "nhr-guide-"));

try {
  const missing = loadProjectGuide(workspace);
  assert(!missing.system, "missing GUIDE.md yields no system");
  assert(!missing.warning, "missing GUIDE.md yields no warning");

  writeFileSync(join(workspace, "GUIDE.md"), "Use TypeScript strict mode.\n");
  const loaded = loadProjectGuide(workspace);
  assert(
    loaded.system?.includes("Use TypeScript strict mode."),
    "loads guide body into system",
  );
  assert(
    loaded.system?.includes("<!-- nhr-project-guide -->"),
    "system uses delimited block",
  );
  assert(!loaded.warning, "small guide is not truncated");

  const big = "x".repeat(GUIDE_MAX_BYTES + 500);
  writeFileSync(join(workspace, "GUIDE.md"), big);
  const truncated = loadProjectGuide(workspace);
  assert(truncated.warning?.includes("bytes"), "oversized guide sets warning");
  assert(
    Buffer.byteLength(truncated.system ?? "", "utf8") <=
      GUIDE_MAX_BYTES + 512,
    "truncated system stays near byte cap",
  );
  assert(
    (truncated.system?.match(/x/g) ?? []).length === GUIDE_MAX_BYTES,
    "truncated content length matches cap",
  );
} finally {
  rmSync(workspace, { recursive: true, force: true });
}

if (failures.length) {
  console.error("smoke-guide failures:");
  for (const f of failures) console.error("  -", f);
  process.exit(1);
}
console.log("smoke-guide: ok");
