#!/usr/bin/env node
/** Copy shipped skills into dist/ for runtime discovery (Phase K). */
import { cpSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "src", "capabilities", "skills");
const dest = join(root, "dist", "capabilities", "skills");

function copyDir(srcDir, destDir) {
  mkdirSync(destDir, { recursive: true });
  for (const ent of readdirSync(srcDir, { withFileTypes: true })) {
    const from = join(srcDir, ent.name);
    const to = join(destDir, ent.name);
    if (ent.isDirectory()) copyDir(from, to);
    else cpSync(from, to);
  }
}

copyDir(src, dest);